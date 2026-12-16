import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { getMedia } from '@/lib/whatsapp/graph';
import { activeIntegration } from '@/lib/whatsapp/service';

export const runtime = 'nodejs';

/**
 * A photo or file a parent sent on WhatsApp: ?messageId=&i=0. Only the two people in the
 * conversation (or a school leader) may open it. Fetched from Meta with the school's token,
 * which never reaches the browser. Meta keeps media for about 30 days.
 */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const { searchParams } = new URL(req.url);
    const index = Number(searchParams.get('i') ?? 0);

    const message = await prisma.message.findFirst({
        where: { id: searchParams.get('messageId') ?? '', schoolId: auth.schoolId as string },
        select: { senderId: true, recipientId: true, attachments: true },
    });
    if (!message) return new NextResponse('Not found', { status: 404 });
    if (![message.senderId, message.recipientId].includes(auth.userId) && !canManageSchool(auth.role)) {
        return new NextResponse('Forbidden', { status: 403 });
    }
    const att = (Array.isArray(message.attachments) ? message.attachments : [])[index] as { mediaId?: string; name?: string; mimeType?: string } | undefined;
    if (!att?.mediaId) return new NextResponse('Not found', { status: 404 });

    const integration = await activeIntegration(auth.schoolId as string);
    if (!integration) return new NextResponse('WhatsApp is not connected, so this file cannot be fetched.', { status: 503 });
    try {
        const media = await getMedia(att.mediaId, integration.token);
        const file = await fetch(media.url, { headers: { Authorization: `Bearer ${integration.token}` }, cache: 'no-store' });
        if (!file.ok || !file.body) return new NextResponse('This file is no longer available on WhatsApp.', { status: 410 });
        const type = media.mime_type || att.mimeType || 'application/octet-stream';
        const inline = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/|video\/)/.test(type);
        const name = (att.name ?? 'file').replace(/[^\w.\- ]/g, '_');
        return new NextResponse(file.body, {
            headers: {
                'Content-Type': type,
                'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
                'Cache-Control': 'private, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    } catch (e) {
        console.error('WhatsApp media', e);
        return new NextResponse('This file is no longer available on WhatsApp.', { status: 410 });
    }
}
