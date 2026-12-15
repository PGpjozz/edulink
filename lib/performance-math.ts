/** Pure maths behind the performance analytics, kept apart so it can be tested without a database. */
import { toPercent, weightedAverage } from './grading';

export const PASS_MARK = 50;
export const SUPPORT_MARK = 40;

export const round1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const diff = (a: number | null, b: number | null) => (a != null && b != null ? round1(a - b) : null);
export const levelOf = (p: number) => (p >= 80 ? 7 : p >= 70 ? 6 : p >= 60 ? 5 : p >= 50 ? 4 : p >= 40 ? 3 : p >= 30 ? 2 : 1);
export const gradeOrder = (g: string) => (g === 'R' ? 0 : Number(g) || 99);
export const passRate = (avgs: number[]) => (avgs.length ? round1((avgs.filter((a) => a >= PASS_MARK).length / avgs.length) * 100) : null);

export function summarise(avgs: number[]) {
    return {
        withMarks: avgs.length,
        average: round1(mean(avgs)),
        passRate: passRate(avgs),
        below40: avgs.filter((a) => a < SUPPORT_MARK).length,
    };
}

/** Weighted average per learner and subject, from assessments and their marks. */
export function learnerSubjectAverages(
    assessments: { subjectId: string; weight: number; totalMarks: number; grades: { learnerId: string; score: number }[] }[]
) {
    const parts = new Map<string, { percent: number | null; weight: number }[]>();
    for (const a of assessments) {
        for (const g of a.grades) {
            const k = `${g.learnerId}|${a.subjectId}`;
            const list = parts.get(k);
            const item = { percent: toPercent(g.score, a.totalMarks), weight: a.weight };
            if (list) list.push(item);
            else parts.set(k, [item]);
        }
    }
    const out: { learnerId: string; subjectId: string; avg: number }[] = [];
    for (const [k, items] of parts) {
        const avg = weightedAverage(items);
        if (avg == null) continue;
        const [learnerId, subjectId] = k.split('|');
        out.push({ learnerId, subjectId, avg });
    }
    return out;
}

