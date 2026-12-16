import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { toPercent } from '@/lib/grading';

const DAY = 24 * 60 * 60 * 1000;

/** Midnight today in South Africa (UTC+2, no daylight saving). */
function startOfTodaySA(now: Date): Date {
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    return new Date(`${ymd}T00:00:00+02:00`);
}

/**
 * GET ?childId= : what a parent needs today for one child: homework that is
 * late or due this week, marks released in the last two weeks, and attendance.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ roles: ['PARENT'], requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
        const asked = new URL(req.url).searchParams.get('childId');
        if (!parent?.learnerIds.length) return NextResponse.json({ child: null });

        // ?childId= may be the child's user id or learner profile id. Only children at the school being viewed.
        const mine = await prisma.learnerProfile.findMany({
            where: { id: { in: parent.learnerIds }, user: { schoolId: auth.schoolId as string } },
            select: { id: true, userId: true, classId: true, user: { select: { firstName: true } } },
        });
        const learner = (asked && mine.find((l) => l.id === asked || l.userId === asked)) || mine[0];
        if (!learner) return NextResponse.json({ child: null });

        const now = new Date();
        const today = startOfTodaySA(now);
        const [homework, grades, attendance] = await Promise.all([
            prisma.homework.findMany({
                where: {
                    schoolId: auth.schoolId as string,
                    OR: [{ classId: learner.classId }, { classId: null }],
                    dueDate: { gte: new Date(today.getTime() - 14 * DAY), lt: new Date(today.getTime() + 8 * DAY) },
                    submissions: { none: { learnerId: learner.id } },
                },
                select: { id: true, title: true, dueDate: true, subject: { select: { name: true } } },
                orderBy: { dueDate: 'asc' },
                take: 20,
            }),
            prisma.grade.findMany({
                where: {
                    learnerId: learner.id,
                    updatedAt: { gte: new Date(now.getTime() - 14 * DAY) },
                    assessment: { released: true },
                },
                select: {
                    score: true,
                    updatedAt: true,
                    assessment: { select: { id: true, title: true, totalMarks: true, subject: { select: { name: true } } } },
                },
                orderBy: { updatedAt: 'desc' },
                take: 6,
            }),
            prisma.attendance.findMany({
                where: { learnerId: learner.id, date: { gte: new Date(today.getTime() - 6 * DAY) } },
                select: { date: true, status: true },
                orderBy: { date: 'desc' },
            }),
        ]);

        const todayRecord = attendance.find((a) => a.date >= today);
        return NextResponse.json({
            child: { id: learner.userId, profileId: learner.id, firstName: learner.user.firstName },
            overdue: homework.filter((h) => h.dueDate < today).map((h) => ({ id: h.id, title: h.title, subject: h.subject?.name ?? null, dueDate: h.dueDate })),
            dueSoon: homework.filter((h) => h.dueDate >= today).map((h) => ({ id: h.id, title: h.title, subject: h.subject?.name ?? null, dueDate: h.dueDate })),
            marks: grades.map((g) => ({
                id: g.assessment.id,
                title: g.assessment.title,
                subject: g.assessment.subject?.name ?? '',
                percent: (() => {
                    const p = toPercent(g.score, g.assessment.totalMarks);
                    return p == null ? null : Math.round(p);
                })(),
                date: g.updatedAt,
            })),
            attendance: {
                today: todayRecord?.status ?? null,
                absentThisWeek: attendance.filter((a) => a.status === 'ABSENT').length,
                lateThisWeek: attendance.filter((a) => a.status === 'LATE').length,
            },
        });
    } catch (error) {
        console.error('Parent today failed:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
