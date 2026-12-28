import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canMessage } from '@/lib/messaging';
import { createNotification, createNotifications } from '@/lib/notifications';
import { haveTalked, messagingDirectory } from '@/lib/directory';
import { canManageSchool, isStaffRole } from '@/lib/permissions';
import { getStaffContext } from '@/lib/staff-context';
import { canTarget, classNamesFor, describeTarget, parseTarget, resolveAudience } from '@/lib/audience';
import { checkMessageAttachment } from '@/lib/message-files';
import { parseChannel, usesInApp, usesWhatsApp, type Channel } from '@/lib/whatsapp/rules';
import { kickDispatch, queueMessagesForWhatsApp, SKIP_REASONS, whatsappAvailable, type SkipReason } from '@/lib/whatsapp/service';

type Attachment = { kind: 'image' | 'document' | 'link'; name: string; url: string };

/** Up to 5 files the sender uploaded (or web links), as { name, url }. */
function parseAttachments(raw: unknown, schoolId: string, userId: string): { ok: true; list: Attachment[] } | { ok: false; error: string } {
    if (raw == null) return { ok: true, list: [] };
    if (!Array.isArray(raw) || raw.length > 5) return { ok: false, error: 'Attach at most 5 files' };
    const list: Attachment[] = [];
    for (const item of raw as { name?: unknown; url?: unknown }[]) {
        const link = checkMessageAttachment(item?.url, schoolId, userId);
        if (!link.ok) return { ok: false, error: link.error };
        const name = String(item?.name ?? 'Attachment').slice(0, 200);
        const kind = link.url.startsWith('/api/files') ? (/\.(png|jpe?g|gif|webp|heic)$/i.test(name) ? 'image' : 'document') : 'link';
        list.push({ kind, name, url: link.url });
    }
    return { ok: true, list };
}

function skipSummary(skipped: Partial<Record<SkipReason, number>>) {
    return Object.entries(skipped).map(([k, n]) => ({ reason: SKIP_REASONS[k as SkipReason] ?? k, count: n ?? 0 }));
}

const MAX_GROUP = 3000;
const MAX_LENGTH = 5000;

const userSelect = { id: true, firstName: true, lastName: true, role: true } as const;

export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const unreadOnly = searchParams.get('unreadOnly') === 'true';

    try {
        const query: Prisma.MessageWhereInput = { schoolId: auth.schoolId as string };

        if (userId) {
            const otherUser = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
            if (!otherUser || !canMessage(auth.role, otherUser.role)) {
                return new NextResponse('User not found', { status: 404 });
            }
            // A person in the user's directory, or someone they have written to before here.
            const reachable = (await messagingDirectory(auth)).some((e) => e.id === userId) ||
                (await haveTalked(auth.schoolId as string, auth.userId, userId));
            if (!reachable) return new NextResponse('Forbidden', { status: 403 });

            query.OR = [
                { senderId: auth.userId, recipientId: userId },
                { senderId: userId, recipientId: auth.userId },
            ];
        } else {
            query.OR = [{ recipientId: auth.userId }, { senderId: auth.userId }];
        }

        if (unreadOnly) {
            query.recipientId = auth.userId;
            query.readAt = null;
        }

        const messages = await prisma.message.findMany({
            where: query,
            include: { sender: { select: userSelect }, recipient: { select: userSelect } },
            orderBy: { createdAt: userId ? 'asc' : 'desc' },
            take: userId ? 500 : 1000,
        });

        return NextResponse.json(messages);
    } catch (error) {
        console.error('Messaging GET Error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

/**
 * Send a message. Body: { recipientId, subject?, content } for one person, or
 * { target: { group, scope, grades, classIds }, subject?, content } for a group (staff only).
 * A group message reaches each person as their own conversation, so replies stay private.
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<{
            recipientId?: string;
            subject?: string;
            content?: string;
            target?: unknown;
            channel?: string;
            attachments?: unknown;
            confirmDuplicate?: boolean;
        }>(req);
        if (body instanceof NextResponse) return body;
        const content = String(body.content ?? '').trim();
        const subject = String(body.subject ?? '').trim().slice(0, 200) || 'General';
        const schoolId = auth.schoolId as string;

        const files = parseAttachments(body.attachments, schoolId, auth.userId);
        if (!files.ok) return new NextResponse(files.error, { status: 400 });
        const attachments = files.list;

        // Only staff choose WhatsApp; parents and learners write in the app (parents can also just reply on WhatsApp).
        let channel: Channel = isStaffRole(auth.role) ? parseChannel(body.channel) : 'IN_APP';
        if (usesWhatsApp(channel) && !(await whatsappAvailable(schoolId))) {
            return new NextResponse('WhatsApp is not connected for this school. Send it in the app instead.', { status: 400 });
        }

        if (!content && !attachments.length) return new NextResponse('Write a message', { status: 400 });
        if (content.length > MAX_LENGTH) return new NextResponse(`A message can be at most ${MAX_LENGTH} characters`, { status: 400 });

        const sender = await prisma.user.findUnique({ where: { id: auth.userId }, select: { firstName: true, lastName: true } });
        const senderName = sender ? `${sender.firstName} ${sender.lastName}` : 'Someone';
        const preview = content ? `${content.slice(0, 80)}${content.length > 80 ? '…' : ''}` : `📎 ${attachments.map((a) => a.name).join(', ')}`;

        if (body.target) {
            if (!isStaffRole(auth.role)) return new NextResponse('Only staff can message a group', { status: 403 });
            const parsed = parseTarget(body.target);
            if (!parsed.ok) return new NextResponse(parsed.error, { status: 400 });
            if (!canManageSchool(auth.role)) {
                const denied = canTarget(auth.role, await getStaffContext(auth), parsed.target);
                if (denied) return new NextResponse(denied, { status: 403 });
            }
            const recipientIds = (await resolveAudience(auth.schoolId as string, parsed.target)).filter((id) => id !== auth.userId);
            if (!recipientIds.length) return new NextResponse('Nobody is in that group', { status: 400 });
            if (recipientIds.length > MAX_GROUP) return new NextResponse(`That group has ${recipientIds.length} people; the most is ${MAX_GROUP}`, { status: 400 });

            const label = describeTarget(parsed.target, await classNamesFor(schoolId, parsed.target.classIds));
            const groupSubject = subject === 'General' ? label : subject;

            if (!body.confirmDuplicate) {
                const dup = await prisma.message.findFirst({
                    where: { schoolId, senderId: auth.userId, content, subject: groupSubject, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
                    select: { id: true },
                });
                if (dup) {
                    return NextResponse.json(
                        { error: 'You sent this same message to this group a few minutes ago. Send it again anyway?', duplicate: true },
                        { status: 409 },
                    );
                }
            }

            const now = new Date();
            const created = await prisma.message.createManyAndReturn({
                data: recipientIds.map((recipientId) => ({
                    senderId: auth.userId,
                    recipientId,
                    schoolId,
                    subject: groupSubject,
                    content,
                    channel,
                    attachments: attachments.length ? attachments : undefined,
                    createdAt: now,
                })),
                select: { id: true, recipientId: true },
            });

            let wa = { queued: 0, skipped: {} as Partial<Record<SkipReason, number>> };
            if (usesWhatsApp(channel)) {
                const roles = new Map(
                    (await prisma.user.findMany({ where: { id: { in: recipientIds } }, select: { id: true, role: true } })).map((u) => [u.id, u.role]),
                );
                wa = await queueMessagesForWhatsApp({
                    schoolId,
                    senderName,
                    content,
                    attachments,
                    messages: created.filter((m) => roles.get(m.recipientId) === 'PARENT'),
                });
                if (wa.queued) await kickDispatch(schoolId);
            }
            // In-app alert for everyone on in-app, and on WhatsApp-only for those WhatsApp will not reach.
            const waQueued = usesWhatsApp(channel)
                ? new Set((await prisma.message.findMany({ where: { id: { in: created.map((m) => m.id) }, waStatus: 'QUEUED' }, select: { recipientId: true } })).map((m) => m.recipientId))
                : new Set<string>();
            const notify = usesInApp(channel) ? recipientIds : recipientIds.filter((id) => !waQueued.has(id));
            await createNotifications(
                notify.map((userId) => ({
                    userId,
                    title: 'New message',
                    message: `${senderName}: ${preview}`,
                    type: 'SYSTEM' as const,
                    link: `/dashboard/messages?to=${auth.userId}`,
                })),
            );
            await writeAuditLog({
                schoolId: auth.schoolId,
                userId: auth.userId,
                action: 'SEND_GROUP_MESSAGE',
                entity: 'MESSAGE',
                entityId: auth.userId,
                details: { audience: label, recipients: recipientIds.length, channel, whatsapp: wa.queued },
            });
            return NextResponse.json({
                ok: true,
                sent: recipientIds.length,
                audience: label,
                whatsappQueued: wa.queued,
                whatsappSkipped: skipSummary(wa.skipped),
            });
        }

        const recipientId = body.recipientId;
        if (!recipientId) return new NextResponse('Choose who to send to', { status: 400 });
        if (recipientId === auth.userId) return new NextResponse('Cannot message self', { status: 400 });

        const recipient = await prisma.user.findFirst({
            where: { id: recipientId, isActive: true },
            select: { id: true, role: true },
        });
        if (!recipient || !canMessage(auth.role, recipient.role)) {
            return new NextResponse('Recipient not found', { status: 404 });
        }
        const reachable = (await messagingDirectory(auth)).some((e) => e.id === recipientId) ||
            (await haveTalked(auth.schoolId as string, auth.userId, recipientId));
        if (!reachable) return new NextResponse('You cannot message this person', { status: 403 });

        // WhatsApp reaches parents only; to anyone else the message goes in the app.
        if (usesWhatsApp(channel) && recipient.role !== 'PARENT') channel = 'IN_APP';

        if (!body.confirmDuplicate) {
            const dup = await prisma.message.findFirst({
                where: {
                    schoolId,
                    senderId: auth.userId,
                    recipientId,
                    content,
                    // Two different files sent one after the other, without text, are not a duplicate.
                    ...(attachments.length ? { attachments: { equals: attachments } } : {}),
                    createdAt: { gte: new Date(Date.now() - 30_000) },
                },
                select: { id: true },
            });
            if (dup) return NextResponse.json({ error: 'You just sent this message.', duplicate: true }, { status: 409 });
        }

        const created = await prisma.message.create({
            data: {
                senderId: auth.userId,
                recipientId,
                schoolId,
                subject,
                content,
                channel,
                attachments: attachments.length ? attachments : undefined,
            },
            select: { id: true },
        });

        let waQueued = false;
        if (usesWhatsApp(channel)) {
            const r = await queueMessagesForWhatsApp({ schoolId, senderName, content, attachments, messages: [{ id: created.id, recipientId }] });
            waQueued = r.queued > 0;
            if (waQueued) await kickDispatch(schoolId);
        }
        if (usesInApp(channel) || !waQueued) {
            await createNotification({
                userId: recipientId,
                title: 'New message',
                message: `${senderName}: ${preview}`,
                type: 'SYSTEM',
                link: `/dashboard/messages?to=${auth.userId}`,
            });
        }
        const message = await prisma.message.findUniqueOrThrow({
            where: { id: created.id },
            include: { sender: { select: userSelect }, recipient: { select: userSelect } },
        });

        await writeAuditLog({
            schoolId: auth.schoolId,
            userId: auth.userId,
            action: 'SEND_MESSAGE',
            entity: 'MESSAGE',
            entityId: message.id,
            details: { recipientId, channel },
        });

        return NextResponse.json(message);
    } catch (error) {
        console.error('Messaging POST Error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}

export async function PATCH(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;

    try {
        const body = await readJson<{ messageIds?: string[]; senderId?: string }>(req);
        if (body instanceof NextResponse) return body;

        const { messageIds, senderId } = body;

        if (senderId) {
            const result = await prisma.message.updateMany({
                where: { schoolId: auth.schoolId as string, senderId, recipientId: auth.userId, readAt: null },
                data: { readAt: new Date() },
            });
            return NextResponse.json({ updated: result.count });
        }

        if (!messageIds?.length) {
            return new NextResponse('Missing messageIds or senderId', { status: 400 });
        }

        const result = await prisma.message.updateMany({
            where: { id: { in: messageIds }, recipientId: auth.userId, readAt: null },
            data: { readAt: new Date() },
        });

        return NextResponse.json({ updated: result.count });
    } catch (error) {
        console.error('Messaging PATCH Error:', error);
        return new NextResponse('Internal Error', { status: 500 });
    }
}
