import type { Metadata } from 'next';

import { getSiteUrl } from '@/lib/siteUrl';

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: 'Help & FAQ Guide | TasksManager',
  description: 'Complete FAQ and user guide for TasksManager: cascading dashboard scope, task checklists, multilingual AI quick-add, follow-ups, escalations, sharing portals, exports, and security.',
  alternates: {
    canonical: '/help',
  },
  openGraph: {
    title: 'Help & FAQ Guide | TasksManager',
    description: 'Complete FAQ and user guide for TasksManager: cascading dashboard scope, task checklists, multilingual AI quick-add, follow-ups, escalations, sharing portals, exports, and security.',
    url: '/help',
  },
};

const guideJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'How does cascading calendar navigation work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Use the cascading scope bar on the Dashboard, Tasks, or Follow-Ups page. Select a Year, click a Month or 6-day Work Week (Monday-Saturday), choose a specific day, or click All Time to see your complete backlog.',
      },
    },
    {
      '@type': 'Question',
      name: 'How do task statuses and reason notes preserve history?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Tasks support three states: In Progress, Pending, and Completed. Each status preserves its own notes: Reason (Pending) documents blockers, Reason (InProgress) tracks active work, and Remarks (Completed) records delivery sign-off notes.',
      },
    },
    {
      '@type': 'Question',
      name: 'How does the multilingual AI Quick-Add Assistant work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Click New Task and switch to the AI Assistant tab. Type or dictate notes in English, Hindi, Marathi, or Hinglish. The assistant extracts structured task cards with titles, deadlines, contacts, priorities, and subtasks, with Automatic Backup failover across Google Gemini, Groq, and xAI Grok.',
      },
    },
    {
      '@type': 'Question',
      name: 'How do communication follow-ups and managerial escalations work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Log interactions across Phone Call, WhatsApp, Email, In-Person, MS Teams, Google Meet, or Other channels with proof attachments and next follow-up dates. When follow-ups reach the configured threshold, automated escalation alerts notify Manager, HOD, and DyHOD recipients.',
      },
    },
    {
      '@type': 'Question',
      name: 'How do public status links, PIN recipients, and temporary links work?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Open Share & Access to manage read-only public status links, time-boxed temporary share links, PIN-protected email recipients, and live viewer session audit logs independently.',
      },
    },
    {
      '@type': 'Question',
      name: 'What export formats and security controls are available?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Export filtered or selected tasks as Excel (.xlsx), PDF Register, or ZIP Archive with proof media. Protect your workspace under Settings with a master passcode, configurable auto-lock timeout, and instant header session lock.',
      },
    },
  ],
};

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: siteUrl,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: 'Help & FAQ Guide',
      item: `${siteUrl}/help`,
    },
  ],
};

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(guideJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      {children}
    </>
  );
}
