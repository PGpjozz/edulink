import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { classScopeWhere, getStaffContext, subjectScopeWhere } from '@/lib/staff-context';

export type SearchHit = { kind: 'person' | 'class' | 'subject' | 'child'; id: string; label: string; detail: string; href: string };

const ROLE_LABEL: Record<string, string> = {
    LEARNER: 'Learner',
    PARENT: 'Parent',
    TEACHER: 'Teacher',
    HOD: 'Head of department',
    PRINCIPAL: 'Principal',
    SCHOOL_ADMIN: 'School admin',
    SCHOOL_OWNER: 'School owner',
};

/** GET ?q= : people, classes and subjects the user may open, for quick search. */
export async function GET(req: Request) {
    const auth = await requireAuth();
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId;
    if (!schoolId) return NextResponse.json({ hits: [] });

    const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 60);
    const words = q.split(/\s+/).filter((w) => w.length > 0).slice(0, 4);
    if (words.length === 0 || q.length < 2) return NextResponse.json({ hits: [] });

    const hits: SearchHit[] = [];
    const nameMatch = (fields: string[]) =>
        words.map((w) => ({ OR: fields.map((f) => ({ [f]: { contains: w, mode: 'insensitive' } })) }));

    try {
        if (canManageSchool(auth.role)) {
            const userWhere: Prisma.UserWhereInput = {
                schoolId,
                AND: nameMatch(['firstName', 'lastName', 'email', 'idNumber']) as Prisma.UserWhereInput[],
            };
            const [users, classes, subjects] = await Promise.all([
                prisma.user.findMany({
                    where: userWhere,
                    take: 8,
                    orderBy: [{ isActive: 'desc' }, { lastName: 'asc' }],
                    select: {
                        id: true, firstName: true, lastName: true, role: true, isActive: true,
                        learnerProfile: { select: { class: { select: { name: true } } } },
                    },
                }),
                prisma.class.findMany({
                    where: { schoolId, AND: nameMatch(['name']) as Prisma.ClassWhereInput[] },
                    take: 5,
                    orderBy: { name: 'asc' },
                    select: { id: true, name: true, grade: true },
                }),
                prisma.subject.findMany({
                    where: { schoolId, AND: nameMatch(['name']) as Prisma.SubjectWhereInput[] },
                    take: 5,
                    orderBy: [{ grade: 'asc' }, { name: 'asc' }],
                    select: { id: true, name: true, grade: true },
                }),
            ]);
            for (const u of users) {
                const name = `${u.firstName} ${u.lastName}`;
                const cls = u.learnerProfile?.class?.name;
                hits.push({
                    kind: 'person',
                    id: u.id,
                    label: name,
                    detail: [ROLE_LABEL[u.role] ?? u.role, cls, u.isActive ? null : 'inactive'].filter(Boolean).join(' · '),
                    href: `/dashboard/principal/users?q=${encodeURIComponent(name)}`,
                });
            }
            for (const c of classes) {
                hits.push({ kind: 'class', id: c.id, label: c.name, detail: `Class · Grade ${c.grade}`, href: `/dashboard/principal/classes/${c.id}` });
            }
            for (const s of subjects) {
                hits.push({ kind: 'subject', id: s.id, label: s.name, detail: `Subject · Grade ${s.grade}`, href: `/dashboard/principal/subjects?q=${encodeURIComponent(s.name)}` });
            }
        } else if (auth.role === 'TEACHER' || auth.role === 'HOD') {
            const ctx = await getStaffContext(auth);
            const [subjects, classes] = await Promise.all([
                prisma.subject.findMany({
                    where: { AND: [subjectScopeWhere(auth, ctx), ...(nameMatch(['name']) as Prisma.SubjectWhereInput[])] },
                    take: 6,
                    orderBy: [{ grade: 'asc' }, { name: 'asc' }],
                    select: { id: true, name: true, grade: true },
                }),
                prisma.class.findMany({
                    where: { AND: [classScopeWhere(auth, ctx), ...(nameMatch(['name']) as Prisma.ClassWhereInput[])] },
                    take: 5,
                    orderBy: { name: 'asc' },
                    select: { id: true, name: true, grade: true },
                }),
            ]);
            for (const s of subjects) {
                hits.push({ kind: 'subject', id: s.id, label: s.name, detail: `Subject · Grade ${s.grade}`, href: `/dashboard/teacher/subject/${s.id}` });
            }
            for (const c of classes) {
                hits.push({ kind: 'class', id: c.id, label: c.name, detail: 'Class register', href: `/dashboard/teacher/class/${c.id}/attendance` });
            }
        } else if (auth.role === 'PARENT') {
            const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
            const children = parent?.learnerIds?.length
                ? await prisma.learnerProfile.findMany({
                      where: {
                          id: { in: parent.learnerIds },
                          user: { schoolId, AND: nameMatch(['firstName', 'lastName']) as Prisma.UserWhereInput[] },
                      },
                      select: { id: true, user: { select: { firstName: true, lastName: true } }, class: { select: { name: true } } },
                  })
                : [];
            for (const c of children) {
                hits.push({
                    kind: 'child',
                    id: c.id,
                    label: `${c.user.firstName} ${c.user.lastName}`,
                    detail: c.class?.name ? `Class ${c.class.name}` : 'My child',
                    href: `/dashboard/parent/child/${c.id}`,
                });
            }
        }
        return NextResponse.json({ hits });
    } catch (error) {
        console.error('Search failed:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
