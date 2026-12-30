import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import AuthSession from '../models/AuthSession';
import Settings from '../models/Settings';
import {
  sessionValidator,
  invalidateSessionCache,
  PRESENCE_TIMEOUT_MS,
} from '../middleware/sessionValidator';
import {
  recordSessionPresence,
  lockSession,
} from '../controllers/settingsController';

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', sessionValidator);
  app.get('/api/tasks', (_req, res) => {
    res.json({ ok: true });
  });
  app.post('/api/settings/session/presence', recordSessionPresence);
  app.post('/api/settings/session/lock', lockSession);
  return app;
}

test('sessionValidator rejects direct API access after 5 minutes of foreground absence even when timeoutMsSnapshot is 0 (Never)', async (t) => {
  const token = 'presence_expired_never_token';
  invalidateSessionCache(token);

  const now = Date.now();
  const sixMinutesAgo = new Date(now - PRESENCE_TIMEOUT_MS - 60_000);
  const oneMinuteAgo = new Date(now - 60_000);

  let updatedStatus: string | undefined;
  let updatedReason: string | undefined;

  t.mock.method(Settings, 'findOne', () => ({ lean: async () => null }));
  t.mock.method(AuthSession, 'findOne', () => ({
    lean: async () => ({
      sessionToken: token,
      status: 'active',
      loginAt: new Date(now - 3_600_000),
      lastActiveAt: oneMinuteAgo,
      lastPresenceAt: sixMinutesAgo,
      timeoutMsSnapshot: 0,
      expiresAt: null,
    }),
  }));

  t.mock.method(AuthSession, 'updateOne', async (_filter: any, update: any) => {
    updatedStatus = update?.$set?.status;
    updatedReason = update?.$set?.logoutReason;
    return { modifiedCount: 1 } as any;
  });

  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
      headers: { 'x-session-token': token },
    });
    assert.equal(res.status, 401);
    const body = (await res.json()) as any;
    assert.equal(body.error, 'SESSION_EXPIRED');
    assert.equal(body.reason, 'presence_timeout');
    assert.equal(updatedStatus, 'expired');
    assert.equal(updatedReason, 'Presence Timeout');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('regular API calls do not extend lastPresenceAt, while /session/presence does without extending lastActiveAt', async (t) => {
  const token = 'presence_isolation_token';
  invalidateSessionCache(token);

  const now = Date.now();
  const fourMinutesAgo = new Date(now - 4 * 60 * 1000);
  const tenMinutesAgo = new Date(now - 10 * 60 * 1000);

  const dbUpdates: Array<Record<string, unknown>> = [];

  t.mock.method(Settings, 'findOne', () => ({ lean: async () => null }));
  t.mock.method(AuthSession, 'findOne', () => ({
    lean: async () => ({
      sessionToken: token,
      status: 'active',
      loginAt: new Date(now - 3_600_000),
      lastActiveAt: tenMinutesAgo,
      lastPresenceAt: fourMinutesAgo,
      timeoutMsSnapshot: 0,
      expiresAt: null,
    }),
  }));

  t.mock.method(AuthSession, 'updateOne', async (_filter: any, update: any) => {
    if (update?.$set) dbUpdates.push(update.$set);
    return { modifiedCount: 1 } as any;
  });

  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };

  try {
    // 1. Regular API call succeeds within 5 minutes and updates lastActiveAt, not lastPresenceAt
    const taskRes = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
      headers: { 'x-session-token': token },
    });
    assert.equal(taskRes.status, 200);
    assert.ok(dbUpdates.some((u) => 'lastActiveAt' in u && !('lastPresenceAt' in u)));

    dbUpdates.length = 0;

    // 2. Presence heartbeat updates lastPresenceAt, not lastActiveAt
    const presenceRes = await fetch(`http://127.0.0.1:${port}/api/settings/session/presence`, {
      method: 'POST',
      headers: { 'x-session-token': token },
    });
    assert.equal(presenceRes.status, 200);
    const presenceBody = (await presenceRes.json()) as any;
    assert.equal(presenceBody.success, true);
    assert.equal(presenceBody.presenceTimeoutMs, PRESENCE_TIMEOUT_MS);
    assert.ok(dbUpdates.some((u) => 'lastPresenceAt' in u && !('lastActiveAt' in u)));
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('lockSession records Presence Timeout when locked due to presence_timeout', async (t) => {
  const token = 'presence_lock_audit_token';
  invalidateSessionCache(token);

  const now = Date.now();
  const savedFields: Record<string, unknown> = {};

  t.mock.method(AuthSession, 'findOne', async () => ({
    sessionToken: token,
    status: 'active',
    loginAt: new Date(now - 600_000),
    lastActiveAt: new Date(now - 60_000),
    lastPresenceAt: new Date(now - PRESENCE_TIMEOUT_MS - 10_000),
    timeoutMsSnapshot: 0,
    logoutAt: null,
    logoutReason: null,
    durationSeconds: 0,
    save: async function (this: any) {
      savedFields.status = this.status;
      savedFields.logoutReason = this.logoutReason;
      savedFields.logoutAt = this.logoutAt;
      return this;
    },
  }));

  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/settings/session/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-session-token': token,
      },
      body: JSON.stringify({ reason: 'presence_timeout' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.success, true);
    assert.equal(body.reason, 'Presence Timeout');
    assert.equal(savedFields.status, 'expired');
    assert.equal(savedFields.logoutReason, 'Presence Timeout');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('sessionValidator cache refresh preserves newer in-memory lastPresenceAt when session is active', async (t) => {
  const token = 'presence_cache_refresh_token';
  invalidateSessionCache(token);

  const realNow = Date.now();
  const staleDbPresence = new Date(realNow - PRESENCE_TIMEOUT_MS + 10_000); // 4m50s ago in DB

  t.mock.method(Settings, 'findOne', () => ({ lean: async () => null }));
  t.mock.method(AuthSession, 'findOne', () => ({
    lean: async () => ({
      sessionToken: token,
      status: 'active',
      loginAt: new Date(realNow - 3_600_000),
      lastActiveAt: new Date(realNow - 60_000),
      lastPresenceAt: staleDbPresence,
      timeoutMsSnapshot: 0,
      expiresAt: null,
    }),
  }));
  t.mock.method(AuthSession, 'updateOne', async () => ({ modifiedCount: 1 } as any));

  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };

  try {
    // 1. Renew presence in memory via /presence
    const pRes = await fetch(`http://127.0.0.1:${port}/api/settings/session/presence`, {
      method: 'POST',
      headers: { 'x-session-token': token },
    });
    assert.equal(pRes.status, 200);

    // 2. Simulate >15s cache staleness + 15s elapsed so staleDbPresence would be >= 5m05s old if not preserved
    const originalNow = Date.now;
    Date.now = () => realNow + 20_000;
    try {
      const tRes = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
        headers: { 'x-session-token': token },
      });
      assert.equal(tRes.status, 200);
    } finally {
      Date.now = originalNow;
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
