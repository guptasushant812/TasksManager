'use client';

import { apiFetch } from './api';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
} from './notifications';
import {
  DEFAULT_TIMEOUT_MS,
  getSecurityConfig,
  isSessionActive,
  updateSecurityTimeout,
} from './sessionManager';

export type ThemeId = 'dark' | 'kanso';

export interface ServerAccountPreferences {
  theme?: ThemeId | string;
  themeUpdatedAt?: string | null;
  notificationPreferences?: Partial<NotificationPreferences> | null;
  notificationPreferencesUpdatedAt?: string | null;
  securityTimeoutMs?: number;
  securityTimeoutUpdatedAt?: string | null;
}

interface PrefTimestamps {
  themeUpdatedAt: number;
  notificationPreferencesUpdatedAt: number;
  securityTimeoutUpdatedAt: number;
}

interface PendingPrefSync {
  theme?: { value: ThemeId; updatedAt: number };
  notificationPreferences?: { value: NotificationPreferences; updatedAt: number };
  securityTimeoutMs?: { value: number; updatedAt: number };
}

const VALID_THEMES: ReadonlySet<string> = new Set(['dark', 'kanso']);
const LIGHT_THEMES: ReadonlySet<string> = new Set(['kanso']);

const PREF_META_KEY = 'tasksmanager_pref_meta';
const PREF_PENDING_KEY = 'tasksmanager_pref_pending';
const NOTIF_PREFS_KEY = 'notificationPreferences';
const CHANNEL_NAME = 'tasksmanager_preferences_sync';
export const ACCOUNT_PREFS_CHANGED_EVENT = 'accountPreferencesChanged';

let broadcastChannel: BroadcastChannel | null = null;
let syncInFlight: Promise<void> | null = null;
let flushInFlight: Promise<void> | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return null;
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return broadcastChannel;
}

export function normalizeTheme(raw: unknown): ThemeId {
  return typeof raw === 'string' && VALID_THEMES.has(raw) ? (raw as ThemeId) : 'dark';
}

export function applyThemeToDocument(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizeTheme(themeId);
  document.documentElement.setAttribute('data-theme', normalized);
  if (LIGHT_THEMES.has(normalized)) {
    document.documentElement.classList.remove('dark');
  } else {
    document.documentElement.classList.add('dark');
  }
  try {
    localStorage.theme = normalized;
  } catch {}
}

export function getLocalTheme(): ThemeId {
  if (typeof window === 'undefined') return 'dark';
  try {
    return normalizeTheme(localStorage.theme || document.documentElement.getAttribute('data-theme'));
  } catch {
    return 'dark';
  }
}

export function getLocalNotificationPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_NOTIFICATION_PREFERENCES, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_NOTIFICATION_PREFERENCES };
}

function readPrefMeta(): PrefTimestamps {
  if (typeof window === 'undefined') {
    return { themeUpdatedAt: 0, notificationPreferencesUpdatedAt: 0, securityTimeoutUpdatedAt: 0 };
  }
  try {
    const raw = localStorage.getItem(PREF_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        themeUpdatedAt: Number(parsed.themeUpdatedAt) || 0,
        notificationPreferencesUpdatedAt: Number(parsed.notificationPreferencesUpdatedAt) || 0,
        securityTimeoutUpdatedAt: Number(parsed.securityTimeoutUpdatedAt) || 0,
      };
    }
  } catch {}
  return { themeUpdatedAt: 0, notificationPreferencesUpdatedAt: 0, securityTimeoutUpdatedAt: 0 };
}

function writePrefMeta(meta: PrefTimestamps): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREF_META_KEY, JSON.stringify(meta));
  } catch {}
}

function readPendingSync(): PendingPrefSync {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PREF_PENDING_KEY);
    if (raw) return JSON.parse(raw) as PendingPrefSync;
  } catch {}
  return {};
}

function writePendingSync(pending: PendingPrefSync): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(pending).length === 0) {
      localStorage.removeItem(PREF_PENDING_KEY);
    } else {
      localStorage.setItem(PREF_PENDING_KEY, JSON.stringify(pending));
    }
  } catch {}
}

function parseServerTimestamp(raw?: string | null): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function notifyPreferenceListeners(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(ACCOUNT_PREFS_CHANGED_EVENT));
  window.dispatchEvent(new CustomEvent('notificationPreferencesChanged'));
}

function broadcastPreferencesUpdate(): void {
  const ch = getChannel();
  if (ch) {
    try {
      ch.postMessage({ type: 'PREFERENCES_UPDATED', at: Date.now() });
    } catch {}
  }
  notifyPreferenceListeners();
}

export function applyServerPreferences(server: ServerAccountPreferences | null | undefined): boolean {
  if (!server || typeof window === 'undefined') return false;

  const meta = readPrefMeta();
  const pending = readPendingSync();
  let changed = false;

  if (server.theme) {
    const serverTheme = normalizeTheme(server.theme);
    const serverTs = parseServerTimestamp(server.themeUpdatedAt);
    const hasPendingTheme = Boolean(pending.theme);
    const currentTheme = getLocalTheme();

    if (!hasPendingTheme && (serverTs > meta.themeUpdatedAt || (meta.themeUpdatedAt === 0 && serverTheme !== currentTheme))) {
      applyThemeToDocument(serverTheme);
      meta.themeUpdatedAt = serverTs || Date.now();
      changed = true;
    }
  }

  if (server.notificationPreferences && typeof server.notificationPreferences === 'object') {
    const serverTs = parseServerTimestamp(server.notificationPreferencesUpdatedAt);
    const hasPendingNotif = Boolean(pending.notificationPreferences);
    const currentNotifs = getLocalNotificationPreferences();
    const mergedNotifs: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...server.notificationPreferences,
    };

    if (
      !hasPendingNotif &&
      (serverTs > meta.notificationPreferencesUpdatedAt ||
        (meta.notificationPreferencesUpdatedAt === 0 &&
          JSON.stringify(mergedNotifs) !== JSON.stringify(currentNotifs)))
    ) {
      try {
        localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(mergedNotifs));
      } catch {}
      meta.notificationPreferencesUpdatedAt = serverTs || Date.now();
      changed = true;
    }
  }

  if (typeof server.securityTimeoutMs === 'number' && Number.isFinite(server.securityTimeoutMs) && server.securityTimeoutMs >= 0) {
    const serverTs = parseServerTimestamp(server.securityTimeoutUpdatedAt);
    const hasPendingTimeout = Boolean(pending.securityTimeoutMs);
    const currentTimeout = getSecurityConfig().timeoutMs;

    if (
      !hasPendingTimeout &&
      (serverTs > meta.securityTimeoutUpdatedAt ||
        (meta.securityTimeoutUpdatedAt === 0 && server.securityTimeoutMs !== currentTimeout))
    ) {
      updateSecurityTimeout(server.securityTimeoutMs);
      meta.securityTimeoutUpdatedAt = serverTs || Date.now();
      changed = true;
    }
  }

  if (changed) {
    writePrefMeta(meta);
    notifyPreferenceListeners();
  }

  return changed;
}

export async function flushPendingPreferences(): Promise<void> {
  if (typeof window === 'undefined' || !isSessionActive()) return;
  const pending = readPendingSync();
  if (Object.keys(pending).length === 0) return;
  if (flushInFlight) return flushInFlight;

  flushInFlight = (async () => {
    const snapshot = readPendingSync();
    if (Object.keys(snapshot).length === 0) return;

    const payload: Record<string, unknown> = {};
    if (snapshot.theme) {
      payload.theme = snapshot.theme.value;
      payload.themeUpdatedAt = snapshot.theme.updatedAt;
    }
    if (snapshot.notificationPreferences) {
      payload.notificationPreferences = snapshot.notificationPreferences.value;
      payload.notificationPreferencesUpdatedAt = snapshot.notificationPreferences.updatedAt;
    }
    if (snapshot.securityTimeoutMs) {
      payload.securityTimeoutMs = snapshot.securityTimeoutMs.value;
      payload.securityTimeoutUpdatedAt = snapshot.securityTimeoutMs.updatedAt;
    }

    try {
      const updated = await apiFetch<ServerAccountPreferences>('/api/settings', {
        method: 'PATCH',
        body: payload,
        silent: true,
      });

      // Clear only entries that were not superseded by a newer local edit while in flight
      const latestPending = readPendingSync();
      if (snapshot.theme && latestPending.theme?.updatedAt === snapshot.theme.updatedAt) {
        delete latestPending.theme;
      }
      if (
        snapshot.notificationPreferences &&
        latestPending.notificationPreferences?.updatedAt === snapshot.notificationPreferences.updatedAt
      ) {
        delete latestPending.notificationPreferences;
      }
      if (
        snapshot.securityTimeoutMs &&
        latestPending.securityTimeoutMs?.updatedAt === snapshot.securityTimeoutMs.updatedAt
      ) {
        delete latestPending.securityTimeoutMs;
      }
      writePendingSync(latestPending);

      applyServerPreferences(updated);
    } catch {
      // Keep pending entries for retry on next reconnect or sync tick
    }
  })().finally(() => {
    flushInFlight = null;
  });

  return flushInFlight;
}

export async function syncAccountPreferencesFromServer(): Promise<void> {
  if (typeof window === 'undefined' || !isSessionActive()) return;
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      await flushPendingPreferences();
      const data = await apiFetch<ServerAccountPreferences>('/api/settings', { silent: true });
      applyServerPreferences(data);
    } catch {
      // Ignore transient network errors; background sync retries automatically
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export async function setAccountTheme(themeId: ThemeId): Promise<void> {
  const normalized = normalizeTheme(themeId);
  const now = Date.now();

  applyThemeToDocument(normalized);

  const meta = readPrefMeta();
  meta.themeUpdatedAt = now;
  writePrefMeta(meta);

  const pending = readPendingSync();
  pending.theme = { value: normalized, updatedAt: now };
  writePendingSync(pending);

  broadcastPreferencesUpdate();

  if (isSessionActive()) {
    await flushPendingPreferences();
  }
}

export async function setAccountNotificationPreferences(prefs: NotificationPreferences): Promise<void> {
  const now = Date.now();
  const normalized: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...prefs,
  };

  try {
    localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(normalized));
  } catch {}

  const meta = readPrefMeta();
  meta.notificationPreferencesUpdatedAt = now;
  writePrefMeta(meta);

  const pending = readPendingSync();
  pending.notificationPreferences = { value: normalized, updatedAt: now };
  writePendingSync(pending);

  broadcastPreferencesUpdate();

  if (isSessionActive()) {
    await flushPendingPreferences();
  }
}

export async function setAccountSecurityTimeout(timeoutMs: number): Promise<void> {
  const validTimeout =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs >= 0
      ? timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const now = Date.now();

  updateSecurityTimeout(validTimeout);

  const meta = readPrefMeta();
  meta.securityTimeoutUpdatedAt = now;
  writePrefMeta(meta);

  const pending = readPendingSync();
  pending.securityTimeoutMs = { value: validTimeout, updatedAt: now };
  writePendingSync(pending);

  broadcastPreferencesUpdate();

  if (isSessionActive()) {
    await flushPendingPreferences();
  }
}

export function subscribeToAccountPreferences(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleLocal = () => listener();
  const handleStorage = (e: StorageEvent) => {
    if (
      !e.key ||
      e.key === 'theme' ||
      e.key === NOTIF_PREFS_KEY ||
      e.key === 'securityConfig' ||
      e.key === PREF_META_KEY
    ) {
      if (e.key === 'theme') {
        applyThemeToDocument(normalizeTheme(e.newValue));
      }
      listener();
    }
  };

  const ch = getChannel();
  const handleBroadcast = (e: MessageEvent) => {
    if (e.data?.type === 'PREFERENCES_UPDATED') {
      applyThemeToDocument(getLocalTheme());
      listener();
    }
  };

  window.addEventListener(ACCOUNT_PREFS_CHANGED_EVENT, handleLocal);
  window.addEventListener('storage', handleStorage);
  ch?.addEventListener('message', handleBroadcast);

  return () => {
    window.removeEventListener(ACCOUNT_PREFS_CHANGED_EVENT, handleLocal);
    window.removeEventListener('storage', handleStorage);
    ch?.removeEventListener('message', handleBroadcast);
  };
}
