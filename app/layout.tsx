import type { Metadata, Viewport } from 'next';
import ThemeRegistry from './theme/ThemeRegistry';
import { BRAND } from '@/lib/branding';
import { siteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description: BRAND.description,
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: BRAND.shortName,
  },
  icons: {
    icon: [
      { url: '/brightcampus-icon.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icon-512x512.png',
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
        <InstallPWA />
        <AuthProvider>
          <ThemeRegistry>
            <FeedbackProvider>{children}</FeedbackProvider>
          </ThemeRegistry>
        </AuthProvider>
      </body>
    </html>
  );
}
