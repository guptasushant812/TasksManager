import test from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

const localStorageMock = createMemoryStorage();
const sessionStorageMock = createMemoryStorage();
const broadcastMessages: Array<{ type: string; timestamp: number }> = [];

(globalThis as any).window = {
  localStorage: localStorageMock,
  sessionStorage: sessionStorageMock,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  BroadcastChannel: class {
    postMessage(msg: any) {
      broadcastMessages.push(msg);
    }
    close() {}
  },
};
(globalThis as any).localStorage = localStorageMock;
(globalThis as any).sessionStorage = sessionStorageMock;
(globalThis as any).Event = class {
  constructor(public type: string) {}
};

import {
  getSessionStatus,
  unlockSession,
  updateSecurityTimeout,
  recordForegroundPresence,
  recordRealActivity,
  PRESENCE_TIMEOUT_MS,
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  STORAGE_KEYS,
} from '../lib/sessionManager';

test('Never (0ms) inactivity timeout still locks after 5 minutes of foreground absence', () => {
  localStorageMock.clear();
  sessionStorageMock.clear();
  broadcastMessages.length = 0;

  updateSecurityTimeout(0);
  unlockSession(null, 'test_token_never');

  // Within 5 minutes: unlocked
  let status = getSessionStatus(false);
  assert.equal(status.isLocked, false);
  assert.equal(status.remainingMs, Infinity);
  assert.ok((status.presenceRemainingMs ?? 0) > 0);

  // Simulate 5 minutes + 1 second of foreground absence
  const raw = JSON.parse(localStorageMock.getItem(STORAGE_KEYS.SESSION)!);
  raw.lastPresenceAt = Date.now() - PRESENCE_TIMEOUT_MS - 1000;
  localStorageMock.setItem(STORAGE_KEYS.SESSION, JSON.stringify(raw));

  status = getSessionStatus(false);
  assert.equal(status.isLocked, true);
  assert.equal(status.reason, 'presence_timeout');
});

test('Returning within 5 minutes keeps workspace unlocked and respects inactivity timeout', () => {
  localStorageMock.clear();
  sessionStorageMock.clear();

  updateSecurityTimeout(900_000); // 15 minutes
  unlockSession(null, 'test_token_15m');

  const now = Date.now();
  const raw = JSON.parse(localStorageMock.getItem(STORAGE_KEYS.SESSION)!);
  raw.lastPresenceAt = now - 3 * 60 * 1000; // 3 mins away (< 5 mins)
  raw.lastActiveAt = now - 3 * 60 * 1000;
  localStorageMock.setItem(STORAGE_KEYS.SESSION, JSON.stringify(raw));

  const status = getSessionStatus(false);
  assert.equal(status.isLocked, false);
  assert.ok(status.remainingMs > 11 * 60 * 1000);
  assert.ok((status.presenceRemainingMs ?? 0) > 60 * 1000);
});

test('Multi-tab heartbeat throttling prevents duplicate presence updates within 15 seconds', () => {
  localStorageMock.clear();
  sessionStorageMock.clear();
  broadcastMessages.length = 0;

  updateSecurityTimeout(900_000);
  unlockSession(null, 'test_token_multitab');

  const t0 = Date.now() + 20_000;
  const firstTabSent = recordForegroundPresence(t0);
  assert.equal(firstTabSent, true);

  // Second tab tries 2 seconds later -> throttled
  const secondTabSent = recordForegroundPresence(t0 + 2_000);
  assert.equal(secondTabSent, false);

  // After full heartbeat interval -> allowed again
  const nextIntervalSent = recordForegroundPresence(t0 + PRESENCE_HEARTBEAT_INTERVAL_MS);
  assert.equal(nextIntervalSent, true);
});

test('Inactivity timeout remains independent of foreground presence heartbeats', () => {
  localStorageMock.clear();
  sessionStorageMock.clear();

  updateSecurityTimeout(300_000); // 5 minutes inactivity
  unlockSession(null, 'test_token_inactivity');

  const now = Date.now();
  const raw = JSON.parse(localStorageMock.getItem(STORAGE_KEYS.SESSION)!);
  raw.lastActiveAt = now - 301_000; // Inactive > 5 mins
  raw.lastPresenceAt = now - 5_000; // Still in foreground
  localStorageMock.setItem(STORAGE_KEYS.SESSION, JSON.stringify(raw));

  const status = getSessionStatus(false);
  assert.equal(status.isLocked, true);
  assert.equal(status.reason, 'timeout');

  // Verify recordRealActivity does not alter lastPresenceAt when unlocked
  unlockSession(null, 'test_token_inactivity_2');
  const before = JSON.parse(localStorageMock.getItem(STORAGE_KEYS.SESSION)!);
  recordRealActivity(before.lastActiveAt + 30_000);
  const after = JSON.parse(localStorageMock.getItem(STORAGE_KEYS.SESSION)!);
  assert.equal(after.lastActiveAt, before.lastActiveAt + 30_000);
  assert.equal(after.lastPresenceAt, before.lastPresenceAt);
});
