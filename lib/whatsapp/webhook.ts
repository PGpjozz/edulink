import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { schoolParentIds } from '@/lib/parent-links';
import { decryptSecret } from './config';
import { markRead, sendText } from './graph';
import { consentKeyword, mapWebhookStatus, nextStatus, normalizePhone, formatPhone, templateValue } from './rules';

/* Shapes of Meta's WhatsApp webhook payload (only the parts used). */
type WaMedia = { id: string; mime_type?: string; caption?: string; filename?: string };
type WaInbound = {
    id: string;
    from: string;
    timestamp?: string;
    type: string;
    text?: { body: string };
    button?: { text: string };
    interactive?: { button_reply?: { title: string }; list_reply?: { title: string } };
    image?: WaMedia;
    document?: WaMedia;
    audio?: WaMedia;
    video?: WaMedia;
    sticker?: WaMedia;
    location?: { latitude: number; longitude: number; name?: string };
    context?: { id?: string };
};
type WaStatus = { id: string; status: string; timestamp?: string; recipient_id?: string; errors?: { code?: number; title?: string; message?: string }[] };
type WaValue = {
    metadata?: { phone_number_id?: string; display_phone_number?: string };
    contacts?: { wa_id: string; profile?: { name?: string } }[];
    messages?: WaInbound[];
    statuses?: WaStatus[];
    event?: string;
    message_template_name?: string;
    message_template_language?: string;
    message_template_id?: number | string;
    reason?: string;
};
export type WaWebhook = { object?: string; entry?: { id: string; changes?: { field: string; value: WaValue }[] }[] };

/** Records an event id; false if it was already handled (Meta retries and duplicates webhooks). */
async function firstTime(id: string, schoolId: string | null, kind: string, summary?: string): Promise<boolean> {
    try {
        await prisma.whatsAppWebhookEvent.create({ data: { id: id.slice(0, 250), schoolId, kind, summary: summary?.slice(0, 500) } });
        return true;
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
        throw e;
    }
}

export async function processWebhook(payload: WaWebhook): Promise<{ statuses: number; messages: number; ignored: number }> {
    const counts = { statuses: 0, messages: 0, ignored: 0 };
    if (payload.object !== 'whatsapp_business_account') return counts;

    for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
            const value = change.value ?? {};
            if (change.field === 'message_template_status_update') {
                await templateUpdate(entry.id, value);
                continue;
            }
            if (change.field !== 'messages') { counts.ignored++; continue; }

            const phoneNumberId = value.metadata?.phone_number_id;
            const integration = phoneNumberId
                ? await prisma.whatsAppIntegration.findUnique({ where: { phoneNumberId } })
                : null;
            // A number no school has connected (or one that was disconnected): nothing to store.
            if (!integration || integration.status === 'DISCONNECTED') { counts.ignored++; continue; }

            for (const s of value.statuses ?? []) {
                if (await applyStatus(integration.schoolId, s)) counts.statuses++;
            }
            for (const m of value.messages ?? []) {
                const name = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
                if (await inbound(integration, m, name)) counts.messages++;
            }
        }
    }
    return counts;
}

async function applyStatus(schoolId: string, s: WaStatus): Promise<boolean> {
    const status = mapWebhookStatus(s.status);
    if (!status || !s.id) return false;
    if (!(await firstTime(`status:${s.id}:${s.status}`, schoolId, 'STATUS'))) return false;

    // Only deliveries of this school: a status can never touch another school's rows.
    const d = await prisma.whatsAppDelivery.findFirst({ where: { waMessageId: s.id, schoolId } });
    if (!d) return false;
    const next = nextStatus(d.status, status);
    if (next === d.status) return false;
    const at = s.timestamp ? new Date(Number(s.timestamp) * 1000) : new Date();
    const err = s.errors?.[0];
    const error = next === 'FAILED' ? `${err?.title ?? 'Not delivered'}${err?.code ? ` (code ${err.code})` : ''}` : d.error;

    await prisma.whatsAppDelivery.update({
        where: { id: d.id },
        data: {
            status: next,
            error,
            ...(next === 'DELIVERED' ? { deliveredAt: at } : {}),
            ...(next === 'READ' ? { readAt: at, deliveredAt: d.deliveredAt ?? at } : {}),
        },
    });
    if (d.messageId) {
        const msg = await prisma.message.update({
            where: { id: d.messageId },
            data: { waStatus: next, waError: next === 'FAILED' ? error : null },
            select: { channel: true, senderId: true, content: true, sender: { select: { firstName: true, lastName: true } } },
        });
        // WhatsApp-only and WhatsApp could not deliver it: tell them in the app instead.
        if (next === 'FAILED' && msg.channel === 'WHATSAPP') {
            await createNotification({
                userId: d.recipientId,
                title: 'New message',
                message: `${msg.sender.firstName} ${msg.sender.lastName}: ${templateValue(msg.content, 80)}`,
                type: 'SYSTEM',
                link: `/dashboard/messages?to=${msg.senderId}`,
            });
        }
    }
    return true;
}

function describeInbound(m: WaInbound): { text: string; attachments: { kind: string; name: string; mediaId: string; mimeType?: string }[] } {
    const media = m.image ?? m.document ?? m.audio ?? m.video ?? m.sticker;
    const kind = m.image ? 'image' : m.document ? 'document' : m.audio ? 'audio' : m.video ? 'video' : m.sticker ? 'image' : null;
    const attachments = media && kind
        ? [{ kind, name: media.filename ?? `${kind}${media.mime_type ? `.${media.mime_type.split('/')[1]?.split(';')[0]}` : ''}`, mediaId: media.id, mimeType: media.mime_type }]
        : [];
    const text =
        m.text?.body ??
        m.button?.text ??
        m.interactive?.button_reply?.title ??
        m.interactive?.list_reply?.title ??
        media?.caption ??
        (m.location ? `📍 Location: https://maps.google.com/?q=${m.location.latitude},${m.location.longitude}${m.location.name ? ` (${m.location.name})` : ''}` : '');
    return { text: text || (kind ? `[${kind}]` : `[${m.type} message]`), attachments };
}

/** The parent at this school whose number this is (consent number first, then profile number). */
async function findParent(schoolId: string, waId: string): Promise<string | null> {
    const ids = await schoolParentIds(schoolId);
    if (!ids.length) return null;
    const [consents, users] = await Promise.all([
        prisma.whatsAppConsent.findMany({ where: { schoolId, userId: { in: ids }, phone: { not: null } }, select: { userId: true, phone: true } }),
        prisma.user.findMany({ where: { id: { in: ids }, isActive: true, phoneNumber: { not: null } }, select: { id: true, phoneNumber: true } }),
    ]);
    const matches = new Set<string>();
    for (const c of consents) if (normalizePhone(c.phone) === waId) matches.add(c.userId);
    for (const u of users) if (normalizePhone(u.phoneNumber) === waId) matches.add(u.id);
    if (matches.size <= 1) return [...matches][0] ?? null;
    // Shared number: the parent the school last wrote to on it.
    const last = await prisma.whatsAppDelivery.findFirst({
        where: { schoolId, toPhone: waId, recipientId: { in: [...matches] } },
        orderBy: { createdAt: 'desc' },
        select: { recipientId: true },
    });
    return last?.recipientId ?? [...matches][0];
}

/** Who a reply goes to: the staff member the parent is answering, else who last wrote to them, else a school leader. */
async function replyTarget(schoolId: string, parentId: string, contextId?: string): Promise<string | null> {
    if (contextId) {
        const d = await prisma.whatsAppDelivery.findFirst({ where: { schoolId, waMessageId: contextId, messageId: { not: null } }, select: { messageId: true } });
        if (d?.messageId) {
            const m = await prisma.message.findUnique({ where: { id: d.messageId }, select: { senderId: true } });
            if (m) return m.senderId;
        }
    }
    const lastWa = await prisma.whatsAppDelivery.findFirst({
        where: { schoolId, recipientId: parentId, source: 'MESSAGE', messageId: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { messageId: true },
    });
    if (lastWa?.messageId) {
        const m = await prisma.message.findUnique({ where: { id: lastWa.messageId }, select: { senderId: true } });
        if (m) return m.senderId;
    }
    const lastMsg = await prisma.message.findFirst({
        where: { schoolId, recipientId: parentId, sender: { role: { notIn: ['PARENT', 'LEARNER'] } } },
        orderBy: { createdAt: 'desc' },
        select: { senderId: true },
    });
    if (lastMsg) return lastMsg.senderId;
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { ownerId: true } });
    const leader = await prisma.user.findFirst({
        where: { schoolId, isActive: true, deletedAt: null, role: { in: ['PRINCIPAL', 'SCHOOL_ADMIN'] } },
        orderBy: { role: 'asc' },
        select: { id: true },
    });
    return leader?.id ?? school?.ownerId ?? null;
}

type Integration = { schoolId: string; phoneNumberId: string; accessTokenEnc: string };

async function inbound(integration: Integration, m: WaInbound, profileName?: string): Promise<boolean> {
    const schoolId = integration.schoolId;
    if (!m.id || !m.from) return false;
    if (m.type === 'reaction' || m.type === 'unsupported' || m.type === 'system') return false;
    const { text, attachments } = describeInbound(m);

    const parentId = await findParent(schoolId, m.from);
    if (!parentId) {
        await firstTime(`msg:${m.id}`, schoolId, 'UNMATCHED', `${formatPhone(m.from)}${profileName ? ` (${profileName})` : ''}: ${text.slice(0, 200)}`);
        return false;
    }
    if (!(await firstTime(`msg:${m.id}`, schoolId, 'MESSAGE'))) return false;

    let token: string | null = null;
    try { token = decryptSecret(integration.accessTokenEnc); } catch { token = null; }

    // STOP / START: change consent and confirm (allowed, because the parent just wrote).
    const keyword = m.type === 'text' ? consentKeyword(text) : null;
    if (keyword) {
        const optedIn = keyword === 'START';
        await prisma.whatsAppConsent.upsert({
            where: { schoolId_userId: { schoolId, userId: parentId } },
            create: { schoolId, userId: parentId, optedIn, phone: m.from, source: 'WHATSAPP', ...(optedIn ? { optedInAt: new Date() } : { optedOutAt: new Date() }) },
            update: { optedIn, source: 'WHATSAPP', ...(optedIn ? { optedInAt: new Date(), optedOutAt: null } : { optedOutAt: new Date() }) },
        });
        if (token) {
            const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
            const reply = optedIn
                ? `You will now get WhatsApp messages from ${school?.name ?? 'the school'}. Reply STOP at any time to turn them off.`
                : `You will no longer get WhatsApp messages from ${school?.name ?? 'the school'}. You will still see everything in BrightCampus. Reply START to turn them on again.`;
            try { await sendText(integration.phoneNumberId, token, m.from, reply); } catch (e) { console.error('WhatsApp consent reply failed', e); }
        }
    }

    const recipientId = await replyTarget(schoolId, parentId, m.context?.id);
    if (!recipientId) return false;

    const createdAt = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
    try {
        await prisma.message.create({
            data: {
                schoolId,
                senderId: parentId,
                recipientId,
                subject: 'WhatsApp',
                content: text.slice(0, 5000),
                channel: 'WHATSAPP',
                waMessageId: m.id,
                waStatus: 'DELIVERED',
                attachments: attachments.length ? attachments : undefined,
                createdAt: createdAt > new Date() ? new Date() : createdAt,
            },
        });
    } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false;
        throw e;
    }
    const parent = await prisma.user.findUnique({ where: { id: parentId }, select: { firstName: true, lastName: true } });
    await createNotification({
        userId: recipientId,
        title: 'WhatsApp reply',
        message: `${parent ? `${parent.firstName} ${parent.lastName}` : 'A parent'}: ${templateValue(text, 80)}`,
        type: 'SYSTEM',
        link: `/dashboard/messages?to=${parentId}`,
    });
    if (token) await markRead(integration.phoneNumberId, token, m.id);
    return true;
}

async function templateUpdate(wabaId: string, value: WaValue) {
    if (!value.message_template_name || !value.event) return;
    const integration = await prisma.whatsAppIntegration.findFirst({ where: { wabaId }, select: { schoolId: true } });
    if (!integration) return;
    const status = String(value.event).toUpperCase();
    await prisma.whatsAppTemplate.updateMany({
        where: {
            schoolId: integration.schoolId,
            name: value.message_template_name,
            ...(value.message_template_language ? { language: value.message_template_language } : {}),
        },
        data: { status, rejectedReason: status === 'REJECTED' ? value.reason ?? null : null },
    });
}
