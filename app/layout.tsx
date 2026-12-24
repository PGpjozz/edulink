import type { Metadata, Viewport } from 'next';
import ThemeRegistry from './theme/ThemeRegistry';
import { BRAND } from '@/lib/branding';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description: BRAND.description,
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: BRAND.shortName,
  },
  icons: {
    icon: [
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f59e0b',
};

import AuthProvider from './AuthProvider';
import PWARegistration from './components/PWARegistration';
import InstallPWA from './components/InstallPWA';
import { FeedbackProvider } from './components/ui/Feedback';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-ZA">
      <body>
        <PWARegistration />
        <AuthProvider>
          <ThemeRegistry>
            <FeedbackProvider>{children}</FeedbackProvider>
            <InstallPWA />
          </ThemeRegistry>
        </AuthProvider>
      </body>
    </html>
  );
}
