import { NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { Enquiry } from '@prisma/client';
import { requireAuth, readJson } from '@/lib/api-auth';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { createNotifications } from '@/lib/notifications';
import { enquiryEmailHtml, sendEmail } from '@/lib/email';

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Sent after the visitor has their answer. The enquiry is already saved, so a failed email loses nothing. */
async function emailProviders(addresses: string[], enquiry: Enquiry) {
    const html = enquiryEmailHtml({ ...enquiry, enquiriesUrl: `${(process.env.NEXTAUTH_URL ?? '').replace(/\/$/, '')}/dashboard/provider/enquiries` });
    const from = (enquiry.school || enquiry.name).replace(/\s+/g, ' ');
    for (const to of addresses) {
        await sendEmail({ to, subject: `Website enquiry from ${from}`, html, replyTo: enquiry.email, retries: 2 });
    }
}

/** POST (public): the website contact form. */
export async function POST(req: Request) {
    const limit = checkRateLimit(`enquiry:${getClientIp(req)}`, 5, 60 * 60 * 1000);
    if (!limit.allowed) {
        return NextResponse.json({ error: 'Too many messages. Please try again later or email us.' }, { status: 429 });
    }

    const body = await readJson<Record<string, unknown>>(req);
    if (body instanceof NextResponse) return body;

    // A hidden field people never fill in; bots often do. Pretend it worked.
    if (clean(body.website, 200)) return NextResponse.json({ ok: true });

    const name = clean(body.name, 120);
    const email = clean(body.email, 200).toLowerCase();
    const message = clean(body.message, 4000);
    if (!name || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json({ error: 'Add your name, a valid email and a message.' }, { status: 400 });
    }

    // At most 3 from one email address an hour, across all servers.
    const recent = await prisma.enquiry.count({ where: { email, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } } });
    if (recent >= 3) return NextResponse.json({ error: 'We already have your message and will reply soon.' }, { status: 429 });

    const learnersRaw = Number(body.learners);
    const enquiry = await prisma.enquiry.create({
        data: {
            name,
            email,
            message,
            school: clean(body.school, 200) || null,
            role: clean(body.role, 60) || null,
            phone: clean(body.phone, 40) || null,
            learners: Number.isFinite(learnersRaw) && learnersRaw > 0 ? Math.min(Math.round(learnersRaw), 100000) : null,
        },
    });

    // Let the provider team know in the app and by email.
    try {
        const providers = await prisma.user.findMany({ where: { role: 'PROVIDER', isActive: true }, select: { id: true, email: true } });
        after(() => emailProviders(providers.flatMap((p) => p.email ?? []), enquiry));
        await createNotifications(
            providers.map((p) => ({
                userId: p.id,
                title: 'New website enquiry',
                message: `${name}${enquiry.school ? ` from ${enquiry.school}` : ''}: ${message.slice(0, 140)}`,
                type: 'SYSTEM' as const,
                link: '/dashboard/provider/enquiries',
            }))
        );
    } catch (e) {
        console.error('enquiry notify', e);
    }

    return NextResponse.json({ ok: true });
}

/** GET (provider): all enquiries, newest first. */
export async function GET() {
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;
    const items = await prisma.enquiry.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
    return NextResponse.json(items);
}
