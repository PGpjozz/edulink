import { NextResponse } from 'next/server';
import { schoolLinks } from '@/lib/school-links';
import { prisma } from '@/lib/prisma';
import { requireAuth, readJson, writeAuditLog } from '@/lib/api-auth';
import {
    computeTenantHealth,
    getLearnerCount,
} from '@/lib/provider-billing';
import {
    getEffectiveMonthlyFee,
    getTierDefaultFee,
    proFreeMonthEnd,
    TIER_PLANS,
    type BillingTier,
} from '@/lib/provider-pricing';

type SchoolPatch = {
    name?: string;
    contactEmail?: string;
    tier?: BillingTier;
    monthlyFee?: number;
    subdomain?: string | null;
    isActive?: boolean;
    gradesOffered?: string[];
    /** YYYY-MM-DD: free until the end of this day. */
    trialEndsAt?: string | null;
    /** true: turn Pro on, false: turn it off (also declines a request). */
    pro?: boolean;
    /** With pro: true, leaves Pro off invoices for the first month. */
    proFreeMonth?: boolean;
};

function slugifySubdomain(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;

    try {
        const school = await prisma.school.findUnique({
            where: { id },
            include: {
                owner: { select: { id: true, email: true, firstName: true, lastName: true } },
                billings: { orderBy: { createdAt: 'desc' }, take: 6 },
                _count: {
                    select: {
                        users: true,
                        classes: true,
                    },
                },
            },
        });

        if (!school) {
            return NextResponse.json({ error: 'School not found' }, { status: 404 });
        }

        const learnerCount = await getLearnerCount(id);
        const staffCount = await prisma.user.count({
            where: {
                schoolId: id,
                role: { in: ['TEACHER', 'PRINCIPAL', 'SCHOOL_ADMIN', 'HOD', 'SCHOOL_OWNER'] },
                isActive: true,
            },
        });

        const principal = await prisma.user.findFirst({
            where: { schoolId: id, role: 'PRINCIPAL', isActive: true },
            select: { id: true, email: true, firstName: true, lastName: true },
            orderBy: { createdAt: 'asc' },
        });

        const latestBill = school.billings[0] ?? null;
        const daysSinceLastBill = latestBill
            ? Math.floor((Date.now() - latestBill.createdAt.getTime()) / (1000 * 60 * 60 * 24))
            : null;

        const health = computeTenantHealth({
            isActive: school.isActive,
            learnerCount,
            staffCount,
            hasOwner: Boolean(school.ownerId),
            latestBillStatus: latestBill?.status ?? null,
            subscriptionStatus: school.subscriptionStatus,
            daysSinceLastBill,
            subdomain: school.subdomain,
        });

        const { applyUrl, signInUrl } = schoolLinks(school.subdomain);

        return NextResponse.json({
            school: {
                ...school,
                effectiveMonthlyFee: getEffectiveMonthlyFee(
                    { tier: school.tier as BillingTier, monthlyFee: school.monthlyFee, proSince: school.proSince, proFreeUntil: school.proFreeUntil },
                    learnerCount,
                ),
                tierDefaultFee: getTierDefaultFee(school.tier as BillingTier),
                tierPlan: TIER_PLANS[school.tier as BillingTier],
                learnerCount,
                staffCount,
                principal,
                applyUrl,
                signInUrl,
                health,
            },
        });
    } catch (error) {
        console.error('school GET', error);
        return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
    }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;

    const { id } = await params;
    const body = await readJson<SchoolPatch>(req);
    if (body instanceof NextResponse) return body;

    try {
        const existing = await prisma.school.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'School not found' }, { status: 404 });
        }

        const data: Omit<SchoolPatch, 'trialEndsAt' | 'pro' | 'proFreeMonth'> & { proSince?: Date | null; proFreeUntil?: Date | null; proRequestedAt?: null; subdomain?: string | null; trialEndsAt?: Date; subscriptionStatus?: 'TRIALING' } = {};

        if (body.name !== undefined) data.name = body.name.trim();
        if (body.contactEmail !== undefined) data.contactEmail = body.contactEmail.trim();
        if (body.tier !== undefined) data.tier = body.tier;
        if (body.monthlyFee !== undefined) {
            const fee = Number(body.monthlyFee);
            if (!Number.isFinite(fee) || fee < 0) {
                return NextResponse.json({ error: 'Invalid monthlyFee' }, { status: 400 });
            }
            data.monthlyFee = fee;
        }
        if (body.isActive !== undefined) data.isActive = body.isActive;
        if (body.gradesOffered !== undefined) data.gradesOffered = body.gradesOffered;

        if (body.subdomain !== undefined) {
            if (body.subdomain === null || body.subdomain === '') {
                data.subdomain = null;
            } else {
                const subdomain = slugifySubdomain(body.subdomain);
                if (!subdomain) {
                    return NextResponse.json({ error: 'Invalid subdomain' }, { status: 400 });
                }
                const clash = await prisma.school.findFirst({
                    where: { subdomain, NOT: { id } },
                });
                if (clash) {
                    return NextResponse.json({ error: 'Subdomain already in use' }, { status: 400 });
                }
                data.subdomain = subdomain;
            }
        }

        // A pilot: no invoices until the trial ends. Only for schools still on trial or not yet paying.
        if (body.trialEndsAt) {
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(body.trialEndsAt);
            const end = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 21, 59, 59)) : null; // 23:59:59 in South Africa
            if (!end || Number.isNaN(end.getTime())) return NextResponse.json({ error: 'Invalid trial end date' }, { status: 400 });
            if (end <= new Date()) return NextResponse.json({ error: 'The trial end date must be in the future' }, { status: 400 });
            if (!['TRIALING', 'ACTIVE'].includes(existing.subscriptionStatus)) {
                return NextResponse.json({ error: 'Settle or cancel unpaid invoices before extending a trial' }, { status: 400 });
            }
            data.trialEndsAt = end;
            data.subscriptionStatus = 'TRIALING';
        }

        if (body.pro !== undefined) {
            if (typeof body.pro !== 'boolean') return NextResponse.json({ error: 'Invalid pro' }, { status: 400 });
            // Turning it on twice changes nothing, so a second press can't restart the free month.
            if (!body.pro) {
                data.proSince = null;
                data.proFreeUntil = null;
            } else if (!existing.proSince) {
                data.proSince = new Date();
                data.proFreeUntil = body.proFreeMonth === true ? proFreeMonthEnd(data.proSince) : null;
            }
            data.proRequestedAt = null;
        }

        const updated = await prisma.school.update({
            where: { id },
            data,
        });

        await writeAuditLog({
            schoolId: id,
            userId: auth.userId,
            action: body.pro === true ? 'TURN_ON_PRO' : body.pro === false ? 'TURN_OFF_PRO' : body.isActive === false ? 'SUSPEND_SCHOOL' : body.isActive === true ? 'REACTIVATE_SCHOOL' : 'UPDATE_SCHOOL',
            entity: 'SCHOOL',
            entityId: id,
            details: data,
        });

        return NextResponse.json({ school: updated });
    } catch (error) {
        console.error('school PATCH', error);
        return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
    }
}
