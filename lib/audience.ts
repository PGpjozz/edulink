import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import type { AudienceTarget } from '@/lib/audience-rules';

export * from '@/lib/audience-rules';

const STAFF_ROLES = ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'TEACHER'] as const;

function learnerScope(schoolId: string, target: AudienceTarget): Prisma.LearnerProfileWhereInput {
    const where: Prisma.LearnerProfileWhereInput = { user: { schoolId, isActive: true, deletedAt: null } };
    if (target.scope === 'GRADE') where.class = { grade: { in: target.grades }, schoolId };
    if (target.scope === 'CLASS') where.classId = { in: target.classIds };
    return where;
}

/** The user ids a target reaches. Parents at another school with a child here are included. */
export async function resolveAudience(schoolId: string, target: AudienceTarget): Promise<string[]> {
    const ids = new Set<string>();
    const wantsLearners = ['ALL', 'LEARNERS', 'PARENTS_LEARNERS'].includes(target.group);
    const wantsParents = ['ALL', 'PARENTS', 'PARENTS_LEARNERS'].includes(target.group);

    if (wantsLearners || wantsParents) {
        const learners = await prisma.learnerProfile.findMany({
            where: learnerScope(schoolId, target),
            select: { userId: true, parentIds: true },
        });
        if (wantsLearners) for (const l of learners) ids.add(l.userId);
        if (wantsParents) {
            const parentIds = [...new Set(learners.flatMap((l) => l.parentIds))];
            if (parentIds.length) {
                const active = await prisma.user.findMany({
                    where: { id: { in: parentIds }, role: 'PARENT', isActive: true, deletedAt: null },
                    select: { id: true },
                });
                for (const p of active) ids.add(p.id);
            }
        }
    }

    if (target.group === 'STAFF' || (target.group === 'ALL' && target.scope === 'SCHOOL')) {
        const staff = await prisma.user.findMany({
            where: { schoolId, isActive: true, deletedAt: null, role: { in: [...STAFF_ROLES] } },
            select: { id: true },
        });
        for (const s of staff) ids.add(s.id);
    }

    if (target.group === 'TEACHERS' || (target.group === 'ALL' && target.scope !== 'SCHOOL')) {
        const classFilter: Prisma.ClassWhereInput =
            target.scope === 'GRADE' ? { schoolId, grade: { in: target.grades } }
                : target.scope === 'CLASS' ? { schoolId, id: { in: target.classIds } }
                    : { schoolId };
        const teachers = await prisma.user.findMany({
            where: {
                schoolId,
                isActive: true,
                deletedAt: null,
                teacherProfile: {
                    OR: [
                        { classSubjects: { some: { class: classFilter } } },
                        { managedClasses: { some: classFilter } },
                    ],
                },
            },
            select: { id: true },
        });
        for (const t of teachers) ids.add(t.id);
    }

    return [...ids];
}

/** Class names by id, for labels. */
export async function classNamesFor(schoolId: string, classIds: string[]): Promise<Record<string, string>> {
    if (!classIds.length) return {};
    const rows = await prisma.class.findMany({ where: { schoolId, id: { in: classIds } }, select: { id: true, name: true } });
    return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}
