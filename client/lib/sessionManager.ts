export interface SecurityConfig {
  timeoutMs: number;
}

export type LockReason = 'first_visit' | 'timeout' | 'presence_timeout' | 'manual' | 'password_changed';

export interface StoredSession {
  token: string;
  loginAt: number;
  lastActiveAt: number;
  lastPresenceAt?: number;
  timeoutMsSnapshot: number;
  passwordUpdatedAt?: string | null;
  lockedAt?: number;
  lockReason?: LockReason;
}

export interface SessionStatus {
  isLocked: boolean;
  remainingMs: number;
  presenceRemainingMs?: number;
  reason: LockReason | null;
  lockedAt?: number;
  timeoutMs: number;
}

export interface TimeoutOption {
  value: number;
  label: string;
}

export const TIMEOUT_OPTIONS: TimeoutOption[] = [
  { value: 300000, label: '5 minutes' },
  { value: 600000, label: '10 minutes' },
  { value: 900000, label: '15 minutes (Default)' },
  { value: 1800000, label: '30 minutes' },
  { value: 3600000, label: '1 hour' },
  { value: 0, label: 'Never' },
];

export const STORAGE_KEYS = {
  SESSION: 'tasksmanager_session',
  SECURITY_CONFIG: 'securityConfig',
  LOCKED_RETURN_URL: 'lockedReturnUrl',
} as const;

const LEGACY_STORAGE_KEYS = [
  'isAppLocked',
  'lastActiveTime',
  'sessionExpiresAt',
  'sessionLoginTime',
  'lockReason',
  'sessionAuthToken',
  'sessionPasswordUpdatedAt',
  'sessionTimedOutAt',
  'tasksmanager_visit_active',
] as const;

export const DEFAULT_TIMEOUT_MS = 900000;
export const PRESENCE_TIMEOUT_MS = 5 * 60 * 1000;
export const PRESENCE_HEARTBEAT_INTERVAL_MS = 15 * 1000;
export const TIMEOUT_RESET_TO_LOGIN_MS = 5 * 60 * 1000;
const BROADCAST_CHANNEL_NAME = 'tasksmanager_session_sync';

function clearLegacyStorageKeys(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {}
}

export function formatTimeoutDuration(ms: number): string {
  if (ms <= 0) return 'Never';
  const minutes = Math.round(ms / 60000);
  if (minutes >= 1440) {
    const days = Math.round(minutes / 1440);
    return `${days} day${days > 1 ? 's' : ''}`;
  }
  if (minutes >= 60) {
    const hours = Math.round(minutes / 60);
    return `${hours} hour${hours > 1 ? 's' : ''}`;
  }
  return `${minutes} minute${minutes > 1 ? 's' : ''}`;
}

export function getSecurityConfig(): SecurityConfig {
  if (typeof window === 'undefined') {
    return { timeoutMs: DEFAULT_TIMEOUT_MS };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SECURITY_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw);
      let dirty = false;
      if ('password' in parsed) {
        delete parsed.password;
        dirty = true;
      }
      if ('maxSessionMs' in parsed) {
        delete parsed.maxSessionMs;
        dirty = true;
      }
      const timeoutMs = Number(parsed.timeoutMs);
      const validTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
      if (dirty) {
        try {
          localStorage.setItem(STORAGE_KEYS.SECURITY_CONFIG, JSON.stringify({ timeoutMs: validTimeoutMs }));
        } catch {}
      }
      return { timeoutMs: validTimeoutMs };
    }
  } catch {}
  return { timeoutMs: DEFAULT_TIMEOUT_MS };
}

export function updateSecurityTimeout(timeoutMs: number): void {
  if (typeof window === 'undefined') return;
  const validTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  try {
    localStorage.setItem(STORAGE_KEYS.SECURITY_CONFIG, JSON.stringify({ timeoutMs: validTimeoutMs }));
    const session = readSharedSession();
    if (session && session.token) {
      writeSharedSession({
        ...session,
        timeoutMsSnapshot: validTimeoutMs,
      });
    }
  } catch {}
  broadcastSessionEvent('activity');
}

export function readSharedSession(): StoredSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as StoredSession;
  } catch {
    return null;
  }
}

function writeSharedSession(session: StoredSession): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    clearLegacyStorageKeys();
  } catch {}
}

export function getSessionToken(): string | null {
  const session = readSharedSession();
  return session?.token ? session.token : null;
}

export function getPasswordUpdatedAt(): string | null {
  const session = readSharedSession();
  return session?.passwordUpdatedAt || null;
}

export function clearPasswordUpdatedAt(): void {
  const session = readSharedSession();
  if (!session) return;
  writeSharedSession({ ...session, passwordUpdatedAt: null });
}

export function getSessionStatus(isPublicRoute: boolean = false): SessionStatus {
  if (isPublicRoute || typeof window === 'undefined') {
    return {
      isLocked: false,
      remainingMs: Infinity,
      reason: null,
      timeoutMs: 0,
    };
  }

  const { timeoutMs } = getSecurityConfig();
  const session = readSharedSession();

  if (!session || !session.token) {
    if (
      (session?.lockReason === 'timeout' || session?.lockReason === 'presence_timeout') &&
      typeof session.lockedAt === 'number' &&
      Date.now() - session.lockedAt >= TIMEOUT_RESET_TO_LOGIN_MS
    ) {
      try {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
      } catch {}
      return {
        isLocked: true,
        remainingMs: 0,
        presenceRemainingMs: 0,
        reason: 'first_visit',
        timeoutMs,
      };
    }

    return {
      isLocked: true,
      remainingMs: 0,
      presenceRemainingMs: 0,
      reason: session?.lockReason || 'first_visit',
      lockedAt: session?.lockedAt,
      timeoutMs,
    };
  }

  const now = Date.now();
  const lastActiveAt = Number(session.lastActiveAt);
  if (!Number.isFinite(lastActiveAt)) {
    return {
      isLocked: true,
      remainingMs: 0,
      presenceRemainingMs: 0,
      reason: 'manual',
      timeoutMs,
    };
  }

  const rawPresenceAt = Number(session.lastPresenceAt);
  const lastPresenceAt = Number.isFinite(rawPresenceAt) && rawPresenceAt > 0 ? rawPresenceAt : lastActiveAt;
  const presenceLockAt = lastPresenceAt + PRESENCE_TIMEOUT_MS;

  if (now >= presenceLockAt) {
    lockSession('presence_timeout', undefined, presenceLockAt);
    if (now - presenceLockAt >= TIMEOUT_RESET_TO_LOGIN_MS) {
      try {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
      } catch {}
      return {
        isLocked: true,
        remainingMs: 0,
        presenceRemainingMs: 0,
        reason: 'first_visit',
        timeoutMs,
      };
    }
    return {
      isLocked: true,
      remainingMs: 0,
      presenceRemainingMs: 0,
      reason: 'presence_timeout',
      lockedAt: presenceLockAt,
      timeoutMs,
    };
  }

  const presenceRemainingMs = Math.max(0, presenceLockAt - now);

  if (timeoutMs === 0) {
    return {
      isLocked: false,
      remainingMs: Infinity,
      presenceRemainingMs,
      reason: null,
      timeoutMs: 0,
    };
  }

  const lockAt = lastActiveAt + timeoutMs;

  if (now >= lockAt) {
    lockSession('timeout', undefined, lockAt);
    if (now - lockAt >= TIMEOUT_RESET_TO_LOGIN_MS) {
      try {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
      } catch {}
      return {
        isLocked: true,
        remainingMs: 0,
        presenceRemainingMs: 0,
        reason: 'first_visit',
        timeoutMs,
      };
    }
    return {
      isLocked: true,
      remainingMs: 0,
      presenceRemainingMs: 0,
      reason: 'timeout',
      lockedAt: lockAt,
      timeoutMs,
    };
  }

  return {
    isLocked: false,
    remainingMs: Math.max(0, lockAt - now),
    presenceRemainingMs,
    reason: null,
    timeoutMs,
  };
}

export function recordRealActivity(now: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  const session = readSharedSession();
  if (!session || !session.token) return;

  const nextLastActiveAt = Math.max(session.lastActiveAt || 0, now);
  writeSharedSession({
    ...session,
    lastActiveAt: nextLastActiveAt,
  });
  broadcastSessionEvent('activity');
}

export function recordForegroundPresence(now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  const session = readSharedSession();
  if (!session || !session.token) return false;

  const prevPresenceAt = Number(session.lastPresenceAt) || Number(session.lastActiveAt) || 0;
  if (prevPresenceAt > 0 && now - prevPresenceAt < PRESENCE_HEARTBEAT_INTERVAL_MS - 1000) {
    return false;
  }

  writeSharedSession({
    ...session,
    lastPresenceAt: Math.max(prevPresenceAt, now),
  });
  broadcastSessionEvent('presence');
  return true;
}

function resolveApiBase(): string {
  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
  const isLocalApi = Boolean(rawApiUrl && (rawApiUrl.includes('localhost') || rawApiUrl.includes('127.0.0.1')));
  return rawApiUrl && !isLocalApi && (rawApiUrl.startsWith('http://') || rawApiUrl.startsWith('https://'))
    ? rawApiUrl.replace(/\/+$/, '').replace(/\/api$/, '')
    : '';
}

function notifyBackendSessionLock(
  token: string,
  reason: 'timeout' | 'presence_timeout' | 'manual' | 'password_changed',
  lockedAt: number
): void {
  try {
    const fullEndpoint = `${resolveApiBase()}/api/settings/session/lock`;
    const payload = JSON.stringify({
      sessionToken: token,
      reason,
      logoutAt: lockedAt,
    });

    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon(fullEndpoint, blob);
    } else {
      fetch(fullEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-token': token,
        },
        credentials: 'include',
        body: payload,
      }).catch(() => {});
    }
  } catch {}
}

export function lockSession(
  reason: 'timeout' | 'presence_timeout' | 'manual' | 'password_changed',
  returnUrl?: string,
  lockedAt?: number
): void {
  if (typeof window === 'undefined') return;

  const session = readSharedSession();
  const token = session?.token || null;

  // Idempotent: if already locked without an active token, only update returnUrl if needed
  if (!token && session?.lockReason) {
    try {
      if (returnUrl && returnUrl !== '/' && !sessionStorage.getItem(STORAGE_KEYS.LOCKED_RETURN_URL)) {
        sessionStorage.setItem(STORAGE_KEYS.LOCKED_RETURN_URL, returnUrl);
      }
    } catch {}
    return;
  }

  const candidateLockedAt =
    typeof lockedAt === 'number' && Number.isFinite(lockedAt) ? lockedAt : Date.now();
  const finalLockedAt = Math.min(session?.lockedAt ?? Infinity, candidateLockedAt);

  writeSharedSession({
    token: '',
    loginAt: session?.loginAt || 0,
    lastActiveAt: session?.lastActiveAt || 0,
    timeoutMsSnapshot: session?.timeoutMsSnapshot ?? getSecurityConfig().timeoutMs,
    passwordUpdatedAt: null,
    lockedAt: finalLockedAt,
    lockReason: reason,
  });

  try {
    if (returnUrl && returnUrl !== '/' && !sessionStorage.getItem(STORAGE_KEYS.LOCKED_RETURN_URL)) {
      sessionStorage.setItem(STORAGE_KEYS.LOCKED_RETURN_URL, returnUrl);
    }
  } catch {}

  if (token) {
    notifyBackendSessionLock(token, reason, finalLockedAt);
  }

  broadcastSessionEvent('lock');
}

export function logoutSession(): void {
  if (typeof window === 'undefined') return;

  const session = readSharedSession();
  const token = session?.token || null;

  try {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
  } catch {}

  if (token) {
    notifyBackendSessionLock(token, 'manual', Date.now());
  }

  broadcastSessionEvent('lock');
}

export function unlockSession(
  passwordUpdatedAt?: string | null,
  customToken?: string | null
): string {
  if (typeof window === 'undefined') return '';
  const now = Date.now();
  const { timeoutMs } = getSecurityConfig();
  const token = customToken || '';
  const existingSession = readSharedSession();
  const preservedLoginAt =
    existingSession?.loginAt &&
    existingSession.lockReason &&
    existingSession.lockReason !== 'password_changed'
      ? existingSession.loginAt
      : now;

  writeSharedSession({
    token,
    loginAt: preservedLoginAt,
    lastActiveAt: now,
    lastPresenceAt: now,
    timeoutMsSnapshot: timeoutMs,
    passwordUpdatedAt: passwordUpdatedAt || null,
  });

  broadcastSessionEvent('unlock');
  return token;
}

export function broadcastSessionEvent(type: 'lock' | 'unlock' | 'activity' | 'presence'): void {
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.postMessage({ type, timestamp: Date.now() });
      channel.close();
    }
  } catch {}
  window.dispatchEvent(new Event('storage'));
}

export function subscribeToSessionEvents(onEvent: (type: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  let channel: BroadcastChannel | null = null;
  if ('BroadcastChannel' in window) {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type) {
          onEvent(event.data.type);
        }
      };
    } catch {}
  }

  const handleStorage = (event: StorageEvent) => {
    const key = event.key;
    if (!key || key === STORAGE_KEYS.SESSION || key === STORAGE_KEYS.SECURITY_CONFIG) {
      onEvent('storage');
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
    window.removeEventListener('storage', handleStorage);
  };
}

export function isSessionActive(): boolean {
  return !getSessionStatus().isLocked;
}
