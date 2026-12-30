/**
 * School finances maths, with no database: shared by the server, the finance
 * screens and tests. Every amount here is a whole number of cents, so totals
 * always add up exactly. Income and spending count on the day the money moved.
 */

export type FinanceKind = 'INCOME' | 'EXPENSE';

/** The report line for school fees. It has no category: it comes from the payments on School fees. */
export const FEES_LINE = 'FEES';
export const FEES_NAME = 'School fees received';

export const DEFAULT_CATEGORIES: Record<FinanceKind, string[]> = {
    EXPENSE: [
        'Salaries and wages', 'Textbooks and learning materials', 'Stationery and printing', 'Water and electricity', 'Rent',
        'Repairs and maintenance', 'Cleaning', 'Security', 'Telephone and internet', 'Computers and equipment', 'Transport',
        'Sport and culture', 'Food and catering', 'Insurance', 'Bank charges', 'Accounting and legal fees', 'Other expenses',
    ],
    INCOME: ['Government allocation', 'Donations', 'Fundraising', 'Uniform sales', 'Tuck shop', 'Hall and facility hire', 'Interest received', 'Other income'],
};

/** The most one entry or budget line can be: R100 000 000. */
export const MAX_CENTS = 10_000_000_000;

const grouped = (s: string, sep: string) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s);

/**
 * Reads a typed rand amount into cents: 1250, 1250.5, 1 250,50, R1,250.50.
 * Refuses anything it would have to guess at, such as 1,250 (R1 250 or R1,25?) or three decimals.
 */
export function parseRand(v: unknown): { ok: true; cents: number } | { ok: false; error: string } {
    const s = String(v ?? '').replace(/[\u00a0\u202f\u2009]/g, ' ').trim().replace(/^R\s*/i, '');
    if (!s) return { ok: false, error: 'Enter the amount' };
    const unclear = { ok: false as const, error: 'Write the amount like 1250 or 1250.50' };
    const m = /^([\d., ]*?\d)(?:([.,])(\d{1,2}))?$/.exec(s);
    if (!m) return unclear;
    const [, whole, decimalSep, decimals = ''] = m;
    if (!/^\d+$/.test(whole)) {
        const sep = [' ', ',', '.'].find((x) => grouped(whole, x));
        if (!sep || sep === decimalSep) return unclear;
        // One comma or point and three digits: thousands or decimals? Only clear when real decimals follow, or there are more groups.
        if (sep !== ' ' && !decimalSep && whole.split(sep).length === 2) return unclear;
    }
    const cents = Number(whole.replace(/\D/g, '')) * 100 + Number(decimals.padEnd(2, '0') || 0);
    if (cents > MAX_CENTS) return { ok: false, error: 'That amount is too big' };
    return { ok: true, cents };
}

/** Rand (a number, a decimal string or a database decimal) to whole cents. */
export const toCents = (rand: number | string | { toString(): string }) => Math.round(Number(rand.toString()) * 100);

/** Cents to the exact decimal text the database stores, e.g. 125050 to "1250.50". */
export function centsToDecimal(cents: number): string {
    const a = Math.abs(cents);
    return `${cents < 0 ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

/** A real calendar day written YYYY-MM-DD (30 February is not one). */
export function isDay(v: unknown): v is string {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** The calendar day in South Africa (UTC+2 all year) at a moment. */
export const saDay = (at: Date) => new Date(at.getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const entryNo = (kind: FinanceKind, n: number) => `${kind === 'EXPENSE' ? 'E' : 'I'}${String(n).padStart(5, '0')}`;

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Fee payments per month of a year, in cents. Only completed payments count, on the day paid in South African time. */
export function feesByMonth(payments: { amount: number; status: string; paidAt: Date | null; createdAt: Date }[], year: number): number[] {
    const months = Array<number>(12).fill(0);
    for (const p of payments) {
        if (p.status !== 'COMPLETED') continue;
        const day = saDay(p.paidAt ?? p.createdAt);
        if (Number(day.slice(0, 4)) === year) months[Number(day.slice(5, 7)) - 1] += toCents(p.amount);
    }
    return months;
}

export type ReportLine = {
    /** Category id, or FEES. */
    key: string;
    kind: FinanceKind;
    name: string;
    active: boolean;
    /** Cents for January to December. */
    months: number[];
    /** Yearly budget in cents; null: none set. */
    budget: number | null;
};

/** One line per category, plus school fees, for a year. Cancelled entries never count. */
export function reportLines(input: {
    year: number;
    categories: { id: string; kind: FinanceKind; name: string; active: boolean }[];
    entries: { categoryId: string; date: string; cents: number; cancelled: boolean }[];
    fees: number[];
    budgets: Record<string, number>;
}): ReportLine[] {
    const budget = (key: string) => input.budgets[key] ?? null;
    const byCategory = new Map(input.categories.map((c) => [c.id, Array<number>(12).fill(0)]));
    for (const e of input.entries) {
        if (e.cancelled || Number(e.date.slice(0, 4)) !== input.year) continue;
        const months = byCategory.get(e.categoryId);
        if (!months) throw new Error(`Entry in an unknown category: ${e.categoryId}`);
        months[Number(e.date.slice(5, 7)) - 1] += e.cents;
    }
    return [
        { key: FEES_LINE, kind: 'INCOME', name: FEES_NAME, active: true, months: [...input.fees], budget: budget(FEES_LINE) },
        ...input.categories.map((c) => ({ key: c.id, kind: c.kind, name: c.name, active: c.active, months: byCategory.get(c.id)!, budget: budget(c.id) })),
    ];
}

export type ReportRow = {
    key: string;
    name: string;
    /** The chosen month; null for a whole-year report. */
    month: number | null;
    /** January up to the end of the chosen month, or the whole year. */
    toDate: number;
    budget: number | null;
    /** Budget less toDate: below 0 is over budget. */
    left: number | null;
    /** Share of the budget used, one decimal. */
    percent: number | null;
};
export type ReportSection = { rows: ReportRow[]; total: ReportRow };
export type FinanceReport = { income: ReportSection; expense: ReportSection; net: { month: number | null; toDate: number; budget: number | null } };

const percentOf = (part: number, whole: number | null) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

/** The report for a whole year (month null) or up to a month (1-12). */
export function buildReport(lines: ReportLine[], month: number | null): FinanceReport {
    const upTo = month ?? 12;
    const section = (kind: FinanceKind): ReportSection => {
        const rows = lines
            .filter((l) => l.kind === kind)
            .map((l): ReportRow => {
                const toDate = sum(l.months.slice(0, upTo));
                return {
                    key: l.key, name: l.name, month: month ? l.months[month - 1] : null, toDate,
                    budget: l.budget, left: l.budget == null ? null : l.budget - toDate, percent: percentOf(toDate, l.budget),
                };
            })
            .filter((r) => r.toDate !== 0 || r.budget != null || r.key === FEES_LINE);
        const toDate = sum(rows.map((r) => r.toDate));
        const budgeted = rows.filter((r) => r.budget != null);
        const budget = budgeted.length ? sum(budgeted.map((r) => r.budget!)) : null;
        return {
            rows,
            total: {
                key: 'TOTAL', name: kind === 'INCOME' ? 'Total money in' : 'Total money out',
                month: month ? sum(rows.map((r) => r.month!)) : null, toDate, budget,
                left: budget == null ? null : budget - toDate, percent: percentOf(toDate, budget),
            },
        };
    };
    const income = section('INCOME'), expense = section('EXPENSE');
    return {
        income, expense,
        net: {
            month: month ? income.total.month! - expense.total.month! : null,
            toDate: income.total.toDate - expense.total.toDate,
            budget: income.total.budget == null || expense.total.budget == null ? null : income.total.budget - expense.total.budget,
        },
    };
}

/** Money in, out and the difference for each month. */
export function monthTotals(lines: ReportLine[]) {
    return Array.from({ length: 12 }, (_, m) => {
        const inn = sum(lines.filter((l) => l.kind === 'INCOME').map((l) => l.months[m]));
        const out = sum(lines.filter((l) => l.kind === 'EXPENSE').map((l) => l.months[m]));
        return { month: m + 1, in: inn, out, net: inn - out };
    });
}
