import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { schoolParentIds } from '@/lib/parent-links';
import { decryptSecret, whatsappSetupStatus } from './config';
import { GraphError, sendTemplate, sendText } from './graph';
import {
    checkMonthlyLimit,
    inServiceWindow,
    monthStart,
    normalizePhone,
    pickTemplate,
    templateParams,
    templateValue,
} from './rules';

/** Counted against the monthly limit: everything queued or sent, not failures that never left. */
const COUNTED = ['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ'];

/** Why someone did not get a WhatsApp message. */
export const SKIP_REASONS = {
    NOT_CONNECTED: 'WhatsApp is not connected for this school',
    NOT_PARENT: 'WhatsApp goes to parents only',
    NO_CONSENT: 'Has not agreed to WhatsApp messages',
    OPTED_OUT: 'Turned WhatsApp messages off',
    NO_NUMBER: 'No valid mobile number',
    NO_TEMPLATE: 'No approved WhatsApp template for this kind of message',
    LIMIT: "This month's WhatsApp limit is reached",
} as const;
export type SkipReason = keyof typeof SKIP_REASONS;

export async function getIntegration(schoolId: string) {
    return prisma.whatsAppIntegration.findUnique({ where: { schoolId } });
}

/** The school's connected integration with its decrypted token, or null. Server only. */
export async function activeIntegration(schoolId: string) {
    if (!whatsappSetupStatus().ready) return null;
    const row = await getIntegration(schoolId);
    if (!row || row.status !== 'CONNECTED') return null;
    try {
        return { ...row, token: decryptSecret(row.accessTokenEnc) };
    } catch (e) {
        console.error('WhatsApp token decrypt failed', schoolId, e);
        return null;
    }
}

/** Is WhatsApp usable at this school right now (for showing the channel choice)? */
export async function whatsappAvailable(schoolId: string): Promise<boolean> {
    if (!whatsappSetupStatus().ready) return false;
    const row = await prisma.whatsAppIntegration.findUnique({ where: { schoolId }, select: { status: true, monthlyLimit: true } });
    return row?.status === 'CONNECTED' && row.monthlyLimit > 0;
}

export async function monthlyUsage(schoolId: string, now = new Date()): Promise<number> {
    return prisma.whatsAppDelivery.count({
        where: { schoolId, createdAt: { gte: monthStart(now) }, status: { in: COUNTED } },
    });
}

/**
 * Who among these people can get WhatsApp from this school: parents linked to the school,
 * who agreed to it, with a valid number. Returns the number to use, or why not.
 */
export async function whatsappReach(schoolId: string, userIds: string[]) {
    const out = new Map<string, { phone: string } | { skip: SkipReason }>();
    if (!userIds.length) return out;
    const parentIds = new Set(await schoolParentIds(schoolId));
    const [users, consents] = await Promise.all([
        prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, role: true, phoneNumber: true, isActive: true } }),
        prisma.whatsAppConsent.findMany({ where: { schoolId, userId: { in: userIds } } }),
    ]);
    const consentBy = new Map(consents.map((c) => [c.userId, c]));
    for (const u of users) {
        if (u.role !== 'PARENT' || !u.isActive || !parentIds.has(u.id)) { out.set(u.id, { skip: 'NOT_PARENT' }); continue; }
        const c = consentBy.get(u.id);
        if (!c) { out.set(u.id, { skip: 'NO_CONSENT' }); continue; }
        if (!c.optedIn) { out.set(u.id, { skip: c.optedOutAt ? 'OPTED_OUT' : 'NO_CONSENT' }); continue; }
        const phone = normalizePhone(c.phone ?? u.phoneNumber);
        out.set(u.id, phone ? { phone } : { skip: 'NO_NUMBER' });
    }
    return out;
}

/** When this person last wrote to the school's WhatsApp number (opens the 24-hour window for free text). */
export async function lastInboundAt(schoolId: string, userId: string): Promise<Date | null> {
    const m = await prisma.message.findFirst({
        where: { schoolId, senderId: userId, channel: 'WHATSAPP', waMessageId: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
    });
    return m?.createdAt ?? null;
}

async function approvedTemplates(schoolId: string) {
    return prisma.whatsAppTemplate.findMany({
        where: { schoolId, status: 'APPROVED', purpose: { not: 'NONE' } },
        select: { name: true, language: true, paramCount: true, purpose: true, status: true },
    });
}

async function schoolName(schoolId: string) {
    return (await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }))?.name ?? 'School';
}

/** When each person last wrote to the school's WhatsApp number. */
async function lastInboundMap(schoolId: string, userIds: string[]) {
    const rows = await prisma.message.groupBy({
        by: ['senderId'],
        where: { schoolId, senderId: { in: userIds }, channel: 'WHATSAPP', waMessageId: { not: null } },
        _max: { createdAt: true },
    });
    return new Map(rows.map((r) => [r.senderId, r._max.createdAt]));
}

/**
 * Queues messages for WhatsApp too: free text to parents who wrote in the last 24 hours,
 * otherwise the school's approved "new message" template. Sets each message's waStatus
 * (QUEUED, or SKIPPED with the reason). Returns how many were queued and why others were not.
 */
export async function queueMessagesForWhatsApp(params: {
    schoolId: string;
    senderName: string;
    content: string;
    attachments?: { name: string }[];
    messages: { id: string; recipientId: string }[];
}): Promise<{ queued: number; skipped: Partial<Record<SkipReason, number>> }> {
    const skipped: Partial<Record<SkipReason, number>> = {};
    const skipIds = new Map<SkipReason, string[]>();
    const skip = (reason: SkipReason, id: string) => {
        skipped[reason] = (skipped[reason] ?? 0) + 1;
        skipIds.set(reason, [...(skipIds.get(reason) ?? []), id]);
    };
    const saveSkips = async () => {
        for (const [reason, ids] of skipIds) {
            await prisma.message.updateMany({ where: { id: { in: ids } }, data: { waStatus: 'SKIPPED', waError: SKIP_REASONS[reason] } });
        }
    };
    if (!params.messages.length) return { queued: 0, skipped };

    const integration = await prisma.whatsAppIntegration.findUnique({ where: { schoolId: params.schoolId } });
    if (!integration || integration.status !== 'CONNECTED' || !whatsappSetupStatus().ready) {
        params.messages.forEach((m) => skip('NOT_CONNECTED', m.id));
        await saveSkips();
        return { queued: 0, skipped };
    }

    const reach = await whatsappReach(params.schoolId, params.messages.map((m) => m.recipientId));
    const ready: { id: string; recipientId: string; phone: string }[] = [];
    for (const m of params.messages) {
        const r = reach.get(m.recipientId);
        if (!r || 'skip' in r) skip(r && 'skip' in r ? r.skip : 'NOT_PARENT', m.id);
        else ready.push({ ...m, phone: r.phone });
    }

    let allowed = ready;
    if (ready.length) {
        const left = Math.max(0, integration.monthlyLimit - (await monthlyUsage(params.schoolId)));
        allowed = ready.slice(0, left);
        ready.slice(left).forEach((m) => skip('LIMIT', m.id));
    }

    const files = params.attachments?.length ? `\n\n📎 ${params.attachments.map((a) => a.name).join(', ')} (open BrightCampus to view)` : '';
    const windows = allowed.length ? await lastInboundMap(params.schoolId, allowed.map((m) => m.recipientId)) : new Map();
    const needTemplate = allowed.some((m) => !inServiceWindow(windows.get(m.recipientId)));
    const tpl = needTemplate ? pickTemplate(await approvedTemplates(params.schoolId), 'MESSAGE') : null;
    const values = tpl
        ? templateParams(tpl.paramCount, {
              school: await schoolName(params.schoolId),
              heading: params.senderName,
              details: params.content + (files ? ' (with attachment)' : ''),
          })
        : [];

    const rows: Prisma.WhatsAppDeliveryCreateManyInput[] = [];
    for (const m of allowed) {
        const base = { schoolId: params.schoolId, recipientId: m.recipientId, toPhone: m.phone, source: 'MESSAGE', messageId: m.id };
        if (inServiceWindow(windows.get(m.recipientId))) rows.push({ ...base, text: `${params.senderName}: ${params.content}${files}` });
        else if (tpl) rows.push({ ...base, templateName: tpl.name, templateLang: tpl.language, templateParams: values });
        else skip('NO_TEMPLATE', m.id);
    }
    if (rows.length) {
        await prisma.$transaction([
            prisma.whatsAppDelivery.createMany({ data: rows }),
            prisma.message.updateMany({ where: { id: { in: rows.map((r) => r.messageId as string) } }, data: { waStatus: 'QUEUED', waError: null } }),
        ]);
    }
    await saveSkips();
    return { queued: rows.length, skipped };
}

/**
 * Queues WhatsApp copies of a broadcast (announcement or alert) for the people who can get one.
 * Always uses an approved template, since most parents will not have written in the last 24 hours.
 */
export async function queueBroadcast(params: {
    schoolId: string;
    recipientIds: string[];
    purpose: string;
    heading: string;
    details: string;
    source: 'ANNOUNCEMENT' | 'ALERT';
    announcementId?: string;
    /** Fail instead of skipping when the monthly limit would be passed. */
    strictLimit?: boolean;
}): Promise<{ queued: number; skipped: Partial<Record<SkipReason, number>>; error?: string }> {
    const skipped: Partial<Record<SkipReason, number>> = {};
    const count = (r: SkipReason, n = 1) => { skipped[r] = (skipped[r] ?? 0) + n; };

    const integration = await prisma.whatsAppIntegration.findUnique({ where: { schoolId: params.schoolId } });
    if (!integration || integration.status !== 'CONNECTED' || !whatsappSetupStatus().ready) {
        count('NOT_CONNECTED', params.recipientIds.length);
        return { queued: 0, skipped };
    }

    const reach = await whatsappReach(params.schoolId, params.recipientIds);
    const targets: { userId: string; phone: string }[] = [];
    const seenPhones = new Set<string>();
    for (const id of params.recipientIds) {
        const r = reach.get(id);
        if (!r) continue;
        if ('skip' in r) { if (r.skip !== 'NOT_PARENT') count(r.skip); continue; }
        // Two parent accounts on one number get one message.
        if (seenPhones.has(r.phone)) continue;
        seenPhones.add(r.phone);
        targets.push({ userId: id, phone: r.phone });
    }
    if (!targets.length) return { queued: 0, skipped };

    const tpl = pickTemplate(await approvedTemplates(params.schoolId), params.purpose);
    if (!tpl) { count('NO_TEMPLATE', targets.length); return { queued: 0, skipped }; }

    const limit = checkMonthlyLimit(await monthlyUsage(params.schoolId), targets.length, integration.monthlyLimit);
    if (!limit.ok) {
        if (params.strictLimit) return { queued: 0, skipped, error: limit.error };
        count('LIMIT', targets.length);
        return { queued: 0, skipped };
    }

    const values = templateParams(tpl.paramCount, {
        school: await schoolName(params.schoolId),
        heading: params.heading,
        details: params.details,
    });
    await prisma.whatsAppDelivery.createMany({
        data: targets.map((t) => ({
            schoolId: params.schoolId,
            recipientId: t.userId,
            toPhone: t.phone,
            source: params.source,
            announcementId: params.announcementId ?? null,
            templateName: tpl.name,
            templateLang: tpl.language,
            templateParams: values,
        })),
    });
    return { queued: targets.length, skipped };
}

/** How many people a broadcast would reach on WhatsApp, before sending (for the composer). */
export async function previewReach(schoolId: string, recipientIds: string[], purpose: string) {
    const reach = await whatsappReach(schoolId, recipientIds);
    let reachable = 0;
    const skipped: Partial<Record<SkipReason, number>> = {};
    for (const r of reach.values()) {
        if ('phone' in r) reachable++;
        else if (r.skip !== 'NOT_PARENT') skipped[r.skip] = (skipped[r.skip] ?? 0) + 1;
    }
    const templates = await approvedTemplates(schoolId);
    const integration = await prisma.whatsAppIntegration.findUnique({ where: { schoolId }, select: { monthlyLimit: true } });
    const used = await monthlyUsage(schoolId);
    return {
        reachable,
        skipped,
        hasTemplate: !!pickTemplate(templates, purpose),
        remaining: Math.max(0, (integration?.monthlyLimit ?? 0) - used),
    };
}

const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000];
const MAX_ATTEMPTS = BACKOFF_MS.length + 1;

/**
 * Sends queued WhatsApp messages (oldest first), a few at a time. Safe to run from several places at
 * once: each row is claimed before it is sent, so nothing goes twice.
 */
export async function dispatchDeliveries(opts: { schoolId?: string; limit?: number; deadlineMs?: number } = {}) {
    const started = Date.now();
    const deadline = started + (opts.deadlineMs ?? 45_000);
    const limit = opts.limit ?? 300;
    let sent = 0;
    let failed = 0;

    // Rows stuck "sending" (the function stopped mid-way) go back in the queue. Meta may then
    // send them twice in the rare case the first call reached Meta; better than never.
    await prisma.whatsAppDelivery.updateMany({
        where: { status: 'SENDING', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) }, ...(opts.schoolId ? { schoolId: opts.schoolId } : {}) },
        data: { status: 'QUEUED' },
    });

    const integrations = new Map<string, Awaited<ReturnType<typeof activeIntegration>>>();
    const integrationFor = async (schoolId: string) => {
        if (!integrations.has(schoolId)) integrations.set(schoolId, await activeIntegration(schoolId));
        return integrations.get(schoolId) ?? null;
    };

    while (sent + failed < limit && Date.now() < deadline) {
        const batch = await prisma.whatsAppDelivery.findMany({
            where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() }, ...(opts.schoolId ? { schoolId: opts.schoolId } : {}) },
            orderBy: { createdAt: 'asc' },
            take: Math.min(20, limit - sent - failed),
        });
        if (!batch.length) break;

        await Promise.all(
            batch.map(async (d) => {
                const claim = await prisma.whatsAppDelivery.updateMany({
                    where: { id: d.id, status: 'QUEUED' },
                    data: { status: 'SENDING', attempts: { increment: 1 } },
                });
                if (claim.count === 0) return;
                const attempt = d.attempts + 1;

                const integration = await integrationFor(d.schoolId);
                if (!integration) {
                    await finish(d, { status: 'FAILED', error: 'WhatsApp is not connected for this school any more.' });
                    failed++;
                    return;
                }
                try {
                    const waId = d.text
                        ? await sendText(integration.phoneNumberId, integration.token, d.toPhone, d.text)
                        : await sendTemplate(integration.phoneNumberId, integration.token, d.toPhone, d.templateName ?? '', d.templateLang ?? 'en', d.templateParams);
                    await finish(d, { status: 'SENT', waMessageId: waId, sentAt: new Date(), error: null });
                    sent++;
                } catch (e) {
                    const err = e instanceof GraphError ? e : new GraphError(String(e), undefined, 0, true);
                    if (err.code === 190 || err.code === 10 || err.code === 200) {
                        await prisma.whatsAppIntegration.update({ where: { schoolId: d.schoolId }, data: { status: 'ERROR', lastError: err.message } });
                        integrations.set(d.schoolId, null);
                    }
                    if (err.retryable && attempt < MAX_ATTEMPTS) {
                        await prisma.whatsAppDelivery.update({
                            where: { id: d.id },
                            data: { status: 'QUEUED', error: err.message, nextAttemptAt: new Date(Date.now() + BACKOFF_MS[attempt - 1]) },
                        });
                    } else {
                        await finish(d, { status: 'FAILED', error: err.message });
                        failed++;
                    }
                }
            }),
        );
    }
    return { sent, failed };
}

type Finish = { status: string; error: string | null; waMessageId?: string; sentAt?: Date };

/** Saves the result on the delivery, mirrors it on the message, and makes sure a failed WhatsApp-only message still reaches the person. */
async function finish(d: { id: string; messageId: string | null; recipientId: string }, f: Finish) {
    await prisma.whatsAppDelivery.update({
        where: { id: d.id },
        data: { status: f.status, error: f.error, ...(f.waMessageId ? { waMessageId: f.waMessageId } : {}), ...(f.sentAt ? { sentAt: f.sentAt } : {}) },
    });
    if (!d.messageId) return;
    const msg = await prisma.message.update({
        where: { id: d.messageId },
        data: { waStatus: f.status, waError: f.error },
        select: { channel: true, senderId: true, sender: { select: { firstName: true, lastName: true } }, content: true },
    });
    if (f.status === 'FAILED' && msg.channel === 'WHATSAPP') {
        await createNotification({
            userId: d.recipientId,
            title: 'New message',
            message: `${msg.sender.firstName} ${msg.sender.lastName}: ${templateValue(msg.content, 80)}`,
            type: 'SYSTEM',
            link: `/dashboard/messages?to=${msg.senderId}`,
        });
    }
}

/** Sends what is queued after the response has gone (keeps sending off the request's critical path). */
export async function kickDispatch(schoolId: string) {
    try {
        const { after } = await import('next/server');
        after(async () => {
            try {
                await dispatchDeliveries({ schoolId, limit: 400, deadlineMs: 50_000 });
            } catch (e) {
                console.error('WhatsApp dispatch failed', e);
            }
        });
    } catch {
        // Outside a request (scripts, tests): the cron will send them.
    }
}

/** Optional automatic alerts (attendance, fees) when the school switched them on in WhatsApp settings. */
export async function sendWhatsAppAlert(params: { schoolId: string; parentIds: string[]; kind: 'attendance' | 'fees'; heading: string; details: string }) {
    try {
        const integration = await prisma.whatsAppIntegration.findUnique({ where: { schoolId: params.schoolId }, select: { status: true, autoNotify: true } });
        const auto = (integration?.autoNotify ?? {}) as Record<string, boolean>;
        if (integration?.status !== 'CONNECTED' || !auto[params.kind]) return;
        const r = await queueBroadcast({
            schoolId: params.schoolId,
            recipientIds: params.parentIds,
            purpose: params.kind === 'attendance' ? 'ATTENDANCE' : 'FEES',
            heading: params.heading,
            details: params.details,
            source: 'ALERT',
        });
        if (r.queued) await kickDispatch(params.schoolId);
    } catch (e) {
        console.error('WhatsApp alert failed', e);
    }
}
