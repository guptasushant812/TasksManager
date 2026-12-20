import type { Metadata } from 'next';

export const SITE_NAME = 'TasksManager';
export const DEFAULT_TITLE = 'TasksManager - Intelligent Task Management & Escalation Platform';

export const OG_IMAGE = {
  url: '/og-image.png',
  width: 1200,
  height: 630,
  alt: 'TasksManager — Intelligent Task Management & Escalation Platform',
};

export const TWITTER_IMAGE = {
  url: '/og-image.png',
  alt: 'TasksManager — Intelligent Task Management & Escalation Platform',
};

export function createSocialMetadata(options: {
  title: string;
  description: string;
  url?: string;
}): Pick<Metadata, 'openGraph' | 'twitter'> {
  return {
    openGraph: {
      type: 'website',
      locale: 'en_US',
      siteName: SITE_NAME,
      title: options.title,
      description: options.description,
      ...(options.url ? { url: options.url } : {}),
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title: options.title,
      description: options.description,
      images: [TWITTER_IMAGE],
    },
  };
}
