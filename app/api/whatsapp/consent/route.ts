import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import { canManageSchool } from '@/lib/permissions';
import { schoolParentIds } from '@/lib/parent-links';
import { formatPhone, normalizePhone } from '@/lib/whatsapp/rules';
import { getIntegration } from '@/lib/whatsapp/service';

/**
 * Parents: their own WhatsApp choice at this school. School leaders: every parent's choice,
 * so they can record consent given on paper. Consent is per school (each school has its own number).
 */
export async function GET() {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    const integration = await getIntegration(schoolId);
    const connected = integration?.status === 'CONNECTED';

    if (auth.role === 'PARENT') {
        const [consent, user] = await Promise.all([
            prisma.whatsAppConsent.findUnique({ where: { schoolId_userId: { schoolId, userId: auth.userId } } }),
            prisma.user.findUnique({ where: { id: auth.userId }, select: { phoneNumber: true } }),
        ]);
        return NextResponse.json({
            connected,
            schoolNumber: connected ? integration?.displayNumber ?? null : null,
            optedIn: consent?.optedIn ?? false,
            phone: consent?.phone ?? user?.phoneNumber ?? '',
            updatedAt: consent?.updatedAt ?? null,
        });
    }

    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const ids = await schoolParentIds(schoolId);
    const [users, consents] = await Promise.all([
        prisma.user.findMany({
            where: { id: { in: ids }, isActive: true, deletedAt: null },
            select: { id: true, firstName: true, lastName: true, phoneNumber: true, email: true },
            orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        }),
        prisma.whatsAppConsent.findMany({ where: { schoolId, userId: { in: ids } } }),
    ]);
    const byUser = new Map(consents.map((c) => [c.userId, c]));
    return NextResponse.json({
        connected,
        parents: users.map((u) => {
            const c = byUser.get(u.id);
            const phone = normalizePhone(c?.phone ?? u.phoneNumber);
            return {
                id: u.id,
                name: `${u.firstName} ${u.lastName}`,
                email: u.email,
                phone: phone ? formatPhone(phone) : null,
                status: c?.optedIn ? 'OPTED_IN' : c?.optedOutAt ? 'OPTED_OUT' : 'NOT_ASKED',
                source: c?.source ?? null,
                updatedAt: c?.updatedAt ?? null,
            };
        }),
    });
}

/**
 * Parent: { optedIn, phone? }. Leader: { userIds, optedIn } records consent the school collected
 * (it never overrides a parent who turned WhatsApp off themselves).
 */
export async function POST(req: Request) {
    const auth = await requireAuth({ requireSchoolId: true });
    if (auth instanceof NextResponse) return auth;
    const schoolId = auth.schoolId as string;
    const body = await readJson<{ optedIn?: boolean; phone?: string; userIds?: string[] }>(req);
    if (body instanceof NextResponse) return body;
    const optedIn = body.optedIn === true;
    const now = new Date();

    if (auth.role === 'PARENT') {
        if (!(await schoolParentIds(schoolId)).includes(auth.userId)) return new NextResponse('Forbidden', { status: 403 });
        let phone: string | null = null;
        if (body.phone?.trim()) {
            phone = normalizePhone(body.phone);
            if (!phone) return new NextResponse('Enter a valid mobile number, e.g. 082 123 4567', { status: 400 });
        }
        if (optedIn && !phone) {
            const u = await prisma.user.findUnique({ where: { id: auth.userId }, select: { phoneNumber: true } });
            if (!normalizePhone(u?.phoneNumber)) return new NextResponse('Add your WhatsApp number', { status: 400 });
        }
        await prisma.whatsAppConsent.upsert({
            where: { schoolId_userId: { schoolId, userId: auth.userId } },
            create: { schoolId, userId: auth.userId, optedIn, phone, source: 'PARENT', ...(optedIn ? { optedInAt: now } : { optedOutAt: now }) },
            update: { optedIn, phone, source: 'PARENT', ...(optedIn ? { optedInAt: now, optedOutAt: null } : { optedOutAt: now }) },
        });
        await writeAuditLog({ schoolId, userId: auth.userId, action: optedIn ? 'WHATSAPP_OPT_IN' : 'WHATSAPP_OPT_OUT', entity: 'WHATSAPP', entityId: auth.userId, details: {} });
        return NextResponse.json({ ok: true, optedIn });
    }

    if (!canManageSchool(auth.role)) return new NextResponse('Forbidden', { status: 403 });
    const allowed = new Set(await schoolParentIds(schoolId));
    const ids = [...new Set(body.userIds ?? [])].filter((id) => allowed.has(id)).slice(0, 5000);
    if (!ids.length) return new NextResponse('Choose parents', { status: 400 });

    const existing = new Map((await prisma.whatsAppConsent.findMany({ where: { schoolId, userId: { in: ids } } })).map((c) => [c.userId, c]));
    let changed = 0;
    let keptOff = 0;
    for (const userId of ids) {
        const c = existing.get(userId);
        // A parent's own "off" (in the app or by replying STOP) is not overridden by the school.
        if (optedIn && c && !c.optedIn && c.optedOutAt && c.source !== 'SCHOOL') { keptOff++; continue; }
        await prisma.whatsAppConsent.upsert({
            where: { schoolId_userId: { schoolId, userId } },
            create: { schoolId, userId, optedIn, source: 'SCHOOL', recordedById: auth.userId, ...(optedIn ? { optedInAt: now } : { optedOutAt: now }) },
            update: { optedIn, source: 'SCHOOL', recordedById: auth.userId, ...(optedIn ? { optedInAt: now, optedOutAt: null } : { optedOutAt: now }) },
        });
        changed++;
    }
    await writeAuditLog({ schoolId, userId: auth.userId, action: 'WHATSAPP_RECORD_CONSENT', entity: 'WHATSAPP', entityId: schoolId, details: { optedIn, changed, keptOff } });
    return NextResponse.json({ ok: true, changed, keptOff });
}
