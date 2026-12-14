import { prisma } from './prisma';
import { subjectIdsForLearnerClass } from './learner-subjects';
import { assessmentTerm, inTerm, roundOrNull, toPercent, weightedAverage } from './grading';
import type { TermCalendar } from './terms';

export type AssessmentResult = {
    id: string;
    title: string;
    type: string;
    date: string;
    term: number;
    year: number;
    weight: number;
    totalMarks: number;
    userScore: number | null;
    percentage: number | null;
    comments: string | null;
};

export type SubjectResult = {
    id: string;
    name: string;
    code: string | null;
    /** Weighted average for the chosen term (or year), whole %. */
    average: number | null;
    /** Released assessments in the chosen term (or year), newest first. */
    assessments: AssessmentResult[];
};

/**
 * Marks for one learner, for the subjects their class takes, counting only
 * assessments whose marks are released. `term: null` means the whole year.
 */
export async function learnerResults(
    schoolId: string,
    learner: { id: string; class: { id: string; grade: string } },
    period: { term: number | null; year: number },
    calendar?: TermCalendar | null,
    options?: { closedYear?: boolean }
): Promise<SubjectResult[]> {
    const [classSubjectIds, markedIn] = await Promise.all([
        subjectIdsForLearnerClass(schoolId, learner.class),
        // Subjects the learner has marks in (keeps past years right after a promotion).
        prisma.grade.findMany({
            where: { learnerId: learner.id, assessment: { subject: { schoolId } } },
            select: { assessment: { select: { subjectId: true } } },
            distinct: ['assessmentId'],
        }),
    ]);
    const subjectIds = [...new Set([...classSubjectIds, ...markedIn.map((g) => g.assessment.subjectId)])];
    if (subjectIds.length === 0) return [];

    const subjects = await prisma.subject.findMany({
        where: { id: { in: subjectIds }, schoolId },
        orderBy: { name: 'asc' },
        select: {
            id: true,
            name: true,
            code: true,
            assessments: {
                where: { released: true },
                orderBy: { date: 'desc' },
                select: {
                    id: true,
                    title: true,
                    type: true,
                    date: true,
                    term: true,
                    year: true,
                    weight: true,
                    totalMarks: true,
                    grades: {
                        where: { learnerId: learner.id },
                        select: { score: true, comments: true },
                    },
                },
            },
        },
    });

    // For a past year the learner's current class says nothing, so only subjects with marks count.
    const isPastYear = period.year < new Date().getFullYear() || !!options?.closedYear;
    const takesNow = new Set(isPastYear ? [] : classSubjectIds);
    return subjects.flatMap((sub) => {
        const assessments: AssessmentResult[] = sub.assessments
            .filter((a) => inTerm(a, period.term, period.year, calendar))
            .map((a) => {
                const g = a.grades[0];
                const { term, year } = assessmentTerm(a, calendar);
                return {
                    id: a.id,
                    title: a.title,
                    type: a.type,
                    date: a.date.toISOString(),
                    term,
                    year,
                    weight: a.weight,
                    totalMarks: a.totalMarks,
                    userScore: g ? g.score : null,
                    percentage: g ? toPercent(g.score, a.totalMarks) : null,
                    comments: g?.comments ?? null,
                };
            });

        const average = weightedAverage(assessments.map((a) => ({ percent: a.percentage, weight: a.weight })));

        // A subject from another class/year only shows when it has marks in this period.
        if (!takesNow.has(sub.id) && !assessments.some((a) => a.userScore != null)) return [];

        return [{
            id: sub.id,
            name: sub.name,
            code: sub.code,
            average: roundOrNull(average),
            assessments,
        }];
    });
}

/** Plain average across subjects that have a mark. */
export function overallAverage(subjects: { average: number | null }[]): number | null {
    const withMarks = subjects.filter((s) => s.average != null);
    if (withMarks.length === 0) return null;
    return Math.round(withMarks.reduce((sum, s) => sum + (s.average as number), 0) / withMarks.length);
}
