import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Server-only WhatsApp configuration. These are BrightCampus's Meta app settings (one app for all schools);
 * each school connects its OWN WhatsApp Business number to that app, and its token is stored encrypted per school.
 *
 *   META_APP_ID              Meta app id (developers.facebook.com → your app)            needed for Embedded Signup
 *   META_APP_SECRET          Meta app secret: checks webhook signatures, exchanges codes  required
 *   META_ES_CONFIG_ID        Facebook Login for Business configuration id                 needed for Embedded Signup
 *   WHATSAPP_VERIFY_TOKEN    Any long random string; typed into Meta's webhook settings   required
 *   WHATSAPP_TOKEN_KEY       32 random bytes, base64 or hex: encrypts schools' tokens     required
 *   WHATSAPP_GRAPH_VERSION   Graph API version, default v23.0                             optional
 */
export function whatsappEnv() {
    return {
        appId: process.env.META_APP_ID?.trim() || null,
        appSecret: process.env.META_APP_SECRET?.trim() || null,
        configId: process.env.META_ES_CONFIG_ID?.trim() || null,
        verifyToken: process.env.WHATSAPP_VERIFY_TOKEN?.trim() || null,
        tokenKey: process.env.WHATSAPP_TOKEN_KEY?.trim() || null,
        graphVersion: process.env.WHATSAPP_GRAPH_VERSION?.trim() || 'v23.0',
    };
}

/** What is missing before schools can connect, and whether Embedded Signup can be offered. */
export function whatsappSetupStatus() {
    const env = whatsappEnv();
    const missing: string[] = [];
    if (!env.appSecret) missing.push('META_APP_SECRET');
    if (!env.verifyToken) missing.push('WHATSAPP_VERIFY_TOKEN');
    if (!env.tokenKey || !keyBytes(env.tokenKey)) missing.push('WHATSAPP_TOKEN_KEY');
    return {
        ready: missing.length === 0,
        missing,
        embeddedSignup: missing.length === 0 && !!env.appId && !!env.configId,
        appId: env.appId,
        configId: env.configId,
        graphVersion: env.graphVersion,
    };
}

function keyBytes(raw: string): Buffer | null {
    const tries = [/^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : null, Buffer.from(raw, 'base64')];
    return tries.find((b) => b && b.length === 32) ?? null;
}

function requireKey(): Buffer {
    const raw = whatsappEnv().tokenKey;
    const key = raw ? keyBytes(raw) : null;
    if (!key) throw new Error('WHATSAPP_TOKEN_KEY is missing or is not 32 bytes (base64 or hex).');
    return key;
}

/** Encrypts a token for the database: "v1:<iv>:<tag>:<ciphertext>" in base64. */
export function encryptSecret(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', requireKey(), iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decryptSecret(stored: string): string {
    const [v, iv, tag, data] = stored.split(':');
    if (v !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised encrypted token');
    const decipher = createDecipheriv('aes-256-gcm', requireKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

/** Checks Meta's X-Hub-Signature-256 header against the raw request body. */
export function validSignature(rawBody: string, header: string | null, appSecret: string): boolean {
    if (!header?.startsWith('sha256=')) return false;
    const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest();
    const given = Buffer.from(header.slice(7), 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
}
