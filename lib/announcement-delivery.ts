import { prisma } from '@/lib/prisma';
import { createNotifications } from '@/lib/notifications';
import { resolveAudience, targetFromAnnouncement } from '@/lib/audience';
import { parseChannel, usesInApp, usesWhatsApp } from '@/lib/whatsapp/rules';
import { dispatchDeliveries, kickDispatch, queueBroadcast, SKIP_REASONS, type SkipReason } from '@/lib/whatsapp/service';

export type AnnouncementStats = {
    recipients: number;
    inApp: number;
    whatsappQueued: number;
    whatsappSkipped: number;
    skippedReasons: Partial<Record<string, number>>;
};

/**
 * Sends a published announcement: in-app notifications and/or WhatsApp copies to parents, per its channel.
 * Saves the counts on the announcement. With strictLimit, an over-limit WhatsApp send is refused (error returned).
 */
export async function deliverAnnouncement(id: string, opts: { strictLimit?: boolean } = {}): Promise<{ stats?: AnnouncementStats; error?: string }> {
    const a = await prisma.announcement.findUnique({ where: { id } });
    if (!a) return { error: 'Announcement not found' };
    const channel = parseChannel(a.channel);
    const recipientIds = (await resolveAudience(a.schoolId, targetFromAnnouncement(a))).filter((uid) => uid !== a.authorId);

    let whatsappQueued = 0;
    let skipped: Partial<Record<SkipReason, number>> = {};
    if (usesWhatsApp(channel) && recipientIds.length) {
        const r = await queueBroadcast({
            schoolId: a.schoolId,
            recipientIds,
            purpose: a.kind,
            heading: a.title,
            details: a.content,
            source: 'ANNOUNCEMENT',
            announcementId: a.id,
            strictLimit: opts.strictLimit,
        });
        if (r.error) return { error: r.error };
        whatsappQueued = r.queued;
        skipped = r.skipped;
    }

    // In-app always reaches everyone in the audience who is not on WhatsApp; on "WhatsApp only",
    // learners, staff and parents WhatsApp could not reach still get it in the app.
    let inAppIds = recipientIds;
    if (!usesInApp(channel)) {
        const onWhatsApp = new Set(
            (await prisma.whatsAppDelivery.findMany({ where: { announcementId: a.id }, select: { recipientId: true } })).map((d) => d.recipientId),
        );
        inAppIds = recipientIds.filter((uid) => !onWhatsApp.has(uid));
    }
    if (inAppIds.length) {
        await createNotifications(
            inAppIds.map((userId) => ({
                userId,
                title: a.kind === 'IMPORTANT' ? 'Important announcement' : 'New announcement',
                message: a.title,
                type: 'SYSTEM' as const,
                link: '/dashboard/announcements',
            })),
        );
    }

    const stats: AnnouncementStats = {
        recipients: recipientIds.length,
        inApp: inAppIds.length,
        whatsappQueued,
        whatsappSkipped: Object.values(skipped).reduce((s, n) => s + (n ?? 0), 0),
        skippedReasons: Object.fromEntries(Object.entries(skipped).map(([k, n]) => [SKIP_REASONS[k as SkipReason] ?? k, n])),
    };
    await prisma.announcement.update({ where: { id: a.id }, data: { stats } });
    if (whatsappQueued) await kickDispatch(a.schoolId);
    return { stats };
}

/** Publishes scheduled announcements whose time has come. Each is claimed first, so it is sent once. */
export async function publishDueAnnouncements(limit = 20): Promise<number> {
    const due = await prisma.announcement.findMany({
        where: { status: 'SCHEDULED', scheduledFor: { lte: new Date() } },
        select: { id: true, scheduledFor: true },
        orderBy: { scheduledFor: 'asc' },
        take: limit,
    });
    let published = 0;
    for (const a of due) {
        const claim = await prisma.announcement.updateMany({
            where: { id: a.id, status: 'SCHEDULED' },
            data: { status: 'PUBLISHED', publishedAt: a.scheduledFor ?? new Date() },
        });
        if (!claim.count) continue;
        try {
            await deliverAnnouncement(a.id);
            published++;
        } catch (e) {
            console.error('Scheduled announcement failed', a.id, e);
        }
    }
    return published;
}

let lastCheck = 0;
/**
 * Runs the due-announcement check and WhatsApp retries at most once a minute per server, after the response.
 * Lets scheduled announcements go out close to their time without a frequent cron.
 */
export async function maybePublishDue() {
    if (Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
    try {
        const { after } = await import('next/server');
        after(async () => {
            try { await publishDueAnnouncements(); } catch (e) { console.error('publishDueAnnouncements', e); }
            // WhatsApp retries whose wait is over.
            try { await dispatchDeliveries({ limit: 100, deadlineMs: 20_000 }); } catch (e) { console.error('dispatchDeliveries', e); }
        });
    } catch {
        /* outside a request */
    }
}
