import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { guardDevRoute } from '@/lib/dev-routes';
import { BRAND_DEFAULTS } from '@/lib/branding';
import { isAuthorizedCronRequest } from '@/lib/cron-auth';
import { generateBillsForAllSchools, processOverdueSuspensions } from '@/lib/provider-billing';

async function findProviderUserId(): Promise<string | null> {
    const provider = await prisma.user.findFirst({
        where: { role: 'PROVIDER', isActive: true },
        select: { id: true },
    });
    return provider?.id ?? null;
}

async function runBilling(providerUserId: string, automated: boolean) {
    try {
        const results = await generateBillsForAllSchools(providerUserId);
        const { warned, warningFailed, suspended } = await processOverdueSuspensions(providerUserId);
        return NextResponse.json({
            ok: true,
            automated,
            summary: {
                created: results.filter((r) => r.status === 'created').length,
                skipped: results.filter((r) => r.status === 'skipped').length,
                errors: results.filter((r) => r.status === 'error').length,
                warned: warned.length,
                warningFailed: warningFailed.length,
                suspended: suspended.length,
            },
            results,
            warnedSchools: warned,
            warningFailedSchools: warningFailed,
            suspendedSchools: suspended,
        });
    } catch (error) {
        console.error('cron billing', error);
        return NextResponse.json({ error: 'Billing job failed' }, { status: 500 });
    }
}

async function runAutomated() {
    const providerUserId = await findProviderUserId();
    if (!providerUserId) {
        return NextResponse.json({ error: 'No provider user found' }, { status: 500 });
    }
    return runBilling(providerUserId, true);
}

/**
 * Scheduled billing run (Vercel Cron sends GET with `Authorization: Bearer $CRON_SECRET`).
 * Safe to run daily: bills are issued once per calendar month, and overdue schools are warned, then suspended.
 */
export async function GET(req: Request) {
    if (!isAuthorizedCronRequest(req)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return runAutomated();
}

/**
 * Manual or scheduled billing run. Accepts, in order:
 * - `Authorization: Bearer $CRON_SECRET` (production schedulers)
 * - `?secret=` dev secret (only when dev routes are enabled)
 * - a signed-in PROVIDER session
 */
export async function POST(req: Request) {
    if (isAuthorizedCronRequest(req)) {
        return runAutomated();
    }

    const secret = new URL(req.url).searchParams.get('secret');
    if (secret) {
        const blocked = guardDevRoute(BRAND_DEFAULTS.billingCronSecret, secret);
        if (blocked) return blocked;
        return runAutomated();
    }

    const { requireAuth } = await import('@/lib/api-auth');
    const auth = await requireAuth({ roles: ['PROVIDER'] });
    if (auth instanceof NextResponse) return auth;
    return runBilling(auth.userId, false);
}
