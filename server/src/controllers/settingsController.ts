import { Request, Response, NextFunction } from 'express';
import Settings from '../models/Settings';
import AuthSession from '../models/AuthSession';
import LoginAttempt from '../models/LoginAttempt';
import { parseClientInfo } from '../utils/deviceParser';
import {
  invalidateSessionCache,
  isSessionInvalidated,
  parseCookies,
  PRESENCE_TIMEOUT_MS,
  setActiveSessionCache,
  touchSessionPresenceCache,
} from '../middleware/sessionValidator';
import {
  checkRateLimit,
  ensurePublicShareLink,
  recordRateLimitFailure,
  recordShareAudit,
  resetRateLimit,
  revokePublicLinkSessions,
} from '../services/shareAccessService';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  getSessionCookieOptions,
  generatePublicShareToken,
  hashPublicToken,
  encryptPublicToken,
  maskTokenPreview,
} from '../utils/security';

function extractRequestToken(req: Request): string | undefined {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies['tasksmanager_session_token'];
  const headerToken = req.headers['x-session-token'];
  const authHeader = req.headers['authorization'];
  let bearerToken: string | undefined;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    bearerToken = authHeader.slice(7).trim();
  }
  const raw = req.body?.sessionToken || cookieToken || (typeof headerToken === 'string' ? headerToken : undefined) || bearerToken;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

// In-memory cache for password hash and passwordUpdatedAt to avoid redundant DB queries on every request
let cachedPasswordHash: string | null = null;
let cachedPasswordUpdatedAt: Date | null = null;
let lastPasswordCacheTime = 0;
let inFlightPasswordFetch: Promise<{ hash: string | null; updatedAt: Date | null }> | null = null;

const PASSWORD_CACHE_TTL_MS = 30 * 60 * 1000;

export async function getCachedPasswordInfo(): Promise<{ hash: string | null; updatedAt: Date | null }> {
  const now = Date.now();
  if (cachedPasswordHash && now - lastPasswordCacheTime < PASSWORD_CACHE_TTL_MS) {
    return { hash: cachedPasswordHash, updatedAt: cachedPasswordUpdatedAt };
  }
  if (!inFlightPasswordFetch) {
    inFlightPasswordFetch = Settings.findOne({}, 'masterPasswordHash passwordUpdatedAt')
      .lean()
      .then((settings) => {
        cachedPasswordHash = settings?.masterPasswordHash || null;
        cachedPasswordUpdatedAt = settings?.passwordUpdatedAt ? new Date(settings.passwordUpdatedAt) : null;
        lastPasswordCacheTime = Date.now();
        return { hash: cachedPasswordHash, updatedAt: cachedPasswordUpdatedAt };
      })
      .finally(() => {
        inFlightPasswordFetch = null;
      });
  }
  return inFlightPasswordFetch;
}

export async function getCachedPasswordUpdatedAt(): Promise<Date | null> {
  const info = await getCachedPasswordInfo();
  return info.updatedAt;
}

export function invalidatePasswordCache(newDate?: Date | null, newHash?: string | null): void {
  cachedPasswordUpdatedAt = newDate !== undefined ? newDate : null;
  cachedPasswordHash = newHash !== undefined ? newHash : null;
  lastPasswordCacheTime = Date.now();
}

export async function getSettings(req: Request, res: Response, next: NextFunction) {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({});
    }
    const data: any = settings.toObject ? settings.toObject() : { ...settings };
    delete data.masterPasswordHash;
    res.json(data);
  } catch (err) {
    next(err);
  }
}

function parseClientTimestamp(raw: unknown): Date {
  const now = Date.now();
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return new Date(Math.min(now + 5000, Math.max(0, raw)));
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return new Date(Math.min(now + 5000, Math.max(0, parsed)));
    }
  }
  return new Date(now);
}

const VALID_THEMES = new Set(['dark', 'kanso']);
const VALID_TONES = new Set(['chime', 'bell', 'pulse', 'soft']);

export async function updateSettings(req: Request, res: Response, next: NextFunction) {
  try {
    const {
      isPublicShareEnabled,
      aiKeys,
      preferredAiModel,
      activeAiProvider,
      theme,
      themeUpdatedAt,
      notificationPreferences,
      notificationPreferencesUpdatedAt,
      securityTimeoutMs,
      securityTimeoutUpdatedAt,
    } = req.body;
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
    }

    if (typeof theme === 'string' && VALID_THEMES.has(theme)) {
      const incomingAt = parseClientTimestamp(themeUpdatedAt);
      const currentAt = settings.themeUpdatedAt ? new Date(settings.themeUpdatedAt) : null;
      if (!currentAt || incomingAt.getTime() >= currentAt.getTime()) {
        settings.theme = theme as 'dark' | 'kanso';
        settings.themeUpdatedAt = incomingAt;
      }
    }

    if (notificationPreferences && typeof notificationPreferences === 'object') {
      const incomingAt = parseClientTimestamp(notificationPreferencesUpdatedAt);
      const currentAt = settings.notificationPreferencesUpdatedAt
        ? new Date(settings.notificationPreferencesUpdatedAt)
        : null;
      if (!currentAt || incomingAt.getTime() >= currentAt.getTime()) {
        const currentPrefs = settings.notificationPreferences || {
          overdueAlerts: true,
          escalationAlerts: true,
          soundAlerts: false,
          soundTone: 'chime',
          desktopAlerts: false,
        };
        settings.notificationPreferences = {
          overdueAlerts:
            typeof notificationPreferences.overdueAlerts === 'boolean'
              ? notificationPreferences.overdueAlerts
              : currentPrefs.overdueAlerts,
          escalationAlerts:
            typeof notificationPreferences.escalationAlerts === 'boolean'
              ? notificationPreferences.escalationAlerts
              : currentPrefs.escalationAlerts,
          soundAlerts:
            typeof notificationPreferences.soundAlerts === 'boolean'
              ? notificationPreferences.soundAlerts
              : currentPrefs.soundAlerts,
          soundTone:
            typeof notificationPreferences.soundTone === 'string' && VALID_TONES.has(notificationPreferences.soundTone)
              ? (notificationPreferences.soundTone as 'chime' | 'bell' | 'pulse' | 'soft')
              : currentPrefs.soundTone || 'chime',
          desktopAlerts:
            typeof notificationPreferences.desktopAlerts === 'boolean'
              ? notificationPreferences.desktopAlerts
              : currentPrefs.desktopAlerts,
        };
        settings.notificationPreferencesUpdatedAt = incomingAt;
      }
    }

    if (typeof securityTimeoutMs === 'number' && Number.isFinite(securityTimeoutMs) && securityTimeoutMs >= 0) {
      const incomingAt = parseClientTimestamp(securityTimeoutUpdatedAt);
      const currentAt = settings.securityTimeoutUpdatedAt
        ? new Date(settings.securityTimeoutUpdatedAt)
        : null;
      if (!currentAt || incomingAt.getTime() >= currentAt.getTime()) {
        settings.securityTimeoutMs = securityTimeoutMs;
        settings.securityTimeoutUpdatedAt = incomingAt;
      }
    }

    if (typeof isPublicShareEnabled === 'boolean') {
      settings.isPublicShareEnabled = isPublicShareEnabled;
      const publicLink = await ensurePublicShareLink();
      const wasEnabled = publicLink.isEnabled;
      publicLink.isEnabled = isPublicShareEnabled;
      if (isPublicShareEnabled) {
        publicLink.revokedAt = null;
        publicLink.revokedReason = null;
      } else if (wasEnabled) {
        await revokePublicLinkSessions(publicLink._id, 'Public link disabled via settings');
      }
      await publicLink.save();
    }

    if (aiKeys && typeof aiKeys === 'object') {
      settings.aiKeys = {
        gemini: typeof aiKeys.gemini === 'string' ? aiKeys.gemini.trim() : (settings.aiKeys?.gemini || ''),
        groq: typeof aiKeys.groq === 'string' ? aiKeys.groq.trim() : (settings.aiKeys?.groq || ''),
        grok: typeof aiKeys.grok === 'string' ? aiKeys.grok.trim() : (settings.aiKeys?.grok || ''),
      };
    }

    if (typeof preferredAiModel === 'string') {
      settings.preferredAiModel = preferredAiModel;
    }

    if (typeof activeAiProvider === 'string') {
      settings.activeAiProvider = activeAiProvider;
    }

    await settings.save();
    const data: any = settings.toObject ? settings.toObject() : { ...settings };
    delete data.masterPasswordHash;
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function regenerateToken(req: Request, res: Response, next: NextFunction) {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
    }

    const newToken = generatePublicShareToken();
    const publicLink = await ensurePublicShareLink();
    publicLink.tokenHash = hashPublicToken(newToken);
    publicLink.tokenCiphertext = encryptPublicToken(newToken);
    publicLink.tokenPrefix = maskTokenPreview(newToken);
    publicLink.tokenVersion = (publicLink.tokenVersion || 1) + 1;
    publicLink.lastRegeneratedAt = new Date();
    publicLink.revokedAt = null;
    publicLink.revokedReason = null;
    await publicLink.save();

    await revokePublicLinkSessions(publicLink._id, 'Public link token regenerated');
    await recordShareAudit({
      req,
      eventType: 'public_link_token_regenerated',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      details: 'Public link token regenerated',
    });

    settings.publicShareToken = newToken;
    await settings.save();

    const data: any = settings.toObject ? settings.toObject() : { ...settings };
    delete data.masterPasswordHash;
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function getPasswordStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const updatedAt = await getCachedPasswordUpdatedAt();
    res.json({
      passwordUpdatedAt: updatedAt ? updatedAt.toISOString() : null,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMasterPasswordHash(req: Request, res: Response, next: NextFunction) {
  try {
    const settings = await Settings.findOne({}, 'masterPasswordHash passwordUpdatedAt').lean();
    const hash = settings?.masterPasswordHash || null;
    res.json({
      hash,
      passwordUpdatedAt: settings?.passwordUpdatedAt ? new Date(settings.passwordUpdatedAt).toISOString() : null,
    });
  } catch (err) {
    next(err);
  }
}

const SESSION_PERSIST_RETRY_DELAYS_MS = [0, 250, 750];

/**
 * Persists a newly unlocked session to MongoDB with bounded retries.
 * Uses $setOnInsert upsert so retries are idempotent and never create duplicates,
 * and evicts the in-memory cache if all attempts fail.
 */
export async function persistAuthSessionWithRetry(
  payload: {
    sessionToken: string;
    ipAddress: string;
    userAgent: string;
    browser: string;
    os: string;
    device: string;
    location?: string | null;
    loginAt: Date;
    lastActiveAt: Date;
    lastPresenceAt: Date;
    timeoutMsSnapshot: number;
    expiresAt: Date | null;
    status: 'active';
    logoutReason: null;
  },
  loginAtMs: number,
  retryDelaysMs: number[] = SESSION_PERSIST_RETRY_DELAYS_MS
): Promise<boolean> {
  for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
    const delay = retryDelaysMs[attempt];
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    if (isSessionInvalidated(payload.sessionToken, loginAtMs)) {
      return false;
    }

    try {
      await AuthSession.updateOne(
        { sessionToken: payload.sessionToken },
        { $setOnInsert: payload },
        { upsert: true }
      );
      return true;
    } catch (dbErr) {
      if (attempt === retryDelaysMs.length - 1) {
        console.error('[Auth] Failed to persist session after retries:', dbErr);
        invalidateSessionCache(payload.sessionToken);
      }
    }
  }
  return false;
}

export async function verifyMasterPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { password, timeoutMs } = req.body;
    const clientInfo = parseClientInfo(req);
    const rateCheckNow = new Date();
    const rateLimitKey = `owner:login:ip:${clientInfo.ipAddress}`;

    // Enforce persistent MongoDB-backed brute-force lockout
    const lockStatus = await checkRateLimit(rateLimitKey, rateCheckNow);
    if (lockStatus.isLocked) {
      await LoginAttempt.create({
        ipAddress: clientInfo.ipAddress,
        userAgent: req.headers['user-agent'] || '',
        browser: clientInfo.browser,
        os: clientInfo.os,
        device: clientInfo.device,
        location: clientInfo.location,
        success: false,
        failureReason: 'Rate limit lockout',
      }).catch(() => {});

      const minutes = Math.max(1, Math.ceil(lockStatus.remainingSeconds / 60));
      res.status(429).json({
        valid: false,
        locked: true,
        remainingSeconds: lockStatus.remainingSeconds,
        error: `Too many failed attempts. Account temporarily locked. Please try again in ${minutes} minute${minutes > 1 ? 's' : ''}.`,
      });
      return;
    }

    if (typeof password !== 'string' || !password.trim()) {
      res.status(400).json({ valid: false, error: 'Password is required' });
      return;
    }

    const trimmed = password.trim();

    // Fast memory check for password hash
    let { hash: storedHash, updatedAt: cachedUpdatedAt } = await getCachedPasswordInfo();

    if (!storedHash) {
      let settings = await Settings.findOne();
      if (!settings) {
        settings = await Settings.create({});
      }
      storedHash = settings.masterPasswordHash || null;
      if (!storedHash) {
        const defaultPassword = process.env.INITIAL_MASTER_PASSWORD || 'Sun123@';
        storedHash = hashPassword(defaultPassword);
        settings.masterPasswordHash = storedHash;
        settings.passwordUpdatedAt = new Date();
        await settings.save();
      }
      cachedUpdatedAt = settings.passwordUpdatedAt ? new Date(settings.passwordUpdatedAt) : null;
      invalidatePasswordCache(cachedUpdatedAt, storedHash);
    }

    const isValid = await verifyPassword(trimmed, storedHash);

    if (!isValid) {
      const failResult = await recordRateLimitFailure({
        key: rateLimitKey,
        scope: 'ip',
        maxAttempts: 5,
        windowMs: 15 * 60 * 1000,
        lockoutMs: 15 * 60 * 1000,
        now: rateCheckNow,
      });

      LoginAttempt.create({
        ipAddress: clientInfo.ipAddress,
        userAgent: req.headers['user-agent'] || '',
        browser: clientInfo.browser,
        os: clientInfo.os,
        device: clientInfo.device,
        location: clientInfo.location,
        success: false,
        failureReason: 'Incorrect password',
      }).catch(() => {});

      if (failResult.isLocked) {
        const minutes = Math.max(1, Math.ceil(failResult.lockoutSeconds / 60));
        res.status(429).json({
          valid: false,
          locked: true,
          remainingSeconds: failResult.lockoutSeconds,
          error: `Too many failed attempts. Account temporarily locked for ${minutes} minutes.`,
        });
        return;
      }

      res.status(200).json({
        valid: false,
        remainingAttempts: failResult.remainingAttempts,
        error: 'Incorrect passcode. Please try again.',
      });
      return;
    }

    // Password is valid - reset failed attempts
    await resetRateLimit(rateLimitKey).catch(() => {});

    // Auto-upgrade legacy hash to modern scrypt hash only after DB write succeeds
    if (!storedHash.startsWith('scrypt:')) {
      const upgradedHash = hashPassword(trimmed);
      Settings.updateOne({}, { $set: { masterPasswordHash: upgradedHash } })
        .then(() => {
          invalidatePasswordCache(cachedUpdatedAt, upgradedHash);
        })
        .catch(() => {});
    }

    // Record successful login attempt asynchronously
    LoginAttempt.create({
      ipAddress: clientInfo.ipAddress,
      userAgent: req.headers['user-agent'] || '',
      browser: clientInfo.browser,
      os: clientInfo.os,
      device: clientInfo.device,
      success: true,
      failureReason: null,
    }).catch(() => {});

    // Create session in memory immediately and persist to MongoDB without blocking the unlock response
    const sessionToken = generateSessionToken();
    const parsedTimeout = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : 900000;
    const now = new Date();
    const expiresAt = parsedTimeout > 0 ? new Date(now.getTime() + parsedTimeout) : null;

    setActiveSessionCache(sessionToken, {
      status: 'active',
      lastActiveAt: now.getTime(),
      lastPresenceAt: now.getTime(),
      timeoutMsSnapshot: parsedTimeout,
      expiresAt: expiresAt ? expiresAt.getTime() : null,
      loginAt: now.getTime(),
      cachedAt: now.getTime(),
      lastDbActiveUpdate: now.getTime(),
      lastDbPresenceUpdate: now.getTime(),
    });

    persistAuthSessionWithRetry(
      {
        sessionToken,
        ipAddress: clientInfo.ipAddress,
        userAgent: req.headers['user-agent'] || '',
        browser: clientInfo.browser,
        os: clientInfo.os,
        device: clientInfo.device,
        location: clientInfo.location,
        loginAt: now,
        lastActiveAt: now,
        lastPresenceAt: now,
        timeoutMsSnapshot: parsedTimeout,
        expiresAt,
        status: 'active',
        logoutReason: null,
      },
      now.getTime()
    );

    // Set secure HTTP-only cookie on response for maximum browser security
    const cookieMaxAge = parsedTimeout > 0 ? parsedTimeout : 24 * 60 * 60 * 1000;
    res.cookie('tasksmanager_session_token', sessionToken, getSessionCookieOptions(cookieMaxAge));

    const passwordUpdatedAt = cachedUpdatedAt ? cachedUpdatedAt.toISOString() : null;

    const prefsDoc = await Settings.findOne(
      {},
      'theme themeUpdatedAt notificationPreferences notificationPreferencesUpdatedAt securityTimeoutMs securityTimeoutUpdatedAt'
    ).lean();

    res.json({
      valid: true,
      sessionToken,
      passwordUpdatedAt,
      loginAt: now.toISOString(),
      timeoutMsSnapshot: parsedTimeout,
      preferences: prefsDoc
        ? {
            theme: prefsDoc.theme || 'dark',
            themeUpdatedAt: prefsDoc.themeUpdatedAt ? new Date(prefsDoc.themeUpdatedAt).toISOString() : null,
            notificationPreferences: prefsDoc.notificationPreferences || null,
            notificationPreferencesUpdatedAt: prefsDoc.notificationPreferencesUpdatedAt
              ? new Date(prefsDoc.notificationPreferencesUpdatedAt).toISOString()
              : null,
            securityTimeoutMs:
              typeof prefsDoc.securityTimeoutMs === 'number' ? prefsDoc.securityTimeoutMs : 900000,
            securityTimeoutUpdatedAt: prefsDoc.securityTimeoutUpdatedAt
              ? new Date(prefsDoc.securityTimeoutUpdatedAt).toISOString()
              : null,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
}

function resolveAuditLogoutTime(rawLogoutAt: unknown, loginAt: Date): Date {
  const nowMs = Date.now();
  if (typeof rawLogoutAt === 'number' && Number.isFinite(rawLogoutAt)) {
    const clamped = Math.min(nowMs, Math.max(loginAt.getTime(), rawLogoutAt));
    return new Date(clamped);
  }
  return new Date(nowMs);
}

function resolveLockMeta(rawReason: unknown): {
  status: 'expired' | 'revoked' | 'logged_out';
  logoutReason: string;
  isTimeout: boolean;
  isPresenceTimeout: boolean;
} {
  if (rawReason === 'presence_timeout' || rawReason === 'Presence Timeout') {
    return { status: 'expired', logoutReason: 'Presence Timeout', isTimeout: true, isPresenceTimeout: true };
  }
  if (rawReason === 'timeout' || rawReason === 'Session Timeout') {
    return { status: 'expired', logoutReason: 'Session Timeout', isTimeout: true, isPresenceTimeout: false };
  }
  if (rawReason === 'password_changed' || rawReason === 'Password Changed') {
    return { status: 'revoked', logoutReason: 'Password Changed', isTimeout: false, isPresenceTimeout: false };
  }
  return { status: 'logged_out', logoutReason: 'Manual Logout', isTimeout: false, isPresenceTimeout: false };
}

export async function lockSession(req: Request, res: Response, next: NextFunction) {
  try {
    const sessionToken = extractRequestToken(req);
    const { status, logoutReason, isTimeout, isPresenceTimeout } = resolveLockMeta(req.body?.reason);
    let finalLogoutAt: Date | null = null;

    if (sessionToken) {
      invalidateSessionCache(sessionToken);
      const session = await AuthSession.findOne({ sessionToken });
      if (session) {
        let candidateMs = resolveAuditLogoutTime(req.body?.logoutAt, session.loginAt).getTime();

        if (isPresenceTimeout) {
          const lastPresenceMs = session.lastPresenceAt
            ? session.lastPresenceAt.getTime()
            : (session.lastActiveAt ? session.lastActiveAt.getTime() : session.loginAt.getTime());
          const serverPresenceTimeoutAt = lastPresenceMs + PRESENCE_TIMEOUT_MS;
          candidateMs = Math.min(Date.now(), Math.max(session.loginAt.getTime(), serverPresenceTimeoutAt));
        } else if (isTimeout && typeof session.timeoutMsSnapshot === 'number' && session.timeoutMsSnapshot > 0) {
          const lastActiveMs = session.lastActiveAt
            ? session.lastActiveAt.getTime()
            : session.loginAt.getTime();
          const serverTimeoutAt = lastActiveMs + session.timeoutMsSnapshot;
          candidateMs = Math.min(Date.now(), Math.max(session.loginAt.getTime(), serverTimeoutAt));
        }

        // Idempotent: preserve the earliest recorded lock timestamp
        if (session.logoutAt) {
          candidateMs = Math.min(session.logoutAt.getTime(), candidateMs);
        }

        finalLogoutAt = new Date(candidateMs);
        const durationSeconds = Math.max(
          0,
          Math.round((finalLogoutAt.getTime() - session.loginAt.getTime()) / 1000)
        );

        session.status = session.logoutAt ? session.status : status;
        session.logoutAt = finalLogoutAt;
        session.logoutReason = session.logoutReason || logoutReason;
        session.durationSeconds = durationSeconds;
        await session.save();
      }
    }

    res.clearCookie('tasksmanager_session_token', getSessionCookieOptions());

    res.json({
      success: true,
      message: 'Session locked',
      logoutAt: finalLogoutAt ? finalLogoutAt.toISOString() : null,
      reason: logoutReason,
    });
  } catch (err) {
    next(err);
  }
}

export async function recordSessionPresence(req: Request, res: Response, next: NextFunction) {
  try {
    const sessionToken = (req as any).sessionToken as string | undefined;
    if (!sessionToken) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Authentication required.',
      });
      return;
    }

    const now = Date.now();
    const cached = touchSessionPresenceCache(sessionToken, now);
    const lastDbUpdate = cached?.lastDbPresenceUpdate || 0;

    if (!cached || now - lastDbUpdate >= 14000) {
      if (cached) {
        cached.lastDbPresenceUpdate = now;
      }
      await AuthSession.updateOne(
        { sessionToken, status: 'active' },
        { $set: { lastPresenceAt: new Date(now) } }
      ).catch(() => {});
    }

    res.json({
      success: true,
      lastPresenceAt: now,
      presenceTimeoutMs: PRESENCE_TIMEOUT_MS,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMasterPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const { newPassword } = req.body;
    if (typeof newPassword !== 'string' || newPassword.trim().length < 4) {
      res.status(400).json({ error: 'Password must be at least 4 characters long' });
      return;
    }

    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
    }

    const newHash = hashPassword(newPassword.trim());
    const updatedAt = new Date();
    settings.masterPasswordHash = newHash;
    settings.passwordUpdatedAt = updatedAt;
    await settings.save();

    invalidatePasswordCache(updatedAt, newHash);
    invalidateSessionCache();

    // Invalidate all existing active sessions immediately
    await AuthSession.updateMany(
      { status: 'active' },
      {
        $set: {
          status: 'revoked',
          logoutAt: updatedAt,
          logoutReason: 'Password Changed',
        },
      }
    ).catch(() => {});

    res.clearCookie('tasksmanager_session_token', getSessionCookieOptions());

    res.json({
      success: true,
      message: 'Master application password updated successfully',
      passwordUpdatedAt: updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
}
