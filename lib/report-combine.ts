/** Combines report periods (terms, full year) into one side-by-side report. No UI code, so it can be tested. */

/** One period of /api/learner/report: a term, or the full year. */
export type ReportPeriodData = {
    learner: { name: string; grade: string; className: string; schoolName: string; schoolLogoUrl: string | null };
    classTeacher: string | null;
    principal: string | null;
    generalComment: string | null;
    term: string;
    period: { term: number | null; year: number };
    years?: number[];
    subjects: {
        subjectId: string;
        subjectName: string;
        subjectCode: string;
        average: number | null;
        level: number | null;
        assessmentsCounted: number;
        comment: string | null;
        descriptor: string | null;
    }[];
    stats: {
        attendanceRate: number | null;
        overallAverage: number | null;
        daysMarked?: number;
        daysAbsent?: number;
        daysLate?: number;
    };
};

export type ReportColumn = { key: string; label: string; data: ReportPeriodData };

export const capsLevelFor = (pct: number | null) =>
    pct == null ? null : pct >= 80 ? 7 : pct >= 70 ? 6 : pct >= 60 ? 5 : pct >= 50 ? 4 : pct >= 40 ? 3 : pct >= 30 ? 2 : 1;

export const LEVEL_WORDS: Record<number, string> = {
    7: 'Outstanding',
    6: 'Meritorious',
    5: 'Substantial',
    4: 'Adequate',
    3: 'Moderate',
    2: 'Elementary',
    1: 'Not achieved',
};

export type ReportSubjectRow = {
    key: string;
    name: string;
    marks: (number | null)[];
    latest: number | null;
    level: number | null;
    change: number | null;
    comment: string | null;
};

/** Lines the chosen periods up subject by subject, so each term is a column. */
export function combineReport(columns: ReportColumn[]) {
    const order: string[] = [];
    const names = new Map<string, string>();
    for (const col of columns) {
        for (const s of col.data.subjects) {
            const key = s.subjectId || s.subjectName;
            if (!names.has(key)) {
                order.push(key);
                names.set(key, s.subjectName);
            }
        }
    }
    // Comments come from the latest term chosen (a full-year report carries the latest term's too).
    const commentSource = [...columns].reverse().find((c) => c.data.period.term != null) ?? columns[columns.length - 1];

    const rows: ReportSubjectRow[] = order.map((key) => {
        const marks = columns.map((c) => c.data.subjects.find((s) => (s.subjectId || s.subjectName) === key)?.average ?? null);
        const termMarks = columns.map((c, i) => (c.data.period.term != null ? marks[i] : null)).filter((m): m is number => m != null);
        const latest = [...marks].reverse().find((m) => m != null) ?? null;
        const src = commentSource?.data.subjects.find((s) => (s.subjectId || s.subjectName) === key);
        return {
            key,
            name: names.get(key)!,
            marks,
            latest,
            level: capsLevelFor(latest),
            change: termMarks.length >= 2 ? Math.round((termMarks[termMarks.length - 1] - termMarks[0]) * 10) / 10 : null,
            comment: src?.comment ?? null,
        };
    });

    const withMarks = rows.filter((r) => r.latest != null);
    const best = withMarks.length ? withMarks.reduce((a, b) => ((b.latest ?? 0) > (a.latest ?? 0) ? b : a)) : null;
    const last = columns[columns.length - 1];
    return {
        rows,
        best,
        below50: withMarks.filter((r) => (r.latest ?? 0) < 50),
        latestAverage: last?.data.stats.overallAverage ?? null,
        latestAttendance: last?.data.stats.attendanceRate ?? null,
        commentTerm: commentSource?.label ?? '',
        generalComment: commentSource?.data.generalComment ?? null,
        showChange: columns.filter((c) => c.data.period.term != null).length >= 2,
    };
}

