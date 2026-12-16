import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog, type AuthContext } from '@/lib/api-auth';
import { canManageAnnouncements, canManageSchool, isStaffRole } from '@/lib/permissions';
import { getStaffContext } from '@/lib/staff-context';
import {
    canTarget,
    classNamesFor,
    describeTarget,
    parseTarget,
    resolveAudience,
    targetFromAnnouncement,
    targetIncludes,
} from '@/lib/audience';
import { deliverAnnouncement, maybePublishDue } from '@/lib/announcement-delivery';
import { parseChannel, parseKind, usesWhatsApp } from '@/lib/whatsapp/rules';
import { whatsappAvailable } from '@/lib/whatsapp/service';

/** Who is reading: their kind, and the grades and classes that apply to them. */
async function viewerFor(auth: AuthContext) {
    if (isStaffRole(auth.role)) return { kind: 'STAFF' as const, grades: [], classIds: [] };
    if (auth.role === 'LEARNER') {
        const learner = await prisma.learnerProfile.findUnique({
            where: { userId: auth.userId },
            select: { grade: true, classId: true, class: { select: { grade: true } } },
        });
        return {
            kind: 'LEARNER' as const,
            grades: learner ? [learner.class?.grade ?? learner.grade] : [],
            classIds: learner?.classId ? [learner.classId] : [],
        };
    }
    if (auth.role === 'PARENT') {
        const parent = await prisma.parentProfile.findUnique({ where: { userId: auth.userId }, select: { learnerIds: true } });
        const learners = await prisma.learnerProfile.findMany({
            where: { id: { in: parent?.learnerIds ?? [] }, user: { schoolId: auth.schoolId as string } },
            select: { grade: true, classId: true, class: { select: { grade: true } } },
        });
        return {
            kind: 'PARENT' as const,
            grades: [...new Set(learners.map((l) => l.class?.grade ?? l.grade))],
            classIds: learners.map((l) => l.classId).filter((c): c is string => !!c),
        };
    }
    return null;
}

export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const viewer = await viewerFor(auth);
    if (!viewer) return NextResponse.json([]);

    await maybePublishDue();
    const now = new Date();
    const leader = canManageSchool(auth.role);
    const items = await prisma.announcement.findMany({
        where: {
            schoolId: auth.schoolId as string,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            // Scheduled and cancelled ones only for their author and school leaders.
            AND: [
                viewer.kind === 'STAFF'
                    ? { OR: [{ status: 'PUBLISHED' }, { authorId: auth.userId }, ...(leader ? [{ status: { in: ['SCHEDULED', 'CANCELLED'] } }] : [])] }
                    : { status: 'PUBLISHED' },
            ],
        },
        include: {
            author: { select: { id: true, firstName: true, lastName: true, role: true } },
            class: { select: { name: true } },
        },
        orderBy: { publishedAt: 'desc' },
        take: 300,
    });

    // Staff see everything sent in the school (so they know what parents were told); others only what is for them.
    const visible = items
        .map((a) => ({ a, target: targetFromAnnouncement(a) }))
        .filter(({ target }) => targetIncludes(target, viewer) || viewer.kind === 'STAFF')
        .slice(0, 50);

    const classNames = await classNamesFor(auth.schoolId as string, [...new Set(visible.flatMap(({ target }) => target.classIds))]);

    // Delivery figures for the people who sent them (author and leaders), live from WhatsApp statuses.
    const mine = visible.filter(({ a }) => leader || a.authorId === auth.userId).map(({ a }) => a.id);
    const delivery = new Map<string, Record<string, number>>();
    if (mine.length) {
        const rows = await prisma.whatsAppDelivery.groupBy({
            by: ['announcementId', 'status'],
            where: { schoolId: auth.schoolId as string, announcementId: { in: mine } },
            _count: { _all: true },
        });
        for (const r of rows) {
            if (!r.announcementId) continue;
            const m = delivery.get(r.announcementId) ?? {};
            m[r.status] = r._count._all;
            delivery.set(r.announcementId, m);
        }
    }

    return NextResponse.json(
        visible.map(({ a, target }) => {
            const own = leader || a.authorId === auth.userId;
            return {
                ...a,
                stats: own ? a.stats : null,
                whatsapp: own ? delivery.get(a.id) ?? null : null,
                audienceLabel: describeTarget(target, classNames),
                target,
                canDelete: own,
            };
        }),
    );
}

export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    if (!canManageAnnouncements(auth)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await readJson<{
        title?: string;
        content?: string;
        audience?: string;
        group?: string;
        scope?: string;
        grade?: string;
        grades?: string[];
        classId?: string;
        classIds?: string[];
        expiresAt?: string;
        channel?: string;
        kind?: string;
        scheduledFor?: string;
        confirmDuplicate?: boolean;
    }>(req);
    if (body instanceof NextResponse) return body;

    if (!body.title?.trim() || !body.content?.trim()) {
        return NextResponse.json({ error: 'Title and message are required' }, { status: 400 });
    }

    // Older clients sent audience PARENTS / LEARNERS / GRADE / CLASS.
    const legacy = body.audience;
    const parsed = parseTarget({
        group: body.group ?? (legacy === 'PARENTS' ? 'PARENTS' : legacy === 'LEARNERS' ? 'LEARNERS' : 'ALL'),
        scope: body.scope ?? (legacy === 'GRADE' || legacy === 'CLASS' ? legacy : 'SCHOOL'),
        grades: body.grades,
        grade: body.grade,
        classIds: body.classIds,
        classId: body.classId,
    });
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const target = parsed.target;

    if (target.classIds.length) {
        const found = await prisma.class.count({ where: { schoolId: auth.schoolId as string, id: { in: target.classIds } } });
        if (found !== target.classIds.length) return NextResponse.json({ error: 'Class not found' }, { status: 400 });
    }

    if (!canManageSchool(auth.role)) {
        const ctx = await getStaffContext(auth);
        const denied = canTarget(auth.role, ctx, target);
        if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    }

    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
        return NextResponse.json({ error: 'Invalid end date' }, { status: 400 });
    }

    const channel = parseChannel(body.channel);
    const kind = parseKind(body.kind);
    if (usesWhatsApp(channel) && !(await whatsappAvailable(auth.schoolId as string))) {
        return NextResponse.json({ error: 'WhatsApp is not connected for this school. Send it in the app, or connect WhatsApp in settings.' }, { status: 400 });
    }

    let scheduledFor: Date | null = null;
    if (body.scheduledFor) {
        scheduledFor = new Date(body.scheduledFor);
        if (Number.isNaN(scheduledFor.getTime())) return NextResponse.json({ error: 'Invalid send time' }, { status: 400 });
        if (scheduledFor.getTime() < Date.now() + 60_000) scheduledFor = null; // "now" or the past: send now
        else if (scheduledFor.getTime() > Date.now() + 90 * 86_400_000) {
            return NextResponse.json({ error: 'You can schedule up to 90 days ahead' }, { status: 400 });
        }
        if (scheduledFor && expiresAt && expiresAt <= scheduledFor) {
            return NextResponse.json({ error: 'The end date must be after the send time' }, { status: 400 });
        }
    }

    // The same announcement twice in ten minutes is almost always a double click or a resend by mistake.
    if (!body.confirmDuplicate) {
        const dup = await prisma.announcement.findFirst({
            where: {
                schoolId: auth.schoolId as string,
                authorId: auth.userId,
                title: body.title.trim(),
                content: body.content.trim(),
                status: { not: 'CANCELLED' },
                OR: [{ publishedAt: { gte: new Date(Date.now() - 10 * 60_000) } }, { status: 'SCHEDULED' }],
            },
            select: { id: true },
        });
        if (dup) {
            return NextResponse.json(
                { error: 'You sent this same announcement a few minutes ago (or it is already scheduled). Send it again anyway?', duplicate: true },
                { status: 409 },
            );
        }
    }

    const item = await prisma.announcement.create({
        data: {
            schoolId: auth.schoolId!,
            authorId: auth.userId,
            title: body.title.trim(),
            content: body.content.trim(),
            audience: target.scope,
            recipientGroup: target.group,
            grades: target.grades,
            classIds: target.classIds,
            grade: target.grades[0] ?? null,
            classId: target.classIds[0] ?? null,
            expiresAt,
            channel,
            kind,
            status: scheduledFor ? 'SCHEDULED' : 'PUBLISHED',
            scheduledFor,
            publishedAt: scheduledFor ?? new Date(),
        },
    });

    const classNames = await classNamesFor(auth.schoolId as string, target.classIds);
    const label = describeTarget(target, classNames);

    let recipients: number;
    let stats: Awaited<ReturnType<typeof deliverAnnouncement>>['stats'] = undefined;
    if (scheduledFor) {
        recipients = (await resolveAudience(auth.schoolId!, target)).filter((id) => id !== auth.userId).length;
    } else {
        const result = await deliverAnnouncement(item.id, { strictLimit: true });
        if (result.error || !result.stats) {
            await prisma.announcement.delete({ where: { id: item.id } });
            return NextResponse.json({ error: result.error ?? 'Could not send' }, { status: 400 });
        }
        stats = result.stats;
        recipients = result.stats.recipients;
    }

    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: scheduledFor ? 'SCHEDULE_ANNOUNCEMENT' : 'CREATE_ANNOUNCEMENT',
        entity: 'ANNOUNCEMENT',
        entityId: item.id,
        details: { title: item.title, audience: label, recipients, channel, kind, scheduledFor: scheduledFor?.toISOString() ?? null },
    });

    return NextResponse.json({ ...item, audienceLabel: label, recipients, stats });
}

/** Scheduled announcements: { id, action: 'CANCEL' | 'SEND_NOW' }. Author or a school leader. */
export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const body = await readJson<{ id?: string; action?: string }>(req);
    if (body instanceof NextResponse) return body;
    const item = await prisma.announcement.findFirst({
        where: { id: body.id ?? '', schoolId: auth.schoolId as string },
        select: { id: true, authorId: true, status: true, title: true },
    });
    if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (item.authorId !== auth.userId && !canManageSchool(auth.role)) {
        return NextResponse.json({ error: 'Only the author or a school leader can change this' }, { status: 403 });
    }
    if (item.status !== 'SCHEDULED') return NextResponse.json({ error: 'Only scheduled announcements can be changed' }, { status: 400 });

    if (body.action === 'CANCEL') {
        await prisma.announcement.updateMany({ where: { id: item.id, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });
    } else if (body.action === 'SEND_NOW') {
        const claim = await prisma.announcement.updateMany({
            where: { id: item.id, status: 'SCHEDULED' },
            data: { status: 'PUBLISHED', publishedAt: new Date(), scheduledFor: null },
        });
        if (!claim.count) return NextResponse.json({ error: 'It has already been sent' }, { status: 409 });
        await deliverAnnouncement(item.id);
    } else {
        return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
    }
    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: body.action === 'CANCEL' ? 'CANCEL_ANNOUNCEMENT' : 'SEND_ANNOUNCEMENT_NOW',
        entity: 'ANNOUNCEMENT',
        entityId: item.id,
        details: { title: item.title },
    });
    return NextResponse.json({ ok: true });
}

/** Delete an announcement: its author or a school leader. ?id= */
export async function DELETE(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!isStaffRole(auth.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const item = await prisma.announcement.findFirst({
        where: { id, schoolId: auth.schoolId as string },
        select: { id: true, authorId: true, title: true },
    });
    if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (item.authorId !== auth.userId && !canManageSchool(auth.role)) {
        return NextResponse.json({ error: 'Only the author or a school leader can delete this' }, { status: 403 });
    }

    await prisma.announcement.delete({ where: { id: item.id } });
    await writeAuditLog({
        schoolId: auth.schoolId,
        userId: auth.userId,
        action: 'DELETE_ANNOUNCEMENT',
        entity: 'ANNOUNCEMENT',
        entityId: item.id,
        details: { title: item.title },
    });
    return NextResponse.json({ ok: true });
}
