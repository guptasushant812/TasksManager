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
    return 'Local device';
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
    case 'paused':
      return {
        label: 'Paused',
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
    case 'replaced':
      return {
        label: 'Replaced',
        color: 'var(--medium)',
        bg: 'rgba(245, 158, 11, 0.12)',
        border: 'rgba(245, 158, 11, 0.35)',
      };
    case 'logged_out':
      return {
        label: 'Signed Out',
        color: 'var(--text-muted)',
        bg: 'var(--bg-elevated)',
        border: 'var(--border)',
      };
    case 'success':
      return {
        label: 'Success',
        color: 'var(--accent)',
        bg: 'var(--accent-subtle)',
        border: 'rgba(16, 185, 129, 0.3)',
      };
    case 'failure':
      return {
        label: 'Failed',
        color: 'var(--medium)',
        bg: 'rgba(245, 158, 11, 0.12)',
        border: 'rgba(245, 158, 11, 0.35)',
      };
    case 'blocked':
      return {
        label: 'Denied',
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

export function formatSessionStatusLabel(status: string, revokedReason?: string | null): string {
  if (status === 'revoked' && revokedReason && /replaced/i.test(revokedReason)) {
    return 'replaced';
  }
  return status;
}

export function formatDeviceHeadline(session: {
  browser?: string;
  browserVersion?: string | null;
  os?: string;
  osVersion?: string | null;
  device?: string;
}): string {
  const browser = session.browser && session.browser !== 'Unknown Browser'
    ? `${session.browser}${session.browserVersion ? ` ${session.browserVersion}` : ''}`
    : 'Unknown browser';
  const os = session.os && session.os !== 'Unknown OS'
    ? `${session.os}${session.osVersion ? ` ${session.osVersion}` : ''}`
    : 'Unknown OS';
  return `${browser} on ${os}`;
}

const AUDIT_EVENT_LABELS: Record<string, string> = {
  public_link_enabled: 'Public sharing enabled',
  public_link_disabled: 'Public sharing paused',
  public_link_updated: 'Public link settings updated',
  public_link_token_generated: 'Public sharing link created',
  public_link_token_regenerated: 'Public sharing link regenerated',
  public_link_revoked: 'Public sharing link revoked',
  public_link_expired: 'Public sharing link expired',
  public_link_visited: 'Public sharing link opened',
  public_link_rejected: 'Public link access denied',
  temporary_link_created: 'Temporary link created',
  temporary_link_regenerated: 'Temporary link regenerated',
  temporary_link_restored: 'Temporary link unrevoked',
  temporary_link_updated: 'Temporary link expiration updated',
  temporary_link_revoked: 'Temporary link revoked',
  temporary_link_expired: 'Temporary link expired',
  temporary_link_visited: 'Temporary link opened',
  temporary_link_hidden: 'Temporary link hidden from list',
  recipient_added: 'Access granted to recipient',
  recipient_hidden: 'Recipient hidden from list',
  pin_generated: 'Access PIN generated',
  pin_regenerated: 'Access PIN changed',
  pin_verified: 'Recipient signed in',
  pin_failed: 'Failed PIN verification',
  pin_locked: 'Access temporarily locked',
  access_extended: 'Recipient access extended',
  attachment_accessed: 'Attachment downloaded',
  attachment_access_denied: 'Attachment download blocked',
  access_blocked: 'Access blocked',
  access_unblocked: 'Access unblocked',
  security_protection_applied: 'Temporary protection applied',
  security_alert_dismissed: 'Security alert dismissed',
  security_settings_updated: 'Security preferences updated',
  owner_session_revoked: 'Owner session signed out',
  owner_other_sessions_revoked: 'Other owner sessions signed out',
  access_modified: 'Recipient access updated',
  recipient_revoked: 'Recipient access revoked',
  recipient_restored: 'Recipient access restored',
  recipient_expired: 'Recipient access expired',
  recipient_deleted: 'Recipient removed',
  email_sent: 'Access email delivered',
  email_failed: 'Access email delivery failed',
  dashboard_visit: 'Shared board viewed',
  session_created: 'Browser session started',
  session_replaced: 'Previous session replaced by new login',
  session_expired: 'Browser session expired',
  session_revoked: 'Browser session signed out',
  manual_logout: 'Viewer signed out',
  history_cleared: 'Activity history cleared from view',
  suspicious_attempt: 'Suspicious access attempt blocked',
};

export function formatAuditEventLabel(eventType: string): string {
  return AUDIT_EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ');
}

export function formatAuditActorLabel(actorType?: string | null): string {
  switch (actorType) {
    case 'owner':
      return 'Workspace Owner';
    case 'recipient':
      return 'Private Recipient';
    case 'public_visitor':
      return 'Public Visitor';
    case 'system':
      return 'System';
    default:
      return 'Information unavailable';
  }
}

export function formatAuditOutcomeBadge(outcome?: string | null): {
  label: string;
  badgeKey: string;
} {
  switch (outcome) {
    case 'success':
      return { label: 'Success', badgeKey: 'success' };
    case 'failure':
      return { label: 'Failed', badgeKey: 'failure' };
    case 'blocked':
      return { label: 'Denied', badgeKey: 'blocked' };
    default:
      return { label: 'Unknown', badgeKey: 'disabled' };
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
