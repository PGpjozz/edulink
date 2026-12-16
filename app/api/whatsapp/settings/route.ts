import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { schoolParentIds } from '@/lib/parent-links';
import { encryptSecret, whatsappSetupStatus } from '@/lib/whatsapp/config';
import { exchangeCode, getPhoneNumber, GraphError, registerPhone, sendTemplate, subscribeApp, unsubscribeApp } from '@/lib/whatsapp/graph';
import { monthStart, normalizePhone, pickTemplate, templateParams, TEMPLATE_PURPOSES } from '@/lib/whatsapp/rules';
import { activeIntegration, monthlyUsage } from '@/lib/whatsapp/service';
import { createRecommended, syncTemplates } from '@/lib/whatsapp/templates';

export const runtime = 'nodejs';
export const maxDuration = 60;

function webhookUrl(req: Request) {
    const base = process.env.NEXTAUTH_URL?.replace(/\/$/, '') || new URL(req.url).origin;
    return `${base}/api/whatsapp/webhook`;
}

/** Everything the WhatsApp settings page shows. School leaders only. Never includes the token. */
export async function GET(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const schoolId = auth.schoolId as string;

    const [row, templates, used, byStatus, unmatched, parentIds, consents] = await Promise.all([
        prisma.whatsAppIntegration.findUnique({ where: { schoolId } }),
        prisma.whatsAppTemplate.findMany({ where: { schoolId }, orderBy: [{ purpose: 'asc' }, { name: 'asc' }] }),
        monthlyUsage(schoolId),
        prisma.whatsAppDelivery.groupBy({
            by: ['status'],
            where: { schoolId, createdAt: { gte: monthStart() } },
            _count: { _all: true },
        }),
        prisma.whatsAppWebhookEvent.findMany({
            where: { schoolId, kind: 'UNMATCHED' },
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: { summary: true, createdAt: true },
        }),
        schoolParentIds(schoolId),
        prisma.whatsAppConsent.groupBy({ by: ['optedIn'], where: { schoolId }, _count: { _all: true } }),
    ]);
    const recentFailures = await prisma.whatsAppDelivery.findMany({
        where: { schoolId, status: 'FAILED' },
        orderBy: { updatedAt: 'desc' },
        take: 8,
        select: { error: true, updatedAt: true, source: true, toPhone: true },
    });

    const optedIn = consents.find((c) => c.optedIn)?._count._all ?? 0;
    const optedOut = consents.find((c) => !c.optedIn)?._count._all ?? 0;

    return NextResponse.json({
        setup: whatsappSetupStatus(),
        webhookUrl: webhookUrl(req),
        integration: row
            ? {
                  status: row.status,
                  phoneNumberId: row.phoneNumberId,
                  wabaId: row.wabaId,
                  displayNumber: row.displayNumber,
                  verifiedName: row.verifiedName,
                  qualityRating: row.qualityRating,
                  connectedVia: row.connectedVia,
                  connectedAt: row.connectedAt,
                  disconnectedAt: row.disconnectedAt,
                  lastError: row.lastError,
                  monthlyLimit: row.monthlyLimit,
                  autoNotify: (row.autoNotify ?? {}) as Record<string, boolean>,
              }
            : null,
        usage: {
            used,
            byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
            recentFailures: recentFailures.map((f) => ({ ...f, toPhone: f.toPhone.replace(/\d(?=\d{4})/g, '•') })),
        },
        templates: templates.map((t) => ({
            id: t.id,
            name: t.name,
            language: t.language,
            category: t.category,
            status: t.status,
            body: t.body,
            paramCount: t.paramCount,
            purpose: t.purpose,
            rejectedReason: t.rejectedReason,
        })),
        consent: { parents: parentIds.length, optedIn, optedOut },
        unmatched,
    });
}

async function connect(
    schoolId: string,
    userId: string,
    input: { phoneNumberId: string; wabaId: string; token: string; via: 'MANUAL' | 'EMBEDDED_SIGNUP' },
) {
    const phone = await getPhoneNumber(input.phoneNumberId, input.token);
    // The number may belong to one school only (webhooks are routed by it).
    const taken = await prisma.whatsAppIntegration.findUnique({ where: { phoneNumberId: input.phoneNumberId }, select: { schoolId: true } });
    if (taken && taken.schoolId !== schoolId) throw new GraphError('This WhatsApp number is already connected to another school.', undefined, 409, false);
    await subscribeApp(input.wabaId, input.token);

    const data = {
        phoneNumberId: input.phoneNumberId,
        wabaId: input.wabaId,
        displayNumber: phone.display_phone_number ?? null,
        verifiedName: phone.verified_name ?? null,
        qualityRating: phone.quality_rating ?? null,
        accessTokenEnc: encryptSecret(input.token),
        status: 'CONNECTED',
        lastError: null,
        connectedVia: input.via,
        connectedById: userId,
        connectedAt: new Date(),
        disconnectedAt: null,
    };
    await prisma.whatsAppIntegration.upsert({ where: { schoolId }, create: { schoolId, ...data }, update: data });
    let templates = 0;
    try { templates = await syncTemplates(schoolId, input.wabaId, input.token); } catch (e) { console.error('Template sync after connect', e); }
    return { displayNumber: phone.display_phone_number, verifiedName: phone.verified_name, templates };
}

const ID = /^\d{5,25}$/;

export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const schoolId = auth.schoolId as string;

    const limit = checkRateLimit(`whatsapp-settings:${auth.userId}`, 30, 10 * 60 * 1000);
    if (!limit.allowed) return new NextResponse('Too many changes. Try again in a few minutes.', { status: 429 });

    const body = await readJson<Record<string, unknown>>(req);
    if (body instanceof NextResponse) return body;
    const action = String(body.action ?? '');
    const setup = whatsappSetupStatus();
    const audit = (details: Prisma.InputJsonObject) =>
        writeAuditLog({ schoolId, userId: auth.userId, action: `WHATSAPP_${action}`, entity: 'WHATSAPP', entityId: schoolId, details });

    try {
        if (action === 'CONNECT_MANUAL' || action === 'CONNECT_EMBEDDED') {
            if (!setup.ready) return new NextResponse(`WhatsApp is not set up on the server yet. Missing: ${setup.missing.join(', ')}`, { status: 503 });
            const phoneNumberId = String(body.phoneNumberId ?? '').trim();
            const wabaId = String(body.wabaId ?? '').trim();
            if (!ID.test(phoneNumberId) || !ID.test(wabaId)) return new NextResponse('Enter the phone number ID and WhatsApp Business account ID (numbers only).', { status: 400 });

            let token: string;
            if (action === 'CONNECT_EMBEDDED') {
                if (!setup.embeddedSignup) return new NextResponse('Embedded Signup is not set up (META_APP_ID and META_ES_CONFIG_ID).', { status: 503 });
                const code = String(body.code ?? '').trim();
                if (!code) return new NextResponse('Meta did not return a sign-up code. Try again.', { status: 400 });
                token = await exchangeCode(code);
                const pin = String(body.pin ?? '').trim();
                if (pin) {
                    if (!/^\d{6}$/.test(pin)) return new NextResponse('The PIN must be 6 digits.', { status: 400 });
                    await registerPhone(phoneNumberId, token, pin);
                }
            } else {
                token = String(body.accessToken ?? '').trim();
                if (token.length < 20) return new NextResponse('Paste the permanent access token (system user token).', { status: 400 });
            }
            const result = await connect(schoolId, auth.userId, { phoneNumberId, wabaId, token, via: action === 'CONNECT_EMBEDDED' ? 'EMBEDDED_SIGNUP' : 'MANUAL' });
            await audit({ phoneNumberId, wabaId, displayNumber: result.displayNumber });
            return NextResponse.json({ ok: true, ...result });
        }

        if (action === 'REGISTER') {
            const integration = await activeIntegration(schoolId);
            if (!integration) return new NextResponse('Connect WhatsApp first.', { status: 400 });
            const pin = String(body.pin ?? '').trim();
            if (!/^\d{6}$/.test(pin)) return new NextResponse('The PIN must be 6 digits.', { status: 400 });
            await registerPhone(integration.phoneNumberId, integration.token, pin);
            await audit({});
            return NextResponse.json({ ok: true });
        }

        if (action === 'DISCONNECT') {
            const integration = await activeIntegration(schoolId);
            if (integration) {
                try { await unsubscribeApp(integration.wabaId, integration.token); } catch (e) { console.error('unsubscribe', e); }
            }
            // The token is wiped: reconnecting needs a new one.
            await prisma.whatsAppIntegration.updateMany({
                where: { schoolId },
                data: { status: 'DISCONNECTED', accessTokenEnc: '', disconnectedAt: new Date() },
            });
            await prisma.whatsAppDelivery.updateMany({
                where: { schoolId, status: 'QUEUED' },
                data: { status: 'FAILED', error: 'WhatsApp was disconnected before this was sent.' },
            });
            await audit({});
            return NextResponse.json({ ok: true });
        }

        if (action === 'CHECK') {
            const integration = await activeIntegration(schoolId);
            if (!integration) return new NextResponse('WhatsApp is not connected.', { status: 400 });
            try {
                const phone = await getPhoneNumber(integration.phoneNumberId, integration.token);
                await prisma.whatsAppIntegration.update({
                    where: { schoolId },
                    data: { displayNumber: phone.display_phone_number ?? null, verifiedName: phone.verified_name ?? null, qualityRating: phone.quality_rating ?? null, status: 'CONNECTED', lastError: null },
                });
                return NextResponse.json({ ok: true, ...phone });
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                await prisma.whatsAppIntegration.update({ where: { schoolId }, data: { status: 'ERROR', lastError: msg } });
                throw e;
            }
        }

        if (action === 'SETTINGS') {
            const monthlyLimit = Math.round(Number(body.monthlyLimit));
            if (!Number.isFinite(monthlyLimit) || monthlyLimit < 0 || monthlyLimit > 1_000_000) {
                return new NextResponse('The monthly limit must be between 0 and 1 000 000.', { status: 400 });
            }
            const auto = (body.autoNotify ?? {}) as Record<string, unknown>;
            const autoNotify = { attendance: auto.attendance === true, fees: auto.fees === true };
            const r = await prisma.whatsAppIntegration.updateMany({ where: { schoolId }, data: { monthlyLimit, autoNotify } });
            if (!r.count) return new NextResponse('Connect WhatsApp first.', { status: 400 });
            await audit({ monthlyLimit, autoNotify });
            return NextResponse.json({ ok: true });
        }

        if (action === 'SYNC_TEMPLATES' || action === 'CREATE_RECOMMENDED') {
            const integration = await activeIntegration(schoolId);
            if (!integration) return new NextResponse('Connect WhatsApp first.', { status: 400 });
            if (action === 'SYNC_TEMPLATES') {
                const count = await syncTemplates(schoolId, integration.wabaId, integration.token);
                return NextResponse.json({ ok: true, count });
            }
            const result = await createRecommended(schoolId, integration.wabaId, integration.token, String(body.language ?? 'en'));
            await audit({ created: result.created });
            return NextResponse.json({ ok: true, ...result });
        }

        if (action === 'SET_PURPOSE') {
            const purpose = String(body.purpose ?? '');
            if (!(TEMPLATE_PURPOSES as readonly string[]).includes(purpose)) return new NextResponse('Unknown purpose', { status: 400 });
            const r = await prisma.whatsAppTemplate.updateMany({ where: { id: String(body.templateId ?? ''), schoolId }, data: { purpose } });
            if (!r.count) return new NextResponse('Template not found', { status: 404 });
            return NextResponse.json({ ok: true });
        }

        if (action === 'TEST') {
            const integration = await activeIntegration(schoolId);
            if (!integration) return new NextResponse('Connect WhatsApp first.', { status: 400 });
            const to = normalizePhone(String(body.phone ?? ''));
            if (!to) return new NextResponse('Enter a valid mobile number.', { status: 400 });
            const templates = await prisma.whatsAppTemplate.findMany({ where: { schoolId, status: 'APPROVED' } });
            const tpl = pickTemplate(templates, 'GENERAL') ?? templates.find((t) => t.name === 'hello_world') ?? null;
            if (!tpl) return new NextResponse('There is no approved template to test with yet. Create the recommended templates and wait for approval.', { status: 400 });
            const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } });
            const id = await sendTemplate(integration.phoneNumberId, integration.token, to, tpl.name, tpl.language,
                templateParams(tpl.paramCount, { school: school?.name ?? 'School', heading: 'Test message', details: 'WhatsApp is connected to BrightCampus.' }));
            await audit({ template: tpl.name });
            return NextResponse.json({ ok: true, template: tpl.name, id });
        }

        return new NextResponse('Unknown action', { status: 400 });
    } catch (e) {
        if (e instanceof GraphError) return new NextResponse(e.message, { status: e.httpStatus === 409 ? 409 : 400 });
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
            return new NextResponse('This WhatsApp number is already connected to another school.', { status: 409 });
        }
        console.error('WhatsApp settings', action, e);
        return new NextResponse('Something went wrong', { status: 500 });
    }
}
