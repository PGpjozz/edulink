import type { ClassGrid, TimetableConfig, TimetableIssue, Unplaced } from '@/lib/timetable/types';
import type { PlannedRequirement } from '@/lib/timetable/school';

export type TimetableData = {
    config: TimetableConfig;
    classes: { id: string; name: string; grade: string }[];
    requirements: PlannedRequirement[];
    grids: Record<string, ClassGrid>;
    issues: TimetableIssue[];
};

export type { ClassGrid, TimetableConfig, TimetableIssue, Unplaced, PlannedRequirement };

export function errorText(msg: string) {
    try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) return parsed.error as string;
    } catch {
        /* plain text */
    }
    return msg;
}

/** A stable, soft colour per subject so the same subject looks the same everywhere. */
export function subjectColour(name: string): { bg: string; border: string } {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return { bg: `hsl(${h} 70% 93%)`, border: `hsl(${h} 55% 60%)` };
}

export function cloneGrids(grids: Record<string, ClassGrid>): Record<string, ClassGrid> {
    return JSON.parse(JSON.stringify(grids));
}
