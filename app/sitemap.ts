import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';
import { TERMS_PUBLISHED } from '@/lib/legal';

export default function sitemap(): MetadataRoute.Sitemap {
    const base = siteUrl();
    return [
        { url: `${base}/`, changeFrequency: 'monthly', priority: 1 },
        { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.3 },
        ...(TERMS_PUBLISHED ? [{ url: `${base}/terms`, changeFrequency: 'yearly' as const, priority: 0.3 }] : []),
    ];
}
