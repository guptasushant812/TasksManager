import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Notifications',
  description: 'View, filter, mark as read, and manage all task notifications.',
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
