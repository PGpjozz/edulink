import crypto from 'crypto';

/** Minimum length for CRON_SECRET so a weak value can't be brute-forced. */
const MIN_CRON_SECRET_LENGTH = 32;

export function getCronSecret(): string | null {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || secret.length < MIN_CRON_SECRET_LENGTH) return null;
    return secret;
}

/**
 * True when the request carries `Authorization: Bearer <CRON_SECRET>`.
 * Vercel Cron sends this header automatically when CRON_SECRET is set on the project.
 */
export function isAuthorizedCronRequest(req: Request): boolean {
    const secret = getCronSecret();
    if (!secret) return false;

    const header = req.headers.get('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!match) return false;

    const provided = Buffer.from(match[1]);
    const expected = Buffer.from(secret);
    if (provided.length !== expected.length) return false;
    return crypto.timingSafeEqual(provided, expected);
}
