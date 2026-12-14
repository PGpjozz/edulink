import type {
    ClassGrid,
    GenerateInput,
    GenerateResult,
    Lesson,
    Requirement,
    TimetableConfig,
    Unplaced,
} from './types';

export function lessonSlotCount(config: TimetableConfig): number {
    return config.periods.filter((p) => p.kind === 'LESSON').length;
}

export function emptyGrid(config: TimetableConfig): ClassGrid {
    const slots = lessonSlotCount(config);
    return Object.fromEntries(config.days.map((d) => [d, Array.from({ length: slots }, () => null)]));
}

/** Small seeded random generator (mulberry32), so a seed always gives the same timetable. */
function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffle<T>(items: T[], random: () => number): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

type Unit = { req: Requirement };

class Board {
    grids: Record<string, ClassGrid>;
    /** teacherId -> "day|slot" -> classId */
    teacherAt = new Map<string, Map<string, string>>();

    constructor(
        readonly config: TimetableConfig,
        grids: Record<string, ClassGrid>,
    ) {
        this.grids = grids;
        for (const [classId, grid] of Object.entries(grids)) {
            for (const day of config.days) {
                (grid[day] ?? []).forEach((lesson, slot) => {
                    if (lesson?.teacherProfileId) this.markTeacher(lesson.teacherProfileId, day, slot, classId);
                });
            }
        }
    }

    private markTeacher(teacherId: string, day: string, slot: number, classId: string) {
        let m = this.teacherAt.get(teacherId);
        if (!m) this.teacherAt.set(teacherId, (m = new Map()));
        m.set(`${day}|${slot}`, classId);
    }

    teacherBusy(teacherId: string | null, day: string, slot: number): string | undefined {
        if (!teacherId) return undefined;
        return this.teacherAt.get(teacherId)?.get(`${day}|${slot}`);
    }

    teacherLoadOnDay(teacherId: string | null, day: string): number {
        if (!teacherId) return 0;
        let n = 0;
        for (const key of this.teacherAt.get(teacherId)?.keys() ?? []) if (key.startsWith(`${day}|`)) n++;
        return n;
    }

    place(classId: string, day: string, slot: number, lesson: Lesson) {
        this.grids[classId][day][slot] = lesson;
        if (lesson.teacherProfileId) this.markTeacher(lesson.teacherProfileId, day, slot, classId);
    }

    remove(classId: string, day: string, slot: number): Lesson | null {
        const lesson = this.grids[classId][day][slot];
        this.grids[classId][day][slot] = null;
        if (lesson?.teacherProfileId) this.teacherAt.get(lesson.teacherProfileId)?.delete(`${day}|${slot}`);
        return lesson;
    }

    subjectCountOnDay(classId: string, day: string, subjectId: string): number {
        return this.grids[classId][day].filter((l) => l?.subjectId === subjectId).length;
    }
}

function lessonFor(req: Requirement): Lesson {
    return {
        subjectId: req.subjectId,
        subjectName: req.subjectName,
        teacherProfileId: req.teacherProfileId,
        teacherName: req.teacherName,
    };
}

/** Cost of putting this lesson here. Infinity means not allowed. */
function slotCost(board: Board, req: Requirement, day: string, slot: number, random: () => number): number {
    const grid = board.grids[req.classId];
    if (grid[day][slot]) return Infinity;
    if (board.teacherBusy(req.teacherProfileId, day, slot)) return Infinity;

    const days = board.config.days.length;
    const sameDay = board.subjectCountOnDay(req.classId, day, req.subjectId);
    // More lessons than days: two on one day is expected, best as a double period.
    const needsDoubles = req.perWeek > days;
    const adjacent =
        grid[day][slot - 1]?.subjectId === req.subjectId || grid[day][slot + 1]?.subjectId === req.subjectId;

    let cost = 0;
    if (sameDay >= 2) cost += 60;
    else if (sameDay === 1) cost += needsDoubles ? (adjacent ? 2 : 8) : adjacent ? 14 : 20;
    // Spread a teacher's lessons over the week.
    cost += board.teacherLoadOnDay(req.teacherProfileId, day) * 1.5;
    return cost + random() * 0.9;
}

/** Try to free a slot for `req` by moving one other (unlocked) lesson somewhere else. */
function repair(board: Board, req: Requirement): boolean {
    const { days } = board.config;
    const slots = board.grids[req.classId][days[0]].length;

    for (const day of days) {
        for (let slot = 0; slot < slots; slot++) {
            const own = board.grids[req.classId][day][slot];
            const clashClass = board.teacherBusy(req.teacherProfileId, day, slot);

            // Case 1: the class is free here but the teacher is in another class. Move that lesson.
            if (!own && clashClass && clashClass !== req.classId) {
                const other = board.grids[clashClass][day][slot];
                if (!other || other.locked) continue;
                for (const d2 of days) {
                    for (let s2 = 0; s2 < slots; s2++) {
                        if (board.grids[clashClass][d2][s2]) continue;
                        if (board.teacherBusy(other.teacherProfileId, d2, s2)) continue;
                        board.remove(clashClass, day, slot);
                        board.place(clashClass, d2, s2, other);
                        board.place(req.classId, day, slot, lessonFor(req));
                        return true;
                    }
                }
            }

            // Case 2: the teacher is free here but the class has another lesson. Move it within the class.
            if (own && !own.locked && !clashClass) {
                for (const d2 of days) {
                    for (let s2 = 0; s2 < slots; s2++) {
                        if (board.grids[req.classId][d2][s2]) continue;
                        if (board.teacherBusy(own.teacherProfileId, d2, s2)) continue;
                        board.remove(req.classId, day, slot);
                        board.place(req.classId, d2, s2, own);
                        board.place(req.classId, day, slot, lessonFor(req));
                        return true;
                    }
                }
            }
        }
    }
    return false;
}

/** Same-subject repeats on one day for a class (a double period costs less than a split one). */
function dayPenalty(row: (Lesson | null)[]): number {
    let penalty = 0;
    const seen = new Map<string, number[]>();
    row.forEach((l, i) => {
        if (l) seen.set(l.subjectId, [...(seen.get(l.subjectId) ?? []), i]);
    });
    for (const idx of seen.values()) {
        if (idx.length < 2) continue;
        penalty += (idx.length - 1) * 5;
        for (let k = 1; k < idx.length; k++) if (idx[k] - idx[k - 1] > 1) penalty += 2;
    }
    return penalty;
}

/**
 * Polish: swap two lessons within a class when it lowers same-day repeats and both teachers
 * are free at their new times. Locked lessons never move.
 */
function improve(board: Board, classIds: string[], random: () => number, rounds: number) {
    const { days } = board.config;
    const slots = lessonSlotCount(board.config);
    if (slots === 0 || classIds.length === 0) return;
    for (let r = 0; r < rounds; r++) {
        const classId = classIds[Math.floor(random() * classIds.length)];
        const grid = board.grids[classId];
        const d1 = days[Math.floor(random() * days.length)];
        const d2 = days[Math.floor(random() * days.length)];
        const s1 = Math.floor(random() * slots);
        const s2 = Math.floor(random() * slots);
        if (d1 === d2 && s1 === s2) continue;
        const a = grid[d1][s1];
        const b = grid[d2][s2];
        if ((!a && !b) || a?.locked || b?.locked) continue;

        const before = dayPenalty(grid[d1]) + (d1 === d2 ? 0 : dayPenalty(grid[d2]));
        board.remove(classId, d1, s1);
        board.remove(classId, d2, s2);
        const fits =
            (!a || !board.teacherBusy(a.teacherProfileId, d2, s2)) &&
            (!b || !board.teacherBusy(b.teacherProfileId, d1, s1));
        if (fits) {
            if (a) board.place(classId, d2, s2, a);
            if (b) board.place(classId, d1, s1, b);
            const after = dayPenalty(grid[d1]) + (d1 === d2 ? 0 : dayPenalty(grid[d2]));
            if (after <= before) continue; // keep (equal moves help it wander out of dead ends)
            if (a) board.remove(classId, d2, s2);
            if (b) board.remove(classId, d1, s1);
        }
        if (a) board.place(classId, d1, s1, a);
        if (b) board.place(classId, d2, s2, b);
    }
}

function penaltyOf(board: Board, classIds: string[]): number {
    let penalty = 0;
    for (const classId of classIds) {
        for (const day of board.config.days) penalty += dayPenalty(board.grids[classId][day]);
    }
    return penalty;
}

function attempt(input: GenerateInput, seed: number): GenerateResult {
    const { config, classIds } = input;
    const random = rng(seed);
    const building = new Set(classIds);

    // Start from: locked lessons for classes being built, everything for the rest.
    const grids: Record<string, ClassGrid> = {};
    for (const [classId, grid] of Object.entries(input.existing)) {
        if (building.has(classId)) continue;
        grids[classId] = cloneGrid(config, grid, false);
    }
    for (const classId of classIds) {
        grids[classId] = cloneGrid(config, input.existing[classId], true);
    }
    const board = new Board(config, grids);

    const units: Unit[] = [];
    const reqs = input.requirements.filter((r) => building.has(r.classId) && r.perWeek > 0);
    for (const req of reqs) {
        let lockedCount = 0;
        for (const day of config.days) lockedCount += board.subjectCountOnDay(req.classId, day, req.subjectId);
        for (let i = lockedCount; i < req.perWeek; i++) units.push({ req });
    }

    // Hardest first: busiest teachers, then subjects with many lessons. Ties are shuffled per attempt.
    const teacherLoad = new Map<string, number>();
    for (const r of input.requirements) {
        if (r.teacherProfileId) teacherLoad.set(r.teacherProfileId, (teacherLoad.get(r.teacherProfileId) ?? 0) + r.perWeek);
    }
    const ordered = shuffle(units, random).sort((a, b) => {
        const ta = a.req.teacherProfileId ? teacherLoad.get(a.req.teacherProfileId) ?? 0 : 0;
        const tb = b.req.teacherProfileId ? teacherLoad.get(b.req.teacherProfileId) ?? 0 : 0;
        return tb - ta || b.req.perWeek - a.req.perWeek;
    });

    const slots = lessonSlotCount(config);
    const failed: Unit[] = [];
    for (const unit of ordered) {
        let best: { day: string; slot: number; cost: number } | null = null;
        for (const day of config.days) {
            for (let slot = 0; slot < slots; slot++) {
                const cost = slotCost(board, unit.req, day, slot, random);
                if (cost < (best?.cost ?? Infinity)) best = { day, slot, cost };
            }
        }
        if (best) board.place(unit.req.classId, best.day, best.slot, lessonFor(unit.req));
        else failed.push(unit);
    }

    const stillFailed = failed.filter((u) => !repair(board, u.req));
    improve(board, classIds, random, 400 * classIds.length);

    const missing = new Map<string, Unplaced>();
    for (const { req } of stillFailed) {
        const key = `${req.classId}|${req.subjectId}`;
        const entry = missing.get(key) ?? {
            classId: req.classId,
            className: req.className,
            subjectId: req.subjectId,
            subjectName: req.subjectName,
            missing: 0,
            reason: '',
        };
        entry.missing++;
        missing.set(key, entry);
    }
    for (const entry of missing.values()) {
        const req = reqs.find((r) => r.classId === entry.classId && r.subjectId === entry.subjectId)!;
        const classTotal = reqs.filter((r) => r.classId === req.classId).reduce((n, r) => n + r.perWeek, 0);
        const capacity = config.days.length * slots;
        entry.reason =
            classTotal > capacity
                ? `${req.className} needs ${classTotal} lessons but the week has ${capacity}`
                : req.teacherName
                  ? `${req.teacherName} has no free period that matches ${req.className}`
                  : 'No free period left';
    }

    const result: GenerateResult = {
        grids: Object.fromEntries(classIds.map((id) => [id, board.grids[id]])),
        unplaced: [...missing.values()],
        penalty: penaltyOf(board, classIds),
    };
    return result;
}

function cloneGrid(config: TimetableConfig, grid: ClassGrid | undefined, lockedOnly: boolean): ClassGrid {
    const out = emptyGrid(config);
    if (!grid) return out;
    for (const day of config.days) {
        const row = grid[day] ?? [];
        for (let i = 0; i < out[day].length; i++) {
            const lesson = row[i];
            if (lesson && (!lockedOnly || lesson.locked)) out[day][i] = { ...lesson };
        }
    }
    return out;
}

/**
 * Build timetables for the given classes. No teacher is put in two places at once; each
 * subject is spread over the week (doubles when it has more lessons than there are days);
 * locked lessons and other classes' lessons stay where they are. Runs several attempts
 * and returns the best one.
 */
export function generateTimetables(input: GenerateInput): GenerateResult {
    const attempts = Math.max(1, input.attempts ?? 25);
    const baseSeed = input.seed ?? Date.now();
    let best: GenerateResult | null = null;
    for (let i = 0; i < attempts; i++) {
        const result = attempt(input, baseSeed + i * 7919);
        const missing = result.unplaced.reduce((n, u) => n + u.missing, 0);
        const bestMissing = best ? best.unplaced.reduce((n, u) => n + u.missing, 0) : Infinity;
        if (!best || missing < bestMissing || (missing === bestMissing && result.penalty < best.penalty)) {
            best = result;
        }
        if (missing === 0 && result.penalty === 0) break;
    }
    return best!;
}
