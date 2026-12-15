/** The public address of the site, for links in metadata and the sitemap. */
export function siteUrl(): string {
    const raw = process.env.NEXTAUTH_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
    return raw.replace(/\/+$/, '');
}
