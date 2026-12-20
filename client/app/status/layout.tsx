import type { Metadata } from 'next';
import { createSocialMetadata } from '@/lib/metadata';

const statusDescription =
  'Read-only shared status portal for viewing project progress and task updates on TasksManager.';

export const metadata: Metadata = {
  title: 'Shared Workspace',
  description: statusDescription,
  robots: {
    index: false,
    follow: false,
  },
  ...createSocialMetadata({
    title: 'Shared Workspace | TasksManager',
    description: statusDescription,
    url: '/status',
  }),
};

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
