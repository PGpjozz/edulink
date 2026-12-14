import { prisma } from '@/lib/prisma';
import { fromStored, readTimetableConfig } from './config';
import { lessonSlotCount } from './generate';
import { suggestPeriodsPerWeek } from './suggest';
import type { ClassGrid, Requirement, TimetableConfig } from './types';

export type PlannedRequirement = Requirement & {
    classSubjectId: string;
    /** What the principal saved, or null when the suggestion is in use. */
    savedPerWeek: number | null;
    suggestedPerWeek: number;
};

export type SchoolTimetable = {
    config: TimetableConfig;
    classes: { id: string; name: string; grade: string }[];
    requirements: PlannedRequirement[];
    grids: Record<string, ClassGrid>;
};

function gradeOrder(g: string) {
    return g === 'R' ? 0 : Number(g) || 99;
}

/** Everything the timetable screens and the generator need for one school. */
export async function loadSchoolTimetable(schoolId: string): Promise<SchoolTimetable> {
    const [school, classes] = await Promise.all([
        prisma.school.findUnique({ where: { id: schoolId }, select: { timetableConfig: true } }),
        prisma.class.findMany({
            where: { schoolId },
            select: {
                id: true,
                name: true,
                grade: true,
                timetable: true,
                classSubjects: {
                    select: {
                        id: true,
                        periodsPerWeek: true,
                        teacherProfileId: true,
                        teacher: { select: { user: { select: { firstName: true, lastName: true } } } },
                        subject: { select: { id: true, name: true } },
                    },
                    orderBy: { subject: { name: 'asc' } },
                },
            },
        }),
    ]);

    const config = readTimetableConfig(school?.timetableConfig);
    const week = config.days.length * lessonSlotCount(config);
    classes.sort((a, b) => gradeOrder(a.grade) - gradeOrder(b.grade) || a.name.localeCompare(b.name));

    const requirements: PlannedRequirement[] = [];
    const grids: Record<string, ClassGrid> = {};
    for (const klass of classes) {
        grids[klass.id] = fromStored(config, klass.timetable);
        const suggested = suggestPeriodsPerWeek(klass.classSubjects.map((cs) => cs.subject.name), week);
        klass.classSubjects.forEach((cs, i) => {
            const teacherName = cs.teacher ? `${cs.teacher.user.firstName} ${cs.teacher.user.lastName}` : null;
            requirements.push({
                classSubjectId: cs.id,
                classId: klass.id,
                className: klass.name,
                subjectId: cs.subject.id,
                subjectName: cs.subject.name,
                teacherProfileId: cs.teacherProfileId,
                teacherName,
                perWeek: cs.periodsPerWeek ?? suggested[i],
                savedPerWeek: cs.periodsPerWeek,
                suggestedPerWeek: suggested[i],
            });
        });
    }

    return {
        config,
        classes: classes.map(({ id, name, grade }) => ({ id, name, grade })),
        requirements,
        grids,
    };
}

/**
 * Bring each lesson's teacher in line with who teaches that subject in that class now,
 * so a teacher change on Subjects or Classes shows on the timetable.
 */
export function refreshTeachers(grids: Record<string, ClassGrid>, requirements: Requirement[]) {
    const byKey = new Map(requirements.map((r) => [`${r.classId}|${r.subjectId}`, r]));
    for (const [classId, grid] of Object.entries(grids)) {
        for (const row of Object.values(grid)) {
            row.forEach((lesson, i) => {
                if (!lesson) return;
                const r = byKey.get(`${classId}|${lesson.subjectId}`);
                if (!r) {
                    row[i] = null; // the class no longer takes this subject
                    return;
                }
                lesson.teacherProfileId = r.teacherProfileId;
                lesson.teacherName = r.teacherName;
                lesson.subjectName = r.subjectName;
            });
        }
    }
}
