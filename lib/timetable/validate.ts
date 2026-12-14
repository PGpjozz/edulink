import { lessonSlotCount } from './generate';
import type { ClassGrid, Requirement, TimetableConfig, TimetableIssue } from './types';

/**
 * Problems in a set of class timetables: a teacher in two classes at once, a subject with
 * fewer or more lessons than planned, or a class planned for more lessons than the week holds.
 */
export function findIssues(
    config: TimetableConfig,
    grids: Record<string, ClassGrid>,
    requirements: Requirement[],
    classNames: Record<string, string> = {},
): TimetableIssue[] {
    const issues: TimetableIssue[] = [];
    const slots = lessonSlotCount(config);
    const capacity = config.days.length * slots;

    // Teacher clashes.
    const seen = new Map<string, { classId: string; teacherName: string | null }>();
    for (const [classId, grid] of Object.entries(grids)) {
        for (const day of config.days) {
            (grid[day] ?? []).forEach((lesson, slot) => {
                if (!lesson?.teacherProfileId) return;
                const key = `${lesson.teacherProfileId}|${day}|${slot}`;
                const other = seen.get(key);
                if (other && other.classId !== classId) {
                    issues.push({
                        kind: 'TEACHER_CLASH',
                        teacherProfileId: lesson.teacherProfileId,
                        classId,
                        day,
                        slot,
                        message: `${lesson.teacherName ?? 'A teacher'} is in ${classNames[other.classId] ?? 'another class'} and ${classNames[classId] ?? 'this class'} on ${day}, period ${slot + 1}`,
                    });
                } else {
                    seen.set(key, { classId, teacherName: lesson.teacherName });
                }
            });
        }
    }

    // Planned vs scheduled lessons, per class and subject.
    const byClass = new Map<string, Requirement[]>();
    for (const r of requirements) {
        if (!grids[r.classId]) continue;
        byClass.set(r.classId, [...(byClass.get(r.classId) ?? []), r]);
    }
    for (const [classId, reqs] of byClass) {
        const total = reqs.reduce((n, r) => n + r.perWeek, 0);
        if (total > capacity) {
            issues.push({
                kind: 'OVER_CAPACITY',
                classId,
                message: `${classNames[classId] ?? 'This class'} is planned for ${total} lessons but the week has ${capacity} periods`,
            });
        }
        for (const r of reqs) {
            let count = 0;
            for (const day of config.days) count += (grids[classId][day] ?? []).filter((l) => l?.subjectId === r.subjectId).length;
            if (count < r.perWeek) {
                issues.push({
                    kind: 'TOO_FEW',
                    classId,
                    message: `${r.className}: ${r.subjectName} has ${count} of ${r.perWeek} lessons`,
                });
            } else if (count > r.perWeek) {
                issues.push({
                    kind: 'TOO_MANY',
                    classId,
                    message: `${r.className}: ${r.subjectName} has ${count} lessons, ${r.perWeek} planned`,
                });
            }
        }
    }

    return issues;
}
