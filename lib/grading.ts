/**
 * Shared marks maths, so every screen (report card, dashboards, analytics)
 * calculates averages the same way.
 */

import { termForDate, termRange, type TermCalendar } from './terms';

export const ASSESSMENT_TYPES = ['TEST', 'EXAM', 'ASSIGNMENT', 'PRACTICAL', 'PROJECT', 'ORAL'] as const;
export type AssessmentType = (typeof ASSESSMENT_TYPES)[number];

/** Score as a percentage of total marks; null when it can't be worked out. */
export function toPercent(score: number | null | undefined, totalMarks: number | null | undefined): number | null {
    if (score == null || totalMarks == null) return null;
    if (!Number.isFinite(score) || !Number.isFinite(totalMarks) || totalMarks <= 0) return null;
    return (score / totalMarks) * 100;
}

/**
 * Weighted average of percentages. Weights are relative (they don't have to add
 * up to 100): an exam weighted 25 counts 2.5 times as much as a quiz weighted 10.
 * When every weight is 0, it falls back to a plain average.
 */
export function weightedAverage(items: { percent: number | null; weight: number | null | undefined }[]): number | null {
    const valid = items.filter((i): i is { percent: number; weight: number | null | undefined } =>
        i.percent != null && Number.isFinite(i.percent)
    );
    if (valid.length === 0) return null;
    const totalWeight = valid.reduce((sum, i) => sum + Math.max(0, Number(i.weight) || 0), 0);
    if (totalWeight <= 0) {
        return valid.reduce((sum, i) => sum + i.percent, 0) / valid.length;
    }
    return valid.reduce((sum, i) => sum + i.percent * Math.max(0, Number(i.weight) || 0), 0) / totalWeight;
}

/** Round to whole number, keeping null (and keeping 0 as 0). */
export function roundOrNull(value: number | null): number | null {
    return value == null ? null : Math.round(value);
}

/** Term and year of an assessment: the stored values, or worked out from its date. */
export function assessmentTerm(
    a: { term?: number | null; year?: number | null; date: Date | string },
    calendar?: TermCalendar | null
): {
    term: number;
    year: number;
} {
    const d = new Date(a.date);
    const fromDate = termForDate(Number.isNaN(d.getTime()) ? new Date() : d, calendar);
    return {
        term: a.term && a.term >= 1 && a.term <= 4 ? a.term : fromDate.term,
        year: a.year && a.year > 2000 ? a.year : fromDate.year,
    };
}

export function inTerm(
    a: { term?: number | null; year?: number | null; date: Date | string },
    term: number | null,
    year: number,
    calendar?: TermCalendar | null
): boolean {
    const t = assessmentTerm(a, calendar);
    if (t.year !== year) return false;
    return term == null || t.term === term;
}

/** Reads ?term=1..4|year&year=2026 from a URL. Default: current term. */
export function parseTermQuery(
    searchParams: URLSearchParams,
    now = new Date(),
    calendar?: TermCalendar | null
): {
    term: number | null;
    year: number;
    label: string;
} {
    const current = termForDate(now, calendar);
    const rawYear = Number(searchParams.get('year'));
    const year = Number.isInteger(rawYear) && rawYear > 2000 && rawYear < 2200 ? rawYear : current.year;
    const rawTerm = searchParams.get('term');
    if (rawTerm === 'year' || rawTerm === 'all') {
        return { term: null, year, label: `Full year ${year}` };
    }
    const n = Number(rawTerm);
    const term = Number.isInteger(n) && n >= 1 && n <= 4 ? n : year === current.year ? current.term : 4;
    return { term, year, label: `Term ${term}, ${year}` };
}

export type ScoreCheck = { ok: true; score: number } | { ok: false; error: string };

/** A mark must be a number from 0 up to the assessment's total. */
export function checkScore(raw: unknown, totalMarks: number): ScoreCheck {
    if (raw === null || raw === undefined || raw === '') return { ok: false, error: 'Mark is empty' };
    const score = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(score)) return { ok: false, error: 'Mark is not a number' };
    if (score < 0) return { ok: false, error: 'Mark cannot be negative' };
    if (score > totalMarks) return { ok: false, error: `Mark cannot be more than ${totalMarks}` };
    return { ok: true, score: Math.round(score * 100) / 100 };
}

export type AssessmentInput = {
    title: string;
    type: string;
    totalMarks: number;
    weight: number;
    date: Date;
    term: number;
    year: number;
    released: boolean;
};

/**
 * Checks assessment fields. With `partial`, only fields that are present are
 * checked and returned (for editing).
 */
export function checkAssessmentInput(
    body: Record<string, unknown>,
    partial = false,
    calendar?: TermCalendar | null
): { ok: true; data: Partial<AssessmentInput> } | { ok: false; error: string } {
    const data: Partial<AssessmentInput> = {};
    const has = (k: string) => body[k] !== undefined && body[k] !== null && body[k] !== '';

    if (has('title')) {
        const title = String(body.title).trim();
        if (!title) return { ok: false, error: 'Title is required' };
        if (title.length > 120) return { ok: false, error: 'Title is too long' };
        data.title = title;
    } else if (!partial) return { ok: false, error: 'Title is required' };

    if (has('type')) {
        const type = String(body.type).toUpperCase();
        if (!(ASSESSMENT_TYPES as readonly string[]).includes(type)) return { ok: false, error: 'Unknown assessment type' };
        data.type = type;
    } else if (!partial) return { ok: false, error: 'Type is required' };

    if (has('totalMarks')) {
        const n = Number(body.totalMarks);
        if (!Number.isInteger(n) || n < 1 || n > 1000) {
            return { ok: false, error: 'Total marks must be a whole number from 1 to 1000' };
        }
        data.totalMarks = n;
    } else if (!partial) return { ok: false, error: 'Total marks is required' };

    if (has('weight')) {
        const n = Number(body.weight);
        if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, error: 'Weight must be from 0 to 100' };
        data.weight = Math.round(n);
    } else if (!partial) return { ok: false, error: 'Weight is required' };

    if (has('date')) {
        const d = new Date(String(body.date));
        if (Number.isNaN(d.getTime())) return { ok: false, error: 'Invalid date' };
        data.date = d;
    } else if (!partial) return { ok: false, error: 'Date is required' };

    if (has('term')) {
        const n = Number(body.term);
        if (!Number.isInteger(n) || n < 1 || n > 4) return { ok: false, error: 'Term must be 1, 2, 3 or 4' };
        data.term = n;
    } else if (!partial && data.date) {
        data.term = termForDate(data.date, calendar).term;
    }

    if (has('year')) {
        const n = Number(body.year);
        if (!Number.isInteger(n) || n < 2000 || n > 2200) return { ok: false, error: 'Invalid year' };
        data.year = n;
    } else if (!partial && data.date) {
        data.year = data.date.getFullYear();
    }

    if (body.released !== undefined) data.released = Boolean(body.released);
    else if (!partial) data.released = true;

    return { ok: true, data };
}

/** Date range of a term: the school's term dates, or calendar quarters. */
export function termDateRange(term: number | null, year: number, calendar?: TermCalendar | null): { from: Date; to: Date } {
    return termRange(term, year, calendar);
}
