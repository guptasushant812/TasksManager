import type { Metadata } from 'next';
import { createSocialMetadata } from '@/lib/metadata';

const tokenStatusDescription =
  'Live read-only task milestone tracking, pending queue, and completed tasks overview on TasksManager.';

export const metadata: Metadata = {
  title: 'Live Tasks Status',
  description: tokenStatusDescription,
  robots: {
    index: false,
    follow: false,
  },
  ...createSocialMetadata({
    title: 'Live Tasks Status | TasksManager',
    description: tokenStatusDescription,
  }),
};

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
