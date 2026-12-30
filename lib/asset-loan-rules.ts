/** Rules for books and devices on loan. No database access, so pages can use them too. */

const DAY_MS = 86_400_000;
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Days since 1970 on the South African calendar. */
const dayNumber = (d: Date) => Math.round(Date.parse(`${isoDay.format(d)}T00:00:00Z`) / DAY_MS);

/** Whole days past the return date. 0 on the day itself, and when there is no date. */
export function daysLate(dueAt: Date | string | null | undefined, now = new Date()): number {
    if (!dueAt) return 0;
    const due = new Date(dueAt);
    if (Number.isNaN(due.getTime())) return 0;
    return Math.max(0, dayNumber(now) - dayNumber(due));
}

export function groupBy<T, K>(xs: T[], key: (x: T) => K): Map<K, T[]> {
    const out = new Map<K, T[]>();
    for (const x of xs) {
        const k = key(x);
        const group = out.get(k);
        if (group) group.push(x);
        else out.set(k, [x]);
    }
    return out;
}

export const REMIND_EVERY_DAYS = 7;
/** After this the school has to follow up itself, so a book nobody closed off does not nag for years. */
export const STOP_REMINDING_AFTER_DAYS = 60;

/** The day after the return date, then every week until it is back. */
export function reminderDue(loan: { dueAt: Date | null; remindedAt: Date | null }, now = new Date()): boolean {
    const late = daysLate(loan.dueAt, now);
    if (late < 1 || late > STOP_REMINDING_AFTER_DAYS) return false;
    return !loan.remindedAt || dayNumber(now) - dayNumber(loan.remindedAt) >= REMIND_EVERY_DAYS;
}

/** "Platinum Maths (copy 12), Atlas" */
export function listItems(items: { name: string; identifier: string | null }[]): string {
    return items.map((i) => (i.identifier ? `${i.name} (copy ${i.identifier})` : i.name)).join(', ');
}

export const MAX_COPY_LENGTH = 40;

/** The number as typed, without stray spaces. */
export const tidyCopy = (raw: unknown): string => (typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim().replace(/\s+/g, ' ') : '');

/** Numbers that only differ in capitals or spaces are the same copy. */
export const copyKey = (n: string): string => n.toLowerCase().replace(/\s+/g, '');

/** Ids whose number is also typed for someone else. */
export function repeatedCopies(typed: Map<string, string>): string[] {
    const count = new Map<string, number>();
    for (const n of typed.values()) count.set(copyKey(n), (count.get(copyKey(n)) ?? 0) + 1);
    return [...typed].filter(([, n]) => count.get(copyKey(n))! > 1).map(([id]) => id);
}

export const copyPrefix = (name: string): string => name.replace(/[^A-Za-z0-9]+/g, '').slice(0, 6).toUpperCase() || 'ITEM';

/** Made-up numbers for copies without one (PLATIN-031), skipping any already used. */
export function nextCopyNumbers(prefix: string, existing: number, count: number, taken: string[]): string[] {
    const used = new Set(taken.map(copyKey));
    const out: string[] = [];
    for (let n = existing + 1; out.length < count; n++) {
        const id = `${prefix}-${String(n).padStart(3, '0')}`;
        if (!used.has(copyKey(id))) out.push(id);
    }
    return out;
}
