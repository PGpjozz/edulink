import { isUnsetSaasFee } from './subscription';

export type BillingTier = 'SMALL' | 'MEDIUM' | 'LARGE';

export type PlanFeature =
    | 'admissions'
    | 'finance'
    | 'sms_alerts'
    | 'advanced_analytics'
    | 'api_access';

/** BrightCampus price: per active learner, per month (rand). Every school gets every feature except Pro. */
export const PRICE_PER_LEARNER = 12.5;

/**
 * Pro (AI features) costs this much more per active learner, per month (rand).
 * Change these two numbers to change the offer everywhere: invoices, the website and the app.
 */
export const PRO_PRICE_PER_LEARNER = 5;
/** Pro schools get one AI draft a month (for a quiz, lesson plan, worksheet, notice or some chat questions) for every this many learners. */
export const PRO_LEARNERS_PER_DRAFT = 2;
/** A test or exam paper reads and writes more than other drafts, so it uses this many. */
export const DRAFTS_PER_ASSESSMENT = 2;
/** This many Ask BrightCampus questions use one draft. A question about documents costs more to answer and uses a whole one. */
export const CHAT_QUESTIONS_PER_DRAFT = 5;

export const CHAT_COST_TEXT = `${CHAT_QUESTIONS_PER_DRAFT} chat questions use 1 AI draft. A question about documents or school records uses 1.`;

export function proMonthlyFee(learnerCount: number): number {
    return Math.round(learnerCount * PRO_PRICE_PER_LEARNER * 100) / 100;
}

/** A free first month: the same day and time next month, or that month's last day. */
export function proFreeMonthEnd(from: Date): Date {
    const end = new Date(from);
    end.setUTCMonth(end.getUTCMonth() + 1);
    if (end.getUTCDate() !== from.getUTCDate()) end.setUTCDate(0); // 31 January + 1 month is the end of February
    return end;
}

export function proMonthlyDrafts(learnerCount: number): number {
    return Math.ceil(learnerCount / PRO_LEARNERS_PER_DRAFT);
}

/** What pricing needs to know about a school. proSince is null when the school is not on Pro. */
export type PricedSchool = { tier: BillingTier; monthlyFee: number; proSince: Date | null; proFreeUntil: Date | null };

const ALL_FEATURES: PlanFeature[] = ['admissions', 'finance', 'sms_alerts', 'advanced_analytics', 'api_access'];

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

/** What a school pays a month: its agreed flat fee or learners x PRICE_PER_LEARNER, plus Pro if it has it. */
export function getEffectiveMonthlyFee(school: PricedSchool, learnerCount = 0): number {
    return calculateSchoolBill(school, learnerCount).totalAmount;
}

export type BillCalculation = {
    baseAmount: number;
    extraLearners: number;
    extraAmount: number;
    /** The Pro part of totalAmount; 0 without Pro. */
    proAmount: number;
    totalAmount: number;
    learnerCount: number;
    learnerLimit: number;
    /** True when billed per learner (baseAmount = learners x pricePerLearner). */
    perLearner: boolean;
    pricePerLearner: number;
};

export function calculateSchoolBill(
    school: PricedSchool,
    learnerCount: number,
    now: Date = new Date(),
): BillCalculation {
    const custom = customMonthlyFee(school);
    const baseAmount = custom ?? Math.round(learnerCount * PRICE_PER_LEARNER * 100) / 100;
    const isProBilled = school.proSince !== null && !(school.proFreeUntil && school.proFreeUntil > now);
    const proAmount = isProBilled ? proMonthlyFee(learnerCount) : 0;
    return {
        baseAmount,
        extraLearners: 0,
        extraAmount: 0,
        proAmount,
        totalAmount: Math.round((baseAmount + proAmount) * 100) / 100,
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
    advanced_analytics: 'Advanced analytics',
    api_access: 'API access',
};
