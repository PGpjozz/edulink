import { siteUrl } from './site-url';

/**
 * Links to give a school. They use the live site address with ?school=, so
 * they work before any custom school domain is set up.
 */
export function schoolLinks(subdomain: string | null | undefined): { signInUrl: string | null; applyUrl: string | null } {
    if (!subdomain) return { signInUrl: null, applyUrl: null };
    const base = siteUrl();
    const q = `?school=${encodeURIComponent(subdomain)}`;
    return { signInUrl: `${base}/auth/signin${q}`, applyUrl: `${base}/apply${q}` };
}
