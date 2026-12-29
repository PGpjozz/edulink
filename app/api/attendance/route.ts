import { after, NextResponse } from 'next/server';
import { closedYearMessage } from '@/lib/closed-year';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { deliverAttendanceAlerts, newlyAbsentOrLate, type AttendanceAlert } from '@/lib/attendance-alerts';
import { formatDate } from '@/lib/format';
import { canAccessClass } from '@/lib/staff-context';

/** Leaves time for the alerts sent after the response. */
export const maxDuration = 60;

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Calendar day in the school's local timezone, from a YYYY-MM-DD field. */
function dayRange(dateStr: string): { start: Date; end: Date } | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const start = new Date(year, month - 1, day);
    if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) {
        return null;
    }
    const end = new Date(year, month - 1, day + 1);
    return { start, end };
}

export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const classId = searchParams.get('classId');
    const dateStr = searchParams.get('date'); // YYYY-MM-DD

    if (!classId || !dateStr) {
        return new NextResponse('Class ID and Date required', { status: 400 });
    }

    try {
        const klass = await prisma.class.findFirst({
            where: { id: classId, schoolId: auth.schoolId as string },
            select: { id: true }
        });

        if (!klass) {
            return new NextResponse('Class not found', { status: 404 });
        }

        if (!['PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER', 'HOD', 'TEACHER', 'LEARNER', 'PARENT'].includes(auth.role)) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        if (auth.role === 'LEARNER') {
            const learnerProfile = await prisma.learnerProfile.findUnique({
                where: { userId: auth.userId },
                select: { classId: true }
            });

            if (!learnerProfile || learnerProfile.classId !== classId) {
                return new NextResponse('Forbidden', { status: 403 });
            }
        }

        if (auth.role === 'PARENT') {
            const parentProfile = await prisma.parentProfile.findUnique({
                where: { userId: auth.userId },
                select: { learnerIds: true }
            });

            if (!parentProfile?.learnerIds?.length) {
                return new NextResponse('Forbidden', { status: 403 });
            }

            const childInClass = await prisma.learnerProfile.findFirst({
                where: {
                    id: { in: parentProfile.learnerIds },
                    classId
                },
                select: { id: true }
            });

            if (!childInClass) {
                return new NextResponse('Forbidden', { status: 403 });
            }
        }

        const range = dayRange(dateStr);
        if (!range) {
            return new NextResponse('Invalid date', { status: 400 });
        }

        const attendance = await prisma.attendance.findMany({
            where: {
                learner: { classId },
                date: {
                    gte: range.start,
                    lt: range.end
                }
            },
            include: {
                learner: {
                    include: { user: { select: { firstName: true, lastName: true } } }
                }
            }
        });

        return NextResponse.json(attendance);
    } catch (error) {
        console.error('Error fetching attendance:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function POST(req: Request) {
    const auth = await requireAuth({
        roles: ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'],
        requireSchoolId: true,
    });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<any>(req);
        if (body instanceof NextResponse) return body;
        const { classId, date, records } = body; // records: [{ learnerId, status, reason }]

        if (!classId || !date || !Array.isArray(records)) {
            return new NextResponse('Missing required fields', { status: 400 });
        }

        const klass = await prisma.class.findFirst({
            where: { id: classId, schoolId: auth.schoolId as string },
            select: { id: true }
        });

        if (!klass) {
            return new NextResponse('Class not found', { status: 404 });
        }

        if (!(await canAccessClass(auth, classId))) {
            return new NextResponse('Forbidden', { status: 403 });
        }

        const range = dayRange(date);
        if (!range) {
            return new NextResponse('Invalid date', { status: 400 });
        }
        const closed = await closedYearMessage(auth, { date: range.start });
        if (closed) return new NextResponse(closed, { status: 403 });

        const learnerIds = records.map((r: any) => r.learnerId).filter(Boolean);
        if (learnerIds.length !== records.length) {
            return new NextResponse('Invalid records', { status: 400 });
        }

        const allowedStatuses = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];
        for (const r of records) {
            if (!allowedStatuses.includes(r.status)) {
                return new NextResponse('Invalid status in records', { status: 400 });
            }
        }

        const learnersInClass = await prisma.learnerProfile.count({
            where: { id: { in: learnerIds }, classId }
        });

        if (learnersInClass !== learnerIds.length) {
            return new NextResponse('Invalid learners for class', { status: 400 });
        }

        // Only the register itself is saved in the transaction. Emails and WhatsApps go out afterwards, so a slow
        // email service can never undo the register or keep the teacher waiting.
        const alerts = await prisma.$transaction(async (tx: TxClient) => {
            // One save at a time per class and day: a double tap must not alert parents twice.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${classId}:${date}`}))`;
            const sameDay = { learner: { classId }, date: { gte: range.start, lt: range.end } };
            const before = await tx.attendance.findMany({ where: sameDay, select: { learnerId: true, status: true } });
            await tx.attendance.deleteMany({ where: sameDay });
            await tx.attendance.createMany({
                data: records.map((r: any) => ({ learnerId: r.learnerId, date: range.start, status: r.status, reason: r.reason })),
            });

            const changed = newlyAbsentOrLate(records as { learnerId: string; status: string; reason?: string }[], before);
            if (!changed.length) return [];
            const learners = await tx.learnerProfile.findMany({
                where: { id: { in: changed.map((r) => r.learnerId) } },
                select: { id: true, parentIds: true, user: { select: { firstName: true, lastName: true } } },
            });
            const byId = new Map(learners.map((l) => [l.id, l]));
            const out: AttendanceAlert[] = changed.flatMap((r) => {
                const l = byId.get(r.learnerId);
                if (!l?.parentIds.length) return [];
                const status = r.status.toLowerCase();
                return [{
                    parentIds: l.parentIds,
                    title: `Attendance Alert: ${l.user.firstName}`,
                    heading: `${l.user.firstName} ${l.user.lastName} marked ${status}`,
                    message: `${l.user.firstName} was marked ${status} on ${formatDate(range.start)}.${r.reason ? ` Reason: ${r.reason}` : ''}`,
                }];
            });
            await tx.notification.createMany({
                data: out.flatMap((a) => a.parentIds.map((userId) => ({
                    userId, title: a.title, message: a.message, type: 'ATTENDANCE' as const, link: '/dashboard/parent/notifications',
                }))),
            });
            return out;
        });

        if (alerts.length) after(() => deliverAttendanceAlerts(auth.schoolId as string, alerts));

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'SAVE_ATTENDANCE',
            entity: 'CLASS',
            entityId: classId,
            details: { date: range.start.toISOString(), learnerCount: records.length }
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error saving attendance:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
