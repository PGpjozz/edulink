import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { createNotification, createNotifications } from '@/lib/notifications';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { formatLongDay, formatTime } from '@/lib/format';
import { rescheduleBookings } from '@/lib/ptm';

const HOSTS = ['TEACHER', 'HOD', 'PRINCIPAL', 'SCHOOL_ADMIN', 'SCHOOL_OWNER'];

/** Teachers (by user id) who teach these classes, or are their class teacher. */
async function teacherIdsForClasses(schoolId: string, classIds: string[]) {
    if (!classIds.length) return [];
    const [cs, classes] = await Promise.all([
        prisma.classSubject.findMany({ where: { classId: { in: classIds }, class: { schoolId } }, select: { teacher: { select: { userId: true } } } }),
        prisma.class.findMany({ where: { id: { in: classIds }, schoolId }, select: { teacher: { select: { userId: true } } } }),
    ]);
    return [...new Set([...cs, ...classes].map((r) => r.teacher?.userId).filter((v): v is string => !!v))];
}

async function parentChildren(auth: AuthContext) {
    const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
    return prisma.learnerProfile.findMany({
        where: { id: { in: parent?.learnerIds ?? [] }, user: { schoolId: auth.schoolId as string, isActive: true } },
        select: { id: true, classId: true, user: { select: { firstName: true, lastName: true } } },
    });
}

/**
 * GET: meeting sessions.
 * Staff: their own sessions with every booking (leaders see all). Parents: sessions of their
 * children's teachers, with their own bookings in full and other slots only as "taken".
 */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    const since = new Date(Date.now() - 24 * 3600_000);

    try {
        if (isStaffRole(auth.role)) {
            const sessions = await prisma.pTMSession.findMany({
                where: { schoolId, ...(canManageSchool(auth.role) ? {} : { teacherId: auth.userId }), endTime: { gte: new Date(Date.now() - 30 * 86400_000) } },
                include: {
                    teacher: { select: { id: true, firstName: true, lastName: true } },
                    bookings: {
                        where: { status: { not: 'CANCELLED' } },
                        orderBy: { startTime: 'asc' },
                        include: {
                            parent: { select: { id: true, firstName: true, lastName: true, phoneNumber: true } },
                            learner: { select: { id: true, user: { select: { firstName: true, lastName: true } }, class: { select: { name: true } } } },
                        },
                    },
                },
                orderBy: { startTime: 'asc' },
            });
            return NextResponse.json({ role: 'STAFF', userId: auth.userId, sessions });
        }

        if (auth.role === 'PARENT') {
            const children = await parentChildren(auth);
            const teacherIds = await teacherIdsForClasses(schoolId, children.map((c) => c.classId).filter((c): c is string => !!c));
            const sessions = await prisma.pTMSession.findMany({
                where: { schoolId, endTime: { gte: since }, OR: [{ teacherId: { in: teacherIds } }, { bookings: { some: { parentId: auth.userId } } }] },
                include: {
                    teacher: { select: { id: true, firstName: true, lastName: true } },
                    bookings: { where: { status: { not: 'CANCELLED' } }, select: { id: true, startTime: true, endTime: true, parentId: true, status: true, learnerId: true } },
                },
                orderBy: { startTime: 'asc' },
            });
            return NextResponse.json({
                role: 'PARENT',
                userId: auth.userId,
                children: children.map((c) => ({ id: c.id, name: `${c.user.firstName} ${c.user.lastName}` })),
                sessions: sessions.map((s) => ({
                    ...s,
                    bookings: s.bookings.map((b) => (b.parentId === auth.userId ? { ...b, mine: true } : { id: b.id, startTime: b.startTime, endTime: b.endTime, mine: false })),
                })),
            });
        }

        return NextResponse.json({ role: auth.role, sessions: [] });
    } catch (error) {
        console.error('PTM GET error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

type SessionBody = { date?: string; startTime?: string; endTime?: string; slotDuration?: number; location?: string; note?: string };

function checkSession(body: SessionBody) {
    const start = new Date(String(body.startTime));
    const end = new Date(String(body.endTime));
    const slot = Math.round(Number(body.slotDuration));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { error: 'Choose a start and end time' };
    if (end <= start) return { error: 'The end time must be after the start time' };
    if (!Number.isFinite(slot) || slot < 5 || slot > 120) return { error: 'Slots must be between 5 and 120 minutes' };
    if (end.getTime() - start.getTime() > 12 * 3600_000) return { error: 'A session can be at most 12 hours' };
    if (end.getTime() - start.getTime() < slot * 60_000) return { error: 'The session is shorter than one slot' };
    return { start, end, slot, location: body.location?.trim() || null, note: body.note?.trim() || null };
}

/** Create a session (staff). */
export async function POST(req: Request) {
    const auth = await requireAuth({ roles: HOSTS, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson<SessionBody>(req);
    if (body instanceof NextResponse) return body;
    const c = checkSession(body);
    if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });
    if (c.end < new Date()) return NextResponse.json({ error: 'That time has already passed' }, { status: 400 });

    const session = await prisma.pTMSession.create({
        data: {
            schoolId: auth.schoolId as string,
            teacherId: auth.userId,
            date: c.start,
            startTime: c.start,
            endTime: c.end,
            slotDuration: c.slot,
            location: c.location,
            note: c.note,
        },
    });
    await writeAuditLog({ schoolId: auth.schoolId, userId: auth.userId, action: 'CREATE_PTM_SESSION', entity: 'PTM', entityId: session.id, details: { start: c.start.toISOString() } });
    return NextResponse.json(session);
}

/**
 * PUT: reschedule a session (its host or a leader). Bookings keep their place in the
 * order of slots; those that no longer fit are cancelled. Parents are told either way.
 */
export async function PUT(req: Request) {
    const auth = await requireAuth({ roles: HOSTS, requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson<SessionBody & { id?: string }>(req);
    if (body instanceof NextResponse) return body;

    const session = await prisma.pTMSession.findFirst({
        where: { id: String(body.id ?? ''), schoolId: auth.schoolId as string },
        include: { bookings: { where: { status: 'BOOKED' }, orderBy: { startTime: 'asc' } }, teacher: { select: { firstName: true, lastName: true } } },
    });
    if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    if (session.teacherId !== auth.userId && !canManageSchool(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const c = checkSession(body);
    if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });

    const plan = rescheduleBookings(
        { start: session.startTime, slotMinutes: session.slotDuration },
        { start: c.start, end: c.end, slotMinutes: c.slot },
        session.bookings.map((b) => ({ id: b.id, start: b.startTime })),
    );

    await prisma.$transaction(async (tx) => {
        // Free every slot first so the unique (session, start) index never clashes mid-way.
        if (session.bookings.length) {
            await tx.pTMBooking.updateMany({ where: { id: { in: session.bookings.map((b) => b.id) } }, data: { startTime: new Date(0), endTime: new Date(0) } });
            for (const [i, b] of session.bookings.entries()) {
                await tx.pTMBooking.update({ where: { id: b.id }, data: { startTime: new Date(i + 1), endTime: new Date(i + 1) } });
            }
        }
        await tx.pTMSession.update({
            where: { id: session.id },
            data: { date: c.start, startTime: c.start, endTime: c.end, slotDuration: c.slot, location: c.location, note: c.note },
        });
        for (const m of plan.moved) await tx.pTMBooking.update({ where: { id: m.id }, data: { startTime: m.start, endTime: m.end } });
        for (const [i, id] of plan.cancelled.entries()) {
            // Cancelled bookings get a time outside the session so the slot can be booked again.
            await tx.pTMBooking.update({ where: { id }, data: { status: 'CANCELLED', startTime: new Date(c.start.getTime() - (i + 1) * 1000), endTime: new Date(c.start.getTime() - (i + 1) * 1000) } });
        }
    }, { timeout: 20000, maxWait: 10000 });

    const teacher = `${session.teacher.firstName} ${session.teacher.lastName}`;
    const byId = new Map(session.bookings.map((b) => [b.id, b]));
    await createNotifications([
        ...plan.moved.map((m) => ({
            userId: byId.get(m.id)!.parentId,
            title: 'Meeting moved',
            message: `Your meeting with ${teacher} is now on ${formatLongDay(m.start)} at ${formatTime(m.start)}${c.location ? ` (${c.location})` : ''}.`,
            type: 'SYSTEM' as const,
            link: '/dashboard/parent/meetings',
        })),
        ...plan.cancelled.map((id) => ({
            userId: byId.get(id)!.parentId,
            title: 'Meeting cancelled',
            message: `${teacher} changed the meeting times and your slot no longer fits. Please book a new slot.`,
            type: 'SYSTEM' as const,
            link: '/dashboard/parent/meetings',
        })),
    ]);
    await writeAuditLog({ schoolId: auth.schoolId, userId: auth.userId, action: 'RESCHEDULE_PTM_SESSION', entity: 'PTM', entityId: session.id, details: { moved: plan.moved.length, cancelled: plan.cancelled.length } });
    return NextResponse.json({ ok: true, moved: plan.moved.length, cancelled: plan.cancelled.length });
}

/**
 * PATCH: book or change a booking.
 * Parent: { sessionId, learnerId, startTime } books a slot.
 * Staff: { bookingId, status: COMPLETED | NOSHOW | BOOKED } records how the meeting went.
 */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const body = await readJson<{ sessionId?: string; learnerId?: string; startTime?: string; bookingId?: string; status?: string }>(req);
    if (body instanceof NextResponse) return body;
    const schoolId = auth.schoolId as string;

    try {
        if (isStaffRole(auth.role) && body.bookingId) {
            if (!['COMPLETED', 'NOSHOW', 'BOOKED'].includes(String(body.status))) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
            const booking = await prisma.pTMBooking.findFirst({ where: { id: body.bookingId, session: { schoolId } }, include: { session: { select: { teacherId: true } } } });
            if (!booking) return NextResponse.json({ error: 'Not found' }, { status: 404 });
            if (booking.session.teacherId !== auth.userId && !canManageSchool(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            await prisma.pTMBooking.update({ where: { id: booking.id }, data: { status: body.status as 'COMPLETED' | 'NOSHOW' | 'BOOKED' } });
            return NextResponse.json({ ok: true });
        }

        if (auth.role !== 'PARENT') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const children = await parentChildren(auth);
        const child = children.find((c) => c.id === body.learnerId);
        if (!child) return NextResponse.json({ error: 'Choose which child the meeting is about' }, { status: 400 });

        const session = await prisma.pTMSession.findFirst({ where: { id: String(body.sessionId ?? ''), schoolId } });
        if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 });

        const start = new Date(String(body.startTime));
        const offset = start.getTime() - session.startTime.getTime();
        const slotMs = session.slotDuration * 60_000;
        if (Number.isNaN(start.getTime()) || offset < 0 || offset % slotMs !== 0 || start.getTime() + slotMs > session.endTime.getTime()) {
            return NextResponse.json({ error: 'That is not one of the session’s slots' }, { status: 400 });
        }
        if (start < new Date()) return NextResponse.json({ error: 'That slot has already passed' }, { status: 400 });

        const already = await prisma.pTMBooking.findFirst({ where: { sessionId: session.id, learnerId: child.id, status: 'BOOKED' } });
        if (already) return NextResponse.json({ error: `${child.user.firstName} already has a slot with this teacher. Cancel it first to choose another.` }, { status: 409 });

        const booking = await prisma.pTMBooking.create({
            data: { sessionId: session.id, learnerId: child.id, parentId: auth.userId, startTime: start, endTime: new Date(start.getTime() + slotMs) },
        });

        const parent = await prisma.user.findUnique({ where: { id: auth.userId }, select: { firstName: true, lastName: true } });
        await createNotification({
            userId: session.teacherId,
            title: 'New meeting booking',
            message: `${parent?.firstName ?? 'A parent'} ${parent?.lastName ?? ''} booked ${formatTime(start)} on ${formatLongDay(start)} about ${child.user.firstName} ${child.user.lastName}.`,
            type: 'SYSTEM',
            link: '/dashboard/teacher/meetings',
        });
        return NextResponse.json(booking);
    } catch (error) {
        if ((error as { code?: string }).code === 'P2002') return NextResponse.json({ error: 'Someone has just booked that slot. Please choose another.' }, { status: 409 });
        console.error('PTM PATCH error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/**
 * DELETE ?sessionId= : the host (or a leader) cancels the whole session; parents are told.
 * DELETE ?bookingId= : a parent cancels their own booking, or the host cancels one booking.
 */
export async function DELETE(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { searchParams } = new URL(req.url);
    const schoolId = auth.schoolId as string;
    const reason = searchParams.get('reason')?.trim().slice(0, 300);

    const sessionId = searchParams.get('sessionId');
    if (sessionId) {
        if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        const session = await prisma.pTMSession.findFirst({
            where: { id: sessionId, schoolId },
            include: { bookings: { where: { status: 'BOOKED' } }, teacher: { select: { firstName: true, lastName: true } } },
        });
        if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 });
        if (session.teacherId !== auth.userId && !canManageSchool(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const teacher = `${session.teacher.firstName} ${session.teacher.lastName}`;
        await prisma.$transaction([
            prisma.pTMBooking.deleteMany({ where: { sessionId: session.id } }),
            prisma.pTMSession.delete({ where: { id: session.id } }),
        ]);
        await createNotifications(session.bookings.map((b) => ({
            userId: b.parentId,
            title: 'Meeting cancelled',
            message: `${teacher} cancelled the meetings on ${formatLongDay(session.startTime)}. Your ${formatTime(b.startTime)} slot is cancelled.${reason ? ` Reason: ${reason}` : ''}`,
            type: 'SYSTEM' as const,
            link: '/dashboard/parent/meetings',
        })));
        await writeAuditLog({ schoolId, userId: auth.userId, action: 'DELETE_PTM_SESSION', entity: 'PTM', entityId: session.id, details: { bookings: session.bookings.length } });
        return NextResponse.json({ ok: true, notified: session.bookings.length });
    }

    const bookingId = searchParams.get('bookingId');
    if (!bookingId) return NextResponse.json({ error: 'sessionId or bookingId required' }, { status: 400 });
    const booking = await prisma.pTMBooking.findFirst({
        where: { id: bookingId, session: { schoolId } },
        include: {
            session: { select: { teacherId: true } },
            learner: { select: { user: { select: { firstName: true, lastName: true } } } },
            parent: { select: { firstName: true, lastName: true } },
        },
    });
    if (!booking) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const isParent = booking.parentId === auth.userId;
    const isHost = isStaffRole(auth.role) && (booking.session.teacherId === auth.userId || canManageSchool(auth.role));
    if (!isParent && !isHost) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    // Delete, so the slot can be booked again (each slot holds one booking).
    await prisma.pTMBooking.delete({ where: { id: booking.id } });
    const child = `${booking.learner.user.firstName} ${booking.learner.user.lastName}`;
    await createNotification(isParent
        ? { userId: booking.session.teacherId, title: 'Meeting cancelled', message: `${booking.parent.firstName} ${booking.parent.lastName} cancelled the ${formatTime(booking.startTime)} meeting about ${child}.`, type: 'SYSTEM', link: '/dashboard/teacher/meetings' }
        : { userId: booking.parentId, title: 'Meeting cancelled', message: `Your ${formatTime(booking.startTime)} meeting on ${formatLongDay(booking.startTime)} about ${child} was cancelled by the teacher.${reason ? ` Reason: ${reason}` : ''} You can book another slot.`, type: 'SYSTEM', link: '/dashboard/parent/meetings' });
    return NextResponse.json({ ok: true });
}
