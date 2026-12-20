import { DurationUnit } from '@/types/sharing';

export function getDefaultCustomISTInput(hoursAhead = 24): string {
  const target = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  const istString = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(target);
  return istString.replace(', ', 'T').slice(0, 16);
}

export function istInputToUtcIso(value: string): string | null {
  if (!value) return null;
  const normalized = value.length === 16 ? `${value}:00+05:30` : `${value}+05:30`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function isFutureISTInput(value: string): boolean {
  const utcIso = istInputToUtcIso(value);
  return Boolean(utcIso && new Date(utcIso).getTime() > Date.now());
}

export function formatDisplayIp(ip?: string | null): string {
  if (!ip) return 'Unavailable';
  const clean = ip.startsWith('::ffff:') ? ip.slice(7).trim() : ip.trim();
  if (!clean || clean === 'unknown') return 'Unavailable';
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '127.0.0.1') {
    return '127.0.0.1 (Local)';
  }
  return clean;
}

export function getStatusBadgeConfig(status: string): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'active':
      return {
        label: 'Active',
        color: 'var(--accent)',
        bg: 'var(--accent-subtle)',
        border: 'rgba(16, 185, 129, 0.3)',
      };
    case 'scheduled':
      return {
        label: 'Scheduled',
        color: '#60a5fa',
        bg: 'rgba(96, 165, 250, 0.12)',
        border: 'rgba(96, 165, 250, 0.35)',
      };
    case 'expiring_soon':
      return {
        label: 'Expiring Soon',
        color: 'var(--medium)',
        bg: 'rgba(245, 158, 11, 0.12)',
        border: 'rgba(245, 158, 11, 0.35)',
      };
    case 'expired':
      return {
        label: 'Expired',
        color: 'var(--high)',
        bg: 'var(--high-bg)',
        border: 'rgba(239, 68, 68, 0.3)',
      };
    case 'revoked':
      return {
        label: 'Revoked',
        color: 'var(--high)',
        bg: 'var(--high-bg)',
        border: 'rgba(239, 68, 68, 0.3)',
      };
    default:
      return {
        label: 'Disabled',
        color: 'var(--text-muted)',
        bg: 'var(--bg-elevated)',
        border: 'var(--border)',
      };
  }
}

export const DURATION_UNITS: { value: DurationUnit; label: string }[] = [
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
  { value: 'years', label: 'Years' },
];

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
