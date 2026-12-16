import { prisma } from '@/lib/prisma';

/**
 * A parent's children are stored on both sides: ParentProfile.learnerIds (learner profile ids)
 * and LearnerProfile.parentIds (parent user ids). These helpers keep the two in step.
 */

export class ParentLinkError extends Error {}

/** Learner profiles in this school, limited to the ids given. */
async function learnersInSchool(schoolId: string, learnerProfileIds: string[]) {
    const unique = [...new Set(learnerProfileIds.filter(Boolean))];
    if (unique.length === 0) return [];
    const found = await prisma.learnerProfile.findMany({
        where: { id: { in: unique }, user: { schoolId } },
        select: { id: true, parentIds: true },
    });
    if (found.length !== unique.length) {
        throw new ParentLinkError('One or more learners were not found in this school');
    }
    return found;
}

/**
 * A parent this school may link children to: a parent account of this school, or a parent
 * from another school who already has a child here (one parent, children at several schools).
 * Pass allowOtherSchool when the school has just matched the parent by email.
 */
async function findLinkableParent(schoolId: string, parentUserId: string, allowOtherSchool: boolean) {
    const parent = await prisma.user.findFirst({
        where: { id: parentUserId, role: 'PARENT' },
        select: { id: true, schoolId: true, parentProfile: { select: { learnerIds: true } } },
    });
    if (!parent) return null;
    if (parent.schoolId === schoolId || allowOtherSchool) return parent;
    const linkedHere = await prisma.learnerProfile.count({
        where: { id: { in: parent.parentProfile?.learnerIds ?? [] }, user: { schoolId } },
    });
    return linkedHere > 0 ? parent : null;
}

/**
 * Link a parent to learners of this school.
 * mode 'add' keeps existing children; mode 'set' makes this school's children exactly these.
 * Children at other schools are never touched.
 */
export async function linkParentToLearners(
    schoolId: string,
    parentUserId: string,
    learnerProfileIds: string[],
    mode: 'add' | 'set' = 'add',
    options: { allowOtherSchool?: boolean } = {},
): Promise<string[]> {
    const parent = await findLinkableParent(schoolId, parentUserId, !!options.allowOtherSchool);
    if (!parent) throw new ParentLinkError('Parent not found in this school');

    const wanted = await learnersInSchool(schoolId, learnerProfileIds);
    const wantedIds = wanted.map((l) => l.id);
    const current = parent.parentProfile?.learnerIds ?? [];
    let next: string[];
    if (mode === 'set') {
        const hereNow = current.length
            ? (await prisma.learnerProfile.findMany({
                  where: { id: { in: current }, user: { schoolId } },
                  select: { id: true },
              })).map((l) => l.id)
            : [];
        next = [...new Set([...current.filter((id) => !hereNow.includes(id)), ...wantedIds])];
    } else {
        next = [...new Set([...current, ...wantedIds])];
    }
    const removed = current.filter((id) => !next.includes(id));

    const removedLearners = removed.length
        ? await prisma.learnerProfile.findMany({
              where: { id: { in: removed } },
              select: { id: true, parentIds: true },
          })
        : [];

    await prisma.$transaction([
        prisma.parentProfile.upsert({
            where: { userId: parent.id },
            create: { userId: parent.id, learnerIds: next },
            update: { learnerIds: next },
        }),
        ...wanted
            .filter((l) => !l.parentIds.includes(parent.id))
            .map((l) =>
                prisma.learnerProfile.update({
                    where: { id: l.id },
                    data: { parentIds: { push: parent.id } },
                }),
            ),
        ...removedLearners.map((l) =>
            prisma.learnerProfile.update({
                where: { id: l.id },
                data: { parentIds: l.parentIds.filter((id) => id !== parent.id) },
            }),
        ),
    ]);

    return next;
}

/** Parent accounts of a school: its own parents, and parents from other schools with a child here. */
export async function schoolParentIds(schoolId: string): Promise<string[]> {
    const [own, links] = await Promise.all([
        prisma.user.findMany({ where: { schoolId, role: 'PARENT', isActive: true }, select: { id: true } }),
        prisma.learnerProfile.findMany({
            where: { user: { schoolId, isActive: true }, NOT: { parentIds: { isEmpty: true } } },
            select: { parentIds: true },
        }),
    ]);
    const ids = new Set(own.map((u) => u.id));
    for (const l of links) for (const id of l.parentIds) ids.add(id);
    return [...ids];
}

/** Schools a parent may switch into: their own, and every school one of their children is at. */
export async function parentSchoolIds(parentUserId: string): Promise<string[]> {
    const parent = await prisma.user.findUnique({
        where: { id: parentUserId },
        select: { schoolId: true, role: true, parentProfile: { select: { learnerIds: true } } },
    });
    if (!parent || parent.role !== 'PARENT') return [];
    const kids = parent.parentProfile?.learnerIds.length
        ? await prisma.learnerProfile.findMany({
              where: { id: { in: parent.parentProfile.learnerIds } },
              select: { user: { select: { schoolId: true } } },
          })
        : [];
    const ids = new Set<string>();
    if (parent.schoolId) ids.add(parent.schoolId);
    for (const k of kids) if (k.user.schoolId) ids.add(k.user.schoolId);
    return [...ids];
}
