import type { BellPeriod, ClassGrid, Lesson, TimetableConfig } from './types';

export const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A typical South African school day: 8 periods with two breaks. */
export const DEFAULT_TIMETABLE_CONFIG: TimetableConfig = {
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    periods: [
        { label: 'Period 1', start: '07:45', end: '08:30', kind: 'LESSON' },
        { label: 'Period 2', start: '08:30', end: '09:15', kind: 'LESSON' },
        { label: 'Period 3', start: '09:15', end: '10:00', kind: 'LESSON' },
        { label: 'Break', start: '10:00', end: '10:20', kind: 'BREAK' },
        { label: 'Period 4', start: '10:20', end: '11:05', kind: 'LESSON' },
        { label: 'Period 5', start: '11:05', end: '11:50', kind: 'LESSON' },
        { label: 'Period 6', start: '11:50', end: '12:35', kind: 'LESSON' },
        { label: 'Lunch', start: '12:35', end: '13:05', kind: 'BREAK' },
        { label: 'Period 7', start: '13:05', end: '13:50', kind: 'LESSON' },
        { label: 'Period 8', start: '13:50', end: '14:35', kind: 'LESSON' },
    ],
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Check and tidy a bell schedule from the client. Returns an error message or the clean config. */
export function parseTimetableConfig(raw: unknown): { config?: TimetableConfig; error?: string } {
    if (!raw || typeof raw !== 'object') return { error: 'Missing bell schedule' };
    const r = raw as { days?: unknown; periods?: unknown };
    const days = Array.isArray(r.days) ? ALL_DAYS.filter((d) => (r.days as unknown[]).includes(d)) : [];
    if (days.length === 0) return { error: 'Choose at least one school day' };
    if (!Array.isArray(r.periods) || r.periods.length === 0) return { error: 'Add at least one period' };
    if (r.periods.length > 20) return { error: 'A day can have at most 20 periods' };

    const periods: BellPeriod[] = [];
    for (const [i, p] of (r.periods as Record<string, unknown>[]).entries()) {
        const kind = p?.kind === 'BREAK' ? 'BREAK' : 'LESSON';
        const start = String(p?.start ?? '');
        const end = String(p?.end ?? '');
        const label = String(p?.label ?? '').trim().slice(0, 40) || (kind === 'BREAK' ? 'Break' : `Period ${i + 1}`);
        if (!TIME.test(start) || !TIME.test(end)) return { error: `${label}: use times like 07:45` };
        if (start >= end) return { error: `${label}: the end time must be after the start time` };
        const prev = periods[periods.length - 1];
        if (prev && start < prev.end) return { error: `${label} starts before ${prev.label} ends` };
        periods.push({ label, start, end, kind });
    }
    if (!periods.some((p) => p.kind === 'LESSON')) return { error: 'Add at least one lesson period' };
    return { config: { days, periods } };
}

export function readTimetableConfig(stored: unknown): TimetableConfig {
    return parseTimetableConfig(stored).config ?? DEFAULT_TIMETABLE_CONFIG;
}

/**
 * Stored shape of Class.timetable. Day keys hold one entry per lesson so older readers
 * (which look for { period, subjectName, time }) keep working; `version` and `periods`
 * let the new views draw the school's own bell schedule.
 */
export type StoredSlot = Lesson & { period: number; time: string };
export type StoredTimetable = {
    version: 2;
    days: string[];
    periods: BellPeriod[];
} & Record<string, unknown>;

export function toStored(config: TimetableConfig, grid: ClassGrid): StoredTimetable {
    const lessonPeriods = config.periods.filter((p) => p.kind === 'LESSON');
    const stored: StoredTimetable = { version: 2, days: config.days, periods: config.periods };
    for (const day of config.days) {
        stored[day] = (grid[day] ?? [])
            .map((lesson, i) =>
                lesson
                    ? ({
                          ...lesson,
                          period: i + 1,
                          time: `${lessonPeriods[i]?.start ?? ''} - ${lessonPeriods[i]?.end ?? ''}`,
                      } satisfies StoredSlot)
                    : null,
            )
            .filter(Boolean);
    }
    return stored;
}

export function fromStored(config: TimetableConfig, stored: unknown): ClassGrid {
    const slots = config.periods.filter((p) => p.kind === 'LESSON').length;
    const grid: ClassGrid = Object.fromEntries(config.days.map((d) => [d, Array.from({ length: slots }, () => null)]));
    if (!stored || typeof stored !== 'object' || (stored as { version?: number }).version !== 2) return grid;
    for (const day of config.days) {
        const row = (stored as Record<string, unknown>)[day];
        if (!Array.isArray(row)) continue;
        for (const raw of row as Partial<StoredSlot>[]) {
            const i = Number(raw?.period) - 1;
            if (!raw?.subjectId || !(i >= 0 && i < slots)) continue;
            grid[day][i] = {
                subjectId: raw.subjectId,
                subjectName: String(raw.subjectName ?? ''),
                teacherProfileId: raw.teacherProfileId ?? null,
                teacherName: raw.teacherName ?? null,
                locked: Boolean(raw.locked),
            };
        }
    }
    return grid;
}
