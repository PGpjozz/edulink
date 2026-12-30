import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [{ userAgent: '*', allow: ['/', '/privacy', '/terms'], disallow: ['/api/', '/dashboard/', '/admin/', '/auth/'] }],
        sitemap: `${siteUrl()}/sitemap.xml`,
    };
}
