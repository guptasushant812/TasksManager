import { Request } from 'express';
import crypto from 'crypto';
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
import AuditOutbox from '../models/AuditOutbox';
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
    const host = typeof req.get === 'function' ? req.get('host') : req.headers.host;
    if (host && typeof host === 'string') {
      const proto = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const candidate = `${proto}://${host}`;
      if (isOriginAllowed(candidate)) {
        return candidate;
      }
    }
  }

  if (isProd) {
    throw new ShareConfigError('Application origin is not configured. Set APP_ORIGIN or CLIENT_URL.');
  }

  return 'http://localhost:3000';
}

export function formatFullIpAddress(ip?: string | null): string {
  if (!ip || typeof ip !== 'string') return 'unknown';
  const clean = ip.startsWith('::ffff:') ? ip.slice(7) : ip.trim();
  return clean || 'unknown';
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

let cachedSupportsTransactions: boolean | null = null;

async function checkSupportsTransactions(): Promise<boolean> {
  if (cachedSupportsTransactions !== null) return cachedSupportsTransactions;
  try {
    const db = mongoose.connection.db;
    if (!db) return false;
    const hello = await db.admin().command({ hello: 1 }).catch(() => db.admin().command({ isMaster: 1 }));
    cachedSupportsTransactions = Boolean(hello && hello.setName);
    return cachedSupportsTransactions;
  } catch {
    return false;
  }
}

export async function withOptionalTransaction<T>(
  work: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  const canTx = await checkSupportsTransactions();
  if (!canTx) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isUnsupportedTransactionError(err)) {
      cachedSupportsTransactions = false;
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

export class AuditPersistenceError extends Error {
  status: number;

  constructor(message: string = 'Audit log persistence failed.') {
    super(message);
    this.name = 'AuditPersistenceError';
    this.status = 503;
  }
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
  reason?: string | null;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  idempotencyKey?: string;
  strict?: boolean;
  metadata?: Record<string, unknown> | null;
  session?: ClientSession | null;
}

const ONE_YEAR_EVENTS = new Set<string>([
  'session_revoked',
  'recipient_revoked',
  'public_link_revoked',
  'temporary_link_revoked',
  'access_blocked',
  'access_unblocked',
  'suspicious_attempt',
  'security_protection_applied',
  'security_alert_dismissed',
  'security_settings_updated',
  'owner_session_revoked',
  'owner_other_sessions_revoked',
  'pin_locked',
  'attachment_access_denied',
]);

export function buildAuditDoc(params: RecordShareAuditParams): {
  doc: Record<string, unknown>;
  idempotencyKey?: string;
} {
  const clientInfo = params.req
    ? parseClientInfo(params.req)
    : { browser: 'System', os: 'Server', device: 'Server', ipAddress: 'unknown' };
  const userAgent = params.req ? String(params.req.headers['user-agent'] || '') : '';
  const idempotencyKey =
    params.idempotencyKey || (params.strict ? crypto.randomUUID() : undefined);
  const retentionDays = ONE_YEAR_EVENTS.has(params.eventType) ? 365 : 180;
  const retentionExpiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

  const doc: Record<string, unknown> = {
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
    ipAddress: formatFullIpAddress(clientInfo.ipAddress),
    browser: clientInfo.browser,
    os: clientInfo.os,
    device: clientInfo.device,
    userAgent: userAgent.slice(0, 512),
    details: params.details ?? null,
    reason: params.reason ?? null,
    previousState: sanitizeAuditMetadata(params.previousState),
    newState: sanitizeAuditMetadata(params.newState),
    metadata: sanitizeAuditMetadata(params.metadata),
    timestamp: new Date(),
    retentionExpiresAt,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  };

  return { doc, idempotencyKey };
}

export async function prepareAuditIntent(params: RecordShareAuditParams): Promise<string> {
  const { doc, idempotencyKey } = buildAuditDoc({ ...params, strict: true });
  const key = idempotencyKey || crypto.randomUUID();
  const payload = { ...doc, idempotencyKey: key };

  try {
    await AuditOutbox.create({
      idempotencyKey: key,
      payload,
      status: 'prepared',
      attempts: 0,
      lastError: null,
      nextRetryAt: new Date(),
    });
  } catch (err: unknown) {
    const e = err as { code?: number };
    if (e?.code !== 11000) {
      throw new AuditPersistenceError(
        err instanceof Error ? `Failed to persist audit intent: ${err.message}` : 'Failed to persist audit intent.'
      );
    }
  }
  return key;
}

export async function markAuditMutationCompleted(
  idempotencyKey: string,
  patch?: Partial<
    Pick<
      RecordShareAuditParams,
      'outcome' | 'details' | 'reason' | 'previousState' | 'newState' | 'metadata' | 'sessionId'
    >
  >
): Promise<void> {
  const outbox = await AuditOutbox.findOne({ idempotencyKey });
  if (!outbox || outbox.status === 'committed') return;

  const payload = { ...(outbox.payload as Record<string, unknown>) };
  if (patch?.outcome !== undefined) payload.outcome = patch.outcome;
  if (patch?.details !== undefined) payload.details = patch.details;
  if (patch?.reason !== undefined) payload.reason = patch.reason;
  if (patch?.sessionId !== undefined) payload.sessionId = patch.sessionId;
  if (patch?.previousState !== undefined) payload.previousState = sanitizeAuditMetadata(patch.previousState);
  if (patch?.newState !== undefined) payload.newState = sanitizeAuditMetadata(patch.newState);
  if (patch?.metadata !== undefined) payload.metadata = sanitizeAuditMetadata(patch.metadata);

  outbox.payload = payload;
  outbox.status = 'mutation_completed';
  outbox.mutationCompletedAt = new Date();
  await outbox.save();
}

export async function cancelAuditIntent(idempotencyKey: string): Promise<void> {
  await AuditOutbox.updateOne(
    { idempotencyKey, status: 'prepared' },
    { $set: { status: 'cancelled' } }
  ).catch(() => {});
}

export async function commitAuditIntent(idempotencyKey: string): Promise<void> {
  const outbox = await AuditOutbox.findOne({ idempotencyKey });
  if (!outbox || outbox.status !== 'mutation_completed') return;

  const payload = { ...(outbox.payload as Record<string, unknown>) };
  try {
    await SharedAccessAudit.create(payload);
    outbox.status = 'committed';
    outbox.processedAt = new Date();
    await outbox.save().catch(() => {});
  } catch (err: unknown) {
    const e = err as { code?: number };
    if (e?.code === 11000) {
      outbox.status = 'committed';
      outbox.processedAt = new Date();
      await outbox.save().catch(() => {});
      return;
    }
    outbox.attempts += 1;
    outbox.lastError = err instanceof Error ? err.message : 'Primary audit write failed';
    outbox.nextRetryAt = new Date();
    await outbox.save().catch(() => {});
  }
}

export async function recordShareAudit(params: RecordShareAuditParams): Promise<void> {
  const { doc, idempotencyKey } = buildAuditDoc(params);

  if (params.session) {
    await SharedAccessAudit.create([doc], { session: params.session });
    return;
  }

  try {
    await SharedAccessAudit.create(doc);
  } catch (err: unknown) {
    const e = err as { code?: number };
    if (e?.code === 11000 && idempotencyKey) {
      return;
    }

    const fallbackKey = idempotencyKey || crypto.randomUUID();
    const outboxPayload = { ...doc, idempotencyKey: fallbackKey };
    try {
      await AuditOutbox.updateOne(
        { idempotencyKey: fallbackKey },
        {
          $setOnInsert: {
            idempotencyKey: fallbackKey,
            payload: outboxPayload,
            status: 'mutation_completed',
            mutationCompletedAt: new Date(),
            attempts: 1,
            lastError: err instanceof Error ? err.message : 'Primary audit write failed',
            nextRetryAt: new Date(),
          },
        },
        { upsert: true }
      );
    } catch (outboxErr) {
      console.error('[Audit] Failed to persist audit event to primary and outbox:', outboxErr);
      if (params.strict) {
        throw new AuditPersistenceError('Unable to record required security audit event.');
      }
    }
  }
}

export async function reconcileAuditOutbox(
  limit: number = 50,
  stalePreparedCutoffMs: number = 60_000
): Promise<number> {
  const now = new Date();
  const staleThreshold = new Date(now.getTime() - stalePreparedCutoffMs);

  // Reconcile stale 'prepared' intents: reconstruct only when persisted DB evidence proves the mutation occurred.
  const stalePrepared = await AuditOutbox.find({
    status: 'prepared',
    createdAt: { $lte: staleThreshold },
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  let flushed = 0;

  for (const item of stalePrepared) {
    const payload = { ...(item.payload as Record<string, unknown>) };
    const meta = (payload.metadata as Record<string, unknown> | null) || {};

    if (meta.recoveryKind === 'bulk_session_revoke') {
      const targetIds = Array.isArray(meta.targetSessionIds)
        ? meta.targetSessionIds.map((id) => String(id))
        : [];
      const revokedSessions = await SharedSession.find({
        revocationBatchId: item.idempotencyKey,
      })
        .select('_id')
        .lean();

      if (revokedSessions.length > 0) {
        const remainingCount =
          targetIds.length > 0
            ? await SharedSession.countDocuments({
                _id: { $in: targetIds },
                status: 'active',
              })
            : 0;
        const isPartial = remainingCount > 0;
        payload.outcome = isPartial ? 'failure' : 'success';
        payload.details = isPartial
          ? `Recovered partial bulk session revocation: signed out ${revokedSessions.length} session(s) before interruption`
          : `Recovered bulk session revocation: signed out ${revokedSessions.length} active session(s)`;
        payload.metadata = sanitizeAuditMetadata({
          recoveredFromBatch: true,
          partial: isPartial,
          revokedCount: revokedSessions.length,
          remainingActiveCount: remainingCount,
          revokedSessionIds: revokedSessions.map((s) => String(s._id)),
        });

        try {
          await SharedAccessAudit.create(payload);
          item.payload = payload;
          item.status = 'committed';
          item.processedAt = new Date();
          await item.save();
          flushed += 1;
        } catch (err: unknown) {
          const e = err as { code?: number };
          if (e?.code === 11000) {
            item.status = 'committed';
            item.processedAt = new Date();
            await item.save().catch(() => {});
          }
        }
        continue;
      }
    }

    item.status = 'recovery_required';
    item.lastError = 'Interrupted before mutation completion could be verified from database state';
    await item.save().catch(() => {});
  }

  const readyToCommit = await AuditOutbox.find({
    status: 'mutation_completed',
    nextRetryAt: { $lte: now },
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  for (const item of readyToCommit) {
    try {
      await SharedAccessAudit.create(item.payload);
      item.status = 'committed';
      item.processedAt = new Date();
      await item.save();
      flushed += 1;
    } catch (err: unknown) {
      const e = err as { code?: number };
      if (e?.code === 11000) {
        item.status = 'committed';
        item.processedAt = new Date();
        await item.save();
        flushed += 1;
        continue;
      }
      item.attempts += 1;
      item.lastError = err instanceof Error ? err.message : 'Outbox flush failed';
      item.nextRetryAt = new Date(Date.now() + Math.min(300_000, 5_000 * item.attempts));
      if (item.attempts >= 10) {
        item.status = 'failed';
      }
      await item.save().catch(() => {});
    }
  }
  return flushed;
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
    // Auto-heal missing or undecryptable tokenCiphertext so active public URLs are never blank
    const decrypted = existing.tokenCiphertext ? decryptPublicToken(existing.tokenCiphertext) : null;
    if (!decrypted) {
      const settings = await Settings.findOne({}, 'publicShareToken').lean();
      const legacyToken = settings?.publicShareToken?.trim();
      if (legacyToken && hashPublicToken(legacyToken) === existing.tokenHash) {
        existing.tokenCiphertext = encryptPublicToken(legacyToken);
        existing.tokenPrefix = maskTokenPreview(legacyToken);
        await existing.save().catch(() => {});
      } else {
        const healedToken = generatePublicShareToken();
        existing.tokenHash = hashPublicToken(healedToken);
        existing.tokenCiphertext = encryptPublicToken(healedToken);
        existing.tokenPrefix = maskTokenPreview(healedToken);
        existing.lastRegeneratedAt = existing.lastRegeneratedAt || new Date();
        await existing.save().catch(() => {});
        await Settings.updateOne({}, { $set: { publicShareToken: healedToken } }).catch(() => {});
      }
    }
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
 * Safely deduplicates active private-recipient sessions, removes the legacy 30-day
 * session TTL index, and creates required indexes without blindly dropping others.
 */
export async function syncSharingIndexes(): Promise<void> {
  const duplicates = await SharedSession.aggregate<{ _id: mongoose.Types.ObjectId; ids: mongoose.Types.ObjectId[] }>([
    { $match: { accessMethod: 'private_recipient', status: 'active' } },
    { $sort: { createdAt: -1 } },
    { $group: { _id: '$recipientId', ids: { $push: '$_id' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]);

  if (duplicates.length > 0) {
    const staleIds = duplicates.flatMap((d) => d.ids.slice(1));
    if (staleIds.length > 0) {
      await SharedSession.updateMany(
        { _id: { $in: staleIds }, status: 'active' },
        {
          $set: {
            status: 'revoked',
            revokedAt: new Date(),
            revokedReason: 'Deduplicated during index migration',
          },
        }
      );
    }
  }

  const existingIndexes = await SharedSession.collection.indexes().catch((err: unknown) => {
    const e = err as { code?: number; codeName?: string };
    if (e?.code === 26 || e?.codeName === 'NamespaceNotFound') return [];
    throw err;
  });

  if (existingIndexes.some((idx) => idx.name === 'cleanupAt_1')) {
    try {
      await SharedSession.collection.dropIndex('cleanupAt_1');
    } catch (err: unknown) {
      const e = err as { code?: number; codeName?: string };
      if (e?.code !== 27 && e?.codeName !== 'IndexNotFound') {
        throw err;
      }
    }
  }

  await Promise.all([
    SharedSession.createIndexes(),
    PublicShareLink.createIndexes(),
    TemporaryShareLink.createIndexes(),
    SharedRecipient.createIndexes(),
    SharedAccessAudit.createIndexes(),
    AuditOutbox.createIndexes(),
  ]);

  await reconcileAuditOutbox().catch(() => {});
}
