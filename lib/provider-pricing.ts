import { isUnsetSaasFee } from './subscription';

export type BillingTier = 'SMALL' | 'MEDIUM' | 'LARGE';

export type PlanFeature =
    | 'admissions'
    | 'finance'
    | 'sms_alerts'
    | 'ai_assistant'
    | 'advanced_analytics'
    | 'api_access';

/** BrightCampus price: per active learner, per month (rand). Every school gets every feature. */
export const PRICE_PER_LEARNER = 12.5;

const ALL_FEATURES: PlanFeature[] = ['admissions', 'finance', 'sms_alerts', 'ai_assistant', 'advanced_analytics', 'api_access'];

/**
 * Tiers are now only a size label for the provider's own records. Pricing is
 * the same for all: PRICE_PER_LEARNER per active learner each month, no limit.
 */
export const TIER_PLANS: Record<
    BillingTier,
    {
        label: string;
        description: string;
        /** 0: billed per learner. */
        defaultMonthlyFee: number;
        learnerLimit: number;
        overagePerLearner: number;
        features: PlanFeature[];
    }
> = {
    SMALL: { label: 'Small school', description: 'Up to about 200 learners', defaultMonthlyFee: 0, learnerLimit: Infinity, overagePerLearner: 0, features: ALL_FEATURES },
    MEDIUM: { label: 'Medium school', description: 'About 200 to 500 learners', defaultMonthlyFee: 0, learnerLimit: Infinity, overagePerLearner: 0, features: ALL_FEATURES },
    LARGE: { label: 'Large school', description: 'More than 500 learners', defaultMonthlyFee: 0, learnerLimit: Infinity, overagePerLearner: 0, features: ALL_FEATURES },
};

/** Flat fees the old plans saved on schools when they were onboarded; these now mean "bill per learner". */
const OLD_PLAN_FEES = [2500, 5500, 12000];

/** A flat monthly fee agreed with one school, or null when the school pays per learner. */
export function customMonthlyFee(school: { monthlyFee: number }): number | null {
    const fee = Number(school.monthlyFee);
    if (isUnsetSaasFee(fee) || OLD_PLAN_FEES.includes(fee)) return null;
    return fee;
}

export function getTierDefaultFee(tier: BillingTier): number {
    return TIER_PLANS[tier].defaultMonthlyFee;
}

/** What a school pays a month: its agreed flat fee, or learners x PRICE_PER_LEARNER. */
export function getEffectiveMonthlyFee(school: { tier: BillingTier; monthlyFee: number }, learnerCount = 0): number {
    return customMonthlyFee(school) ?? Math.round(learnerCount * PRICE_PER_LEARNER * 100) / 100;
}

export type BillCalculation = {
    baseAmount: number;
    extraLearners: number;
    extraAmount: number;
    totalAmount: number;
    learnerCount: number;
    learnerLimit: number;
    /** True when billed per learner (baseAmount = learners x pricePerLearner). */
    perLearner: boolean;
    pricePerLearner: number;
};

export function calculateSchoolBill(
    school: { tier: BillingTier; monthlyFee: number },
    learnerCount: number,
): BillCalculation {
    const custom = customMonthlyFee(school);
    const baseAmount = custom ?? Math.round(learnerCount * PRICE_PER_LEARNER * 100) / 100;
    return {
        baseAmount,
        extraLearners: 0,
        extraAmount: 0,
        totalAmount: baseAmount,
        learnerCount,
        learnerLimit: learnerCount,
        perLearner: custom === null,
        pricePerLearner: PRICE_PER_LEARNER,
    };
}

export function tierHasFeature(tier: BillingTier, feature: PlanFeature): boolean {
    return TIER_PLANS[tier].features.includes(feature);
}

export const PLAN_FEATURE_LABELS: Record<PlanFeature, string> = {
    admissions: 'Online admissions',
    finance: 'Fee management & invoicing',
    sms_alerts: 'SMS absence alerts',
    ai_assistant: 'AI teaching assistant',
    advanced_analytics: 'Advanced analytics',
    api_access: 'API access',
};
