import { prisma } from './prisma';
import { assessmentTerm, toPercent, weightedAverage } from './grading';
import { termRange, type TermCalendar } from './terms';

/**
 * marks.get(learnerId)?.get(subjectId)?.get(term) = weighted % (whole number).
 * Term 0 holds the year mark: every assessment of the year, weighted together.
 */
export type TermMarks = Map<string, Map<string, Map<number, number>>>;

/**
 * Weighted term marks for many learners and subjects in one go (two queries),
 * for every term of the given year.
 */
export async function loadTermMarks(opts: {
    schoolId: string;
    learnerIds: string[];
    subjectIds: string[];
    year: number;
    calendar?: TermCalendar | null;
    releasedOnly?: boolean;
}): Promise<TermMarks> {
    const out: TermMarks = new Map();
    if (opts.learnerIds.length === 0 || opts.subjectIds.length === 0) return out;

    const assessments = await prisma.assessment.findMany({
        where: {
            subjectId: { in: opts.subjectIds },
            subject: { schoolId: opts.schoolId },
            ...(opts.releasedOnly ? { released: true } : {}),
        },
        select: {
            id: true,
            subjectId: true,
            date: true,
            term: true,
            year: true,
            weight: true,
            totalMarks: true,
            grades: { where: { learnerId: { in: opts.learnerIds } }, select: { learnerId: true, score: true } },
        },
    });

    // learner -> subject -> term -> items
    const items = new Map<string, Map<string, Map<number, { percent: number | null; weight: number }[]>>>();
    for (const a of assessments) {
        const t = assessmentTerm(a, opts.calendar);
        if (t.year !== opts.year) continue;
        for (const g of a.grades) {
            const bySubject = items.get(g.learnerId) ?? new Map();
            items.set(g.learnerId, bySubject);
            const byTerm = bySubject.get(a.subjectId) ?? new Map();
            bySubject.set(a.subjectId, byTerm);
            const item = { percent: toPercent(g.score, a.totalMarks), weight: a.weight };
            for (const key of [t.term, 0]) {
                const list = byTerm.get(key) ?? [];
                byTerm.set(key, list);
                list.push(item);
            }
        }
    }

    for (const [learnerId, bySubject] of items) {
        const subjOut = new Map<string, Map<number, number>>();
        for (const [subjectId, byTerm] of bySubject) {
            const termOut = new Map<number, number>();
            for (const [term, list] of byTerm) {
                const avg = weightedAverage(list);
                if (avg != null) termOut.set(term, Math.round(avg));
            }
            subjOut.set(subjectId, termOut);
        }
        out.set(learnerId, subjOut);
    }
    return out;
}

/** Plain average of a learner's subject marks for one term. */
export function overallForTerm(marks: TermMarks, learnerId: string, term: number, subjectIds?: string[]): number | null {
    const bySubject = marks.get(learnerId);
    if (!bySubject) return null;
    const values: number[] = [];
    for (const [subjectId, byTerm] of bySubject) {
        if (subjectIds && !subjectIds.includes(subjectId)) continue;
        const v = byTerm.get(term);
        if (v != null) values.push(v);
    }
    return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

/** Attendance % per learner for a term (present or late counts as attended). */
export async function loadAttendanceRates(
    learnerIds: string[],
    term: number,
    year: number,
    calendar?: TermCalendar | null
): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (learnerIds.length === 0) return out;
    const range = termRange(term, year, calendar);
    const rows = await prisma.attendance.findMany({
        where: { learnerId: { in: learnerIds }, date: { gte: range.from, lt: range.to } },
        select: { learnerId: true, status: true },
    });
    const tally = new Map<string, { total: number; present: number }>();
    for (const r of rows) {
        const t = tally.get(r.learnerId) ?? { total: 0, present: 0 };
        t.total++;
        if (r.status === 'PRESENT' || r.status === 'LATE') t.present++;
        tally.set(r.learnerId, t);
    }
    for (const [id, t] of tally) out.set(id, Math.round((t.present / t.total) * 100));
    return out;
}
