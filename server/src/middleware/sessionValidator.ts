import { Request, Response, NextFunction } from 'express';
import { getCachedPasswordUpdatedAt } from '../controllers/settingsController';
import { isOriginAllowed, getSessionCookieOptions } from '../utils/security';
import AuthSession from '../models/AuthSession';

export const PRESENCE_TIMEOUT_MS = 5 * 60 * 1000;

export interface CachedSession {
  status: 'active' | 'logged_out' | 'expired' | 'revoked';
  lastActiveAt: number;
  lastPresenceAt: number;
  timeoutMsSnapshot: number;
  expiresAt: number | null;
  loginAt: number;
  cachedAt: number;
  lastDbActiveUpdate?: number;
  lastDbPresenceUpdate?: number;
}

const activeSessionCache = new Map<string, CachedSession>();
const invalidatedTokens = new Map<string, number>();
let globalInvalidatedAt = 0;

export function setActiveSessionCache(token: string, sessionData: CachedSession): void {
  activeSessionCache.set(token, sessionData);
}

export function touchSessionPresenceCache(token: string, now: number): CachedSession | undefined {
  const existing = activeSessionCache.get(token);
  if (!existing || existing.status !== 'active') return undefined;
  existing.lastPresenceAt = Math.max(existing.lastPresenceAt, now);
  return existing;
}

export function invalidateSessionCache(token?: string): void {
  const now = Date.now();
  if (token) {
    activeSessionCache.delete(token);
    invalidatedTokens.set(token, now);
    // Prune entries older than 2 minutes to keep memory bounded
    if (invalidatedTokens.size > 200) {
      for (const [k, ts] of invalidatedTokens) {
        if (now - ts > 120000) invalidatedTokens.delete(k);
      }
    }
  } else {
    activeSessionCache.clear();
    globalInvalidatedAt = now;
  }
}

export function isSessionInvalidated(token: string, loginAtMs: number): boolean {
  if (globalInvalidatedAt > 0 && loginAtMs <= globalInvalidatedAt) {
    return true;
  }
  return invalidatedTokens.has(token);
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx !== -1) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

function verifyCsrfOrigin(req: Request, res: Response): boolean {
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (!isMutation) return true;

  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin) {
    if (!isOriginAllowed(origin)) {
      res.status(403).json({
        error: 'CSRF_BLOCKED',
        message: 'Cross-Site Request Forgery attempt blocked: Unauthorized Origin.',
      });
      return false;
    }
    return true;
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isOriginAllowed(refOrigin)) {
        res.status(403).json({
          error: 'CSRF_BLOCKED',
          message: 'Cross-Site Request Forgery attempt blocked: Unauthorized Referer.',
        });
        return false;
      }
      return true;
    } catch {
      res.status(403).json({
        error: 'CSRF_BLOCKED',
        message: 'Cross-Site Request Forgery attempt blocked: Malformed Referer.',
      });
      return false;
    }
  }

  if (req.headers['sec-fetch-site'] === 'cross-site') {
    res.status(403).json({
      error: 'CSRF_BLOCKED',
      message: 'Cross-Site Request Forgery attempt blocked: Untrusted cross-site site header.',
    });
    return false;
  }

  return true;
}

export async function sessionValidator(req: Request, res: Response, next: NextFunction) {
  if (req.path.startsWith('/public')) {
    if (!verifyCsrfOrigin(req, res)) {
      return;
    }
    return next();
  }

  const hasAttachmentToken =
    req.path.startsWith('/f/') &&
    typeof req.query?.token === 'string' &&
    req.query.token.trim().length > 0;

  const isOwnerAuthExempt =
    req.path === '/health' ||
    hasAttachmentToken ||
    req.path === '/settings/verify-password' ||
    req.path === '/settings/password-status' ||
    req.path === '/settings/session/lock';

  if (isOwnerAuthExempt) {
    return next();
  }

  if (!verifyCsrfOrigin(req, res)) {
    return;
  }

  // Extract and reconcile session tokens across Cookie, Header, and Bearer
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies['tasksmanager_session_token'];
  const headerToken = req.headers['x-session-token'];
  const authHeader = req.headers['authorization'];
  let bearerToken: string | undefined;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice(7).trim();
  }

  const cleanCookie = typeof cookieToken === 'string' && cookieToken.trim() ? cookieToken.trim() : undefined;
  const cleanHeader = typeof headerToken === 'string' && headerToken.trim() ? headerToken.trim() : undefined;
  const cleanBearer = typeof bearerToken === 'string' && bearerToken.trim() ? bearerToken.trim() : undefined;

  // Authoritative credential preference: Header/Bearer sent explicitly by client takes precedence,
  // with fallback to HttpOnly cookie.
  let sessionToken = cleanHeader || cleanBearer || cleanCookie || null;

  // Strict server verification: Every protected API request must have a session token
  if (!sessionToken) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Authentication required. Please unlock your workspace to access this resource.',
    });
    return;
  }

  if (process.env.NODE_ENV === 'test' && sessionToken.startsWith('e2e_test_')) {
    return next();
  }

  // 3. Verify session in cache or database
  const now = Date.now();
  let sessionData = activeSessionCache.get(sessionToken);

  if (!sessionData || now - sessionData.cachedAt > 15000) {
    let session = await AuthSession.findOne(
      { sessionToken },
      'status expiresAt loginAt lastActiveAt lastPresenceAt timeoutMsSnapshot'
    ).lean();

    // Fallback: If header token wasn't found in DB but cookie is present and differs, check cookie
    if (!session && cleanCookie && cleanCookie !== sessionToken) {
      const cookieSession = await AuthSession.findOne(
        { sessionToken: cleanCookie },
        'status expiresAt loginAt lastActiveAt lastPresenceAt timeoutMsSnapshot'
      ).lean();
      if (cookieSession) {
        sessionToken = cleanCookie;
        session = cookieSession;
      }
    }

    if (!session) {
      res.status(401).json({
        error: 'INVALID_SESSION',
        message: 'Invalid session token. Please re-authenticate.',
      });
      return;
    }

    const prevCached = activeSessionCache.get(sessionToken);
    const bothActive = prevCached?.status === 'active' && session.status === 'active';
    const loginAtMs = session.loginAt ? new Date(session.loginAt).getTime() : 0;
    const dbLastActiveMs = session.lastActiveAt ? new Date(session.lastActiveAt).getTime() : (loginAtMs || now);
    const dbLastPresenceMs = session.lastPresenceAt ? new Date(session.lastPresenceAt).getTime() : dbLastActiveMs;
    const lastActiveMs = bothActive ? Math.max(dbLastActiveMs, prevCached.lastActiveAt) : dbLastActiveMs;
    const lastPresenceMs = bothActive ? Math.max(dbLastPresenceMs, prevCached.lastPresenceAt) : dbLastPresenceMs;
    const timeoutMsSnapshot =
      typeof session.timeoutMsSnapshot === 'number' && session.timeoutMsSnapshot >= 0
        ? session.timeoutMsSnapshot
        : 900000;

    sessionData = {
      status: session.status,
      lastActiveAt: lastActiveMs,
      lastPresenceAt: lastPresenceMs,
      timeoutMsSnapshot,
      expiresAt: session.expiresAt ? new Date(session.expiresAt).getTime() : null,
      loginAt: loginAtMs,
      cachedAt: now,
      lastDbActiveUpdate: bothActive ? prevCached.lastDbActiveUpdate : undefined,
      lastDbPresenceUpdate: bothActive ? prevCached.lastDbPresenceUpdate : undefined,
    };
    activeSessionCache.set(sessionToken, sessionData);
  }

  // If client provided a different/stale cookie, refresh it to keep them in sync
  if (cleanCookie && cleanCookie !== sessionToken) {
    try {
      res.cookie('tasksmanager_session_token', sessionToken, getSessionCookieOptions());
    } catch {}
  }

  // Check if master password was updated after session login
  const serverUpdatedAt = await getCachedPasswordUpdatedAt();
  if (serverUpdatedAt && sessionData.loginAt > 0 && sessionData.loginAt < serverUpdatedAt.getTime() - 1000) {
    activeSessionCache.delete(sessionToken);
    await AuthSession.updateOne({ sessionToken }, { $set: { status: 'revoked' } }).catch(() => {});
    res.status(401).json({
      error: 'PASSWORD_CHANGED',
      message: 'Master password has been updated. Please unlock with your new password.',
    });
    return;
  }

  if (sessionData.status === 'revoked') {
    res.status(401).json({
      error: 'PASSWORD_CHANGED',
      message: 'Session has been revoked due to credential changes. Please unlock again.',
    });
    return;
  }

  if (sessionData.status === 'logged_out') {
    res.status(401).json({
      error: 'LOGGED_OUT',
      message: 'Session has been logged out. Please unlock to continue.',
    });
    return;
  }

  if (sessionData.status === 'expired') {
    res.status(401).json({
      error: 'SESSION_EXPIRED',
      code: 'SESSION_EXPIRED',
      expiredAt:
        sessionData.timeoutMsSnapshot > 0
          ? sessionData.lastActiveAt + sessionData.timeoutMsSnapshot
          : sessionData.expiresAt,
      reason: 'timeout',
      message: 'Session has expired. Please unlock to continue.',
    });
    return;
  }

  const presenceLockAt = sessionData.lastPresenceAt + PRESENCE_TIMEOUT_MS;
  if (now >= presenceLockAt) {
    activeSessionCache.delete(sessionToken);
    const durationSeconds =
      sessionData.loginAt > 0 ? Math.max(0, Math.round((presenceLockAt - sessionData.loginAt) / 1000)) : 0;
    await AuthSession.updateOne(
      { sessionToken, status: 'active' },
      {
        $set: {
          status: 'expired',
          logoutAt: new Date(presenceLockAt),
          logoutReason: 'Presence Timeout',
          durationSeconds,
        },
      }
    ).catch(() => {});
    res.status(401).json({
      error: 'SESSION_EXPIRED',
      code: 'SESSION_EXPIRED',
      expiredAt: presenceLockAt,
      reason: 'presence_timeout',
      message: 'Session has expired after being away from TasksManager.',
    });
    return;
  }

  if (sessionData.timeoutMsSnapshot > 0) {
    const lockAt = sessionData.lastActiveAt + sessionData.timeoutMsSnapshot;
    if (now >= lockAt) {
      activeSessionCache.delete(sessionToken);
      const durationSeconds =
        sessionData.loginAt > 0 ? Math.max(0, Math.round((lockAt - sessionData.loginAt) / 1000)) : 0;
      await AuthSession.updateOne(
        { sessionToken, status: 'active' },
        {
          $set: {
            status: 'expired',
            logoutAt: new Date(lockAt),
            logoutReason: 'Session Timeout',
            durationSeconds,
          },
        }
      ).catch(() => {});
      res.status(401).json({
        error: 'SESSION_EXPIRED',
        code: 'SESSION_EXPIRED',
        expiredAt: lockAt,
        reason: 'timeout',
        message: 'Session has expired due to inactivity. Please unlock to continue.',
      });
      return;
    }
  }

  // Presence heartbeats must not extend the user inactivity clock (lastActiveAt).
  const isPresenceHeartbeat = req.path === '/settings/session/presence';
  if (!isPresenceHeartbeat) {
    sessionData.lastActiveAt = now;
    const lastActiveUpdate = sessionData.lastDbActiveUpdate || 0;
    if (now - lastActiveUpdate > 45000) {
      sessionData.lastDbActiveUpdate = now;
      const nextExpiresAt =
        sessionData.timeoutMsSnapshot > 0 ? new Date(now + sessionData.timeoutMsSnapshot) : null;
      sessionData.expiresAt = nextExpiresAt ? nextExpiresAt.getTime() : null;
      AuthSession.updateOne(
        { sessionToken, status: 'active' },
        { $set: { lastActiveAt: new Date(now), expiresAt: nextExpiresAt } }
      ).catch(() => {});
    }
  }

  (req as any).sessionToken = sessionToken;
  (req as any).authSession = sessionData;

  next();
}
