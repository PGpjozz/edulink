/**
 * Display formats for South African users: 15 Dec 2026, 14:30, R 1 250,00.
 * Times are shown in South African time whatever the device's time zone.
 */

const TZ = 'Africa/Johannesburg';

type DateInput = Date | string | number | null | undefined;

function toDate(d: DateInput): Date | null {
    if (d == null || d === '') return null;
    const date = d instanceof Date ? d : new Date(d);
    return Number.isNaN(date.getTime()) ? null : date;
}

const dateFmt = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
const dateTimeFmt = new Intl.DateTimeFormat('en-ZA', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ,
});
const timeFmt = new Intl.DateTimeFormat('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });
const longDayFmt = new Intl.DateTimeFormat('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });
const moneyFmt = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });
const wholeMoneyFmt = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 });
const numberFmt = new Intl.NumberFormat('en-ZA');
const isoDayFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TZ });

/** 15 Dec 2026 */
export function formatDate(d: DateInput, fallback = '—'): string {
    const date = toDate(d);
    return date ? dateFmt.format(date) : fallback;
}

/** 15 Dec 2026, 14:30 */
export function formatDateTime(d: DateInput, fallback = '—'): string {
    const date = toDate(d);
    return date ? dateTimeFmt.format(date) : fallback;
}

/** 14:30 */
export function formatTime(d: DateInput, fallback = '—'): string {
    const date = toDate(d);
    return date ? timeFmt.format(date) : fallback;
}

/** Tuesday, 15 December */
export function formatLongDay(d: DateInput, fallback = '—'): string {
    const date = toDate(d);
    return date ? longDayFmt.format(date) : fallback;
}

/** R 1 250,00 (or R 1 250 with whole: true). */
export function formatMoney(n: number | string | null | undefined, opts: { whole?: boolean } = {}): string {
    const v = Number(n ?? 0);
    if (!Number.isFinite(v)) return '—';
    return (opts.whole ? wholeMoneyFmt : moneyFmt).format(v);
}

/** 1 250 */
export function formatNumber(n: number | null | undefined): string {
    return n == null || !Number.isFinite(n) ? '—' : numberFmt.format(n);
}

/** "today", "yesterday", "3 days ago", else the date. */
export function formatRelativeDay(d: DateInput, now: Date = new Date()): string {
    const date = toDate(d);
    if (!date) return '—';
    // Calendar days in South African time, compared as yyyy-mm-dd.
    const day = (x: Date) => Date.parse(`${isoDayFmt.format(x)}T00:00:00Z`);
    const diff = Math.round((day(now) - day(date)) / 86400000);
    if (Number.isNaN(diff)) return formatDate(date);
    if (diff === 0) return 'today';
    if (diff === 1) return 'yesterday';
    if (diff === -1) return 'tomorrow';
    if (diff > 1 && diff < 7) return `${diff} days ago`;
    if (diff < -1 && diff > -7) return `in ${-diff} days`;
    return formatDate(date);
}
