import { NextResponse } from 'next/server';
import { validSignature, whatsappEnv } from '@/lib/whatsapp/config';
import { processWebhook, type WaWebhook } from '@/lib/whatsapp/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** One line per call, searchable as [whatsapp-webhook]. Counts and ids only: never message text or phone numbers. */
function logCall(event: string, details: Record<string, unknown> = {}) {
    console.info('[whatsapp-webhook]', JSON.stringify({ event, ...details }));
}

/** Which fields and business numbers a payload is about, without its contents. */
function describe(payload: WaWebhook) {
    const fields = new Set<string>();
    const numbers = new Set<string>();
    for (const entry of payload.entry ?? []) {
        for (const change of entry.changes ?? []) {
            if (change.field) fields.add(change.field);
            const id = change.value?.metadata?.phone_number_id;
            if (id) numbers.add(id);
        }
    }
    return { object: payload.object, fields: [...fields], phoneNumberIds: [...numbers] };
}

/**
 * Meta's webhook check: Meta calls this with hub.verify_token when the callback URL is saved
 * (https://www.brightcampus.co.za/api/whatsapp/webhook) and expects hub.challenge back.
 */
export async function GET(req: Request) {
    const { searchParams } = new URL(req.url);
    const { verifyToken } = whatsappEnv();
    if (
        verifyToken &&
        searchParams.get('hub.mode') === 'subscribe' &&
        searchParams.get('hub.verify_token') === verifyToken
    ) {
        logCall('verify-ok');
        return new NextResponse(searchParams.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    logCall('verify-refused', { configured: !!verifyToken, mode: searchParams.get('hub.mode') });
    return new NextResponse('Forbidden', { status: 403 });
}

/**
 * Message replies, delivery statuses and template reviews for every connected school. The
 * X-Hub-Signature-256 header must match the body signed with the Meta app secret; the school
 * is found from the payload's phone_number_id (or the WhatsApp Business account id for templates).
 */
export async function POST(req: Request) {
    const { appSecret } = whatsappEnv();
    if (!appSecret) {
        logCall('not-configured');
        return new NextResponse('WhatsApp is not configured', { status: 503 });
    }

    const raw = await req.text();
    if (!validSignature(raw, req.headers.get('x-hub-signature-256'), appSecret)) {
        logCall('bad-signature', { bytes: raw.length, signed: !!req.headers.get('x-hub-signature-256') });
        return new NextResponse('Invalid signature', { status: 401 });
    }

    let payload: WaWebhook;
    try {
        payload = JSON.parse(raw);
    } catch {
        logCall('bad-json', { bytes: raw.length });
        return new NextResponse('Bad JSON', { status: 400 });
    }

    try {
        const result = await processWebhook(payload);
        logCall('received', { ...describe(payload), ...result });
        return NextResponse.json({ ok: true, ...result });
    } catch (e) {
        // A 500 makes Meta retry later; handled events are skipped then, so retrying is safe.
        console.error('[whatsapp-webhook]', JSON.stringify({ event: 'failed', ...describe(payload) }), e);
        return new NextResponse('Error', { status: 500 });
    }
}
