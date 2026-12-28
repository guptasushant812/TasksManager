import type { Metadata, Viewport } from 'next';
import {
  Plus_Jakarta_Sans,
  Outfit,
  JetBrains_Mono,
  Inter,
  Source_Serif_4,
  Zen_Kaku_Gothic_New,
} from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta',
});

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  preload: false,
  variable: '--font-outfit',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  display: 'swap',
  preload: false,
  variable: '--font-jetbrains',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  preload: false,
  variable: '--font-inter-loaded',
});

const sourceSerif4 = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  style: ['normal', 'italic'],
  display: 'swap',
  preload: false,
  variable: '--font-source-serif',
});

const zenKakuGothicNew = Zen_Kaku_Gothic_New({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  display: 'swap',
  preload: false,
  variable: '--font-zen-kaku',
});
import { TaskProvider } from '@/context/TaskContext';
import Sidebar from '@/components/layout/Sidebar';
import PasswordGate from '@/components/auth/PasswordGate';
import ToastContainer from '@/components/ui/ToastContainer';
import AccountSyncManager from '@/components/layout/AccountSyncManager';

import { getSiteUrl } from '@/lib/siteUrl';
import { DEFAULT_TITLE, OG_IMAGE, SITE_NAME, TWITTER_IMAGE } from '@/lib/metadata';

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#090a10' },
    { media: '(prefers-color-scheme: dark)', color: '#090a10' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: DEFAULT_TITLE,
    template: '%s | TasksManager',
  },
  description:
    'Modern, agile task management with intelligent AI task parsing, automatic multi-tier escalation thresholds, client follow-up tracking, and public status portals.',
  keywords: [
    'TasksManager',
    'task manager',
    'escalation management',
    'follow-up tracking',
    'productivity dashboard',
    'workflow automation',
    'team task management',
    'AI task parser',
  ],
  authors: [{ name: 'TasksManager Team' }],
  creator: 'TasksManager',
  publisher: 'TasksManager',
  applicationName: 'TasksManager',
  generator: 'Next.js',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description:
      'Manage team workflows, log follow-ups, configure multi-tier escalations, and share real-time public project status with TasksManager.',
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description:
      'Streamline task tracking, multi-tier team escalations, and client follow-ups in one streamlined platform.',
    images: [TWITTER_IMAGE],
  },
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  category: 'Productivity',
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${siteUrl}/#website`,
      url: siteUrl,
      name: 'TasksManager',
      description: 'Intelligent task management, client follow-up tracking, and multi-tier managerial escalations.',
      publisher: {
        '@id': `${siteUrl}/#organization`,
      },
    },
    {
      '@type': 'Organization',
      '@id': `${siteUrl}/#organization`,
      name: 'TasksManager',
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/icon-512.png`,
        width: 512,
        height: 512,
      },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${siteUrl}/#software`,
      name: 'TasksManager',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript. Requires HTML5.',
      description:
        'Modern, agile task management with intelligent AI task parsing, automatic multi-tier escalation thresholds, client follow-up tracking, and public status portals.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
      publisher: {
        '@id': `${siteUrl}/#organization`,
      },
      featureList: [
        'Real-time task tracking with cascading date filters',
        'Multi-tier escalation rules (Manager, HOD, DyHOD)',
        'Client follow-up tracking with attachments',
        'AI voice & text prompt parser for rapid task creation',
        'Shareable read-only public status portal',
        'Custom theme engine support',
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`dark ${plusJakartaSans.variable} ${outfit.variable} ${jetbrainsMono.variable} ${inter.variable} ${sourceSerif4.variable} ${zenKakuGothicNew.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                let t = localStorage.theme || 'dark';
                const validThemes = ['dark', 'kanso'];
                if (!validThemes.includes(t)) {
                  t = 'dark';
                  localStorage.theme = 'dark';
                }
                document.documentElement.setAttribute('data-theme', t);
                if (t === 'kanso') {
                  document.documentElement.classList.remove('dark');
                } else {
                  document.documentElement.classList.add('dark');
                }
              } catch (_) {}
            `,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body style={{ background: 'var(--bg-base)', color: 'var(--text-primary)', minHeight: '100dvh', display: 'flex' }}>
        <AccountSyncManager />
        <PasswordGate>
          <TaskProvider>
            <Sidebar />
            <div className="scroll-area" style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100dvh', overflowX: 'hidden', overflowY: 'auto', minWidth: 0 }}>
              {children}
            </div>
            <ToastContainer />
          </TaskProvider>
        </PasswordGate>
      </body>
    </html>
  );
}
