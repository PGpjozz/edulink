import { NextResponse } from 'next/server';
import { loadTermCalendar } from '@/lib/terms-server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canAccessSubject } from '@/lib/staff-context';
import { subjectLearnersForYear } from '@/lib/cohort';
import { termForDate } from '@/lib/terms';
import { assessmentTerm } from '@/lib/grading';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { id: subjectId } = await params;

    if (!(await canAccessSubject(auth, subjectId))) {
        return new NextResponse('Forbidden', { status: 403 });
    }

    try {
        const subject = await prisma.subject.findFirst({
            where: { id: subjectId, schoolId: auth.schoolId as string },
            select: { id: true, name: true, grade: true },
        });
        if (!subject) return new NextResponse('Subject not found', { status: 404 });

        const assessments = await prisma.assessment.findMany({
            where: { subjectId },
            orderBy: { date: 'asc' }
        });

        const calendar = await loadTermCalendar(auth.schoolId as string);
        // The learners who took the subject that year: after year end this is the
        // recorded class list, not next year's classes.
        const askedYear = Number(new URL(req.url).searchParams.get('year'));
        const year = Number.isInteger(askedYear) && askedYear > 2000 ? askedYear : termForDate(new Date(), calendar).year;
        const learners = (await subjectLearnersForYear(auth, subjectId, year)).map((l) => ({
            id: l.id,
            classId: l.classId,
            class: l.classId ? { id: l.classId, name: l.className ?? '' } : null,
            user: l.user,
        }));
        const learnerIds = learners.map((l) => l.id);

        const grades = await prisma.grade.findMany({
            where: {
                assessmentId: { in: assessments.map((a) => a.id) },
                learnerId: { in: learnerIds },
            },
            select: { learnerId: true, assessmentId: true, score: true, comments: true },
        });

        const classIds = [...new Set(learners.map((l) => l.classId).filter((c): c is string => !!c))];
        const classes = await prisma.class.findMany({
            where: { id: { in: classIds }, schoolId: auth.schoolId as string },
            select: { id: true, name: true, grade: true },
            orderBy: { name: 'asc' },
        });

        return NextResponse.json({
            subject,
            classes,
            assessments: assessments.map((a) => ({ ...a, ...assessmentTerm(a, calendar) })),
            learners,
            grades,
        });
    } catch (error) {
        console.error('Error fetching subject gradebook data:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
