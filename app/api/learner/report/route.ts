import { NextResponse } from 'next/server';
import { loadTermCalendar } from '@/lib/terms-server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { resolveLearnerAccess } from '@/lib/parent-access';
import { capsLevel } from '@/lib/caps';
import { parseTermQuery, termDateRange } from '@/lib/grading';
import { learnerResults, overallAverage } from '@/lib/learner-results';
import { GENERAL_KEY } from '@/lib/report-comments';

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
                    class: {
                        include: {
                            teacher: { select: { user: { select: { firstName: true, lastName: true } } } },
                        },
                    },
                    user: { select: { firstName: true, lastName: true, schoolId: true, idNumber: true } },
                },
            }),
            prisma.school.findUnique({
                where: { id: auth.schoolId as string },
                select: { name: true, logoUrl: true },
            }),
        ]);

        if (!learnerProfile?.user || learnerProfile.user.schoolId !== auth.schoolId) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const calendar = await loadTermCalendar(auth.schoolId as string);
        const period = parseTermQuery(searchParams, new Date(), calendar);
        const history = await prisma.learnerClassHistory.findUnique({
            where: { learnerId_year: { learnerId: learnerProfile.id, year: period.year } },
            select: { classId: true, className: true, grade: true },
        });

        // A learner who has left has no class, but their recorded years still have reports.
        const reportClass = learnerProfile.class
            ? { id: learnerProfile.class.id, grade: learnerProfile.class.grade, name: learnerProfile.class.name }
            : history
              ? { id: history.classId ?? '', grade: history.grade, name: history.className }
              : null;
        if (!reportClass) {
            return new NextResponse('Learner is not in a class yet', { status: 404 });
        }

        const results = await learnerResults(
            auth.schoolId as string,
            { id: learnerProfile.id, class: reportClass },
            period,
            calendar,
            { closedYear: !!history }
        );

        // Report comments: for one term, that term's; for the full year, the latest term's.
        const savedComments = await prisma.reportComment.findMany({
            where: {
                schoolId: auth.schoolId as string,
                learnerId: learnerProfile.id,
                year: period.year,
                ...(period.term != null ? { term: period.term } : {}),
            },
            orderBy: { term: 'desc' },
            select: { subjectKey: true, comment: true },
        });
        const commentFor = new Map<string, string>();
        for (const c of savedComments) if (!commentFor.has(c.subjectKey)) commentFor.set(c.subjectKey, c.comment);

        const subjects = results.map((sub) => {
            const caps = sub.average != null ? capsLevel(sub.average) : null;
            return {
                subjectId: sub.id,
                subjectName: sub.name,
                subjectCode: sub.code || '',
                average: sub.average,
                level: caps?.level ?? null,
                assessmentsCounted: sub.assessments.filter((a) => a.percentage != null).length,
                comment: commentFor.get(sub.id) ?? null,
                descriptor: caps?.descriptor ?? (sub.assessments.length ? null : 'No marks recorded'),
            };
        });

        const principal = await prisma.user.findFirst({
            where: { schoolId: auth.schoolId as string, role: 'PRINCIPAL', isActive: true },
            orderBy: { createdAt: 'asc' },
            select: { firstName: true, lastName: true },
        });
        const classTeacher = learnerProfile.class?.teacher?.user;

        const range = termDateRange(period.term, period.year, calendar);
        const attendance = await prisma.attendance.findMany({
            where: { learnerId: learnerProfile.id, date: { gte: range.from, lt: range.to } },
            select: { status: true },
        });

        const totalDays = attendance.length;
        const presentDays = attendance.filter((a) => a.status === 'PRESENT' || a.status === 'LATE').length;
        const absentDays = attendance.filter((a) => a.status === 'ABSENT').length;
        const lateDays = attendance.filter((a) => a.status === 'LATE').length;

        // Years this learner has a report for: the current one and every year on record.
        const pastYears = await prisma.learnerClassHistory.findMany({
            where: { learnerId: learnerProfile.id },
            select: { year: true },
        });
        const currentYear = parseTermQuery(new URLSearchParams(), new Date(), calendar).year;
        const years = [...new Set([currentYear, period.year, ...pastYears.map((h) => h.year)])].sort((a, b) => b - a);

        return NextResponse.json({
            learner: {
                name: `${learnerProfile.user.firstName} ${learnerProfile.user.lastName}`,
                grade: history?.grade ?? reportClass.grade,
                className: history?.className ?? reportClass.name,
                schoolName: school?.name ?? 'School',
                schoolLogoUrl: school?.logoUrl ?? null,
            },
            classTeacher: !history && classTeacher ? `${classTeacher.firstName} ${classTeacher.lastName}` : null,
            principal: principal ? `${principal.firstName} ${principal.lastName}` : null,
            generalComment: commentFor.get(GENERAL_KEY) ?? null,
            term: period.label,
            period: { term: period.term, year: period.year },
            years,
            subjects,
            stats: {
                attendanceRate: totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : null,
                daysMarked: totalDays,
                daysAbsent: absentDays,
                daysLate: lateDays,
                overallAverage: overallAverage(subjects),
            },
        });
    } catch (error) {
        console.error('Error building report:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
