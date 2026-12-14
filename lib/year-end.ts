/**
 * Year-end rules shared by the year-end page and API (client-safe, no database).
 */

export const LEAVE = '__leave__';
/** No next-grade class exists yet: the principal must choose before running. */
export const CHOOSE = '';

export type YearEndClass = { id: string; name: string; grade: string };

/** Grade R = 0, "Grade 9" / "9" = 9. NaN when not a grade. */
export function gradeNum(g: string): number {
    if (/^\s*(grade\s*)?r\s*$/i.test(g)) return 0;
    const n = parseInt(g.replace(/\D/g, ''), 10);
    return Number.isFinite(n) ? n : NaN;
}

/** The part of a class name after the grade: "8A" -> "a", "Grade 8 Blue" -> "blue". */
export function classSuffix(name: string, grade: string): string {
    return name.replace(grade, '').replace(/^\s*grade\s*/i, '').trim().toLowerCase();
}

/** The school's last grade: its highest class grade. */
export function topGrade(classes: YearEndClass[]): number {
    const nums = classes.map((c) => gradeNum(c.grade)).filter((n) => Number.isFinite(n));
    return nums.length ? Math.max(...nums) : 12;
}

/**
 * Where a class goes next year: the next-grade class with the same letter
 * (8A -> 9A), else the first next-grade class. Learners in the school's last
 * grade leave. When another grade has no next-grade class, returns CHOOSE so
 * nobody is sent out of the school by accident.
 */
export function suggestTarget(k: YearEndClass, all: YearEndClass[]): string {
    const g = gradeNum(k.grade);
    const next = all.filter((c) => gradeNum(c.grade) === g + 1);
    if (next.length === 0) return g >= topGrade(all) ? LEAVE : CHOOSE;
    const same = next.find((c) => classSuffix(c.name, c.grade) === classSuffix(k.name, k.grade));
    return (same ?? next[0]).id;
}

/** Grades where learners normally finish at a school (end of primary, matric). */
export function isUsualLeavingGrade(grade: string): boolean {
    const n = gradeNum(grade);
    return n === 7 || n === 12;
}

export type SubjectMark = { name: string; mark: number | null };
export type YearRisk = {
    average: number | null;
    marked: number; // subjects with a year mark
    below40: SubjectMark[];
    below30: SubjectMark[];
    /** high: any subject under 30%, or four or more under 40%. check: any under 40%. */
    risk: 'high' | 'check' | 'ok' | 'no-marks';
};

/**
 * A guide for the principal, not the official CAPS promotion rules (those
 * differ by phase and by subject). It points out learners to look at first.
 */
export function yearRisk(marks: SubjectMark[]): YearRisk {
    const have = marks.filter((m): m is { name: string; mark: number } => m.mark != null);
    const below40 = have.filter((m) => m.mark < 40).sort((a, b) => a.mark - b.mark);
    const below30 = below40.filter((m) => m.mark < 30);
    const average = have.length ? Math.round(have.reduce((s, m) => s + m.mark, 0) / have.length) : null;
    const risk = have.length === 0 ? 'no-marks' : below30.length > 0 || below40.length >= 4 ? 'high' : below40.length > 0 ? 'check' : 'ok';
    return { average, marked: have.length, below40, below30, risk };
}

/** Split a list into chunks for sending in several requests. */
export function chunk<T>(items: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}
