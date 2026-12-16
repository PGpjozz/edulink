import { NextResponse } from 'next/server';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { publishDueAnnouncements } from '@/lib/announcement-delivery';
import { dispatchDeliveries } from '@/lib/whatsapp/service';

export const maxDuration = 60;

/**
 * Vercel Cron: publishes scheduled announcements that are due and sends or retries queued WhatsApp messages.
 * (They are also handled as people use the app; this catches anything left over.)
 */
export async function GET(req: Request) {
    if (!isAuthorizedCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const published = await publishDueAnnouncements(50);
        const whatsapp = await dispatchDeliveries({ limit: 1000, deadlineMs: 50_000 });
        return NextResponse.json({ ok: true, published, ...whatsapp });
    } catch (e) {
        console.error('communications cron', e);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
