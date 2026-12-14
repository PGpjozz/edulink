import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { resolveLearnerAccess } from '@/lib/parent-access';
import { capsLevel } from '@/lib/caps';
import { parseTermQuery, termDateRange } from '@/lib/grading';
import { learnerResults, overallAverage } from '@/lib/learner-results';

/** Report card for one term (?term=1..4&year=2026) or the full year (?term=year). */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const access = await resolveLearnerAccess(auth, searchParams.get('childId'));
    if (!access.ok) return access.response;

    try {
        const [learnerProfile, school] = await Promise.all([
            prisma.learnerProfile.findUnique({
                where: { userId: access.learnerUserId },
                include: {
                    class: true,
                    user: { select: { firstName: true, lastName: true, schoolId: true } },
                },
            }),
            prisma.school.findUnique({
                where: { id: auth.schoolId as string },
                select: { name: true },
            }),
        ]);

        if (!learnerProfile?.user || learnerProfile.user.schoolId !== auth.schoolId) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        if (!learnerProfile.class) {
            return new NextResponse('Learner is not in a class yet', { status: 404 });
        }

        const period = parseTermQuery(searchParams);
        const results = await learnerResults(
            auth.schoolId as string,
            { id: learnerProfile.id, class: learnerProfile.class },
            period
        );

        const subjects = results.map((sub) => {
            const caps = sub.average != null ? capsLevel(sub.average) : null;
            const teacherComments = sub.assessments
                .map((a) => a.comments)
                .filter((c): c is string => !!c);
            return {
                subjectName: sub.name,
                subjectCode: sub.code || '',
                average: sub.average,
                level: caps?.level ?? null,
                assessmentsCounted: sub.assessments.filter((a) => a.percentage != null).length,
                comment: teacherComments[0] ?? caps?.descriptor ?? 'No marks recorded this term',
                descriptor: caps?.descriptor ?? null,
            };
        });

        const range = termDateRange(period.term, period.year);
        const attendance = await prisma.attendance.findMany({
            where: { learnerId: learnerProfile.id, date: { gte: range.from, lt: range.to } },
            select: { status: true },
        });

        const totalDays = attendance.length;
        const presentDays = attendance.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;

        return NextResponse.json({
            learner: {
                name: `${learnerProfile.user.firstName} ${learnerProfile.user.lastName}`,
                grade: learnerProfile.class.grade,
                className: learnerProfile.class.name,
                schoolName: school?.name ?? 'School',
            },
            term: period.label,
            period: { term: period.term, year: period.year },
            subjects,
            stats: {
                attendanceRate: totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : null,
                overallAverage: overallAverage(subjects),
            },
        });
    } catch (error) {
        console.error('Error building report:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
