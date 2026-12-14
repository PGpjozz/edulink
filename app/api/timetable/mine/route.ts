import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { fromStored, readTimetableConfig, toStored } from '@/lib/timetable/config';
import { emptyGrid } from '@/lib/timetable/generate';
import type { ClassGrid } from '@/lib/timetable/types';

/** A teacher's own week, built from every class timetable they appear in. */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const teacher = await prisma.teacherProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    const school = await prisma.school.findUnique({ where: { id: auth.schoolId! }, select: { timetableConfig: true } });
    const config = readTimetableConfig(school?.timetableConfig);
    const week: ClassGrid = emptyGrid(config);
    if (!teacher) return NextResponse.json({ timetable: toStored(config, week), lessons: 0 });

    const classes = await prisma.class.findMany({
        where: { schoolId: auth.schoolId!, classSubjects: { some: { teacherProfileId: teacher.id } } },
        select: { id: true, name: true, timetable: true, classSubjects: { select: { subjectId: true, teacherProfileId: true } } },
    });

    let lessons = 0;
    for (const klass of classes) {
        // Who teaches each subject in this class today (the stored lesson may predate a change).
        const mine = new Set(klass.classSubjects.filter((cs) => cs.teacherProfileId === teacher.id).map((cs) => cs.subjectId));
        const grid = fromStored(config, klass.timetable);
        for (const day of config.days) {
            grid[day].forEach((lesson, i) => {
                if (!lesson || !mine.has(lesson.subjectId)) return;
                week[day][i] = { ...lesson, subjectName: `${lesson.subjectName} · ${klass.name}`, locked: false };
                lessons++;
            });
        }
    }

    return NextResponse.json({ timetable: toStored(config, week), lessons });
}
