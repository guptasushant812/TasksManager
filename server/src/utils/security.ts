import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number | null;
}

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes window
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout

const ipAttemptStore = new Map<string, AttemptRecord>();

// Clean up stale attempt records periodically
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of ipAttemptStore.entries()) {
    if (record.lockedUntil && now > record.lockedUntil) {
      ipAttemptStore.delete(ip);
    } else if (!record.lockedUntil && now - record.firstAttemptAt > ATTEMPT_WINDOW_MS) {
      ipAttemptStore.delete(ip);
    }
  }
}, 5 * 60 * 1000).unref();

export function checkBruteForceLock(ip: string): { isLocked: boolean; remainingSeconds: number } {
  const now = Date.now();
  const record = ipAttemptStore.get(ip);
  if (!record || !record.lockedUntil) {
    return { isLocked: false, remainingSeconds: 0 };
  }

  if (now >= record.lockedUntil) {
    ipAttemptStore.delete(ip);
    return { isLocked: false, remainingSeconds: 0 };
  }

  const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
  return { isLocked: true, remainingSeconds };
}

export function recordFailedAttempt(ip: string): { isLocked: boolean; remainingAttempts: number; lockoutSeconds: number } {
  const now = Date.now();
  let record = ipAttemptStore.get(ip);

  if (!record || now - record.firstAttemptAt > ATTEMPT_WINDOW_MS) {
    record = { count: 1, firstAttemptAt: now, lockedUntil: null };
  } else {
    record.count += 1;
  }

  if (record.count >= MAX_FAILED_ATTEMPTS) {
    record.lockedUntil = now + LOCKOUT_DURATION_MS;
    ipAttemptStore.set(ip, record);
    return { isLocked: true, remainingAttempts: 0, lockoutSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000) };
  }

  ipAttemptStore.set(ip, record);
  return { isLocked: false, remainingAttempts: MAX_FAILED_ATTEMPTS - record.count, lockoutSeconds: 0 };
}

export function resetFailedAttempts(ip: string): void {
  ipAttemptStore.delete(ip);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password.trim(), salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

const MAX_CONCURRENT_SCRYPT = 4;
let activeScryptCount = 0;
const scryptWaitQueue: Array<() => void> = [];

function acquireScryptSlot(): Promise<void> {
  if (activeScryptCount < MAX_CONCURRENT_SCRYPT) {
    activeScryptCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    scryptWaitQueue.push(() => {
      activeScryptCount += 1;
      resolve();
    });
  });
}

function releaseScryptSlot(): void {
  activeScryptCount = Math.max(0, activeScryptCount - 1);
  const next = scryptWaitQueue.shift();
  if (next) next();
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  const trimmed = password.trim();
  if (!trimmed) return false;

  // Modern scrypt verification
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedKey] = parts;
    if (!salt || !expectedKey || expectedKey.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(expectedKey)) {
      return false;
    }
    const expectedBuf = Buffer.from(expectedKey, 'hex');
    await acquireScryptSlot();
    try {
      const derivedBuf = await scryptAsync(trimmed, salt);
      if (derivedBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, expectedBuf);
    } catch {
      return false;
    } finally {
      releaseScryptSlot();
    }
  }

  // Legacy SHA-256 fallback compatibility
  const legacyBuf = crypto.createHash('sha256').update(`tasksmanager_salt_${trimmed}`).digest();
  if (storedHash.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(storedHash)) {
    return false;
  }
  const expectedBuf = Buffer.from(storedHash, 'hex');
  if (legacyBuf.length !== expectedBuf.length) return false;
  try {
    return crypto.timingSafeEqual(legacyBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function normalizeOriginValue(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed || null;
}

const extraOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((item) => normalizeOriginValue(item))
  .filter((item): item is string => Boolean(item));

const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://tasksmanagerweb.vercel.app',
  normalizeOriginValue(process.env.CLIENT_URL),
  normalizeOriginValue(process.env.APP_ORIGIN),
  ...extraOrigins,
].filter((item): item is string => Boolean(item));

function isPrivateLanHostname(hostname: string): boolean {
  if (hostname.endsWith('.local')) return true;
  const parts = hostname.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = nums;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return false;
  try {
    const normalized = normalizeOriginValue(origin);
    const { hostname } = new URL(origin);
    const isDev = process.env.NODE_ENV !== 'production' && process.env.RENDER !== 'true';
    if (
      (normalized && allowedOrigins.includes(normalized)) ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      (isDev && isPrivateLanHostname(hostname))
    ) {
      return true;
    }
  } catch {}
  return false;
}

export function getSessionCookieOptions(maxAge?: number) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    ...(typeof maxAge === 'number' && maxAge > 0 ? { maxAge } : {}),
  };
}

export class ShareConfigError extends Error {
  status: number;

  constructor(message: string) {
    super(message);
    this.name = 'ShareConfigError';
    this.status = 503;
  }
}

let cachedDevSecret: Buffer | null = null;
let warnedMissingShareSecret = false;

const DEV_SECRET_FILE = path.join(os.tmpdir(), 'tasksmanager-dev-share-secret.key');

export function isShareSecretConfigured(): boolean {
  const raw = process.env.SHARE_SECRET || process.env.PIN_SECRET || process.env.SESSION_SECRET;
  return Boolean(raw && raw.trim().length >= 16);
}

function getShareMasterKey(): Buffer {
  const envSecret = process.env.SHARE_SECRET || process.env.PIN_SECRET || process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return crypto.createHash('sha256').update(envSecret.trim(), 'utf8').digest();
  }

  const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  if (isProd) {
    throw new ShareConfigError(
      'Sharing security secret is not configured. Set SHARE_SECRET or PIN_SECRET (minimum 16 characters).'
    );
  }

  if (!cachedDevSecret) {
    try {
      if (fs.existsSync(DEV_SECRET_FILE)) {
        const storedHex = fs.readFileSync(DEV_SECRET_FILE, 'utf8').trim();
        if (/^[0-9a-f]{64}$/i.test(storedHex)) {
          cachedDevSecret = Buffer.from(storedHex, 'hex');
        }
      }
      if (!cachedDevSecret) {
        const fresh = crypto.randomBytes(32);
        fs.writeFileSync(DEV_SECRET_FILE, fresh.toString('hex'), { mode: 0o600 });
        cachedDevSecret = fresh;
      }
    } catch {
      cachedDevSecret = crypto.randomBytes(32);
    }

    if (!warnedMissingShareSecret) {
      warnedMissingShareSecret = true;
      console.warn('[Security] SHARE_SECRET/PIN_SECRET not set; using local temp dev key.');
    }
  }

  return cachedDevSecret;
}

function deriveShareSubkey(
  purpose:
    | 'pin-hmac'
    | 'share-token-hmac'
    | 'share-token-enc'
    | 'shared-session-hmac'
    | 'visitor-id-hmac'
    | 'attachment-token-hmac'
): Buffer {
  return crypto.createHmac('sha256', getShareMasterKey()).update(purpose, 'utf8').digest();
}

export function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  if (!/^[0-9a-f]+$/i.test(aHex) || !/^[0-9a-f]+$/i.test(bHex)) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

export function generateSecurePin(length: number = 4): string {
  const safeLength = Number.isInteger(length) && length >= 4 && length <= 8 ? length : 4;
  const max = 10 ** safeLength;
  const num = crypto.randomInt(0, max);
  return String(num).padStart(safeLength, '0');
}

export function generatePinSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashRecipientPin(pin: string, recipientId: string, pinSalt: string): string {
  const subkey = deriveShareSubkey('pin-hmac');
  return crypto
    .createHmac('sha256', subkey)
    .update(`${recipientId}:${pinSalt}:${pin.trim()}`, 'utf8')
    .digest('hex');
}

export function verifyRecipientPin(
  pin: string,
  recipientId: string,
  pinSalt: string,
  expectedHash: string
): boolean {
  if (!pin || !recipientId || !pinSalt || !expectedHash) return false;
  const candidate = hashRecipientPin(pin, recipientId, pinSalt);
  return timingSafeHexEqual(candidate, expectedHash);
}

export function generatePublicShareToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashPublicToken(rawToken: string): string {
  const subkey = deriveShareSubkey('share-token-hmac');
  return crypto.createHmac('sha256', subkey).update(rawToken.trim(), 'utf8').digest('hex');
}

export function encryptPublicToken(rawToken: string): string {
  const subkey = deriveShareSubkey('share-token-enc');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', subkey, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken.trim(), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPublicToken(ciphertext: string): string | null {
  try {
    const parts = ciphertext.split(':');
    if (parts.length !== 3) return null;
    const [ivHex, tagHex, contentHex] = parts;
    const hexPattern = /^[0-9a-f]+$/i;
    if (
      ivHex.length !== 24 ||
      tagHex.length !== 32 ||
      contentHex.length === 0 ||
      contentHex.length % 2 !== 0 ||
      !hexPattern.test(ivHex) ||
      !hexPattern.test(tagHex) ||
      !hexPattern.test(contentHex)
    ) {
      return null;
    }
    const subkey = deriveShareSubkey('share-token-enc');
    const decipher = crypto.createDecipheriv('aes-256-gcm', subkey, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(contentHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function maskTokenPreview(rawToken: string): string {
  const clean = rawToken.trim();
  if (clean.length <= 8) return '****';
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export function hashSharedSessionToken(rawSessionToken: string): string {
  const subkey = deriveShareSubkey('shared-session-hmac');
  return crypto.createHmac('sha256', subkey).update(rawSessionToken.trim(), 'utf8').digest('hex');
}

export function generateVisitorId(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function hashVisitorId(rawVisitorId: string): string {
  const subkey = deriveShareSubkey('visitor-id-hmac');
  return crypto.createHmac('sha256', subkey).update(rawVisitorId.trim(), 'utf8').digest('hex');
}

export function generateAttachmentAccessToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function hashAttachmentAccessToken(rawToken: string): string {
  const subkey = deriveShareSubkey('attachment-token-hmac');
  return crypto.createHmac('sha256', subkey).update(rawToken.trim(), 'utf8').digest('hex');
}
