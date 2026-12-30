import { Request, Response, NextFunction } from 'express';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import { parseClientInfo } from '../utils/deviceParser';
import {
  generateSessionToken,
  getSessionCookieOptions,
  hashSharedSessionToken,
  verifyRecipientPin,
} from '../utils/security';
import { parseCookies } from '../middleware/sessionValidator';
import {
  WORKSPACE_RESOURCE_KEY,
  checkRateLimit,
  fetchWorkspaceStatusTasks,
  formatFullIpAddress,
  recordRateLimitFailure,
  recordShareAudit,
  resetRateLimit,
  withOptionalTransaction,
} from '../services/shareAccessService';
import {
  isIdentityBlocked,
  recordSecurityIncident,
} from '../services/securityIncidentService';
import { emitSharingSessionEvent } from '../services/sharingEventsService';

const HEARTBEAT_MIN_WRITE_MS = 15_000;

export const RECIPIENT_SESSION_COOKIE = 'tasksmanager_shared_session';
const SESSION_REPLACED_REASON = 'Replaced by new authentication';
const MAX_PIN_FAILURES = 5;
const MAX_IP_FAILURES = 10;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const SESSION_CLEANUP_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

function isValidEmailFormat(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254 || /[\r\n]/.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

async function resolveInactiveSessionStatus(sessionTokenHash: string): Promise<{
  status: 'session_replaced' | 'session_ended';
  message: string;
}> {
  const existing = await SharedSession.findOne(
    { sessionTokenHash, accessMethod: 'private_recipient' },
    'status revokedReason'
  ).lean();

  if (existing?.status === 'revoked' && existing.revokedReason === SESSION_REPLACED_REASON) {
    return {
      status: 'session_replaced',
      message: 'Your session was replaced because you signed in from another tab or device.',
    };
  }

  return {
    status: 'session_ended',
    message: 'Your session has ended. Please sign in again.',
  };
}

export async function verifyAccessPin(req: Request, res: Response, next: NextFunction) {
  try {
    const { email, pin, rememberMe } = req.body;
    const clientInfo = parseClientInfo(req);
    const now = new Date();

    if (!isValidEmailFormat(email)) {
      res.status(400).json({ error: 'Please enter a valid authorized email address.' });
      return;
    }

    if (!pin || typeof pin !== 'string' || !/^\d{4}$/.test(pin.trim())) {
      res.status(400).json({ error: 'Please enter a valid 4-digit Access PIN.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();
    const ipLimitKey = `pin:ip:${clientInfo.ipAddress}`;
    const emailLimitKey = `pin:email:${cleanEmail}`;

    const [ipLock, emailLock] = await Promise.all([
      checkRateLimit(ipLimitKey, now),
      checkRateLimit(emailLimitKey, now),
    ]);

    if (ipLock.isLocked || emailLock.isLocked) {
      const remainingSeconds = Math.max(ipLock.remainingSeconds, emailLock.remainingSeconds);
      await recordShareAudit({
        req,
        eventType: 'pin_locked',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientEmail: cleanEmail,
        details: `Blocked attempt during active lockout (${remainingSeconds}s remaining)`,
        metadata: { scope: ipLock.isLocked ? 'ip' : 'email', remainingSeconds },
      });
      await recordShareAudit({
        req,
        eventType: 'suspicious_attempt',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientEmail: cleanEmail,
        details: 'Repeated PIN authentication attempts while rate-limited',
      });
      void recordSecurityIncident({
        incidentKey: `pin_locked:${cleanEmail}`,
        riskLevel: 'high',
        category: 'failed_pin_attempts',
        title: 'Repeated failed PIN attempts',
        summary: `Multiple failed Access PIN attempts detected for ${cleanEmail}.`,
        evidence: `IP ${formatFullIpAddress(clientInfo.ipAddress)} • ${remainingSeconds}s cooldown active`,
        affectedScope: 'private_recipient',
        affectedLinkLabel: cleanEmail,
        actorIdentity: cleanEmail,
        actorIdentityType: 'recipient_email',
        autoProtectionApplied: true,
        autoProtectionReason: 'Temporary PIN verification cooldown',
        protectionExpiresAt: new Date(now.getTime() + remainingSeconds * 1000),
      }).catch(() => {});
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${Math.max(1, Math.ceil(remainingSeconds / 60))} minute(s).`,
        locked: true,
        remainingSeconds,
      });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      email: cleanEmail,
      isDeleted: false,
    }).select('+pinHash +pinSalt');

    if (recipient) {
      const blocked = await isIdentityBlocked({
        scopeType: 'private_recipient',
        linkId: String(recipient._id),
        identityType: 'recipient_email',
        identityValue: cleanEmail,
      });
      if (blocked) {
        await recordShareAudit({
          req,
          eventType: 'pin_failed',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'blocked',
          recipientId: recipient._id,
          recipientEmail: cleanEmail,
          recipientName: recipient.name,
          details: `Blocked recipient attempted PIN verification (${blocked.reason})`,
        });
        void recordSecurityIncident({
          incidentKey: `blocked_recipient:${String(recipient._id)}`,
          riskLevel: 'medium',
          category: 'blocked_access_attempt',
          title: 'Blocked recipient attempted sign-in',
          summary: `Blocked recipient ${cleanEmail} attempted PIN verification.`,
          evidence: `Reason: ${blocked.reason}`,
          affectedScope: 'private_recipient',
          affectedLinkId: String(recipient._id),
          affectedLinkLabel: cleanEmail,
          actorIdentity: cleanEmail,
          actorIdentityType: 'recipient_email',
        }).catch(() => {});
        res.status(403).json({
          error: 'Your access to this sharing link has been blocked by the workspace owner.',
        });
        return;
      }
    }

    if (!recipient) {
      const [ipFail, emailFail] = await Promise.all([
        recordRateLimitFailure({
          key: ipLimitKey,
          scope: 'ip',
          maxAttempts: MAX_IP_FAILURES,
          windowMs: RATE_WINDOW_MS,
          lockoutMs: LOCKOUT_MS,
          now,
        }),
        recordRateLimitFailure({
          key: emailLimitKey,
          scope: 'email',
          maxAttempts: MAX_PIN_FAILURES,
          windowMs: RATE_WINDOW_MS,
          lockoutMs: LOCKOUT_MS,
          now,
        }),
      ]);

      await recordShareAudit({
        req,
        eventType: 'pin_failed',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'failure',
        recipientEmail: cleanEmail,
        details: 'Authentication attempted for unknown recipient email',
      });

      if (ipFail.isLocked || emailFail.isLocked) {
        const remainingSeconds = Math.max(ipFail.lockoutSeconds, emailFail.lockoutSeconds);
        await recordShareAudit({
          req,
          eventType: 'suspicious_attempt',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'blocked',
          recipientEmail: cleanEmail,
          details: 'Rate limit threshold exceeded on unknown recipient email',
        });
        res.status(429).json({
          error: `Too many failed attempts. Locked for ${Math.max(1, Math.ceil(remainingSeconds / 60))} minute(s).`,
          locked: true,
          remainingSeconds,
        });
        return;
      }

      res.status(401).json({
        error: 'Invalid email or 4-digit Access PIN.',
        remainingAttempts: Math.min(ipFail.remainingAttempts, emailFail.remainingAttempts),
      });
      return;
    }

    if (recipient.lockedUntil && new Date(recipient.lockedUntil).getTime() > now.getTime()) {
      const remainingSeconds = Math.max(
        1,
        Math.ceil((new Date(recipient.lockedUntil).getTime() - now.getTime()) / 1000)
      );
      await recordShareAudit({
        req,
        eventType: 'pin_locked',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Attempted login while recipient is locked out',
        metadata: { remainingSeconds },
      });
      res.status(429).json({
        error: `Access temporarily locked due to failed attempts. Try again in ${Math.max(1, Math.ceil(remainingSeconds / 60))} minute(s).`,
        locked: true,
        remainingSeconds,
      });
      return;
    }

    if (recipient.status === 'revoked' || recipient.revokedAt) {
      await recordShareAudit({
        req,
        eventType: 'pin_failed',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Attempted login with revoked recipient access',
      });
      res.status(403).json({
        error: 'Your access has been revoked by the workspace owner.',
        status: 'revoked',
      });
      return;
    }

    if (recipient.expiresAt && new Date(recipient.expiresAt).getTime() <= now.getTime()) {
      if (recipient.status !== 'expired') {
        recipient.status = 'expired';
        await recipient.save();
        await SharedSession.updateMany(
          { recipientId: recipient._id, accessMethod: 'private_recipient', status: 'active' },
          { $set: { status: 'expired' } }
        );
      }
      await recordShareAudit({
        req,
        eventType: 'recipient_expired',
        actorType: 'system',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Recipient access expired before login attempt',
      });
      await recordShareAudit({
        req,
        eventType: 'pin_failed',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Attempted login with expired recipient access',
      });
      res.status(403).json({
        error: 'Your access period has expired. Please contact the workspace owner.',
        status: 'expired',
      });
      return;
    }

    if (recipient.startsAt && new Date(recipient.startsAt).getTime() > now.getTime()) {
      await recordShareAudit({
        req,
        eventType: 'pin_failed',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Attempted login before scheduled access start time',
      });
      res.status(403).json({
        error: `Access is scheduled to begin on ${recipient.startsAtIST || recipient.startsAt.toISOString()}.`,
      });
      return;
    }

    const pinValid = verifyRecipientPin(
      cleanPin,
      recipient._id.toString(),
      recipient.pinSalt,
      recipient.pinHash
    );

    if (!pinValid) {
      recipient.failedAttempts = (recipient.failedAttempts || 0) + 1;
      recipient.lastFailedAt = now;
      const recipientLockedNow = recipient.failedAttempts >= MAX_PIN_FAILURES;
      if (recipientLockedNow) {
        recipient.lockedUntil = new Date(now.getTime() + LOCKOUT_MS);
      }
      await recipient.save();

      const [ipFail, emailFail] = await Promise.all([
        recordRateLimitFailure({
          key: ipLimitKey,
          scope: 'ip',
          maxAttempts: MAX_IP_FAILURES,
          windowMs: RATE_WINDOW_MS,
          lockoutMs: LOCKOUT_MS,
          now,
        }),
        recordRateLimitFailure({
          key: emailLimitKey,
          scope: 'email',
          maxAttempts: MAX_PIN_FAILURES,
          windowMs: RATE_WINDOW_MS,
          lockoutMs: LOCKOUT_MS,
          now,
        }),
      ]);

      await recordShareAudit({
        req,
        eventType: 'pin_failed',
        actorType: 'recipient',
        accessMethod: 'private_recipient',
        outcome: 'failure',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: `Incorrect Access PIN entered (attempt ${recipient.failedAttempts})`,
      });

      if (recipientLockedNow || ipFail.isLocked || emailFail.isLocked) {
        const remainingSeconds = Math.max(
          recipientLockedNow ? Math.ceil(LOCKOUT_MS / 1000) : 0,
          ipFail.lockoutSeconds,
          emailFail.lockoutSeconds
        );
        await recordShareAudit({
          req,
          eventType: 'pin_locked',
          actorType: 'system',
          accessMethod: 'private_recipient',
          outcome: 'blocked',
          recipientId: recipient._id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          details: `Recipient locked out for ${Math.ceil(remainingSeconds / 60)} minute(s) after repeated failures`,
        });
        await recordShareAudit({
          req,
          eventType: 'suspicious_attempt',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'blocked',
          recipientId: recipient._id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          details: 'Multiple failed PIN attempts triggered lockout',
        });
        res.status(429).json({
          error: `Too many failed attempts. Access locked for ${Math.max(1, Math.ceil(remainingSeconds / 60))} minute(s).`,
          locked: true,
          remainingSeconds,
        });
        return;
      }

      const remainingAttempts = Math.max(
        0,
        Math.min(MAX_PIN_FAILURES - recipient.failedAttempts, ipFail.remainingAttempts, emailFail.remainingAttempts)
      );
      res.status(401).json({
        error: 'Invalid email or 4-digit Access PIN.',
        remainingAttempts,
      });
      return;
    }

    await Promise.all([resetRateLimit(ipLimitKey), resetRateLimit(emailLimitKey)]).catch(() => {});

    recipient.failedAttempts = 0;
    const fencedRecipient = await SharedRecipient.findOneAndUpdate(
      { _id: recipient._id },
      {
        $inc: { sessionGeneration: 1, totalAuthentications: 1 },
        $set: {
          failedAttempts: 0,
          lockedUntil: null,
          lastFailedAt: null,
          lastAccessedAt: now,
          ...(recipient.firstAccessedAt ? {} : { firstAccessedAt: now }),
        },
      },
      { new: true }
    );

    if (!fencedRecipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const claimedGen = fencedRecipient.sessionGeneration || 1;
    const existingCookies = parseCookies(req.headers.cookie);
    const oldCookieToken = existingCookies[RECIPIENT_SESSION_COOKIE];

    const isRemember = Boolean(rememberMe);
    const sessionDurationMs = isRemember ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    let sessionExpiresAt = new Date(now.getTime() + sessionDurationMs);
    if (recipient.expiresAt && new Date(recipient.expiresAt).getTime() < sessionExpiresAt.getTime()) {
      sessionExpiresAt = new Date(recipient.expiresAt);
    }

    const sessionToken = generateSessionToken();
    const sessionTokenHash = hashSharedSessionToken(sessionToken);
    const baseSessionPayload = {
      sessionTokenHash,
      accessMethod: 'private_recipient' as const,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      recipientId: recipient._id,
      email: recipient.email,
      pinVersion: recipient.pinVersion || 1,
      sessionGeneration: claimedGen,
      ipAddress: formatFullIpAddress(clientInfo.ipAddress),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 512),
      browser: clientInfo.browser,
      browserVersion: clientInfo.browserVersion,
      os: clientInfo.os,
      osVersion: clientInfo.osVersion,
      device: clientInfo.device,
      location: clientInfo.location,
      isRemembered: isRemember,
      firstLoginAt: now,
      expiresAt: sessionExpiresAt,
      lastActiveAt: now,
    };

    const { createdSession, replacedCount, supersededByNewer } = await withOptionalTransaction(
      async (txSession) => {
        const olderFilter = {
          recipientId: recipient._id,
          accessMethod: 'private_recipient',
          status: 'active',
          $or: [{ sessionGeneration: { $lt: claimedGen } }, { sessionGeneration: null }],
        };

        const replaceRes = await SharedSession.updateMany(
          olderFilter,
          {
            $set: {
              status: 'revoked',
              revokedAt: now,
              loggedOutAt: now,
              revokedReason: SESSION_REPLACED_REASON,
            },
          },
          txSession ? { session: txSession } : undefined
        );

        if (oldCookieToken) {
          await SharedSession.updateOne(
            {
              sessionTokenHash: hashSharedSessionToken(oldCookieToken),
              status: 'active',
              $or: [{ sessionGeneration: { $lt: claimedGen } }, { sessionGeneration: null }],
            },
            {
              $set: {
                status: 'revoked',
                revokedAt: now,
                loggedOutAt: now,
                revokedReason: SESSION_REPLACED_REASON,
              },
            },
            txSession ? { session: txSession } : undefined
          );
        }

        const latest = await SharedRecipient.findById(recipient._id)
          .select('sessionGeneration')
          .session(txSession || null)
          .lean();

        const isStale = Boolean(latest && (latest.sessionGeneration || 0) > claimedGen);
        if (isStale) {
          const [staleDoc] = await SharedSession.create(
            [
              {
                ...baseSessionPayload,
                status: 'revoked',
                revokedAt: now,
                loggedOutAt: now,
                revokedReason: SESSION_REPLACED_REASON,
              },
            ],
            txSession ? { session: txSession } : undefined
          );
          await recordShareAudit({
            req,
            eventType: 'session_replaced',
            actorType: 'recipient',
            accessMethod: 'private_recipient',
            outcome: 'success',
            recipientId: recipient._id,
            recipientEmail: recipient.email,
            recipientName: recipient.name,
            sessionId: staleDoc._id,
            details: 'Login superseded by a newer simultaneous authentication',
            reason: SESSION_REPLACED_REASON,
            idempotencyKey: `login:${staleDoc._id}:session_replaced`,
            strict: true,
            session: txSession,
          });
          await recordShareAudit({
            req,
            eventType: 'pin_verified',
            actorType: 'recipient',
            accessMethod: 'private_recipient',
            outcome: 'success',
            recipientId: recipient._id,
            recipientEmail: recipient.email,
            recipientName: recipient.name,
            sessionId: staleDoc._id,
            details: `Successful Access PIN authentication (superseded by newer login)`,
            idempotencyKey: `login:${staleDoc._id}:pin_verified`,
            strict: true,
            session: txSession,
          });
          return {
            createdSession: staleDoc,
            replacedCount: replaceRes.modifiedCount || 0,
            supersededByNewer: true,
          };
        }

        let sessionDoc;
        let wasSuperseded = false;
        try {
          const [doc] = await SharedSession.create(
            [{ ...baseSessionPayload, status: 'active' }],
            txSession ? { session: txSession } : undefined
          );
          sessionDoc = doc;
        } catch (err: unknown) {
          const e = err as { code?: number };
          if (e?.code !== 11000) throw err;

          const check = await SharedRecipient.findById(recipient._id)
            .select('sessionGeneration')
            .session(txSession || null)
            .lean();
          if (check && (check.sessionGeneration || 0) > claimedGen) {
            const [staleDoc] = await SharedSession.create(
              [
                {
                  ...baseSessionPayload,
                  status: 'revoked',
                  revokedAt: now,
                  loggedOutAt: now,
                  revokedReason: SESSION_REPLACED_REASON,
                },
              ],
              txSession ? { session: txSession } : undefined
            );
            sessionDoc = staleDoc;
            wasSuperseded = true;
          } else {
            await SharedSession.updateMany(
              {
                recipientId: recipient._id,
                accessMethod: 'private_recipient',
                status: 'active',
                sessionGeneration: { $ne: claimedGen },
              },
              {
                $set: {
                  status: 'revoked',
                  revokedAt: now,
                  loggedOutAt: now,
                  revokedReason: SESSION_REPLACED_REASON,
                },
              },
              txSession ? { session: txSession } : undefined
            );
            const [retriedDoc] = await SharedSession.create(
              [{ ...baseSessionPayload, status: 'active' }],
              txSession ? { session: txSession } : undefined
            );
            sessionDoc = retriedDoc;
          }
        }

        if (replaceRes.modifiedCount > 0 || wasSuperseded) {
          await recordShareAudit({
            req,
            eventType: 'session_replaced',
            actorType: 'recipient',
            accessMethod: 'private_recipient',
            outcome: 'success',
            recipientId: recipient._id,
            recipientEmail: recipient.email,
            recipientName: recipient.name,
            sessionId: sessionDoc._id,
            details: wasSuperseded
              ? 'Login superseded by a newer simultaneous authentication'
              : `Previous active session (${replaceRes.modifiedCount}) replaced by new authentication`,
            reason: SESSION_REPLACED_REASON,
            idempotencyKey: `login:${sessionDoc._id}:session_replaced`,
            strict: true,
            session: txSession,
          });
        }

        await recordShareAudit({
          req,
          eventType: 'pin_verified',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'success',
          recipientId: recipient._id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          sessionId: sessionDoc._id,
          details: `Successful Access PIN authentication (Remember device: ${isRemember ? 'Yes' : 'No'})`,
          idempotencyKey: `login:${sessionDoc._id}:pin_verified`,
          strict: true,
          session: txSession,
        });

        await recordShareAudit({
          req,
          eventType: 'session_created',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'success',
          recipientId: recipient._id,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          sessionId: sessionDoc._id,
          details: 'Recipient shared session created',
          idempotencyKey: `login:${sessionDoc._id}:session_created`,
          strict: true,
          session: txSession,
        });

        return {
          createdSession: sessionDoc,
          replacedCount: replaceRes.modifiedCount || 0,
          supersededByNewer: wasSuperseded,
        };
      }
    );

    void replacedCount;
    void supersededByNewer;

    if (!supersededByNewer && createdSession) {
      emitSharingSessionEvent({
        type: 'shared_session_upserted',
        session: createdSession.toObject({ virtuals: true }),
      });
    }

    const cookieMaxAge = Math.max(1000, sessionExpiresAt.getTime() - now.getTime());
    res.cookie(RECIPIENT_SESSION_COOKIE, sessionToken, getSessionCookieOptions(cookieMaxAge));

    res.json({
      valid: true,
      recipient: {
        name: recipient.name,
        email: recipient.email,
        expiresAt: recipient.expiresAt,
        expiresAtIST: recipient.expiresAtIST,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getRecipientSession(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];

    if (!sessionToken) {
      res.json({ authenticated: false, status: 'session_ended' });
      return;
    }

    const tokenHash = hashSharedSessionToken(sessionToken);
    const session = await SharedSession.findOne({
      sessionTokenHash: tokenHash,
      accessMethod: 'private_recipient',
      status: 'active',
    });
    if (!session) {
      const inactive = await resolveInactiveSessionStatus(tokenHash);
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.json({ authenticated: false, status: inactive.status, reason: inactive.message });
      return;
    }

    const now = new Date();
    if (new Date(session.expiresAt).getTime() <= now.getTime()) {
      session.status = 'expired';
      session.loggedOutAt = now;
      await session.save();
      await recordShareAudit({
        req,
        eventType: 'session_expired',
        actorType: 'system',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: session.recipientId,
        recipientEmail: session.email,
        sessionId: session._id,
        details: 'Recipient session expired',
      });
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.json({ authenticated: false, status: 'session_ended' });
      return;
    }

    const recipient = await SharedRecipient.findById(session.recipientId);
    if (!recipient || recipient.isDeleted || recipient.status === 'revoked' || recipient.revokedAt) {
      session.status = 'revoked';
      session.revokedAt = now;
      session.loggedOutAt = now;
      session.revokedReason = 'Recipient access revoked';
      await session.save();
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.json({
        authenticated: false,
        status: 'revoked',
        reason: 'Your access has been revoked. Please contact the workspace owner if you need access.',
      });
      return;
    }

    if (session.pinVersion && recipient.pinVersion !== session.pinVersion) {
      session.status = 'revoked';
      session.revokedAt = now;
      session.loggedOutAt = now;
      session.revokedReason = 'Access PIN regenerated';
      await session.save();
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.json({ authenticated: false, status: 'session_ended' });
      return;
    }

    if (
      recipient.status === 'expired' ||
      (recipient.expiresAt && new Date(recipient.expiresAt).getTime() <= now.getTime())
    ) {
      await SharedSession.updateMany(
        { recipientId: recipient._id, status: 'active' },
        { $set: { status: 'expired', loggedOutAt: now, revokedReason: 'Recipient access expired' } }
      );
      if (recipient.status !== 'expired') {
        recipient.status = 'expired';
        await recipient.save();
      }
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.json({
        authenticated: false,
        status: 'expired',
        reason: 'Your access has expired. Please contact the workspace owner to request renewed access.',
      });
      return;
    }

    if (recipient.startsAt && new Date(recipient.startsAt).getTime() > now.getTime()) {
      res.json({
        authenticated: false,
        status: 'scheduled',
        reason: `Access is scheduled to begin on ${recipient.startsAtIST || recipient.startsAt.toISOString()}.`,
      });
      return;
    }

    res.json({
      authenticated: true,
      recipient: {
        name: recipient.name,
        email: recipient.email,
        expiresAt: recipient.expiresAt,
        expiresAtIST: recipient.expiresAtIST,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function recordDashboardVisit(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];
    const now = new Date();

    if (!sessionToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const session = await SharedSession.findOne({
      sessionTokenHash: hashSharedSessionToken(sessionToken),
      accessMethod: 'private_recipient',
      status: 'active',
    });
    if (!session || new Date(session.expiresAt).getTime() <= now.getTime()) {
      res.status(401).json({ error: 'Session not active' });
      return;
    }

    const recipient = await SharedRecipient.findById(session.recipientId);
    if (
      !recipient ||
      recipient.isDeleted ||
      recipient.status !== 'active' ||
      recipient.revokedAt ||
      (recipient.expiresAt && new Date(recipient.expiresAt).getTime() <= now.getTime()) ||
      (session.pinVersion && recipient.pinVersion !== session.pinVersion)
    ) {
      res.status(403).json({ error: 'Access revoked or expired' });
      return;
    }

    const recentSessionVisit = await SharedAccessAudit.findOne({
      sessionId: session._id,
      eventType: 'dashboard_visit',
      timestamp: { $gte: new Date(now.getTime() - 5 * 60 * 1000) },
    }).lean();

    if (recentSessionVisit) {
      res.json({ recorded: true, deduplicated: true });
      return;
    }

    recipient.totalDashboardVisits = (recipient.totalDashboardVisits || 0) + 1;
    recipient.lastAccessedAt = now;
    await recipient.save();

    session.lastActiveAt = now;
    await session.save();

    await recordShareAudit({
      req,
      eventType: 'dashboard_visit',
      actorType: 'recipient',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      sessionId: session._id,
      details: 'Recipient loaded shared task dashboard',
    });

    res.json({ recorded: true });
  } catch (err) {
    next(err);
  }
}

export async function getSharedTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];
    const now = new Date();

    if (!sessionToken) {
      res.status(401).json({ error: 'Authentication required. Please verify your email and Access PIN.' });
      return;
    }

    const tokenHash = hashSharedSessionToken(sessionToken);
    const session = await SharedSession.findOne({
      sessionTokenHash: tokenHash,
      accessMethod: 'private_recipient',
      status: 'active',
    });

    if (!session) {
      const inactive = await resolveInactiveSessionStatus(tokenHash);
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.status(403).json({
        status: inactive.status,
        error: inactive.message,
      });
      return;
    }

    if (new Date(session.expiresAt).getTime() <= now.getTime()) {
      session.status = 'expired';
      session.loggedOutAt = now;
      await session.save();
      await recordShareAudit({
        req,
        eventType: 'session_expired',
        actorType: 'system',
        accessMethod: 'private_recipient',
        outcome: 'blocked',
        recipientId: session.recipientId,
        recipientEmail: session.email,
        sessionId: session._id,
        details: 'Recipient session expired before tasks request',
      });
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.status(403).json({
        status: 'session_ended',
        error: 'Your session has ended. Please enter your Access PIN again.',
      });
      return;
    }

    const recipient = await SharedRecipient.findById(session.recipientId);
    if (!recipient || recipient.isDeleted || recipient.status === 'revoked' || recipient.revokedAt) {
      session.status = 'revoked';
      session.revokedAt = now;
      session.loggedOutAt = now;
      session.revokedReason = 'Recipient access revoked';
      await session.save();
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.status(403).json({
        status: 'revoked',
        error: 'Your access has been revoked. Please contact the workspace owner if you need access.',
      });
      return;
    }

    if (session.pinVersion && recipient.pinVersion !== session.pinVersion) {
      session.status = 'revoked';
      session.revokedAt = now;
      session.loggedOutAt = now;
      session.revokedReason = 'Access PIN regenerated';
      await session.save();
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.status(403).json({
        status: 'session_ended',
        error: 'Your Access PIN was updated. Please sign in with your new PIN.',
      });
      return;
    }

    if (
      recipient.status === 'expired' ||
      (recipient.expiresAt && new Date(recipient.expiresAt).getTime() <= now.getTime())
    ) {
      await SharedSession.updateMany(
        { recipientId: recipient._id, status: 'active' },
        { $set: { status: 'expired', loggedOutAt: now, revokedReason: 'Recipient access expired' } }
      );
      if (recipient.status !== 'expired') {
        recipient.status = 'expired';
        await recipient.save();
      }
      res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
      res.status(403).json({
        status: 'expired',
        error: 'Your access has expired. Please contact the workspace owner to request renewed access.',
      });
      return;
    }

    if (recipient.startsAt && new Date(recipient.startsAt).getTime() > now.getTime()) {
      res.status(403).json({
        status: 'scheduled',
        error: `Access is scheduled to begin on ${recipient.startsAtIST || recipient.startsAt.toISOString()}.`,
      });
      return;
    }

    if (now.getTime() - new Date(session.lastActiveAt).getTime() > 60_000) {
      session.lastActiveAt = now;
      await session.save().catch(() => {});
      emitSharingSessionEvent({
        type: 'shared_session_upserted',
        session: session.toObject({ virtuals: true }),
      });
    }

    const payload = await fetchWorkspaceStatusTasks(now);
    res.json({
      ...payload,
      accessMode: 'email_restricted',
      recipient: {
        name: recipient.name,
        email: recipient.email,
        expiresAt: recipient.expiresAt,
        expiresAtIST: recipient.expiresAtIST,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutRecipient(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];

    if (sessionToken) {
      const session = await SharedSession.findOne({
        sessionTokenHash: hashSharedSessionToken(sessionToken),
        accessMethod: 'private_recipient',
      });
      if (session) {
        session.status = 'logged_out';
        session.loggedOutAt = new Date();
        await session.save();
        emitSharingSessionEvent({
          type: 'shared_session_removed',
          sessionId: String(session._id),
        });

        await recordShareAudit({
          req,
          eventType: 'manual_logout',
          actorType: 'recipient',
          accessMethod: 'private_recipient',
          outcome: 'success',
          recipientId: session.recipientId,
          recipientEmail: session.email,
          sessionId: session._id,
          details: 'Recipient explicitly logged out',
        });
      }
    }

    res.clearCookie(RECIPIENT_SESSION_COOKIE, getSessionCookieOptions());
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
}

export async function heartbeatRecipientSession(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];
    if (!sessionToken) {
      res.status(403).json({ status: 'session_ended', error: 'Session ended' });
      return;
    }

    const now = new Date();
    const tokenHash = hashSharedSessionToken(sessionToken);
    const session = await SharedSession.findOne({
      sessionTokenHash: tokenHash,
      accessMethod: 'private_recipient',
      status: 'active',
    });
    if (!session || new Date(session.expiresAt).getTime() <= now.getTime()) {
      res.status(403).json({ status: 'session_ended', error: 'Session ended' });
      return;
    }

    if (now.getTime() - new Date(session.lastActiveAt).getTime() >= HEARTBEAT_MIN_WRITE_MS) {
      session.lastActiveAt = now;
      await session.save().catch(() => {});
      emitSharingSessionEvent({
        type: 'shared_session_upserted',
        session: session.toObject({ virtuals: true }),
      });
    }

    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

export async function markRecipientSessionInactive(req: Request, res: Response, next: NextFunction) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const sessionToken = cookies[RECIPIENT_SESSION_COOKIE];
    if (sessionToken) {
      const idleAt = new Date(Date.now() - 60_000);
      const updated = await SharedSession.findOneAndUpdate(
        {
          sessionTokenHash: hashSharedSessionToken(sessionToken),
          accessMethod: 'private_recipient',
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
