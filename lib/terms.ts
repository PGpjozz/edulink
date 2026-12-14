/**
 * School terms. A school can enter its real term dates per year; without them
 * the terms fall back to calendar quarters (Jan-Mar, Apr-Jun, Jul-Sep, Oct-Dec).
 * Safe to use in the browser (no database access here).
 */

export type TermDates = { term: number; start: string; end: string }; // dates as YYYY-MM-DD, end inclusive
export type TermCalendar = Record<string, TermDates[]>; // keyed by year, e.g. "2026"

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ymd(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function parseYmd(s: string): Date {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
}

/** Checks and cleans a stored or submitted calendar. Bad years are dropped. */
export function parseTermCalendar(raw: unknown): TermCalendar {
    const out: TermCalendar = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [year, terms] of Object.entries(raw as Record<string, unknown>)) {
        if (!/^\d{4}$/.test(year) || !Array.isArray(terms)) continue;
        const check = checkYearTerms(Number(year), terms);
        if (check.ok) out[year] = check.terms;
    }
    return out;
}

/** Validates one year's terms: 1 to 4 terms, in order, inside the year, not overlapping. */
export function checkYearTerms(
    year: number,
    raw: unknown[]
): { ok: true; terms: TermDates[] } | { ok: false; error: string } {
    const terms: TermDates[] = [];
    for (const t of raw) {
        if (!t || typeof t !== 'object') return { ok: false, error: 'Invalid term' };
        const { term, start, end } = t as Record<string, unknown>;
        const n = Number(term);
        if (!Number.isInteger(n) || n < 1 || n > 4) return { ok: false, error: 'Terms are numbered 1 to 4' };
        if (typeof start !== 'string' || typeof end !== 'string' || !DATE_RE.test(start) || !DATE_RE.test(end)) {
            return { ok: false, error: `Term ${n} needs a start and end date` };
        }
        if (!start.startsWith(`${year}-`) || !end.startsWith(`${year}-`)) {
            return { ok: false, error: `Term ${n} dates must be in ${year}` };
        }
        if (end < start) return { ok: false, error: `Term ${n} ends before it starts` };
        terms.push({ term: n, start, end });
    }
    terms.sort((a, b) => a.term - b.term);
    for (let i = 0; i < terms.length; i++) {
        if (i > 0 && terms[i].term === terms[i - 1].term) return { ok: false, error: `Term ${terms[i].term} is listed twice` };
        if (i > 0 && terms[i].start <= terms[i - 1].end) {
            return { ok: false, error: `Term ${terms[i].term} starts before term ${terms[i - 1].term} ends` };
        }
    }
    return { ok: true, terms };
}

/** Term and year a date falls in. Holidays count toward the term just finished. */
export function termForDate(date: Date, calendar?: TermCalendar | null): { term: number; year: number } {
    const year = date.getFullYear();
    const terms = calendar?.[String(year)];
    if (terms && terms.length > 0) {
        const day = ymd(date);
        let found = terms[0].term; // before the first term starts: count as the first term
        for (const t of terms) {
            if (day >= t.start) found = t.term;
        }
        return { term: found, year };
    }
    const month = date.getMonth() + 1;
    return { term: month <= 3 ? 1 : month <= 6 ? 2 : month <= 9 ? 3 : 4, year };
}

/**
 * Date range of a term, from its start to the day before the next term starts
 * (so holiday days belong to the term just finished). term null = whole year.
 */
export function termRange(term: number | null, year: number, calendar?: TermCalendar | null): { from: Date; to: Date } {
    if (term == null) return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1) };
    const terms = calendar?.[String(year)];
    const idx = terms ? terms.findIndex((t) => t.term === term) : -1;
    if (terms && idx >= 0) {
        const from = idx === 0 ? new Date(year, 0, 1) : parseYmd(terms[idx].start);
        const to = idx < terms.length - 1 ? parseYmd(terms[idx + 1].start) : new Date(year + 1, 0, 1);
        return { from, to };
    }
    const startMonth = (term - 1) * 3;
    return { from: new Date(year, startMonth, 1), to: new Date(year, startMonth + 3, 1) };
}

/** Human label for a term's dates, e.g. "14 Jan – 27 Mar". */
export function termDatesLabel(term: number, year: number, calendar?: TermCalendar | null): string | null {
    const t = calendar?.[String(year)]?.find((x) => x.term === term);
    if (!t) return null;
    const fmt = (s: string) => parseYmd(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
    return `${fmt(t.start)} – ${fmt(t.end)}`;
}
