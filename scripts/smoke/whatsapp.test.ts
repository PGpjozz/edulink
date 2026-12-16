import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import {
    checkMonthlyLimit,
    consentKeyword,
    countParams,
    explainError,
    formatPhone,
    inServiceWindow,
    isRetryableError,
    mapWebhookStatus,
    nextStatus,
    normalizePhone,
    parseChannel,
    pickTemplate,
    RECOMMENDED_TEMPLATES,
    templateParams,
    templateValue,
} from '../../lib/whatsapp/rules';
import { decryptSecret, encryptSecret, validSignature, whatsappSetupStatus } from '../../lib/whatsapp/config';

describe('WhatsApp phone numbers', () => {
    it('turns South African numbers into international digits', () => {
        assert.equal(normalizePhone('082 123 4567'), '27821234567');
        assert.equal(normalizePhone('+27 82 123 4567'), '27821234567');
        assert.equal(normalizePhone('0027821234567'), '27821234567');
        assert.equal(normalizePhone('(082) 123-4567'), '27821234567');
    });
    it('refuses things that cannot be a mobile number', () => {
        assert.equal(normalizePhone(''), null);
        assert.equal(normalizePhone(null), null);
        assert.equal(normalizePhone('12345'), null);
    });
    it('formats for display', () => {
        assert.equal(formatPhone('27821234567'), '+27 82 123 4567');
    });
});

describe('WhatsApp delivery statuses', () => {
    it('only moves forward, whatever order webhooks arrive in', () => {
        assert.equal(nextStatus('SENT', 'DELIVERED'), 'DELIVERED');
        assert.equal(nextStatus('READ', 'DELIVERED'), 'READ');
        assert.equal(nextStatus('DELIVERED', 'SENT'), 'DELIVERED');
        assert.equal(nextStatus('SENT', 'FAILED'), 'FAILED');
        assert.equal(nextStatus('DELIVERED', 'FAILED'), 'DELIVERED');
        assert.equal(nextStatus('QUEUED', 'nonsense'), 'QUEUED');
    });
    it('maps Meta status words', () => {
        assert.equal(mapWebhookStatus('read'), 'READ');
        assert.equal(mapWebhookStatus('deleted'), null);
    });
    it('retries rate limits and server faults, not bad requests', () => {
        assert.equal(isRetryableError(130429, 400), true);
        assert.equal(isRetryableError(undefined, 503), true);
        assert.equal(isRetryableError(131026, 400), false);
        assert.equal(isRetryableError(190, 401), false);
        assert.match(explainError(190, ''), /Reconnect/);
    });
});

describe('WhatsApp templates and the 24-hour window', () => {
    it('knows when free text is allowed', () => {
        const now = new Date('2026-06-01T12:00:00Z');
        assert.equal(inServiceWindow(new Date('2026-06-01T08:00:00Z'), now), true);
        assert.equal(inServiceWindow(new Date('2026-05-31T11:00:00Z'), now), false);
        assert.equal(inServiceWindow(null, now), false);
    });
    it('cleans template values (no new lines, capped)', () => {
        assert.equal(templateValue('Line one\n\nLine two\tend'), 'Line one Line two end');
        assert.equal(templateValue('a      b'), 'a   b');
        assert.equal(templateValue(''), '-');
        assert.equal(templateValue('x'.repeat(50), 10).length, 10);
    });
    it('fills values in school, heading, details order', () => {
        const v = { school: 'Ridgeview', heading: 'Sports day', details: 'Friday' };
        assert.deepEqual(templateParams(3, v), ['Ridgeview', 'Sports day', 'Friday']);
        assert.deepEqual(templateParams(2, v), ['Sports day', 'Friday']);
        assert.deepEqual(templateParams(1, v), ['Friday']);
        assert.deepEqual(templateParams(0, v), []);
        assert.equal(templateParams(4, v).length, 4);
    });
    it('picks an approved template for the purpose, falling back to general', () => {
        const t = (name: string, purpose: string, status = 'APPROVED') => ({ name, language: 'en', paramCount: 3, purpose, status });
        const list = [t('gen', 'GENERAL'), t('exam', 'EXAM', 'PENDING'), t('msg', 'MESSAGE')];
        assert.equal(pickTemplate(list, 'EXAM')?.name, 'gen');
        assert.equal(pickTemplate(list, 'MESSAGE')?.name, 'msg');
        assert.equal(pickTemplate([t('gen', 'GENERAL')], 'MESSAGE'), null);
    });
    it('recommended templates follow Meta rules (3 values, not starting or ending with one)', () => {
        for (const r of RECOMMENDED_TEMPLATES) {
            assert.equal(countParams(r.body), 3, r.name);
            assert.equal(r.example.length, 3, r.name);
            assert.ok(!/^\s*\{\{/.test(r.body) && !/\}\}\s*\.?$/.test(r.body), r.name);
            assert.match(r.name, /^[a-z0-9_]+$/);
        }
    });
});

describe('WhatsApp consent, channels and limits', () => {
    it('recognises STOP and START replies', () => {
        assert.equal(consentKeyword(' stop '), 'STOP');
        assert.equal(consentKeyword('Unsubscribe!'), 'STOP');
        assert.equal(consentKeyword('START'), 'START');
        assert.equal(consentKeyword('Please stop by the office'), null);
    });
    it('defaults to in-app', () => {
        assert.equal(parseChannel('WHATSAPP'), 'WHATSAPP');
        assert.equal(parseChannel('SMS'), 'IN_APP');
        assert.equal(parseChannel(undefined), 'IN_APP');
    });
    it('enforces the monthly limit', () => {
        assert.equal(checkMonthlyLimit(10, 5, 100).ok, true);
        assert.equal(checkMonthlyLimit(98, 5, 100).ok, false);
        assert.equal(checkMonthlyLimit(0, 1, 0).ok, false);
    });
});

describe('WhatsApp secrets and webhook signatures', () => {
    it('encrypts tokens so they cannot be read from the database', () => {
        process.env.WHATSAPP_TOKEN_KEY = randomBytes(32).toString('base64');
        const stored = encryptSecret('EAAG-secret-token');
        assert.ok(!stored.includes('EAAG'));
        assert.equal(decryptSecret(stored), 'EAAG-secret-token');
        assert.notEqual(encryptSecret('same'), encryptSecret('same'));
        const tampered = stored.slice(0, -4) + (stored.endsWith('AAAA') ? 'BBBB' : 'AAAA');
        assert.throws(() => decryptSecret(tampered));
    });
    it('accepts only bodies signed with the app secret', () => {
        const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
        const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(body).digest('hex');
        assert.equal(validSignature(body, sig, 'app-secret'), true);
        assert.equal(validSignature(body + ' ', sig, 'app-secret'), false);
        assert.equal(validSignature(body, sig, 'other-secret'), false);
        assert.equal(validSignature(body, null, 'app-secret'), false);
        assert.equal(validSignature(body, 'sha256=zz', 'app-secret'), false);
    });
    it('reports which settings are missing', () => {
        const saved = { ...process.env };
        delete process.env.META_APP_SECRET;
        delete process.env.WHATSAPP_VERIFY_TOKEN;
        process.env.WHATSAPP_TOKEN_KEY = 'short';
        const s = whatsappSetupStatus();
        assert.equal(s.ready, false);
        assert.deepEqual(s.missing.sort(), ['META_APP_SECRET', 'WHATSAPP_TOKEN_KEY', 'WHATSAPP_VERIFY_TOKEN']);
        process.env = saved;
    });
});
