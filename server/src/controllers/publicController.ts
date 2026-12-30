import { Request, Response, NextFunction } from 'express';
import PublicShareLink, { IPublicShareLink } from '../models/PublicShareLink';
import TemporaryShareLink, { ITemporaryShareLink } from '../models/TemporaryShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import { parseCookies } from '../middleware/sessionValidator';
import { parseClientInfo } from '../utils/deviceParser';
import {
  generateSessionToken,
  generateVisitorId,
  getSessionCookieOptions,
  hashPublicToken,
  hashSharedSessionToken,
  hashVisitorId,
} from '../utils/security';
import {
  isIdentityBlocked,
  recordSecurityIncident,
} from '../services/securityIncidentService';
import {
  WORKSPACE_RESOURCE_KEY,
  ensurePublicShareLink,
  fetchWorkspaceStatusTasks,
  formatFullIpAddress,
  recordShareAudit,
  revokePublicLinkSessions,
} from '../services/shareAccessService';
import { emitSharingSessionEvent } from '../services/sharingEventsService';

const HEARTBEAT_MIN_WRITE_MS = 15_000;

export const PUBLIC_SESSION_COOKIE = 'tasksmanager_public_session';
export const PUBLIC_VISITOR_COOKIE = 'tasksmanager_visitor_id';
const PUBLIC_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VISITOR_COOKIE_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const SESSION_CLEANUP_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

const visitorSessionLocks = new Map<string, Promise<void>>();

async function withVisitorLock(key: string, fn: () => Promise<void>): Promise<void> {
  const prev = visitorSessionLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  visitorSessionLocks.set(key, next);
  try {
    await next;
  } finally {
    if (visitorSessionLocks.get(key) === next) {
      visitorSessionLocks.delete(key);
    }
  }
}

function ensureVisitorIdHash(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existing = cookies[PUBLIC_VISITOR_COOKIE];
  if (existing && typeof existing === 'string' && existing.trim().length >= 16) {
    return hashVisitorId(existing);
  }
  const fresh = generateVisitorId();
  res.cookie(PUBLIC_VISITOR_COOKIE, fresh, getSessionCookieOptions(VISITOR_COOKIE_MAX_AGE_MS));
  return hashVisitorId(fresh);
}

interface PublicLinkValidationSuccess {
  ok: true;
  publicLink: IPublicShareLink;
  temporaryLink?: ITemporaryShareLink;
}

interface PublicLinkValidationFailure {
  ok: false;
  status: number;
  error: string;
}

async function validatePublicLinkToken(
  rawToken: unknown,
  req: Request,
  now: Date
): Promise<PublicLinkValidationSuccess | PublicLinkValidationFailure> {
  if (typeof rawToken !== 'string' || !rawToken.trim() || rawToken.trim().length > 256) {
    await recordShareAudit({
      req,
      eventType: 'public_link_rejected',
      actorType: 'public_visitor',
      accessMethod: 'public_link',
      outcome: 'blocked',
      details: 'Malformed or empty public share token',
    });
    return { ok: false, status: 403, error: 'This public link is invalid or disabled.' };
  }

  const workspacePublic = await ensurePublicShareLink();
  const tokenHash = hashPublicToken(rawToken);

  const publicLink = await PublicShareLink.findOne({
    resourceKey: WORKSPACE_RESOURCE_KEY,
    tokenHash,
  }).select('+tokenHash');

  if (!publicLink) {
    const tempLink = await TemporaryShareLink.findOne({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      tokenHash,
    }).select('+tokenHash');

    if (!tempLink) {
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        details: 'Invalid or superseded public link token presented',
      });
      return { ok: false, status: 403, error: 'This link is no longer active. Please contact the workspace owner for a new link.' };
    }

    if (!workspacePublic.isEnabled) {
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        temporaryLinkId: tempLink._id,
        details: 'Attempted temporary link access while public access is disabled',
      });
      return { ok: false, status: 403, error: 'Public sharing is currently turned off. Please contact the workspace owner for access.' };
    }

    if (tempLink.revokedAt || tempLink.status === 'revoked') {
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        temporaryLinkId: tempLink._id,
        details: 'Attempted access to revoked temporary link',
      });
      return { ok: false, status: 403, error: 'Access to this link has been turned off by the workspace owner. Please contact them if you still need access.' };
    }

    if (tempLink.startsAt && new Date(tempLink.startsAt).getTime() > now.getTime()) {
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        temporaryLinkId: tempLink._id,
        details: 'Attempted temporary link access before scheduled start time',
      });
      return {
        ok: false,
        status: 403,
        error: `This link is scheduled to become active on ${tempLink.startsAtIST || tempLink.startsAt.toISOString()}.`,
      };
    }

    if (new Date(tempLink.expiresAt).getTime() <= now.getTime() || tempLink.status === 'expired') {
      if (tempLink.status !== 'expired') {
        tempLink.status = 'expired';
        await tempLink.save().catch(() => {});
      }
      await SharedSession.updateMany(
        { temporaryLinkId: tempLink._id, status: 'active' },
        { $set: { status: 'expired', loggedOutAt: now, revokedReason: 'Temporary link expired' } }
      );
      await recordShareAudit({
        req,
        eventType: 'temporary_link_expired',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        temporaryLinkId: tempLink._id,
        details: 'Temporary public link has expired',
      });
      return {
        ok: false,
        status: 403,
        error: 'This link has expired. Please contact the workspace owner to request a new link.',
      };
    }

    return { ok: true, publicLink: workspacePublic, temporaryLink: tempLink };
  }

  if (publicLink.revokedAt) {
    await recordShareAudit({
      req,
      eventType: 'public_link_rejected',
      actorType: 'public_visitor',
      accessMethod: 'public_link',
      outcome: 'blocked',
      details: 'Attempted access to revoked public link',
    });
    return { ok: false, status: 403, error: 'This public link has been revoked by the owner.' };
  }

  if (!publicLink.isEnabled) {
    await recordShareAudit({
      req,
      eventType: 'public_link_rejected',
      actorType: 'public_visitor',
      accessMethod: 'public_link',
      outcome: 'blocked',
      details: 'Attempted access to disabled public link',
    });
    return { ok: false, status: 403, error: 'This public link is currently disabled by the owner.' };
  }

  if (publicLink.mode === 'temporary') {
    if (publicLink.startsAt && new Date(publicLink.startsAt).getTime() > now.getTime()) {
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        details: 'Attempted access before scheduled public link start time',
      });
      return {
        ok: false,
        status: 403,
        error: `This link is scheduled to activate on ${publicLink.startsAtIST || publicLink.startsAt.toISOString()}.`,
      };
    }

    if (publicLink.expiresAt && new Date(publicLink.expiresAt).getTime() <= now.getTime()) {
      await revokePublicLinkSessions(publicLink._id, 'Temporary public link expired');
      await recordShareAudit({
        req,
        eventType: 'public_link_expired',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        details: 'Temporary public link has expired',
      });
      return { ok: false, status: 403, error: 'This temporary public link has expired.' };
    }
  }

  return { ok: true, publicLink };
}

async function ensurePublicVisitorSession(
  req: Request,
  res: Response,
  publicLink: IPublicShareLink,
  now: Date,
  forceRotate: boolean,
  temporaryLink?: ITemporaryShareLink
): Promise<void> {
  const visitorIdHash = ensureVisitorIdHash(req, res);
  const linkScopeKey = `${visitorIdHash}:${temporaryLink ? String(temporaryLink._id) : String(publicLink._id)}`;

  await withVisitorLock(linkScopeKey, async () => {
    const cookies = parseCookies(req.headers.cookie);
    const existingCookie = cookies[PUBLIC_SESSION_COOKIE];
    const linkFilter = temporaryLink
      ? { temporaryLinkId: temporaryLink._id }
      : { publicLinkId: publicLink._id, tokenVersion: publicLink.tokenVersion };

    if (!forceRotate && existingCookie) {
      const existingHash = hashSharedSessionToken(existingCookie);
      const existingSession = await SharedSession.findOne({
        sessionTokenHash: existingHash,
        accessMethod: 'public_link',
        ...linkFilter,
        status: 'active',
      });

      if (existingSession && new Date(existingSession.expiresAt).getTime() > now.getTime()) {
        if (now.getTime() - new Date(existingSession.lastActiveAt).getTime() > 12_000) {
          existingSession.lastActiveAt = now;
          await existingSession.save().catch(() => {});
          emitSharingSessionEvent({
            type: 'shared_session_upserted',
            session: existingSession.toObject({ virtuals: true }),
          });
        }
        return;
      }
    }

    // Deduplicate: if this same browser (visitorIdHash) already has an active session for this link,
    // reuse it without overwriting another tab's active session cookie unless the cookie is missing.
    if (!forceRotate) {
      const existingVisitorSession = await SharedSession.findOne({
        visitorIdHash,
        accessMethod: 'public_link',
        ...linkFilter,
        status: 'active',
        expiresAt: { $gt: now },
      }).sort({ createdAt: -1 });

      if (existingVisitorSession) {
        if (now.getTime() - new Date(existingVisitorSession.lastActiveAt).getTime() > 12_000) {
          existingVisitorSession.lastActiveAt = now;
          await existingVisitorSession.save().catch(() => {});
          emitSharingSessionEvent({
            type: 'shared_session_upserted',
            session: existingVisitorSession.toObject({ virtuals: true }),
          });
        }
        if (existingCookie) {
          // If the browser sent a cookie that didn't match (e.g. rotated/stale), sync it only if session is > 5s old
          if (now.getTime() - new Date(existingVisitorSession.createdAt).getTime() >= 5000) {
            const refreshedToken = generateSessionToken();
            existingVisitorSession.sessionTokenHash = hashSharedSessionToken(refreshedToken);
            await existingVisitorSession.save().catch(() => {});
            const cookieMaxAge = Math.max(1000, new Date(existingVisitorSession.expiresAt).getTime() - now.getTime());
            res.cookie(PUBLIC_SESSION_COOKIE, refreshedToken, getSessionCookieOptions(cookieMaxAge));
          }
        }
        return;
      }
    }

    if (existingCookie) {
      await SharedSession.updateOne(
        { sessionTokenHash: hashSharedSessionToken(existingCookie), status: 'active' },
        { $set: { status: 'revoked', revokedAt: now, loggedOutAt: now, revokedReason: 'Replaced by new public link session' } }
      ).catch(() => {});
    }

    const clientInfo = parseClientInfo(req);
    let sessionExpiresAt = new Date(now.getTime() + PUBLIC_SESSION_MAX_AGE_MS);
    const effectiveExpiry = temporaryLink?.expiresAt ?? (publicLink.mode === 'temporary' ? publicLink.expiresAt : null);
    if (effectiveExpiry) {
      const linkExpiry = new Date(effectiveExpiry);
      if (linkExpiry.getTime() < sessionExpiresAt.getTime()) {
        sessionExpiresAt = linkExpiry;
      }
    }

    const rawSessionToken = generateSessionToken();
    const createdSession = await SharedSession.create({
      sessionTokenHash: hashSharedSessionToken(rawSessionToken),
      accessMethod: 'public_link',
      resourceKey: WORKSPACE_RESOURCE_KEY,
      publicLinkId: temporaryLink ? null : publicLink._id,
      temporaryLinkId: temporaryLink ? temporaryLink._id : null,
      tokenVersion: temporaryLink ? null : publicLink.tokenVersion,
      visitorIdHash,
      ipAddress: formatFullIpAddress(clientInfo.ipAddress),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 512),
      browser: clientInfo.browser,
      browserVersion: clientInfo.browserVersion,
      os: clientInfo.os,
      osVersion: clientInfo.osVersion,
      device: clientInfo.device,
      location: clientInfo.location,
      isRemembered: false,
      status: 'active',
      firstLoginAt: now,
      expiresAt: sessionExpiresAt,
      lastActiveAt: now,
    });

    if (temporaryLink) {
      await TemporaryShareLink.updateOne(
        { _id: temporaryLink._id },
        { $inc: { visitCount: 1 }, $set: { lastAccessedAt: now } }
      ).catch(() => {});
    }

    const cookieMaxAge = Math.max(1000, sessionExpiresAt.getTime() - now.getTime());
    res.cookie(PUBLIC_SESSION_COOKIE, rawSessionToken, getSessionCookieOptions(cookieMaxAge));

    await recordShareAudit({
      req,
      eventType: temporaryLink ? 'temporary_link_visited' : 'public_link_visited',
      actorType: 'public_visitor',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: temporaryLink ? temporaryLink._id : null,
      sessionId: createdSession._id,
      details: temporaryLink ? 'Temporary public link visited' : `Public link visited (${publicLink.mode})`,
      metadata: temporaryLink ? { expiresAtIST: temporaryLink.expiresAtIST } : { tokenVersion: publicLink.tokenVersion },
    });

    await recordShareAudit({
      req,
      eventType: 'session_created',
      actorType: 'public_visitor',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: temporaryLink ? temporaryLink._id : null,
      sessionId: createdSession._id,
      details: 'Public visitor session created',
    });

    emitSharingSessionEvent({
      type: 'shared_session_upserted',
      session: createdSession.toObject({ virtuals: true }),
    });
  });
}

function buildLinkInfo(publicLink: IPublicShareLink, temporaryLink?: ITemporaryShareLink | null) {
  if (temporaryLink) {
    return {
      mode: 'temporary' as const,
      startsAt: temporaryLink.startsAt,
      startsAtIST: temporaryLink.startsAtIST,
      expiresAt: temporaryLink.expiresAt,
      expiresAtIST: temporaryLink.expiresAtIST,
    };
  }
  return {
    mode: publicLink.mode,
    startsAt: publicLink.startsAt,
    startsAtIST: publicLink.startsAtIST,
    expiresAt: publicLink.expiresAt,
    expiresAtIST: publicLink.expiresAtIST,
  };
}

async function resolveActivePublicSession(req: Request, res: Response, now: Date) {
  const cookies = parseCookies(req.headers.cookie);
  const rawSessionToken = cookies[PUBLIC_SESSION_COOKIE];
  if (!rawSessionToken) {
    return { valid: false as const, reason: 'This link is no longer active. Please contact the workspace owner for a new link.' };
  }

  const session = await SharedSession.findOne({
    sessionTokenHash: hashSharedSessionToken(rawSessionToken),
    accessMethod: 'public_link',
    status: 'active',
  });

  if (!session) {
    res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
    return { valid: false as const, reason: 'Your access has ended. Please contact the workspace owner if you still need to view this board.' };
  }

  if (new Date(session.expiresAt).getTime() <= now.getTime()) {
    session.status = 'expired';
    await session.save();
    await recordShareAudit({
      req,
      eventType: 'session_expired',
      actorType: 'system',
      accessMethod: 'public_link',
      outcome: 'blocked',
      sessionId: session._id,
      details: 'Public visitor session expired',
    });
    res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
    return { valid: false as const, reason: 'This link has expired. Please contact the workspace owner to request a new link.' };
  }

  if (session.temporaryLinkId) {
    const workspacePublic = await ensurePublicShareLink();
    const tempLink = await TemporaryShareLink.findById(session.temporaryLinkId);
    if (!workspacePublic.isEnabled || !tempLink || tempLink.revokedAt || tempLink.status === 'revoked') {
      session.status = 'revoked';
      session.revokedAt = now;
      session.revokedReason = 'Temporary link disabled or revoked';
      await session.save();
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      return { valid: false as const, reason: 'This link is no longer active. Please contact the workspace owner for access.' };
    }
    if (tempLink.startsAt && new Date(tempLink.startsAt).getTime() > now.getTime()) {
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      return {
        valid: false as const,
        reason: `This link is scheduled to become active on ${tempLink.startsAtIST || tempLink.startsAt.toISOString()}.`,
      };
    }

    if (new Date(tempLink.expiresAt).getTime() <= now.getTime() || tempLink.status === 'expired') {
      await SharedSession.updateMany(
        { temporaryLinkId: tempLink._id, status: 'active' },
        { $set: { status: 'expired', loggedOutAt: now, revokedReason: 'Temporary link expired' } }
      );
      if (tempLink.status !== 'expired') {
        tempLink.status = 'expired';
        await tempLink.save().catch(() => {});
      }
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      return {
        valid: false as const,
        reason: 'This link has expired. Please contact the workspace owner to request a new link.',
      };
    }
    return { valid: true as const, session, publicLink: workspacePublic, temporaryLink: tempLink };
  }

  const publicLink = await PublicShareLink.findById(session.publicLinkId);
  if (
    !publicLink ||
    !publicLink.isEnabled ||
    publicLink.revokedAt ||
    publicLink.tokenVersion !== session.tokenVersion
  ) {
    session.status = 'revoked';
    session.revokedAt = now;
    session.revokedReason = 'Public link disabled, revoked, or token regenerated';
    await session.save();
    res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
    return { valid: false as const, reason: 'Public link access is no longer active' };
  }

  if (publicLink.mode === 'temporary') {
    if (publicLink.startsAt && new Date(publicLink.startsAt).getTime() > now.getTime()) {
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      return { valid: false as const, reason: 'Public link is not active yet' };
    }
    if (publicLink.expiresAt && new Date(publicLink.expiresAt).getTime() <= now.getTime()) {
      session.status = 'expired';
      await session.save();
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      return { valid: false as const, reason: 'This temporary public link has expired.' };
    }
  }

  if (now.getTime() - new Date(session.lastActiveAt).getTime() > 12_000) {
    session.lastActiveAt = now;
    await session.save().catch(() => {});
  }

  return { valid: true as const, session, publicLink, temporaryLink: null };
}

export async function getPublicStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const validation = await validatePublicLinkToken(req.params.token, req, now);
    if (!validation.ok) {
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    await ensurePublicVisitorSession(
      req,
      res,
      validation.publicLink,
      now,
      false,
      validation.temporaryLink
    );
    const payload = await fetchWorkspaceStatusTasks(now);

    res.json({
      ...payload,
      linkInfo: buildLinkInfo(validation.publicLink, validation.temporaryLink),
    });
  } catch (err) {
    next(err);
  }
}

export async function exchangePublicLinkToken(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (rawToken) {
      const recipientPortal = await SharedRecipient.findOne({
        portalToken: rawToken,
        isDeleted: false,
      })
        .select('_id')
        .lean();
      if (recipientPortal) {
        res.json({ valid: false, accessMode: 'private_recipient' });
        return;
      }
    }

    const now = new Date();
    const validation = await validatePublicLinkToken(req.body?.token, req, now);
    if (!validation.ok) {
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    const visitorIdHash = ensureVisitorIdHash(req, res);
    const scopeType = validation.temporaryLink ? 'temporary_link' : 'public_link';
    const linkId = validation.temporaryLink ? String(validation.temporaryLink._id) : 'public';
    const blocked = await isIdentityBlocked({
      scopeType,
      linkId,
      identityType: 'visitor_hash',
      identityValue: visitorIdHash,
    });
    if (blocked) {
      res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
      await recordShareAudit({
        req,
        eventType: 'public_link_rejected',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'blocked',
        temporaryLinkId: validation.temporaryLink ? validation.temporaryLink._id : null,
        details: `Blocked visitor attempted access (${blocked.reason})`,
      });
      void recordSecurityIncident({
        incidentKey: `blocked_visitor:${linkId}:${visitorIdHash.slice(0, 12)}`,
        riskLevel: 'medium',
        category: 'blocked_access_attempt',
        title: 'Blocked visitor attempted link access',
        summary: 'A blocked public visitor attempted to reopen the sharing link.',
        evidence: `Visitor ${visitorIdHash.slice(0, 8)} • Reason: ${blocked.reason}`,
        affectedScope: scopeType,
        affectedLinkId: linkId,
        affectedLinkLabel: validation.temporaryLink?.label || 'Permanent Public Link',
        actorIdentity: visitorIdHash,
        actorIdentityType: 'visitor_hash',
      }).catch(() => {});
      res.status(403).json({
        error: 'Your access to this sharing link has been restricted by the workspace owner.',
      });
      return;
    }

    await ensurePublicVisitorSession(
      req,
      res,
      validation.publicLink,
      now,
      false,
      validation.temporaryLink
    );

    res.json({
      valid: true,
      linkInfo: buildLinkInfo(validation.publicLink, validation.temporaryLink),
    });
  } catch (err) {
    next(err);
  }
}

export async function getPublicLinkSession(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const resolved = await resolveActivePublicSession(req, res, now);
    if (!resolved.valid) {
      res.json({ authenticated: false, reason: resolved.reason });
      return;
    }

    res.json({
      authenticated: true,
      linkInfo: buildLinkInfo(resolved.publicLink, resolved.temporaryLink),
    });
  } catch (err) {
    next(err);
  }
}

export async function getPublicLinkTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const resolved = await resolveActivePublicSession(req, res, now);
    if (!resolved.valid) {
      res.status(403).json({ error: resolved.reason });
      return;
    }

    if (now.getTime() - new Date(resolved.session.lastActiveAt).getTime() > 60_000) {
      resolved.session.lastActiveAt = now;
      await resolved.session.save().catch(() => {});
      emitSharingSessionEvent({
        type: 'shared_session_upserted',
        session: resolved.session.toObject({ virtuals: true }),
      });
    }

    const recentVisit = await SharedAccessAudit.findOne({
      sessionId: resolved.session._id,
      eventType: { $in: ['public_link_visited', 'temporary_link_visited'] },
      timestamp: { $gte: new Date(now.getTime() - 5 * 60 * 1000) },
    }).lean();

    if (!recentVisit) {
      await recordShareAudit({
        req,
        eventType: resolved.temporaryLink ? 'temporary_link_visited' : 'public_link_visited',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'success',
        temporaryLinkId: resolved.temporaryLink ? resolved.temporaryLink._id : null,
        sessionId: resolved.session._id,
        details: resolved.temporaryLink
          ? 'Returning visit to temporary public link'
          : `Returning visit to public link (${resolved.publicLink.mode})`,
      });
    }

    const payload = await fetchWorkspaceStatusTasks(now);
    res.json({
      ...payload,
      linkInfo: buildLinkInfo(resolved.publicLink, resolved.temporaryLink),
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutPublicLinkSession(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawSessionToken = cookies[PUBLIC_SESSION_COOKIE];

    if (rawSessionToken) {
      const session = await SharedSession.findOne({
        sessionTokenHash: hashSharedSessionToken(rawSessionToken),
        accessMethod: 'public_link',
      });
      if (session) {
        session.status = 'logged_out';
        await session.save();
        emitSharingSessionEvent({
          type: 'shared_session_removed',
          sessionId: String(session._id),
        });
        await recordShareAudit({
          req,
          eventType: 'manual_logout',
          actorType: 'public_visitor',
          accessMethod: 'public_link',
          outcome: 'success',
          sessionId: session._id,
          details: 'Public visitor ended session',
        });
      }
    }

    res.clearCookie(PUBLIC_SESSION_COOKIE, getSessionCookieOptions());
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
}

export async function heartbeatPublicLinkSession(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const resolved = await resolveActivePublicSession(req, res, now);
    if (!resolved.valid) {
      res.status(403).json({ error: resolved.reason });
      return;
    }

    if (now.getTime() - new Date(resolved.session.lastActiveAt).getTime() >= HEARTBEAT_MIN_WRITE_MS) {
      resolved.session.lastActiveAt = now;
      await resolved.session.save().catch(() => {});
      emitSharingSessionEvent({
        type: 'shared_session_upserted',
        session: resolved.session.toObject({ virtuals: true }),
      });
    }

    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function markPublicSessionInactive(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const rawSessionToken = cookies[PUBLIC_SESSION_COOKIE];
    if (rawSessionToken) {
      const idleAt = new Date(Date.now() - 60_000);
      const updated = await SharedSession.findOneAndUpdate(
        {
          sessionTokenHash: hashSharedSessionToken(rawSessionToken),
          accessMethod: 'public_link',
          status: 'active',
        },
        { $set: { lastActiveAt: idleAt } },
        { new: true }
      ).catch(() => null);
      if (updated) {
        emitSharingSessionEvent({
          type: 'shared_session_upserted',
          session: updated.toObject({ virtuals: true }),
        });
      }
    }
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
