import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import AuthSession from '../models/AuthSession';
import AccessRestriction, {
  RestrictionIdentityType,
  RestrictionScopeType,
} from '../models/AccessRestriction';
import SecurityIncident from '../models/SecurityIncident';
import Settings from '../models/Settings';
import { invalidateSessionCache, parseCookies } from '../middleware/sessionValidator';
import { formatFullIpAddress, recordShareAudit } from '../services/shareAccessService';
import {
  blockAccessIdentity,
  unblockAccessIdentity,
} from '../services/securityIncidentService';
import { emitSharingSessionEvent } from '../services/sharingEventsService';

function getCurrentOwnerToken(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies['tasksmanager_session_token'];
  const headerToken = req.headers['x-session-token'];
  const authHeader = req.headers['authorization'];
  const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const raw =
    (typeof headerToken === 'string' && headerToken.trim() ? headerToken.trim() : undefined) ||
    (bearerToken && bearerToken.trim() ? bearerToken.trim() : undefined) ||
    (typeof cookieToken === 'string' && cookieToken.trim() ? cookieToken.trim() : undefined);
  return raw || null;
}

export async function listOwnerSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const currentToken = getCurrentOwnerToken(req);
    const now = new Date();

    // Mark expired owner sessions cleanly
    await AuthSession.updateMany(
      { status: 'active', expiresAt: { $ne: null, $lte: now } },
      { $set: { status: 'expired', logoutAt: now, logoutReason: 'Session Timeout' } }
    ).catch(() => {});

    const sessions = await AuthSession.find({ status: 'active' })
      .sort({ lastActiveAt: -1 })
      .limit(50)
      .lean();

    const serialized = sessions.map((s) => ({
      _id: s._id,
      isCurrent: Boolean(currentToken && s.sessionToken === currentToken),
      browser: s.browser || 'Unknown Browser',
      os: s.os || 'Unknown OS',
      device: s.device || 'Desktop',
      location: s.location || null,
      ipAddress: formatFullIpAddress(s.ipAddress),
      loginAt: s.loginAt,
      loginAtIST: s.loginAtIST,
      lastActiveAt: s.lastActiveAt,
      lastActiveAtIST: s.lastActiveAtIST,
      expiresAt: s.expiresAt,
      expiresAtIST: s.expiresAtIST,
      status: s.status,
    }));

    res.json({ sessions: serialized });
  } catch (err) {
    next(err);
  }
}

export async function revokeOwnerSession(req: Request, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }

    const currentToken = getCurrentOwnerToken(req);
    const session = await AuthSession.findById(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Owner session not found' });
      return;
    }

    if (currentToken && session.sessionToken === currentToken) {
      res.status(400).json({ error: 'Cannot revoke your current active session. Use Lock Workspace instead.' });
      return;
    }

    const now = new Date();
    session.status = 'revoked';
    session.logoutAt = now;
    session.logoutReason = 'Revoked by owner';
    session.durationSeconds = Math.max(0, Math.round((now.getTime() - session.loginAt.getTime()) / 1000));
    await session.save();

    invalidateSessionCache(session.sessionToken);

    await recordShareAudit({
      req,
      eventType: 'owner_session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: `Owner login session revoked (${session.browser} on ${session.os})`,
    });

    emitSharingSessionEvent({ type: 'owner_sessions_changed' });

    res.json({ success: true, message: 'Owner session revoked' });
  } catch (err) {
    next(err);
  }
}

export async function revokeOtherOwnerSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const currentToken = getCurrentOwnerToken(req);
    if (!currentToken) {
      res.status(401).json({ error: 'Current session token not found' });
      return;
    }

    const otherSessions = await AuthSession.find(
      { status: 'active', sessionToken: { $ne: currentToken } },
      'sessionToken'
    ).lean();

    const now = new Date();
    const result = await AuthSession.updateMany(
      { status: 'active', sessionToken: { $ne: currentToken } },
      { $set: { status: 'revoked', logoutAt: now, logoutReason: 'Logged out all other sessions' } }
    );

    for (const s of otherSessions) {
      invalidateSessionCache(s.sessionToken);
    }

    await recordShareAudit({
      req,
      eventType: 'owner_other_sessions_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: `Logged out ${result.modifiedCount || 0} other owner session(s)`,
      metadata: { revokedCount: result.modifiedCount || 0 },
    });

    emitSharingSessionEvent({ type: 'owner_sessions_changed' });

    res.json({ success: true, revokedCount: result.modifiedCount || 0 });
  } catch (err) {
    next(err);
  }
}

export async function listAccessRestrictions(_req: Request, res: Response, next: NextFunction) {
  try {
    const restrictions = await AccessRestriction.find({ isActive: true })
      .sort({ blockedAt: -1 })
      .limit(100)
      .lean();
    res.json({ restrictions });
  } catch (err) {
    next(err);
  }
}

export async function blockAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const {
      scopeType,
      linkId,
      linkLabel,
      identityType,
      identityValue,
      identityDisplay,
      reason,
    } = req.body as {
      scopeType: RestrictionScopeType;
      linkId: string;
      linkLabel?: string;
      identityType: RestrictionIdentityType;
      identityValue: string;
      identityDisplay?: string;
      reason?: string;
    };

    if (!scopeType || !linkId || !identityType || !identityValue) {
      res.status(400).json({ error: 'Missing required restriction parameters.' });
      return;
    }

    const { restriction, revokedSessions } = await blockAccessIdentity({
      scopeType,
      linkId,
      linkLabel: linkLabel || scopeType,
      identityType,
      identityValue,
      identityDisplay: identityDisplay || identityValue,
      reason,
    });

    await recordShareAudit({
      req,
      eventType: 'access_blocked',
      actorType: 'owner',
      outcome: 'success',
      recipientEmail: identityType === 'recipient_email' ? identityValue : null,
      details: `Blocked ${identityDisplay || identityValue} on ${linkLabel || linkId} (${revokedSessions} session(s) terminated)`,
      reason: restriction.reason,
    });

    res.status(201).json({ restriction, revokedSessions });
  } catch (err) {
    next(err);
  }
}

export async function unblockAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};
    const updated = await unblockAccessIdentity(id, reason);
    if (!updated) {
      res.status(404).json({ error: 'Active access restriction not found' });
      return;
    }

    await recordShareAudit({
      req,
      eventType: 'access_unblocked',
      actorType: 'owner',
      outcome: 'success',
      recipientEmail: updated.identityType === 'recipient_email' ? updated.identityValue : null,
      details: `Unblocked ${updated.identityDisplay || updated.identityValue} on ${updated.linkLabel || updated.linkId}`,
      reason: updated.unblockedReason || 'Unblocked by owner',
    });

    res.json({ restriction: updated });
  } catch (err) {
    next(err);
  }
}

export async function listSecurityOverview(_req: Request, res: Response, next: NextFunction) {
  try {
    const [incidents, restrictions, settings] = await Promise.all([
      SecurityIncident.find({ status: { $ne: 'resolved' } })
        .sort({ lastSeenAt: -1 })
        .limit(50)
        .lean(),
      AccessRestriction.find({ isActive: true }).sort({ blockedAt: -1 }).limit(50).lean(),
      Settings.findOne({}, 'securityPreferences').lean(),
    ]);

    res.json({
      incidents,
      restrictions,
      securityPreferences: settings?.securityPreferences || {
        securityEmailAlerts: true,
        securityAlertEmail: '',
        autoProtectOnHighRisk: true,
        failedAttemptThreshold: 5,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function dismissSecurityIncident(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid incident ID' });
      return;
    }

    const incident = await SecurityIncident.findByIdAndUpdate(
      id,
      { $set: { status: 'dismissed' } },
      { new: true }
    );

    if (!incident) {
      res.status(404).json({ error: 'Security incident not found' });
      return;
    }

    await recordShareAudit({
      req,
      eventType: 'security_alert_dismissed',
      actorType: 'owner',
      outcome: 'success',
      details: `Dismissed security alert: ${incident.title}`,
    });

    res.json({ incident });
  } catch (err) {
    next(err);
  }
}

export async function updateSecurityPreferences(req: Request, res: Response, next: NextFunction) {
  try {
    const {
      securityEmailAlerts,
      securityAlertEmail,
      autoProtectOnHighRisk,
      failedAttemptThreshold,
    } = req.body || {};

    let settings = await Settings.findOne();
    if (!settings) settings = new Settings();

    const current = settings.securityPreferences || {
      securityEmailAlerts: true,
      securityAlertEmail: '',
      autoProtectOnHighRisk: true,
      failedAttemptThreshold: 5,
    };

    settings.securityPreferences = {
      securityEmailAlerts:
        typeof securityEmailAlerts === 'boolean' ? securityEmailAlerts : current.securityEmailAlerts,
      securityAlertEmail:
        typeof securityAlertEmail === 'string' ? securityAlertEmail.trim() : current.securityAlertEmail,
      autoProtectOnHighRisk:
        typeof autoProtectOnHighRisk === 'boolean'
          ? autoProtectOnHighRisk
          : current.autoProtectOnHighRisk,
      failedAttemptThreshold:
        typeof failedAttemptThreshold === 'number' && Number.isFinite(failedAttemptThreshold)
          ? Math.max(3, Math.min(20, Math.floor(failedAttemptThreshold)))
          : current.failedAttemptThreshold,
    };

    await settings.save();

    await recordShareAudit({
      req,
      eventType: 'security_settings_updated',
      actorType: 'owner',
      outcome: 'success',
      details: 'Security alert preferences updated',
    });

    res.json({ securityPreferences: settings.securityPreferences });
  } catch (err) {
    next(err);
  }
}
