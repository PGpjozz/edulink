import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import type { Application, Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { newLearnerNumber, parentCandidates } from './accounts';
import { matchParent } from './parent-match';
import { generateFriendlyPassword } from './friendly-password';

export class ApprovalError extends Error {
    constructor(message: string, readonly status = 400) {
        super(message);
    }
}

export type ApprovedAccounts = {
    learner: { userId: string; login: string; password: string; className: string | null };
    /** password is null when the parent already had an account. */
    parent: { userId: string; name: string; login: string; password: string | null; otherSchool: boolean } | null;
    /** Why no parent was linked, for the person approving. */
    parentNote: string | null;
};

/**
 * Approve an application: creates the learner, creates or finds the parent, and links them.
 * All of it is saved, or none of it. idNumber null gives the learner a learner number.
 */
export async function approveApplication(
    app: Application,
    input: { idNumber: string | null; classId?: string; parentFirstName?: string; parentLastName?: string },
): Promise<ApprovedAccounts> {
    const schoolId = app.schoolId;
    const klass = await prisma.class.findFirst({
        where: { schoolId, grade: app.grade, ...(input.classId ? { id: input.classId } : {}) },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
    });
    if (input.classId && !klass) throw new ApprovalError('Choose a class in the same grade');

    if (input.idNumber && (await prisma.user.findUnique({ where: { idNumber: input.idNumber }, select: { id: true } }))) {
        throw new ApprovalError('A learner with this ID number already exists', 409);
    }

    const details = {
        firstName: input.parentFirstName?.trim() || app.parentFirstName || '',
        lastName: input.parentLastName?.trim() || app.parentLastName || '',
        email: app.email ?? '',
        phone: app.parentPhone ?? '',
    };
    const candidates = await parentCandidates(schoolId, [details]);

    // Approving used to put the parent's email on the learner's account. Give it back to the parent.
    const holder = candidates.find((c) => c.role === 'LEARNER' && c.schoolId === schoolId && c.email && c.email.toLowerCase() === details.email.toLowerCase());
    const wronglyHeld = holder?.idNumber
        ? await prisma.application.findFirst({
              where: { schoolId, status: 'APPROVED', idNumber: holder.idNumber, email: { equals: details.email, mode: 'insensitive' } },
              select: { id: true },
          })
        : null;
    const match = matchParent(details, wronglyHeld ? candidates.filter((c) => c.id !== holder!.id) : candidates, schoolId);

    const parentNote =
        match.kind === 'clash'
            ? `${match.error}. The learner was added without a parent; link one under People & accounts.`
            : match.kind === 'new' && (!details.firstName || !details.lastName)
              ? 'The learner was added without a parent, because the parent’s name is missing. Add the parent under People & accounts.'
              : null;

    const learnerPassword = generateFriendlyPassword();
    const parentPassword = generateFriendlyPassword();
    const [learnerHash, parentHash] = await Promise.all([bcrypt.hash(learnerPassword, 10), bcrypt.hash(parentPassword, 10)]);
    const profileId = randomUUID();

    return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        // Claim it first, so two clicks can't make two learners.
        const claimed = await tx.application.updateMany({
            where: { id: app.id, status: { not: 'APPROVED' } },
            data: {
                status: 'APPROVED',
                idNumber: input.idNumber,
                parentFirstName: details.firstName || null,
                parentLastName: details.lastName || null,
            },
        });
        if (!claimed.count) throw new ApprovalError('This application was already approved', 409);

        const login = input.idNumber ?? (await newLearnerNumber(tx));
        const siblingIds: string[] = [];
        if (wronglyHeld && !parentNote) {
            await tx.user.update({ where: { id: holder!.id }, data: { email: null } });
            const sibling = await tx.learnerProfile.findUnique({ where: { userId: holder!.id }, select: { id: true } });
            if (sibling) siblingIds.push(sibling.id);
        }

        const learner = await tx.user.create({
            data: {
                schoolId,
                idNumber: login,
                firstName: app.firstName,
                lastName: app.lastName,
                role: 'LEARNER',
                password: learnerHash,
                isActive: true,
                mustChangePassword: true,
                learnerProfile: { create: { id: profileId, grade: app.grade, classId: klass?.id ?? null } },
            },
            select: { id: true },
        });

        let parent: ApprovedAccounts['parent'] = null;
        if (!parentNote && match.kind !== 'clash') {
            const childIds = [profileId, ...siblingIds];
            if (match.kind === 'new') {
                const created = await tx.user.create({
                    data: {
                        schoolId,
                        firstName: details.firstName,
                        lastName: details.lastName,
                        email: match.email,
                        idNumber: match.idNumber,
                        phoneNumber: match.phoneNumber,
                        role: 'PARENT',
                        password: parentHash,
                        isActive: true,
                        mustChangePassword: true,
                        parentProfile: { create: { learnerIds: childIds } },
                    },
                    select: { id: true },
                });
                parent = { userId: created.id, name: `${details.firstName} ${details.lastName}`, login: (match.email ?? match.idNumber)!, password: parentPassword, otherSchool: false };
            } else {
                const u = match.user;
                await tx.parentProfile.upsert({
                    where: { userId: u.id },
                    create: { userId: u.id, learnerIds: childIds },
                    update: { learnerIds: { push: childIds } },
                });
                parent = { userId: u.id, name: `${u.firstName} ${u.lastName}`, login: u.email ?? u.idNumber ?? '', password: null, otherSchool: match.otherSchool };
            }
            await tx.learnerProfile.updateMany({ where: { id: { in: childIds } }, data: { parentIds: { push: parent.userId } } });
        }

        return { learner: { userId: learner.id, login, password: learnerPassword, className: klass?.name ?? null }, parent, parentNote };
    });
}
