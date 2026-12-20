import { Request } from 'express';
import mongoose, { ClientSession } from 'mongoose';
import PublicShareLink, { IPublicShareLink } from '../models/PublicShareLink';
import TemporaryShareLink from '../models/TemporaryShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import Task from '../models/Task';
import SharedAccessAudit, {
  SharedAuditActorType,
  SharedAuditEventType,
  SharedAuditOutcome,
} from '../models/SharedAccessAudit';
import RateLimitRecord, { RateLimitScope } from '../models/RateLimitRecord';
import Settings from '../models/Settings';
import { parseClientInfo } from '../utils/deviceParser';
import { getISTDateKey } from '../utils/istDate';
import { EffectiveRecipientStatus, getEffectiveRecipientStatus } from '../utils/shareDates';
import {
  ShareConfigError,
  decryptPublicToken,
  encryptPublicToken,
  generatePublicShareToken,
  hashPublicToken,
  isOriginAllowed,
  maskTokenPreview,
} from '../utils/security';

export const WORKSPACE_RESOURCE_KEY = 'workspace:default';

const SENSITIVE_META_KEYS = new Set([
  'pin',
  'newpin',
  'oldpin',
  'pinhash',
  'pinsalt',
  'pinencrypted',
  'token',
  'rawtoken',
  'tokenhash',
  'tokenciphertext',
  'sessiontoken',
  'sessiontokenhash',
  'password',
  'masterpasswordhash',
  'authorization',
  'cookie',
]);

export function getConfiguredAppOrigin(req?: Request): string {
  const configured = (process.env.APP_ORIGIN || process.env.CLIENT_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {}
  }

  const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

  if (req) {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (reqOrigin && isOriginAllowed(reqOrigin)) {
      return new URL(reqOrigin).origin;
    }
    const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (isOriginAllowed(refOrigin)) {
          return refOrigin;
        }
      } catch {}
    }
  }

  if (isProd) {
    throw new ShareConfigError('Application origin is not configured. Set APP_ORIGIN or CLIENT_URL.');
  }

  return 'http://localhost:3000';
}

export function maskIpAddress(ip?: string | null): string {
  if (!ip || typeof ip !== 'string') return 'unknown';
  const clean = ip.startsWith('::ffff:') ? ip.slice(7) : ip.trim();
  if (!clean) return 'unknown';
  if (clean === '127.0.0.1' || clean === '::1') return clean;

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const parts = clean.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }

  if (clean.includes(':')) {
    const segments = clean.split(':');
    if (segments.length > 3) {
      return `${segments.slice(0, 3).join(':')}:xxxx`;
    }
    return `${segments[0]}:xxxx`;
  }

  return 'masked';
}

function isUnsupportedTransactionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number; codeName?: string; message?: string };
  if (e.code === 20 || e.codeName === 'IllegalOperation') return true;
  const msg = e.message || '';
  return (
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('Sessions are not supported')
  );
}

export async function withOptionalTransaction<T>(
  work: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isUnsupportedTransactionError(err)) {
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function checkRateLimit(
  key: string,
  now: Date = new Date()
): Promise<{ isLocked: boolean; remainingSeconds: number; attempts: number }> {
  const record = await RateLimitRecord.findOne({ key }).lean();
  if (!record) {
    return { isLocked: false, remainingSeconds: 0, attempts: 0 };
  }

  if (record.lockedUntil && new Date(record.lockedUntil).getTime() > now.getTime()) {
    const remainingSeconds = Math.max(
      1,
      Math.ceil((new Date(record.lockedUntil).getTime() - now.getTime()) / 1000)
    );
    return { isLocked: true, remainingSeconds, attempts: record.attempts };
  }

  return { isLocked: false, remainingSeconds: 0, attempts: record.attempts };
}

export async function recordRateLimitFailure(params: {
  key: string;
  scope: RateLimitScope;
  maxAttempts: number;
  windowMs: number;
  lockoutMs: number;
  now?: Date;
}): Promise<{ isLocked: boolean; remainingAttempts: number; lockoutSeconds: number; attempts: number }> {
  const now = params.now ?? new Date();
  const windowThreshold = new Date(now.getTime() - params.windowMs);

  let record = await RateLimitRecord.findOne({ key: params.key });
  if (!record) {
    try {
      record = await RateLimitRecord.create({
        key: params.key,
        scope: params.scope,
        attempts: 1,
        windowStart: now,
        lockedUntil: params.maxAttempts <= 1 ? new Date(now.getTime() + params.lockoutMs) : null,
        lastAttemptAt: now,
        expiresAt: new Date(now.getTime() + Math.max(params.windowMs, params.lockoutMs) + 60_000),
      });
    } catch (err: unknown) {
      const e = err as { code?: number };
      if (e?.code !== 11000) throw err;
      record = await RateLimitRecord.findOne({ key: params.key });
      if (!record) throw err;
    }
  } else {
    const isCurrentlyLocked = record.lockedUntil && record.lockedUntil.getTime() > now.getTime();
    if (isCurrentlyLocked && record.lockedUntil) {
      const lockoutSeconds = Math.max(
        1,
        Math.ceil((record.lockedUntil.getTime() - now.getTime()) / 1000)
      );
      return {
        isLocked: true,
        remainingAttempts: 0,
        lockoutSeconds,
        attempts: record.attempts,
      };
    }

    const windowExpired =
      record.windowStart.getTime() < windowThreshold.getTime() ||
      (record.lockedUntil !== null && record.lockedUntil.getTime() <= now.getTime());

    record.attempts = windowExpired ? 1 : record.attempts + 1;
    if (windowExpired) {
      record.windowStart = now;
      record.lockedUntil = null;
    }
    record.lastAttemptAt = now;

    if (record.attempts >= params.maxAttempts) {
      record.lockedUntil = new Date(now.getTime() + params.lockoutMs);
    }

    record.expiresAt = new Date(now.getTime() + Math.max(params.windowMs, params.lockoutMs) + 60_000);
    await record.save();
  }

  if (record.lockedUntil && record.lockedUntil.getTime() > now.getTime()) {
    return {
      isLocked: true,
      remainingAttempts: 0,
      lockoutSeconds: Math.max(1, Math.ceil((record.lockedUntil.getTime() - now.getTime()) / 1000)),
      attempts: record.attempts,
    };
  }

  return {
    isLocked: false,
    remainingAttempts: Math.max(0, params.maxAttempts - record.attempts),
    lockoutSeconds: 0,
    attempts: record.attempts,
  };
}

export async function resetRateLimit(key: string): Promise<void> {
  await RateLimitRecord.deleteOne({ key });
}

export function sanitizeAuditMetadata(
  raw?: Record<string, unknown> | null,
  depth: number = 0
): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || depth > 3) return null;

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_META_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (value === null || value === undefined) {
      out[key] = value ?? null;
    } else if (typeof value === 'string') {
      out[key] = value.length > 500 ? `${value.slice(0, 497)}...` : value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    } else if (value instanceof Date) {
      out[key] = value.toISOString();
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 20).map((item) =>
        item && typeof item === 'object'
          ? sanitizeAuditMetadata(item as Record<string, unknown>, depth + 1)
          : item
      );
    } else if (typeof value === 'object') {
      out[key] = sanitizeAuditMetadata(value as Record<string, unknown>, depth + 1);
    }
  }
  return out;
}

export interface RecordShareAuditParams {
  req?: Request;
  eventType: SharedAuditEventType;
  actorType: SharedAuditActorType;
  accessMethod?: 'public_link' | 'private_recipient' | null;
  outcome?: SharedAuditOutcome;
  recipientId?: mongoose.Types.ObjectId | string | null;
  temporaryLinkId?: mongoose.Types.ObjectId | string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  sessionId?: mongoose.Types.ObjectId | string | null;
  details?: string | null;
  metadata?: Record<string, unknown> | null;
  session?: ClientSession | null;
}

export async function recordShareAudit(params: RecordShareAuditParams): Promise<void> {
  try {
    const clientInfo = params.req
      ? parseClientInfo(params.req)
      : { browser: 'System', os: 'Server', device: 'Server', ipAddress: '127.0.0.1' };
    const userAgent = params.req ? String(params.req.headers['user-agent'] || '') : '';

    const doc = {
      resourceKey: WORKSPACE_RESOURCE_KEY,
      eventType: params.eventType,
      actorType: params.actorType,
      accessMethod: params.accessMethod ?? null,
      outcome: params.outcome ?? 'success',
      recipientId: params.recipientId ?? null,
      temporaryLinkId: params.temporaryLinkId ?? null,
      recipientEmail: params.recipientEmail ?? null,
      recipientName: params.recipientName ?? null,
      sessionId: params.sessionId ?? null,
      ipAddress: maskIpAddress(clientInfo.ipAddress),
      browser: clientInfo.browser,
      os: clientInfo.os,
      device: clientInfo.device,
      userAgent: userAgent.slice(0, 512),
      details: params.details ?? null,
      metadata: sanitizeAuditMetadata(params.metadata),
      timestamp: new Date(),
    };

    if (params.session) {
      await SharedAccessAudit.create([doc], { session: params.session });
    } else {
      await SharedAccessAudit.create(doc);
    }
  } catch (err) {
    console.error('[Audit] Failed to record shared access audit event:', err);
  }
}

export interface SerializedRecipient extends Record<string, unknown> {
  effectiveStatus: EffectiveRecipientStatus;
  activeSessionCount?: number;
}

export interface SerializedPublicLink extends Record<string, unknown> {
  effectiveStatus: 'active' | 'disabled' | 'expired' | 'revoked' | 'scheduled';
  isExpired: boolean;
  shareUrl?: string;
}

export function serializeRecipient(
  recipient: Record<string, any>,
  activeSessionCount?: number,
  now: Date = new Date(),
  origin?: string
): SerializedRecipient {
  const { pinHash, pinSalt, pinEncrypted, ...safe } = recipient;
  void pinHash;
  void pinSalt;
  void pinEncrypted;

  const effectiveStatus = getEffectiveRecipientStatus(
    {
      status: safe.status,
      startsAt: safe.startsAt,
      revokedAt: safe.revokedAt,
      expiresAt: safe.expiresAt,
    },
    now
  );

  const accessUrl =
    origin &&
    safe.portalToken &&
    (effectiveStatus === 'active' || effectiveStatus === 'expiring_soon' || effectiveStatus === 'scheduled')
      ? `${origin}/status/${safe.portalToken}`
      : null;

  return {
    ...safe,
    effectiveStatus,
    ...(origin ? { accessUrl } : {}),
    ...(typeof activeSessionCount === 'number' ? { activeSessionCount } : {}),
  };
}

export function serializePublicLink(
  link: Partial<IPublicShareLink> & Record<string, any>,
  options: { rawToken?: string | null; origin?: string | null } = {},
  now: Date = new Date()
): SerializedPublicLink {
  const { tokenHash, tokenCiphertext, ...safe } = link;
  void tokenHash;
  void tokenCiphertext;

  const isExpired =
    safe.mode === 'temporary' &&
    Boolean(safe.expiresAt && new Date(safe.expiresAt).getTime() <= now.getTime());
  const isScheduled =
    safe.mode === 'temporary' &&
    Boolean(safe.startsAt && new Date(safe.startsAt).getTime() > now.getTime());
  const isRevoked = Boolean(safe.revokedAt);

  let effectiveStatus: 'active' | 'disabled' | 'expired' | 'revoked' | 'scheduled' = 'disabled';
  if (isRevoked) {
    effectiveStatus = 'revoked';
  } else if (!safe.isEnabled) {
    effectiveStatus = 'disabled';
  } else if (isExpired) {
    effectiveStatus = 'expired';
  } else if (isScheduled) {
    effectiveStatus = 'scheduled';
  } else {
    effectiveStatus = 'active';
  }

  const shareUrl =
    options.rawToken && options.origin ? `${options.origin}/status/${options.rawToken}` : null;

  return {
    ...safe,
    effectiveStatus,
    isExpired,
    ...(shareUrl ? { shareUrl } : {}),
  };
}

/**
 * Ensures a canonical PublicShareLink record exists for the workspace,
 * migrating any legacy Settings share token once without storing raw tokens in DB.
 */
export async function ensurePublicShareLink(): Promise<IPublicShareLink> {
  const existing = await PublicShareLink.findOne({ resourceKey: WORKSPACE_RESOURCE_KEY }).select(
    '+tokenHash +tokenCiphertext'
  );
  if (existing) {
    return existing;
  }

  const settings = await Settings.findOne().lean();
  const rawToken =
    settings?.publicShareToken && settings.publicShareToken.trim().length >= 16
      ? settings.publicShareToken.trim()
      : generatePublicShareToken();
  const isEnabled = Boolean(settings?.isPublicShareEnabled);

  try {
    return await PublicShareLink.create({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      resourceType: 'workspace',
      resourceId: 'default',
      tokenHash: hashPublicToken(rawToken),
      tokenCiphertext: encryptPublicToken(rawToken),
      tokenPrefix: maskTokenPreview(rawToken),
      tokenVersion: 1,
      mode: 'lifetime',
      isEnabled,
      startsAt: new Date(),
      expiresAt: null,
      durationUnit: 'days',
      durationValue: 7,
      revokedAt: null,
      revokedReason: null,
    });
  } catch (err: unknown) {
    const e = err as { code?: number };
    if (e?.code === 11000) {
      const winner = await PublicShareLink.findOne({ resourceKey: WORKSPACE_RESOURCE_KEY }).select(
        '+tokenHash +tokenCiphertext'
      );
      if (winner) return winner;
    }
    throw err;
  }
}

export function buildOwnerPublicLinkPayload(link: IPublicShareLink, req?: Request): SerializedPublicLink {
  const plainObj = link.toObject ? link.toObject() : { ...link };
  const rawToken = link.tokenCiphertext ? decryptPublicToken(link.tokenCiphertext) : null;
  let origin: string | null = null;
  try {
    origin = getConfiguredAppOrigin(req);
  } catch {
    origin = null;
  }
  return serializePublicLink(plainObj, { rawToken, origin });
}

export async function revokePublicLinkSessions(
  publicLinkId: mongoose.Types.ObjectId | string,
  reason: string,
  session?: ClientSession | null
): Promise<number> {
  const now = new Date();
  const result = await SharedSession.updateMany(
    {
      publicLinkId,
      accessMethod: 'public_link',
      status: 'active',
    },
    {
      $set: {
        status: 'revoked',
        revokedAt: now,
        revokedReason: reason,
      },
    },
    session ? { session } : undefined
  );
  return result.modifiedCount || 0;
}

export interface WorkspaceStatusTasksPayload {
  all: Record<string, unknown>[];
  today: Record<string, unknown>[];
  inProgress: Record<string, unknown>[];
  pending: Record<string, unknown>[];
  completed: Record<string, unknown>[];
  counts: {
    total: number;
    today: number;
    inProgress: number;
    pending: number;
    completed: number;
  };
  tasks: Record<string, unknown>[];
}

export async function fetchWorkspaceStatusTasks(now: Date = new Date()): Promise<WorkspaceStatusTasksPayload> {
  const collation = { locale: 'en', numericOrdering: true };
  const allTasks = await Task.find({ isDeleted: { $ne: true } })
    .select(
      '_id taskId title description givenBy contactPerson priority workStatus reason remarks inProgressReason pendingReason completedRemarks date dateIST dueDate dueDateIST createdAt updatedAt'
    )
    .collation(collation)
    .sort({ taskId: -1 })
    .lean();

  const todayISTKey = getISTDateKey(now);
  const todayTasks = allTasks.filter((t) => {
    if (!t.date || !todayISTKey) return false;
    return getISTDateKey(t.date) === todayISTKey;
  });

  const inProgressTasks = allTasks.filter((t) => t.workStatus === 'InProgress');
  const pendingTasks = allTasks.filter((t) => t.workStatus === 'Pending');
  const completedTasks = allTasks.filter((t) => t.workStatus === 'Completed');

  return {
    all: allTasks as Record<string, unknown>[],
    today: todayTasks as Record<string, unknown>[],
    inProgress: inProgressTasks as Record<string, unknown>[],
    pending: pendingTasks as Record<string, unknown>[],
    completed: completedTasks as Record<string, unknown>[],
    counts: {
      total: allTasks.length,
      today: todayTasks.length,
      inProgress: inProgressTasks.length,
      pending: pendingTasks.length,
      completed: completedTasks.length,
    },
    tasks: todayTasks as Record<string, unknown>[],
  };
}

/**
 * Drops stale legacy unique indexes (e.g. sessionToken_1) and syncs current
 * schema indexes on sharing collections after database connection.
 */
export async function syncSharingIndexes(): Promise<void> {
  await SharedSession.deleteMany({ sessionTokenHash: { $exists: false } });
  await Promise.all([
    SharedSession.syncIndexes(),
    PublicShareLink.syncIndexes(),
    TemporaryShareLink.syncIndexes(),
    SharedRecipient.syncIndexes(),
  ]);
}
