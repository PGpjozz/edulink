import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { parseTermCalendar } from '@/lib/terms';

export type SetupStep = { key: string; label: string; detail: string; done: boolean; href: string; action: string };

/** GET: the steps a new school works through, and which are done. */
export async function GET() {
    const auth = await requireAuth({ roles: ['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;

    try {
        const year = new Date().getFullYear();
        const [school, classes, classesNoTeacher, subjects, subjectsNoTeacher, teachers, learners, learnersNoClass, parents, timetables] =
            await Promise.all([
                prisma.school.findUnique({ where: { id: schoolId }, select: { logoUrl: true, termCalendar: true } }),
                prisma.class.count({ where: { schoolId } }),
                prisma.class.count({ where: { schoolId, teacherProfileId: null } }),
                prisma.subject.count({ where: { schoolId } }),
                prisma.subject.count({
                    where: {
                        schoolId,
                        teacherId: null,
                        classSubjects: { none: { teacherProfileId: { not: null } } },
                    },
                }),
                prisma.user.count({ where: { schoolId, isActive: true, role: { in: ['TEACHER', 'HOD'] } } }),
                prisma.user.count({ where: { schoolId, isActive: true, role: 'LEARNER' } }),
                prisma.learnerProfile.count({ where: { classId: null, user: { schoolId, isActive: true } } }),
                prisma.user.count({ where: { schoolId, isActive: true, role: 'PARENT' } }),
                prisma.class.count({ where: { schoolId, NOT: { timetable: { equals: Prisma.AnyNull } } } }),
            ]);

        const calendar = parseTermCalendar(school?.termCalendar);
        const hasTerms = Boolean(calendar[String(year)]?.length || calendar[String(year + 1)]?.length);

        const steps: SetupStep[] = [
            {
                key: 'terms',
                label: 'Set your term dates',
                detail: 'Marks, reports and attendance are grouped by term.',
                done: hasTerms,
                href: '/dashboard/principal/settings',
                action: 'Set dates',
            },
            {
                key: 'logo',
                label: 'Upload your school logo',
                detail: 'It appears on report cards and in the menu.',
                done: Boolean(school?.logoUrl),
                href: '/dashboard/principal/settings',
                action: 'Upload',
            },
            {
                key: 'classes',
                label: 'Create your classes',
                detail: classes ? `${classes} class(es)` : 'For example 8A, 8B, 9A.',
                done: classes > 0,
                href: '/dashboard/principal/classes',
                action: 'Add classes',
            },
            {
                key: 'subjects',
                label: 'Add subjects',
                detail: subjects ? `${subjects} subject(s)` : 'The subjects each grade takes.',
                done: subjects > 0,
                href: '/dashboard/principal/subjects',
                action: 'Add subjects',
            },
            {
                key: 'teachers',
                label: 'Add teachers',
                detail: teachers ? `${teachers} teacher(s)` : 'Import them from a spreadsheet or add them one by one.',
                done: teachers > 0,
                href: '/dashboard/principal/import',
                action: 'Import',
            },
            {
                key: 'assign',
                label: 'Give every class and subject a teacher',
                detail:
                    classesNoTeacher || subjectsNoTeacher
                        ? [classesNoTeacher ? `${classesNoTeacher} class(es) without a class teacher` : '', subjectsNoTeacher ? `${subjectsNoTeacher} subject(s) without a teacher` : '']
                              .filter(Boolean)
                              .join(', ')
                        : 'Class teachers and subject teachers.',
                done: classes > 0 && subjects > 0 && classesNoTeacher === 0 && subjectsNoTeacher === 0,
                href: classesNoTeacher ? '/dashboard/principal/classes' : '/dashboard/principal/subjects',
                action: 'Assign',
            },
            {
                key: 'learners',
                label: 'Add learners and parents',
                detail: learners
                    ? `${learners} learner(s), ${parents} parent(s)${learnersNoClass ? `, ${learnersNoClass} learner(s) without a class` : ''}`
                    : 'Import a spreadsheet: parents are linked to their children.',
                done: learners > 0 && learnersNoClass === 0,
                href: '/dashboard/principal/import',
                action: 'Import',
            },
            {
                key: 'timetable',
                label: 'Build the timetable',
                detail: 'Set the bell schedule, then generate and save.',
                done: timetables > 0,
                href: '/dashboard/principal/timetable',
                action: 'Open timetable',
            },
        ];

        return NextResponse.json({ steps, done: steps.filter((s) => s.done).length, total: steps.length });
    } catch (error) {
        console.error('Setup status failed:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
