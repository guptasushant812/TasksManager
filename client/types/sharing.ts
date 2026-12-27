export type DurationUnit = 'days' | 'weeks' | 'months' | 'years';
export type PublicShareMode = 'lifetime' | 'temporary';
export type RecipientAccessType = 'lifetime' | 'duration' | 'custom_date';
export type EffectiveRecipientStatus = 'active' | 'scheduled' | 'expiring_soon' | 'expired' | 'revoked';
export type EmailDeliveryStatus = 'pending' | 'sent' | 'failed' | 'not_configured';
export type SharingWorkspaceTab = 'access' | 'sessions' | 'security' | 'activity';

export interface OwnerSessionItem {
  _id: string;
  isCurrent: boolean;
  browser: string;
  os: string;
  device: string;
  ipAddress: string;
  location?: string | null;
  loginAt: string;
  loginAtIST?: string | null;
  lastActiveAt: string;
  lastActiveAtIST?: string | null;
  expiresAt?: string | null;
  expiresAtIST?: string | null;
  status: 'active' | 'logged_out' | 'revoked' | 'expired';
}

export interface AccessRestrictionItem {
  _id: string;
  scopeType: 'public_link' | 'temporary_link' | 'private_recipient';
  linkId: string;
  linkLabel: string;
  identityType: 'visitor_hash' | 'recipient_email';
  identityValue: string;
  identityDisplay: string;
  reason: string;
  isActive: boolean;
  blockedAt: string;
  blockedAtIST?: string | null;
}

export interface SecurityIncidentItem {
  _id: string;
  incidentKey: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  category: string;
  title: string;
  summary: string;
  evidence: string;
  affectedScope: string;
  affectedLinkId?: string | null;
  affectedLinkLabel?: string | null;
  actorIdentity?: string | null;
  actorIdentityType?: 'visitor_hash' | 'recipient_email' | 'ip' | null;
  attemptCount: number;
  autoProtectionApplied: boolean;
  autoProtectionReason?: string | null;
  protectionExpiresAtIST?: string | null;
  status: 'open' | 'dismissed' | 'resolved';
  firstSeenAtIST?: string | null;
  lastSeenAtIST?: string | null;
}

export interface SecurityPreferencesConfig {
  securityEmailAlerts: boolean;
  securityAlertEmail: string;
  autoProtectOnHighRisk: boolean;
  failedAttemptThreshold: number;
}
export type ShareCreationMethod = 'public_lifetime' | 'temporary_link' | 'private_recipient';

export interface EmailDeliveryResult {
  status: 'sent' | 'failed' | 'not_configured';
  messageId?: string;
  error?: string;
}

export interface PublicLinkConfig {
  _id?: string;
  mode: PublicShareMode;
  isEnabled: boolean;
  effectiveStatus: 'active' | 'disabled' | 'expired' | 'revoked' | 'scheduled';
  isExpired: boolean;
  shareUrl?: string | null;
  tokenPrefix?: string;
  tokenVersion?: number;
  startsAt: string;
  startsAtIST?: string | null;
  expiresAt: string | null;
  expiresAtIST?: string | null;
  durationUnit?: DurationUnit | 'custom';
  durationValue?: number | null;
  revokedAt?: string | null;
  revokedAtIST?: string | null;
  revokedReason?: string | null;
  lastRegeneratedAtIST?: string | null;
}

export interface SharingStats {
  totalRecipients: number;
  activeRecipients: number;
  activeSessions: number;
  activePublicSessions?: number;
  totalTemporaryLinks?: number;
  activeTemporaryLinks?: number;
}

export interface SharingConfigResponse {
  publicLink: PublicLinkConfig;
  stats: SharingStats;
}

export interface RecipientItem {
  _id: string;
  name: string;
  email: string;
  portalToken?: string;
  accessUrl?: string | null;
  status: 'active' | 'revoked' | 'expired';
  effectiveStatus: EffectiveRecipientStatus;
  accessType: RecipientAccessType;
  durationUnit?: DurationUnit | 'custom';
  durationValue?: number | null;
  startsAt: string;
  startsAtIST?: string | null;
  expiresAt: string | null;
  expiresAtIST?: string | null;
  pinCreatedAt: string;
  pinCreatedAtIST?: string | null;
  failedAttempts: number;
  firstAccessedAt?: string | null;
  firstAccessedAtIST?: string | null;
  lastAccessedAt?: string | null;
  lastAccessedAtIST?: string | null;
  totalAuthentications: number;
  totalDashboardVisits: number;
  activeSessionCount: number;
  lastEmailStatus?: EmailDeliveryStatus;
  lastEmailSentAtIST?: string | null;
  lastEmailError?: string | null;
  createdAt?: string;
  createdAtIST?: string | null;
  generatedPin?: string;
  emailDelivery?: EmailDeliveryResult;
}

export interface SharedSessionItem {
  _id: string;
  accessMethod: 'public_link' | 'private_recipient';
  recipientId?: string | null;
  temporaryLinkId?: string | null;
  visitorIdHash?: string | null;
  email?: string | null;
  device: string;
  browser: string;
  browserVersion?: string | null;
  os: string;
  osVersion?: string | null;
  ipAddress: string;
  location?: string | null;
  status: 'active' | 'logged_out' | 'revoked' | 'expired';
  revokedReason?: string | null;
  firstLoginAt?: string | null;
  firstLoginAtIST?: string | null;
  createdAt: string;
  createdAtIST?: string | null;
  lastActiveAt: string;
  lastActiveAtIST?: string | null;
  expiresAtIST?: string | null;
  isRemembered: boolean;
}

export interface AuditEvent {
  _id: string;
  eventType: string;
  actorType?: 'owner' | 'recipient' | 'public_visitor' | 'system';
  accessMethod?: 'public_link' | 'private_recipient' | null;
  outcome?: 'success' | 'failure' | 'blocked';
  recipientId?: string | null;
  temporaryLinkId?: string | null;
  sessionId?: string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  device: string;
  browser: string;
  os: string;
  ipAddress: string;
  details?: string | null;
  reason?: string | null;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  timestampIST?: string | null;
}

export interface AuditPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface TemporaryShareLinkItem {
  _id: string;
  label?: string | null;
  durationUnit: DurationUnit | 'custom';
  durationValue?: number | null;
  startsAt: string;
  startsAtIST?: string | null;
  expiresAt: string;
  expiresAtIST?: string | null;
  status: 'active' | 'revoked' | 'expired';
  effectiveStatus: 'active' | 'scheduled' | 'revoked' | 'expired';
  isExpired: boolean;
  visitCount: number;
  lastAccessedAt?: string | null;
  lastAccessedAtIST?: string | null;
  revokedAt?: string | null;
  revokedAtIST?: string | null;
  revokedReason?: string | null;
  activeSessionCount: number;
  shareUrl?: string | null;
  createdAt?: string;
  createdAtIST?: string | null;
}

export interface TemporaryLinkHistoryResponse {
  link: TemporaryShareLinkItem;
  sessions: SharedSessionItem[];
  audits: AuditEvent[];
}
