export type PeriodKind = 'LESSON' | 'BREAK';

export interface BellPeriod {
    /** e.g. "Period 1" or "Break" */
    label: string;
    /** "07:45" */
    start: string;
    /** "08:30" */
    end: string;
    kind: PeriodKind;
}

/** A school's bell schedule. Every listed day uses the same periods. */
export interface TimetableConfig {
    days: string[];
    periods: BellPeriod[];
}

/** One lesson in a class's week. */
export interface Lesson {
    subjectId: string;
    subjectName: string;
    teacherProfileId: string | null;
    teacherName: string | null;
    /** Locked lessons stay put when the timetable is generated again. */
    locked?: boolean;
}

/** grid[day][slot]: slot counts LESSON periods only (0 = the first lesson of the day). */
export type ClassGrid = Record<string, (Lesson | null)[]>;

/** "Class X has N lessons of subject Y per week, taught by teacher T." */
export interface Requirement {
    classId: string;
    className: string;
    subjectId: string;
    subjectName: string;
    teacherProfileId: string | null;
    teacherName: string | null;
    perWeek: number;
}

export interface GenerateInput {
    config: TimetableConfig;
    /** Classes to (re)build. */
    classIds: string[];
    requirements: Requirement[];
    /**
     * Existing grids. For classes being built, only their locked lessons are kept.
     * For every other class, all lessons are kept and their teachers count as busy.
     */
    existing: Record<string, ClassGrid>;
    seed?: number;
    attempts?: number;
}

export interface Unplaced {
    classId: string;
    className: string;
    subjectId: string;
    subjectName: string;
    missing: number;
    reason: string;
}

export interface GenerateResult {
    grids: Record<string, ClassGrid>;
    unplaced: Unplaced[];
    /** Lower is better: subject repeats on the same day, uneven teacher days. */
    penalty: number;
}

export type IssueKind = 'TEACHER_CLASH' | 'TOO_FEW' | 'TOO_MANY' | 'OVER_CAPACITY';

export interface TimetableIssue {
    kind: IssueKind;
    message: string;
    classId?: string;
    teacherProfileId?: string;
    day?: string;
    slot?: number;
}
