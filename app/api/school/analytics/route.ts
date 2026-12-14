import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session || !['PRINCIPAL', 'SCHOOL_ADMIN', 'HOD'].includes(session.user.role)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const schoolId = session.user.schoolId as string;

        // 1. Academic Performance (average mark % by month, this year)
        const yearStart = new Date(new Date().getFullYear(), 0, 1);
        const grades = await prisma.grade.findMany({
            where: {
                assessment: { subject: { schoolId }, date: { gte: yearStart } }
            },
            select: {
                score: true,
                assessment: { select: { totalMarks: true, date: true } }
            }
        });

        const gradePercents = grades
            .filter((g) => g.assessment.totalMarks > 0)
            .map((g) => ({
                createdAt: g.assessment.date,
                score: Math.min(100, Math.max(0, (g.score / g.assessment.totalMarks) * 100)),
            }));

        // Group marks by month (e.g. "Jan", "Feb")
        const academicTrend = processTrendData(gradePercents, 'score');

        // 2. Attendance Trends (Avg Attendance by Month)
        const attendance = await prisma.attendance.findMany({
            where: {
                learner: { user: { schoolId } }
            },
            select: {
                status: true,
                date: true
            }
        });

        const attendanceTrend = processTrendData(
            attendance.map(a => ({ ...a, createdAt: a.date, value: a.status === 'PRESENT' ? 100 : 0 })),
            'value'
        );

        // 3. Behavioral Trends (Total Points by Category)
        const behavior = await prisma.behaviorRecord.findMany({
            where: {
                learner: { user: { schoolId } }
            },
            select: {
                category: true,
                points: true
            }
        });

        const behaviorDistribution = behavior.reduce((acc: any, curr) => {
            acc[curr.category] = (acc[curr.category] || 0) + curr.points;
            return acc;
        }, {});

        const behaviorData = Object.entries(behaviorDistribution).map(([name, value]) => ({ name, value }));

        // 4. Financial Health
        const invoices = await prisma.feeInvoice.findMany({
            where: { schoolId },
            select: { status: true, amount: true }
        });

        const financialData = {
            paid: invoices.filter(i => i.status === 'PAID').reduce((sum, i) => sum + i.amount, 0),
            pending: invoices.filter(i => i.status === 'PENDING' || i.status === 'OVERDUE').reduce((sum, i) => sum + i.amount, 0)
        };

        // Average over every mark this year (not over months, so empty months don't drag it down)
        const academicAvgScore =
            gradePercents.length > 0
                ? Math.round(gradePercents.reduce((sum, g) => sum + g.score, 0) / gradePercents.length)
                : null;
        const academicStats = { _avg: { score: academicAvgScore }, trend: academicTrend };

        const totalAttendanceValue = attendanceTrend.reduce((sum, item) => sum + item.value, 0);
        const attendanceAvgStatus = attendanceTrend.length > 0 ? totalAttendanceValue / attendanceTrend.length : 0;
        const attendanceStats = { _avg: { status: attendanceAvgStatus }, trend: attendanceTrend };

        const behaviorStats = behaviorData;
        const financeStats = financialData;

        // 5. Generate AI Strategic Insights (Agentic Logic)
        const aiInsights: { type: string; title: string; content: string }[] = [];

        if (academicAvgScore == null) {
            aiInsights.push({
                type: 'info',
                title: 'No marks yet',
                content: 'No assessment marks have been captured this year. Insights will appear once teachers enter marks.'
            });
        } else if (academicAvgScore < 50) {
            aiInsights.push({
                type: 'warning',
                title: 'Academic Alert',
                content: `The school-wide average mark this year is ${academicAvgScore}%, below 50%. Check subject averages to see where support is needed.`
            });
        } else {
            aiInsights.push({
                type: 'success',
                title: 'On track',
                content: `The school-wide average mark this year is ${academicAvgScore}%.`
            });
        }

        return NextResponse.json({
            academic: academicStats,
            attendance: attendanceStats,
            behavior: behaviorStats,
            finance: financeStats,
            aiInsights
        });
    } catch (error) {
        console.error('Analytics API Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

function processTrendData(data: any[], valueKey: string) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const grouped = data.reduce((acc, curr) => {
        const month = months[new Date(curr.createdAt).getMonth()];
        if (!acc[month]) acc[month] = { sum: 0, count: 0 };
        acc[month].sum += curr[valueKey];
        acc[month].count += 1;
        return acc;
    }, {});

    return months.map(m => ({
        month: m,
        value: grouped[m] ? Math.round(grouped[m].sum / grouped[m].count) : 0
    })).filter((_, i) => i <= new Date().getMonth());
}
