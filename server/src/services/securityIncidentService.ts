import mongoose from 'mongoose';
import AccessRestriction, {
  IAccessRestriction,
  RestrictionIdentityType,
  RestrictionScopeType,
} from '../models/AccessRestriction';
import SecurityIncident, {
  ISecurityIncident,
  SecurityRiskLevel,
} from '../models/SecurityIncident';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import AuthSession from '../models/AuthSession';
import LoginAttempt from '../models/LoginAttempt';
import RateLimitRecord from '../models/RateLimitRecord';
import AttachmentAccessToken from '../models/AttachmentAccessToken';
import Settings from '../models/Settings';
import EscalationSettings from '../models/EscalationSettings';
import { WORKSPACE_RESOURCE_KEY } from './shareAccessService';

const RISK_ORDER: Record<SecurityRiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export async function isIdentityBlocked(params: {
  scopeType: RestrictionScopeType;
  linkId: string;
  identityType: RestrictionIdentityType;
  identityValue: string;
}): Promise<{ reason: string } | null> {
  if (!params.identityValue) return null;
  const doc = await AccessRestriction.findOne({
    resourceKey: WORKSPACE_RESOURCE_KEY,
    scopeType: params.scopeType,
    linkId: params.linkId,
    identityType: params.identityType,
    identityValue: params.identityValue,
    isActive: true,
  })
    .select('reason')
    .lean();
  return doc ? { reason: doc.reason || 'Blocked by workspace owner' } : null;
}

export async function blockAccessIdentity(params: {
  scopeType: RestrictionScopeType;
  linkId: string;
  linkLabel: string;
  identityType: RestrictionIdentityType;
  identityValue: string;
  identityDisplay: string;
  reason?: string;
}): Promise<{ restriction: IAccessRestriction; revokedSessions: number }> {
  const now = new Date();
  const cleanReason = (params.reason || '').trim() || 'Blocked by workspace owner';

  let restriction = await AccessRestriction.findOne({
    resourceKey: WORKSPACE_RESOURCE_KEY,
    scopeType: params.scopeType,
    linkId: params.linkId,
    identityType: params.identityType,
    identityValue: params.identityValue,
    isActive: true,
  });

  if (!restriction) {
    restriction = await AccessRestriction.create({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      scopeType: params.scopeType,
      linkId: params.linkId,
      linkLabel: params.linkLabel,
      identityType: params.identityType,
      identityValue: params.identityValue,
      identityDisplay: params.identityDisplay,
      reason: cleanReason,
      isActive: true,
      blockedAt: now,
    });
  } else {
    restriction.reason = cleanReason;
    await restriction.save();
  }

  // Revoke all active sessions belonging to that identity for the affected link only
  const sessionFilter: Record<string, unknown> = { status: 'active' };
  if (params.identityType === 'visitor_hash') {
    sessionFilter.visitorIdHash = params.identityValue;
    if (params.scopeType === 'temporary_link' && mongoose.Types.ObjectId.isValid(params.linkId)) {
      sessionFilter.temporaryLinkId = new mongoose.Types.ObjectId(params.linkId);
    } else if (params.scopeType === 'public_link') {
      sessionFilter.temporaryLinkId = null;
      sessionFilter.accessMethod = 'public_link';
    }
  } else if (params.identityType === 'recipient_email') {
    sessionFilter.email = params.identityValue.toLowerCase();
    sessionFilter.accessMethod = 'private_recipient';
  }

  const revokeRes = await SharedSession.updateMany(sessionFilter, {
    $set: {
      status: 'revoked',
      revokedAt: now,
      revokedReason: `Access blocked: ${cleanReason}`,
    },
  });

  return {
    restriction,
    revokedSessions: revokeRes.modifiedCount || 0,
  };
}

export async function unblockAccessIdentity(
  restrictionId: string,
  unblockedReason?: string
): Promise<IAccessRestriction | null> {
  if (!mongoose.Types.ObjectId.isValid(restrictionId)) return null;
  const restriction = await AccessRestriction.findById(restrictionId);
  if (!restriction || !restriction.isActive) return null;

  restriction.isActive = false;
  restriction.unblockedAt = new Date();
  restriction.unblockedReason = (unblockedReason || '').trim() || 'Unblocked by workspace owner';
  await restriction.save();
  return restriction;
}

export async function recordSecurityIncident(params: {
  incidentKey: string;
  riskLevel: SecurityRiskLevel;
  category: ISecurityIncident['category'];
  title: string;
  summary: string;
  evidence: string;
  affectedScope: ISecurityIncident['affectedScope'];
  affectedLinkId?: string | null;
  affectedLinkLabel?: string | null;
  actorIdentity?: string | null;
  actorIdentityType?: ISecurityIncident['actorIdentityType'];
  autoProtectionApplied?: boolean;
  autoProtectionReason?: string | null;
  protectionExpiresAt?: Date | null;
}): Promise<ISecurityIncident> {
  const now = new Date();
  const existing = await SecurityIncident.findOne({
    incidentKey: params.incidentKey,
    status: { $in: ['open', 'dismissed'] },
  });

  let incident: ISecurityIncident;
  let shouldNotifyEmail = false;

  if (existing) {
    const escalated = RISK_ORDER[params.riskLevel] > RISK_ORDER[existing.riskLevel];
    existing.attemptCount = (existing.attemptCount || 1) + 1;
    existing.lastSeenAt = now;
    existing.evidence = params.evidence;
    existing.summary = params.summary;
    if (escalated) {
      existing.riskLevel = params.riskLevel;
      existing.status = 'open';
    }
    if (params.autoProtectionApplied) {
      existing.autoProtectionApplied = true;
      existing.autoProtectionReason = params.autoProtectionReason || existing.autoProtectionReason;
      existing.protectionExpiresAt = params.protectionExpiresAt || existing.protectionExpiresAt;
    }
    await existing.save();
    incident = existing;
    shouldNotifyEmail = escalated && params.riskLevel === 'critical';
  } else {
    incident = await SecurityIncident.create({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      incidentKey: params.incidentKey,
      riskLevel: params.riskLevel,
      category: params.category,
      title: params.title,
      summary: params.summary,
      evidence: params.evidence,
      affectedScope: params.affectedScope,
      affectedLinkId: params.affectedLinkId || null,
      affectedLinkLabel: params.affectedLinkLabel || null,
      actorIdentity: params.actorIdentity || null,
      actorIdentityType: params.actorIdentityType || null,
      attemptCount: 1,
      autoProtectionApplied: Boolean(params.autoProtectionApplied),
      autoProtectionReason: params.autoProtectionReason || null,
      protectionExpiresAt: params.protectionExpiresAt || null,
      status: 'open',
      firstSeenAt: now,
      lastSeenAt: now,
    });
    shouldNotifyEmail = params.riskLevel === 'critical';
  }

  if (shouldNotifyEmail && !incident.emailNotifiedAt) {
    void dispatchCriticalSecurityEmail(incident).catch(() => {});
  }

  return incident;
}

async function dispatchCriticalSecurityEmail(incident: ISecurityIncident): Promise<void> {
  const [settings, escSettings] = await Promise.all([
    Settings.findOne({}, 'securityPreferences').lean(),
    EscalationSettings.findOne({}, 'toRecipients managerEmail').lean(),
  ]);

  const prefs = settings?.securityPreferences;
  if (prefs && prefs.securityEmailAlerts === false) {
    return;
  }

  const targetEmail =
    (prefs?.securityAlertEmail && prefs.securityAlertEmail.trim()) ||
    escSettings?.toRecipients?.[0]?.email ||
    escSettings?.managerEmail ||
    '';

  if (!targetEmail) return;

  const { sendSecurityAlertEmail } = await import('./emailService');
  const result = await sendSecurityAlertEmail({
    toEmail: targetEmail,
    title: incident.title,
    riskLevel: incident.riskLevel,
    summary: incident.summary,
    evidence: incident.evidence,
    affectedLinkLabel: incident.affectedLinkLabel || incident.affectedScope,
    autoProtectionReason: incident.autoProtectionReason,
    attemptCount: incident.attemptCount,
  });

  if (result.status === 'sent') {
    incident.emailNotifiedAt = new Date();
    await incident.save().catch(() => {});
  }
}

export async function runSecurityRetentionCleanup(): Promise<{
  authSessionsDeleted: number;
  loginAttemptsDeleted: number;
  auditDeleted: number;
  incidentsDeleted: number;
  rateLimitsDeleted: number;
  attachmentTokensDeleted: number;
}> {
  const now = new Date();
  const days180Ago = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
  const days365Ago = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
  const days30Ago = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [authRes, attemptRes, auditRes, incRes, rateRes, attRes] = await Promise.all([
    AuthSession.deleteMany({ status: { $ne: 'active' }, loginAt: { $lt: days180Ago } }),
    LoginAttempt.deleteMany({ createdAt: { $lt: days180Ago } }),
    SharedAccessAudit.deleteMany({
      $or: [
        { retentionExpiresAt: { $ne: null, $lte: now } },
        { retentionExpiresAt: null, timestamp: { $lt: days365Ago } },
      ],
    }),
    SecurityIncident.deleteMany({ retentionExpiresAt: { $ne: null, $lte: now } }),
    RateLimitRecord.deleteMany({ expiresAt: { $lte: now } }),
    AttachmentAccessToken.deleteMany({
      $or: [
        { expiresAt: { $lt: days30Ago } },
        { revokedAt: { $ne: null, $lt: days30Ago } },
      ],
    }),
  ]);

  return {
    authSessionsDeleted: authRes.deletedCount || 0,
    loginAttemptsDeleted: attemptRes.deletedCount || 0,
    auditDeleted: auditRes.deletedCount || 0,
    incidentsDeleted: incRes.deletedCount || 0,
    rateLimitsDeleted: rateRes.deletedCount || 0,
    attachmentTokensDeleted: attRes.deletedCount || 0,
  };
}
