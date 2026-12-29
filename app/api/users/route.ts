import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import bcrypt from 'bcryptjs';
import { checkLearnerCapacity } from '@/lib/school-subscription';
import { parseLearnerId, phoneLogin } from '@/lib/sign-in-id';
import { findParent, newLearnerNumber } from '@/lib/accounts';
import { validatePassword, generateTemporaryPassword } from '@/lib/password';
import { isProduction } from '@/lib/env';
import { canManageUsers } from '@/lib/permissions';
import { linkParentToLearners } from '@/lib/parent-links';
import { createNotification } from '@/lib/notifications';

const USER_LIST_SELECT = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    idNumber: true,
    phoneNumber: true,
    role: true,
    isActive: true,
    permissions: true,
    teacherProfile: { select: { id: true } },
    learnerProfile: { select: { id: true, grade: true, classId: true, parentIds: true, class: { select: { name: true, grade: true } } } },
    parentProfile: { select: { learnerIds: true } },
} satisfies Prisma.UserSelect;

/** Tell a parent that another school linked a child to their account. */
async function notifyParentLinked(schoolId: string, parentUserId: string, childNames: string) {
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
    await createNotification({
        userId: parentUserId,
        title: 'Child linked to your account',
        message: `${school?.name ?? 'A school'} linked ${childNames} to your account. Choose the child on your dashboard to see their school.`,
        type: 'SYSTEM',
        link: '/dashboard/parent',
    });
}

// GET: Fetch users (Teachers, Learners, Admins)
export async function GET(req: Request) {
    const auth = await requireAuth({ schoolAdmin: true, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const users: (Prisma.UserGetPayload<{ select: typeof USER_LIST_SELECT }> & { otherSchool?: boolean })[] = await prisma.user.findMany({
            where: {
                schoolId: auth.schoolId as string,
                role: { not: 'PROVIDER' as any }
            },
            select: USER_LIST_SELECT,
            orderBy: { role: 'asc' }
        });

        // Parents whose account is at another school but who have a child here.
        const ownIds = new Set(users.map((u) => u.id));
        const outsideParentIds = [...new Set(users.flatMap((u) => u.learnerProfile?.parentIds ?? []))].filter((id) => !ownIds.has(id));
        if (outsideParentIds.length) {
            const outside = await prisma.user.findMany({
                where: { id: { in: outsideParentIds }, role: 'PARENT' },
                select: USER_LIST_SELECT,
            });
            users.push(...outside.map((u) => ({ ...u, otherSchool: true })));
        }

        const learnerNameByProfile = new Map<string, string>();
        const nameByUser = new Map<string, string>();
        for (const u of users) {
            nameByUser.set(u.id, `${u.firstName} ${u.lastName}`);
            if (u.learnerProfile) learnerNameByProfile.set(u.learnerProfile.id, `${u.firstName} ${u.lastName}`);
        }

        return NextResponse.json(
            users.map(({ parentProfile, learnerProfile, ...u }) => {
                const childIds = (parentProfile?.learnerIds ?? []).filter((id) => learnerNameByProfile.has(id));
                const parentIds = (learnerProfile?.parentIds ?? []).filter((id) => nameByUser.has(id));
                return {
                    ...u,
                    learnerProfile: learnerProfile
                        ? { grade: learnerProfile.grade, classId: learnerProfile.classId, class: learnerProfile.class }
                        : null,
                    teacherProfileId: u.teacherProfile?.id || null,
                    learnerProfileId: learnerProfile?.id ?? null,
                    grade: learnerProfile?.grade ?? null,
                    classId: learnerProfile?.classId ?? null,
                    className: learnerProfile?.class ? `${learnerProfile.class.name} (Gr ${learnerProfile.class.grade})` : null,
                    childLearnerProfileIds: u.role === 'PARENT' ? childIds : undefined,
                    children: u.role === 'PARENT' ? childIds.map((id) => learnerNameByProfile.get(id)!) : undefined,
                    parents: u.role === 'LEARNER' ? parentIds.map((id) => nameByUser.get(id)!) : undefined,
                };
            })
        );
    } catch (error) {
        console.error('Error fetching users:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

// POST: Create a new user (Invite)
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageUsers(auth)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    try {
        const body = await readJson<any>(req);
        if (body instanceof NextResponse) return body;
        const { firstName, lastName, email, role, idNumber: typedId, phone, password: rawPassword, grade, classId, learnerProfileId, learnerProfileIds, departmentId, alsoTeaches, parent: parentInput } = body;

        if (!firstName || !lastName || !role) {
            return new NextResponse('Missing required fields', { status: 400 });
        }

        const allowedRoles = ['TEACHER', 'LEARNER', 'SCHOOL_ADMIN', 'PRINCIPAL', 'PARENT', 'HOD'];
        if (!allowedRoles.includes(role)) {
            return new NextResponse('Invalid role', { status: 400 });
        }

        const typedPhone = typeof phone === 'string' ? phone.trim() : '';
        // Parents without an email sign in with their cellphone number; learners with an ID or learner number.
        let signInId: string | null = null;
        if (role === 'PARENT' && !String(email ?? '').trim()) {
            signInId = phoneLogin(typedPhone);
            if (!signInId) return new NextResponse('Enter an email or a full cellphone number', { status: 400 });
        } else if (role !== 'LEARNER' && !email) {
            return new NextResponse('Email is required', { status: 400 });
        }

        if (role === 'LEARNER' && !grade) {
            return new NextResponse('grade is required for learners', { status: 400 });
        }

        let learnerClassId: string | null = null;
        if (role === 'LEARNER') {
            if (!classId) {
                return new NextResponse('A class is required so the learner appears on the register', { status: 400 });
            }
            const klass = await prisma.class.findFirst({
                where: { id: classId, schoolId: auth.schoolId as string, grade: String(grade) },
                select: { id: true },
            });
            if (!klass) {
                return new NextResponse('Choose a class in the same grade', { status: 400 });
            }
            learnerClassId = klass.id;
        }

        if (role === 'LEARNER') {
            const capacity = await checkLearnerCapacity(auth.schoolId as string);
            if (!capacity.allowed) {
                return NextResponse.json({ error: capacity.message }, { status: 403 });
            }

            const id = parseLearnerId(typedId);
            if (!id.ok) return new NextResponse(id.error, { status: 400 });
            signInId = id.id ?? (await newLearnerNumber());
            if (await prisma.user.findUnique({ where: { idNumber: signInId }, select: { id: true } })) {
                return new NextResponse('A user with this ID number already exists', { status: 409 });
            }
        }

        // Children to link when creating a PARENT (a list; the single id is still accepted).
        const childIds: string[] = role === 'PARENT'
            ? [...new Set([
                  ...(Array.isArray(learnerProfileIds) ? learnerProfileIds : []),
                  ...(learnerProfileId ? [learnerProfileId] : []),
              ].filter((v): v is string => typeof v === 'string' && v.length > 0))]
            : [];
        if (childIds.length) {
            const found = await prisma.learnerProfile.count({
                where: { id: { in: childIds }, user: { schoolId: auth.schoolId as string } },
            });
            if (found !== childIds.length) {
                return new NextResponse('One or more learners were not found in this school', { status: 400 });
            }
        }

        // Optional parent when creating a LEARNER: link an existing parent, or create a new one.
        let parentPlan:
            | { kind: 'existing'; userId: string; otherSchool?: boolean }
            | { kind: 'new'; firstName: string; lastName: string; email: string | null; idNumber: string | null; phoneNumber: string | null; password: string }
            | null = null;
        if (role === 'LEARNER' && parentInput && typeof parentInput === 'object') {
            if (parentInput.userId) {
                const existingParent = await prisma.user.findFirst({
                    where: { id: parentInput.userId, schoolId: auth.schoolId as string, role: 'PARENT' },
                    select: { id: true },
                });
                if (!existingParent) return new NextResponse('That parent was not found in this school', { status: 400 });
                parentPlan = { kind: 'existing', userId: existingParent.id };
            } else {
                const pEmail = String(parentInput.email ?? '').trim();
                const pFirst = String(parentInput.firstName ?? '').trim();
                const pLast = String(parentInput.lastName ?? '').trim();
                const pPassword = String(parentInput.password ?? '').trim();
                const pPhone = String(parentInput.phone ?? '').trim();
                if (!pFirst || !pLast) return new NextResponse("Enter the parent's first and last name", { status: 400 });
                const match = await findParent(auth.schoolId as string, { firstName: pFirst, lastName: pLast, email: pEmail, phone: pPhone });
                if (match.kind === 'clash') return new NextResponse(match.error, { status: 409 });
                if (match.kind === 'existing') {
                    // Brother or sister of a child already at this school, or a child at another
                    // school: reuse the parent, so one login shows all their children.
                    parentPlan = { kind: 'existing', userId: match.user.id, otherSchool: match.otherSchool };
                } else {
                    const parentPasswordError = validatePassword(pPassword);
                    if (parentPasswordError) return new NextResponse(`Parent password: ${parentPasswordError}`, { status: 400 });
                    parentPlan = { ...match, firstName: pFirst, lastName: pLast, password: pPassword };
                }
            }
        }

        // Learners sign in with an ID number. A leftover email from the form
        // (or a blank string) must not be stored, or the unique email index
        // rejects the create.
        const trimmedEmail = typeof email === 'string' ? email.trim() : '';
        const emailValue = role === 'LEARNER' || !trimmedEmail ? null : trimmedEmail;

        if (emailValue || role === 'PARENT') {
            const existingSelect = { id: true, role: true, schoolId: true, firstName: true, lastName: true, email: true, idNumber: true } as const;
            let existingEmail: Prisma.UserGetPayload<{ select: typeof existingSelect }> | null;
            if (role === 'PARENT') {
                const match = await findParent(auth.schoolId as string, { firstName, lastName, email: trimmedEmail, phone: typedPhone });
                if (match.kind === 'clash') return new NextResponse(match.error, { status: 409 });
                existingEmail = match.kind === 'existing' ? await prisma.user.findUnique({ where: { id: match.user.id }, select: existingSelect }) : null;
            } else {
                existingEmail = await prisma.user.findFirst({ where: { email: { equals: emailValue!, mode: 'insensitive' } }, select: existingSelect });
            }
            if (existingEmail && role === 'PARENT' && existingEmail.role === 'PARENT' && childIds.length) {
                // The parent already has an account (a child at this or another school):
                // link these children to it instead of making a second login.
                await linkParentToLearners(auth.schoolId as string, existingEmail.id, childIds, 'add', { allowOtherSchool: true });
                const names = await prisma.learnerProfile.findMany({
                    where: { id: { in: childIds } },
                    select: { user: { select: { firstName: true, lastName: true } } },
                });
                if (existingEmail.schoolId !== auth.schoolId) {
                    await notifyParentLinked(
                        auth.schoolId as string,
                        existingEmail.id,
                        names.map((n) => `${n.user.firstName} ${n.user.lastName}`).join(', '),
                    );
                }
                await writeAuditLog({
                    schoolId: auth.schoolId,
                    userId: auth.userId,
                    action: 'LINK_EXISTING_PARENT',
                    entity: 'USER',
                    entityId: existingEmail.id,
                    details: { learnerProfileIds: childIds, otherSchool: existingEmail.schoolId !== auth.schoolId },
                });
                return NextResponse.json({
                    id: existingEmail.id,
                    firstName: existingEmail.firstName,
                    lastName: existingEmail.lastName,
                    email: existingEmail.email,
                    idNumber: existingEmail.idNumber,
                    role: 'PARENT',
                    linkedExisting: true,
                    message: 'This parent already had an account, so the children were linked to it. They sign in with their existing password.',
                });
            }
            if (existingEmail) {
                return new NextResponse(
                    role === 'PARENT' && existingEmail.role === 'PARENT'
                        ? 'This parent already has an account. Choose the children to link and save again to link them.'
                        : 'A user with this email already exists',
                    { status: 409 },
                );
            }
        }

        let plainPassword = rawPassword?.trim();
        let usesDefaultPassword = false;

        if (!plainPassword) {
            if (isProduction()) {
                return new NextResponse('Password is required when creating users in production', { status: 400 });
            }
            plainPassword = generateTemporaryPassword();
            usesDefaultPassword = true;
        } else {
            const passwordError = validatePassword(plainPassword);
            if (passwordError) {
                return new NextResponse(passwordError, { status: 400 });
            }
        }

        const hashedPassword = await bcrypt.hash(plainPassword, 10);
        const needsTeacherProfile =
            role === 'TEACHER' ||
            role === 'HOD' ||
            (alsoTeaches && ['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'].includes(role));

        const user = await prisma.user.create({
            data: {
                firstName,
                lastName,
                email: emailValue,
                idNumber: signInId,
                ...(role === 'PARENT' && typedPhone ? { phoneNumber: typedPhone } : {}),
                password: hashedPassword,
                role: role as any,
                schoolId: auth.schoolId as string,
                isActive: true,
                mustChangePassword: usesDefaultPassword || role === 'LEARNER',
                ...(role === 'LEARNER' && {
                    learnerProfile: { create: { grade: grade as string, classId: learnerClassId } }
                }),
                ...(needsTeacherProfile && {
                    teacherProfile: {
                        create: {
                            departmentId: departmentId || undefined,
                        },
                    },
                }),
                ...(role === 'PARENT' && {
                    parentProfile: { create: { learnerIds: [] } }
                }),
            },
            include: { learnerProfile: { select: { id: true } } },
        });

        if (role === 'PARENT' && childIds.length) {
            await linkParentToLearners(auth.schoolId as string, user.id, childIds, 'add');
        }

        let parentResult: { id: string; login: string; name: string; created: boolean } | null = null;
        if (role === 'LEARNER' && parentPlan && user.learnerProfile) {
            let parentUserId: string;
            if (parentPlan.kind === 'new') {
                const created = await prisma.user.create({
                    data: {
                        firstName: parentPlan.firstName,
                        lastName: parentPlan.lastName,
                        email: parentPlan.email,
                        idNumber: parentPlan.idNumber,
                        phoneNumber: parentPlan.phoneNumber,
                        password: await bcrypt.hash(parentPlan.password, 10),
                        role: 'PARENT',
                        schoolId: auth.schoolId as string,
                        isActive: true,
                        mustChangePassword: true,
                        parentProfile: { create: { learnerIds: [] } },
                    },
                    select: { id: true },
                });
                parentUserId = created.id;
                await writeAuditLog({
                    schoolId: auth.schoolId,
                    userId: auth.userId,
                    action: 'CREATE_USER',
                    entity: 'USER',
                    entityId: created.id,
                    details: { createdRole: 'PARENT', email: parentPlan.email, withLearner: user.id },
                });
            } else {
                parentUserId = parentPlan.userId;
            }
            await linkParentToLearners(auth.schoolId as string, parentUserId, [user.learnerProfile.id], 'add', {
                allowOtherSchool: parentPlan.kind === 'existing' && !!parentPlan.otherSchool,
            });
            if (parentPlan.kind === 'existing' && parentPlan.otherSchool) {
                await notifyParentLinked(auth.schoolId as string, parentUserId, `${firstName} ${lastName}`);
            }
            const p = await prisma.user.findUnique({
                where: { id: parentUserId },
                select: { id: true, email: true, idNumber: true, firstName: true, lastName: true },
            });
            if (p) {
                parentResult = { id: p.id, login: p.email ?? p.idNumber ?? '', name: `${p.firstName} ${p.lastName}`, created: parentPlan.kind === 'new' };
            }
        }

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'CREATE_USER',
            entity: 'USER',
            entityId: user.id,
            details: { createdRole: role, email: user.email, idNumber: user.idNumber, grade }
        });

        return NextResponse.json({
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
            idNumber: user.idNumber,
            ...(parentResult ? { parent: parentResult } : {}),
            ...(usesDefaultPassword && !isProduction() ? { temporaryPassword: plainPassword } : {}),
        });
    } catch (error) {
        console.error('Error creating user:', error);
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const target = Array.isArray(error.meta?.target)
                ? error.meta.target.join(',')
                : String(error.meta?.target || '');
            if (target.includes('email')) {
                return new NextResponse('A user with this email already exists', { status: 409 });
            }
            if (target.includes('idNumber')) {
                return new NextResponse('A user with this ID number already exists', { status: 409 });
            }
            return new NextResponse('A user with these details already exists', { status: 409 });
        }
        return new NextResponse('Internal Error', { status: 500 });
    }
}
