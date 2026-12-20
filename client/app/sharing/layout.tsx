import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Share & Access Management — TasksManager',
  robots: {
    index: false,
    follow: false,
  },
};

export default function SharingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
