import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateSaId, normalizeSaId } from '../../lib/sa-id';
import { validatePassword, generateTemporaryPassword } from '../../lib/password';
import { resolveAvailableDashboards, canAccessDashboardPath } from '../../lib/dashboard-roles';
import { canMessage, isMessagingRole } from '../../lib/messaging';
import { capsLevel, currentSchoolTerm } from '../../lib/caps';
import { createPasswordResetToken, verifyPasswordResetToken } from '../../lib/password-reset-token';
import { canManageAdmissions, hasPermission } from '../../lib/permissions';
import { calculateSchoolBill, getTierDefaultFee, getEffectiveMonthlyFee, proFreeMonthEnd, proMonthlyDrafts, proMonthlyFee, DRAFTS_PER_ASSESSMENT, PRO_PRICE_PER_LEARNER } from '../../lib/provider-pricing';
import { getTuitionFee, overdueStep, suspensionDate } from '../../lib/subscription';
import { isLegalComplete } from '../../lib/legal';
import { createImpersonationToken, verifyImpersonationToken } from '../../lib/impersonation-token';
import { isAuthorizedCronRequest } from '../../lib/cron-auth';

describe('SA ID validation', () => {
    it('accepts a valid test ID', () => {
        const result = validateSaId('0801015001085');
        assert.equal(result.valid, true);
    });

    it('rejects wrong length', () => {
        const result = validateSaId('12345');
        assert.equal(result.valid, false);
    });

    it('normalizes spaces and dashes', () => {
        assert.equal(normalizeSaId('0801 0150 0108 5'), '0801015001085');
    });
});

describe('Password policy', () => {
    it('rejects weak default passwords', () => {
        // validatePassword returns an error message string when the password is rejected
        assert.equal(typeof validatePassword('password123'), 'string');
        assert.equal(typeof validatePassword('principal123'), 'string');
    });

    it('accepts strong passwords', () => {
        assert.equal(validatePassword('MySecurePass2026!'), null);
    });

    it('generates temporary passwords', () => {
        const pw = generateTemporaryPassword();
        assert.ok(pw.length >= 12);
        assert.equal(validatePassword(pw), null);
    });
});

describe('Password reset tokens', () => {
    it('creates and verifies a token', () => {
        process.env.NEXTAUTH_SECRET = 'test-secret-at-least-32-characters-long';
        const token = createPasswordResetToken('user-123');
        const verified = verifyPasswordResetToken(token);
        assert.deepEqual(verified, { userId: 'user-123' });
    });

    it('rejects invalid tokens', () => {
        process.env.NEXTAUTH_SECRET = 'test-secret-at-least-32-characters-long';
        assert.equal(verifyPasswordResetToken('not-a-valid-token'), null);
    });
});

describe('Messaging rules', () => {
    it('allows parent and staff messaging', () => {
        assert.equal(canMessage('PARENT', 'TEACHER'), true);
        assert.equal(canMessage('TEACHER', 'PARENT'), true);
    });

    it('allows learner and teacher messaging', () => {
        assert.equal(canMessage('LEARNER', 'TEACHER'), true);
        assert.equal(canMessage('TEACHER', 'LEARNER'), true);
    });

    it('blocks learner to learner', () => {
        assert.equal(canMessage('LEARNER', 'LEARNER'), false);
    });

    it('includes learner in messaging roles', () => {
        assert.equal(isMessagingRole('LEARNER'), true);
    });
});

describe('CAPS levels', () => {
    it('maps percentages to levels', () => {
        assert.equal(capsLevel(85).level, 7);
        assert.equal(capsLevel(55).level, 4);
        assert.equal(capsLevel(25).level, 1);
    });

    it('returns current school term label', () => {
        const term = currentSchoolTerm(new Date('2026-06-15'));
        assert.match(term.label, /Term 2, 2026/);
    });
});

describe('Permissions', () => {
    it('school owner has admissions permission', () => {
        assert.equal(canManageAdmissions({ role: 'SCHOOL_OWNER', permissions: [] }), true);
    });

    it('delegated finance permission works', () => {
        assert.equal(
            hasPermission({ role: 'TEACHER', permissions: ['MANAGE_FINANCE'] }, 'MANAGE_FINANCE'),
            true,
        );
    });
});

describe('Dashboard roles', () => {
    it('principal with teacher profile gets teacher dashboard', () => {
        const roles = resolveAvailableDashboards({
            primaryRole: 'PRINCIPAL',
            hasTeacherProfile: true,
            leadsDepartment: false,
        });
        assert.deepEqual(roles, ['PRINCIPAL', 'TEACHER']);
    });

    it('school owner can access principal paths', () => {
        assert.equal(
            canAccessDashboardPath('/dashboard/principal/finance', ['SCHOOL_OWNER']),
            true,
        );
    });
});

describe('Provider pricing', () => {
    it('bills R12.50 per active learner', () => {
        const bill = calculateSchoolBill({ tier: 'SMALL', monthlyFee: 0, proSince: null, proFreeUntil: null }, 220);
        assert.equal(bill.perLearner, true);
        assert.equal(bill.baseAmount, 2750);
        assert.equal(bill.totalAmount, 2750);
        assert.equal(bill.extraAmount, 0);
        assert.equal(getTierDefaultFee('MEDIUM'), 0);
    });

    it('fees saved by the old plans mean per learner', () => {
        for (const fee of [0, 1000, 2500, 5500, 12000]) {
            assert.equal(getEffectiveMonthlyFee({ tier: 'SMALL', monthlyFee: fee, proSince: null, proFreeUntil: null }, 100), 1250);
        }
    });

    it('keeps a flat fee agreed with one school', () => {
        const bill = calculateSchoolBill({ tier: 'LARGE', monthlyFee: 3000, proSince: null, proFreeUntil: null }, 900);
        assert.equal(bill.perLearner, false);
        assert.equal(bill.totalAmount, 3000);
    });

    it('rounds to cents', () => {
        assert.equal(calculateSchoolBill({ tier: 'SMALL', monthlyFee: 0, proSince: null, proFreeUntil: null }, 3).totalAmount, 37.5);
    });

    it('adds Pro per learner, on top of a flat fee too', () => {
        const proSince = new Date();
        const bill = calculateSchoolBill({ tier: 'SMALL', monthlyFee: 0, proSince, proFreeUntil: null }, 100);
        assert.deepEqual([bill.baseAmount, bill.proAmount, bill.totalAmount], [1250, 100 * PRO_PRICE_PER_LEARNER, 1250 + 100 * PRO_PRICE_PER_LEARNER]);
        assert.equal(getEffectiveMonthlyFee({ tier: 'LARGE', monthlyFee: 3000, proSince, proFreeUntil: null }, 900), 3000 + 900 * PRO_PRICE_PER_LEARNER);
        assert.equal(calculateSchoolBill({ tier: 'SMALL', monthlyFee: 0, proSince: null, proFreeUntil: null }, 100).proAmount, 0);
    });

    it('leaves Pro off the bill until the free month ends', () => {
        const proSince = new Date('2027-01-31T08:00:00Z');
        const proFreeUntil = proFreeMonthEnd(proSince);
        assert.equal(proFreeUntil.toISOString(), '2027-02-28T08:00:00.000Z');
        const school = { tier: 'SMALL' as const, monthlyFee: 0, proSince, proFreeUntil };
        assert.equal(calculateSchoolBill(school, 100, new Date('2027-02-01T00:00:00Z')).proAmount, 0);
        assert.equal(calculateSchoolBill(school, 100, new Date('2027-03-01T00:00:00Z')).proAmount, proMonthlyFee(100));
        assert.equal(proFreeMonthEnd(new Date('2026-12-24T08:00:00Z')).toISOString(), '2027-01-24T08:00:00.000Z');
    });

    it('covers the most a Pro school can cost in AI drafts', () => {
        const MAX_RAND_PER_DRAFT = 9; // estimate for a draft at the input limit
        for (const learners of [100, 101, 500, 1200]) {
            // The most a test or exam can use: 100 000 tokens read at $4 and 24 000 written at $20 a million, at R18 to the dollar.
            assert.ok(Math.floor(proMonthlyDrafts(learners) / DRAFTS_PER_ASSESSMENT) * (0.4 + 0.48) * 18 <= proMonthlyFee(learners));
            assert.ok(proMonthlyDrafts(learners) * MAX_RAND_PER_DRAFT <= proMonthlyFee(learners));
        }
    });
});

describe('Tuition vs SaaS fees', () => {
    it('uses tuitionFee when set', () => {
        assert.equal(getTuitionFee({ tuitionFee: 2000 }), 2000);
        assert.equal(getTuitionFee({ tuitionFee: 0 }), 1500);
    });
});

describe('Impersonation tokens', () => {
    it('creates and verifies provider impersonation token', () => {
        process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || 'test-secret-for-smoke-tests-32chars';
        const token = createImpersonationToken('provider-1', 'user-2');
        const parsed = verifyImpersonationToken(token);
        assert.ok(parsed);
        assert.equal(parsed?.providerUserId, 'provider-1');
        assert.equal(parsed?.targetUserId, 'user-2');
    });
});

describe('Cron authorization', () => {
    const secret = 'a'.repeat(40);
    const req = (auth?: string) =>
        new Request('https://example.com/api/provider/cron/billing', {
            headers: auth ? { authorization: auth } : {},
        });

    it('accepts the configured bearer secret', () => {
        process.env.CRON_SECRET = secret;
        assert.equal(isAuthorizedCronRequest(req(`Bearer ${secret}`)), true);
    });

    it('rejects a wrong or missing secret', () => {
        process.env.CRON_SECRET = secret;
        assert.equal(isAuthorizedCronRequest(req('Bearer wrong')), false);
        assert.equal(isAuthorizedCronRequest(req()), false);
    });

    it('rejects everything when CRON_SECRET is unset or too short', () => {
        delete process.env.CRON_SECRET;
        assert.equal(isAuthorizedCronRequest(req('Bearer ')), false);
        process.env.CRON_SECRET = 'short';
        assert.equal(isAuthorizedCronRequest(req('Bearer short')), false);
        delete process.env.CRON_SECRET;
    });
});

describe('Suspension for unpaid invoices', () => {
    const createdAt = new Date('2026-12-01T04:00:00Z');
    const at = (iso: string) => new Date(iso);

    it('warns 7 days before day 30, not earlier', () => {
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt: null }, at('2026-12-24T03:59:00Z')), 'wait');
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt: null }, at('2026-12-24T04:00:00Z')), 'warn');
    });

    it('never suspends without a warning, however old the invoice', () => {
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt: null }, at('2027-06-01T04:00:00Z')), 'warn');
    });

    it('suspends 7 days after the warning, and not before day 30', () => {
        const suspensionWarnedAt = at('2026-12-24T04:00:00Z');
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt }, at('2026-12-31T03:59:00Z')), 'wait');
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt }, at('2026-12-31T04:00:00Z')), 'suspend');
    });

    it('gives the full notice when the warning goes out late', () => {
        const suspensionWarnedAt = at('2027-02-01T04:00:00Z');
        assert.equal(suspensionDate({ createdAt }, suspensionWarnedAt).toISOString(), '2027-02-08T04:00:00.000Z');
        assert.equal(overdueStep({ createdAt, suspensionWarnedAt }, at('2027-02-07T04:00:00Z')), 'wait');
    });
});

describe('Terms of use', () => {
    const full = {
        legalName: 'Test (Pty) Ltd', businessType: 'private company', registrationNumber: '1', placeOfRegistration: 'South Africa',
        directors: 'A', address: 'B', phone: 'C', supportEmail: 'd@example.com', vatRegistered: false, effectiveDate: '1 January 2027',
    };

    it('stay hidden until every business detail is filled in', () => {
        assert.equal(isLegalComplete(full), true);
        assert.equal(isLegalComplete({ ...full, address: ' ' }), false);
        assert.equal(isLegalComplete({ ...full, vatRegistered: null }), false);
    });
});
