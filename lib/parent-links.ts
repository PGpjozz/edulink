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
 * Link a parent to learners.
 * mode 'add' keeps existing children; mode 'set' makes the list exactly these children.
 */
export async function linkParentToLearners(
    schoolId: string,
    parentUserId: string,
    learnerProfileIds: string[],
    mode: 'add' | 'set' = 'add',
): Promise<string[]> {
    const parent = await prisma.user.findFirst({
        where: { id: parentUserId, schoolId, role: 'PARENT' },
        select: { id: true, parentProfile: { select: { learnerIds: true } } },
    });
    if (!parent) throw new ParentLinkError('Parent not found in this school');

    const wanted = await learnersInSchool(schoolId, learnerProfileIds);
    const wantedIds = wanted.map((l) => l.id);
    const current = parent.parentProfile?.learnerIds ?? [];
    const next = mode === 'set' ? wantedIds : [...new Set([...current, ...wantedIds])];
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
