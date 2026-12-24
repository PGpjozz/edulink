import type { Metadata } from 'next';
import HomePage from '@/app/components/marketing/HomePage';
import { faq } from '@/app/components/marketing/content';
import { BRAND } from '@/lib/branding';
import { PRICE_PER_LEARNER, PRO_PRICE_PER_LEARNER } from '@/lib/provider-pricing';
import { isAiConfigured } from '@/lib/env';
import { siteUrl } from '@/lib/site-url';

const rand = (n: number) => `R${n.toFixed(2).replace('.', ',')}`;
/** Null until AI is set up, so the site doesn't sell Pro before it works. */
const proPricePerLearner = isAiConfigured() ? PRO_PRICE_PER_LEARNER : null;

const description = `School management for South African schools: attendance, homework, marks, reports, fees and parent updates on WhatsApp, in one app. ${rand(PRICE_PER_LEARNER)} per learner per month${proPricePerLearner ? ', with optional AI tools for teachers' : ', every feature included'}.`;

export const metadata: Metadata = {
    title: `${BRAND.name}: school management for South African schools`,
    description,
    alternates: { canonical: '/' },
    openGraph: {
        type: 'website',
        url: '/',
        siteName: BRAND.name,
        title: `${BRAND.name}: the whole school day in one simple app`,
        description,
        locale: 'en_ZA',
        images: [{ url: '/marketing/hero-courtyard.jpg', alt: 'A sunlit school courtyard' }],
    },
    twitter: { card: 'summary_large_image', title: BRAND.name, description, images: ['/marketing/hero-courtyard.jpg'] },
};

export default function Home() {
    const url = siteUrl();
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: BRAND.name,
            applicationCategory: 'EducationalApplication',
            operatingSystem: 'Web, Android, iOS',
            url,
            description,
            offers: {
                '@type': 'Offer',
                price: PRICE_PER_LEARNER.toFixed(2),
                priceCurrency: 'ZAR',
                description: 'Per active learner per month',
            },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq(proPricePerLearner && rand(proPricePerLearner)).map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
        },
    ];
    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
            <HomePage pricePerLearner={PRICE_PER_LEARNER} proPricePerLearner={proPricePerLearner} />
        </>
    );
}
