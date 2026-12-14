import { prisma } from './prisma';

/**
 * Subjects a learner actually takes.
 *
 * A subject counts when the learner's class has it set up (ClassSubject).
 * For subjects nobody has set up per class yet, it falls back to "every class
 * in that grade takes it", except optional subjects. This mirrors
 * getLearnersForSubject, so the report shows exactly the subjects a teacher can mark.
 */
export async function subjectIdsForLearnerClass(
    schoolId: string,
    klass: { id: string; grade: string }
): Promise<string[]> {
    const [ownLinks, gradeSubjects] = await Promise.all([
        prisma.classSubject.findMany({
            where: { classId: klass.id },
            select: { subjectId: true },
        }),
        prisma.subject.findMany({
            where: { schoolId, grade: klass.grade },
            select: { id: true, offering: true, _count: { select: { classSubjects: true } } },
        }),
    ]);

    const ids = new Set(ownLinks.map((l) => l.subjectId));
    for (const s of gradeSubjects) {
        if (s._count.classSubjects === 0 && s.offering !== 'OPTIONAL') ids.add(s.id);
    }
    return [...ids];
}

export async function learnerTakesSubject(
    schoolId: string,
    learnerProfileId: string,
    subjectId: string
): Promise<boolean> {
    const learner = await prisma.learnerProfile.findFirst({
        where: { id: learnerProfileId, user: { schoolId } },
        select: { class: { select: { id: true, grade: true } } },
    });
    if (!learner?.class) return false;
    const ids = await subjectIdsForLearnerClass(schoolId, learner.class);
    return ids.includes(subjectId);
}
