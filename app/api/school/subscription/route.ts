import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isAiConfigured, isPaymentSimulationAllowed } from '@/lib/env';
import {
    getEffectiveMonthlyFee,
    calculateSchoolBill,
    TIER_PLANS,
    PLAN_FEATURE_LABELS,
    proMonthlyDrafts,
    proMonthlyFee,
    PRO_PRICE_PER_LEARNER,
    type BillingTier,
} from '@/lib/provider-pricing';
import { getLearnerCount, markSchoolPaid } from '@/lib/provider-billing';
import { estimateNextInvoice } from '@/lib/school-subscription';
import {
    SUBSCRIPTION_STATUS_LABELS,
    billingStatusLabel,
    formatBillingPeriod,
} from '@/lib/subscription';

const SUBSCRIPTION_ROLES = ['SCHOOL_OWNER', 'PRINCIPAL', 'SCHOOL_ADMIN'];

export async function GET() {
    const session = await getServerSession(authOptions);

    if (!session?.user?.schoolId || !SUBSCRIPTION_ROLES.includes(session.user.role)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
        const school = await prisma.school.findUnique({
            where: { id: session.user.schoolId },
            include: {
                billings: { orderBy: { createdAt: 'desc' }, take: 24 },
            },
        });

        if (!school) {
            return NextResponse.json({ error: 'School not found' }, { status: 404 });
        }

        const learnerCount = await getLearnerCount(school.id);
        const tier = school.tier as BillingTier;
        const plan = TIER_PLANS[tier];
        const bill = calculateSchoolBill({ tier, monthlyFee: school.monthlyFee, proSince: school.proSince, proFreeUntil: school.proFreeUntil }, learnerCount);
        const effectiveMonthlyFee = getEffectiveMonthlyFee({ tier, monthlyFee: school.monthlyFee, proSince: school.proSince, proFreeUntil: school.proFreeUntil }, learnerCount);
        const estimate = estimateNextInvoice({ tier, monthlyFee: school.monthlyFee, proSince: school.proSince, proFreeUntil: school.proFreeUntil }, learnerCount);
        const openBill = school.billings.find((b) => b.status === 'PAST_DUE') ?? null;
        const latestPaid = school.billings.find((b) => b.status === 'ACTIVE') ?? null;

        const trialDaysLeft =
            school.subscriptionStatus === 'TRIALING' && school.trialEndsAt
                ? Math.max(
                      0,
                      Math.ceil(
                          (school.trialEndsAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
                      ),
                  )
                : null;

        return NextResponse.json({
            school: {
                id: school.id,
                name: school.name,
                tier: school.tier,
                isActive: school.isActive,
                subscriptionStatus: school.subscriptionStatus,
                trialEndsAt: school.trialEndsAt,
                currentPeriodEnd: school.currentPeriodEnd,
                tuitionFee: school.tuitionFee,
            },
            pricing: {
                effectiveMonthlyFee,
                perLearner: bill.perLearner,
                pricePerLearner: bill.pricePerLearner,
                features: plan.features.map((f) => ({
                    key: f,
                    label: PLAN_FEATURE_LABELS[f],
                })),
            },
            /** Null until AI is set up for BrightCampus, so schools are not offered something that can't work yet. */
            pro: isAiConfigured() || school.proSince
                ? {
                      active: school.proSince !== null,
                      freeUntil: school.proFreeUntil && school.proFreeUntil > new Date() ? school.proFreeUntil : null,
                      requested: school.proRequestedAt !== null,
                      pricePerLearner: PRO_PRICE_PER_LEARNER,
                      monthlyFee: proMonthlyFee(learnerCount),
                      monthlyDrafts: proMonthlyDrafts(learnerCount),
                  }
                : null,
            usage: { learnerCount },
            estimate: {
                baseAmount: estimate.baseAmount,
                extraLearners: estimate.extraLearners,
                extraAmount: estimate.extraAmount,
                proAmount: estimate.proAmount,
                totalAmount: estimate.totalAmount,
            },
            openBill,
            latestPaid,
            trialDaysLeft,
            statusLabel: SUBSCRIPTION_STATUS_LABELS[school.subscriptionStatus] ?? school.subscriptionStatus,
            billings: school.billings.map((b) => ({
                ...b,
                statusLabel: billingStatusLabel(b.status),
                periodLabel: formatBillingPeriod(b.periodStart, b.periodEnd),
                invoiceUrl: `/api/billing/${b.id}/invoice`,
            })),
        });
    } catch (error) {
        console.error('subscription GET', error);
        return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
    }
}

export async function PATCH(req: Request) {
    const session = await getServerSession(authOptions);

    if (!session?.user?.schoolId || !SUBSCRIPTION_ROLES.includes(session.user.role)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isPaymentSimulationAllowed()) {
        return NextResponse.json(
            { error: 'Manual payment marking is disabled. Configure PayFast for production billing.' },
            { status: 403 },
        );
    }

    try {
        const { billingId } = await req.json();

        const billing = await prisma.billing.findUnique({ where: { id: billingId } });

        if (!billing || billing.schoolId !== session.user.schoolId) {
            return NextResponse.json({ error: 'Billing record not found' }, { status: 404 });
        }

        const updatedBilling = await prisma.billing.update({
            where: { id: billingId },
            data: { status: 'ACTIVE' },
        });

        await markSchoolPaid(session.user.schoolId, billing.periodEnd);

        await prisma.auditLog.create({
            data: {
                schoolId: session.user.schoolId,
                userId: session.user.id,
                action: 'PAY_SUBSCRIPTION',
                entity: 'BILLING',
                entityId: billingId,
                details: { amount: billing.totalAmount, simulated: true },
            },
        });

        return NextResponse.json(updatedBilling);
    } catch (error) {
        console.error('subscription PATCH', error);
        return NextResponse.json({ error: 'Internal Error' }, { status: 500 });
    }
}
