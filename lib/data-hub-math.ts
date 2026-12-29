/** Pure rules behind the Data hub, kept apart so they can be tested without a database. */
import { SUPPORT_MARK, round1 } from './performance-math';

export const LOW_ATTENDANCE = 80;
/** Attendance is only judged once a learner has this many days marked. */
export const MIN_DAYS_MARKED = 5;
export const MARK_DROP = 10;
export const MANY_DEMERITS = 3;

/** One class, one day, one status, with how many learners had it. */
export type RegisterRow = { classId: string; day: string; status: string; count: number };
type Tally = { attended: number; absent: number; total: number };

const attended = (status: string) => status === 'PRESENT' || status === 'LATE';
const newTally = (): Tally => ({ attended: 0, absent: 0, total: 0 });
function add(t: Tally, r: { status: string; count: number }) {
    t.total += r.count;
    if (attended(r.status)) t.attended += r.count;
    if (r.status === 'ABSENT') t.absent += r.count;
}
const rate = (t: Tally | undefined) => (t?.total ? round1((t.attended / t.total) * 100) : null);
const tallyBy = (rows: RegisterRow[], key: (r: RegisterRow) => string) => {
    const out = new Map<string, Tally>();
    for (const r of rows) {
        const t = out.get(key(r)) ?? newTally();
        add(t, r);
        out.set(key(r), t);
    }
    return out;
};

/** Monday to Sunday as 1 to 7, for a YYYY-MM-DD day. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
export function mondayOf(day: string) {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (weekday(day) - 1));
    return d.toISOString().slice(0, 10);
}

export const attendanceRate = (rows: RegisterRow[]) => rate(tallyBy(rows, () => 'all').get('all'));

/** Attendance for each week that has a register. */
export const weeklyAttendance = (rows: RegisterRow[]) =>
    [...tallyBy(rows, (r) => mondayOf(r.day))].sort(([a], [b]) => a.localeCompare(b)).map(([week, t]) => ({ week, rate: rate(t) }));

/** Share of learners absent on each school day of the week. */
export function absenceByWeekday(rows: RegisterRow[]) {
    const byDay = tallyBy(rows, (r) => String(weekday(r.day)));
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((name, i) => {
        const t = byDay.get(String(i + 1));
        return { day: name, absent: t?.total ? round1((t.absent / t.total) * 100) : null };
    });
}

/**
 * Registers per class. A day counts as a school day when any class in the school took a register,
 * so weekends, holidays and closures are never reported as missing.
 */
export function registersByClass(classIds: string[], rows: RegisterRow[], schoolDays: Iterable<string>) {
    const expected = new Set([...schoolDays].filter((d) => weekday(d) <= 5));
    const days = new Map<string, Set<string>>();
    for (const r of rows) days.set(r.classId, (days.get(r.classId) ?? new Set()).add(r.day));
    const tallies = tallyBy(rows, (r) => r.classId);
    return new Map(
        classIds.map((id) => {
            const own = days.get(id) ?? new Set<string>();
            const taken = [...own].filter((d) => expected.has(d)).length;
            return [id, {
                expected: expected.size,
                taken,
                missing: expected.size - taken,
                last: [...own].sort().at(-1) ?? null,
                attendance: rate(tallies.get(id)),
                daysAbsent: tallies.get(id)?.absent ?? 0,
            }];
        })
    );
}

export type Sign = 'attendance' | 'marks' | 'drop' | 'behaviour';
export type LearnerFacts = {
    attendance: { attended: number; absent: number; total: number } | null;
    subjectsBelow40: number;
    average: number | null;
    change: number | null;
    demerits: number;
};

/** Which warning signs a learner shows. Each kind counts once. */
export function warningSigns(f: LearnerFacts): { sign: Sign; text: string }[] {
    const signs: { sign: Sign; text: string }[] = [];
    const a = f.attendance;
    if (a && a.total >= MIN_DAYS_MARKED && (a.attended / a.total) * 100 < LOW_ATTENDANCE) {
        signs.push({ sign: 'attendance', text: `Attendance ${Math.floor((a.attended / a.total) * 100)}%` });
    }
    if (f.subjectsBelow40 > 0) {
        signs.push({ sign: 'marks', text: `${f.subjectsBelow40} subject${f.subjectsBelow40 === 1 ? '' : 's'} below ${SUPPORT_MARK}%` });
    }
    if (f.change != null && f.change <= -MARK_DROP) signs.push({ sign: 'drop', text: `Average down ${Math.abs(f.change)}` });
    if (f.demerits >= MANY_DEMERITS) signs.push({ sign: 'behaviour', text: `${f.demerits} demerits` });
    return signs;
}

/** The weekday that stands out for absence, when it is clearly worse than the rest. */
export function worstWeekday(days: { day: string; absent: number | null }[]) {
    const known = days.filter((d): d is { day: string; absent: number } => d.absent != null);
    if (known.length < 3) return null;
    const worst = known.reduce((m, d) => (d.absent > m.absent ? d : m));
    const others = known.filter((d) => d !== worst);
    const usual = round1(others.reduce((n, d) => n + d.absent, 0) / others.length)!;
    return worst.absent - usual >= 2 && worst.absent >= usual * 1.25 ? { ...worst, usual } : null;
}

