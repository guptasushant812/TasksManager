import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import AuthSession from '../models/AuthSession';
import {
  sessionValidator,
  invalidateSessionCache,
  PRESENCE_TIMEOUT_MS,
} from '../middleware/sessionValidator';
import {
  recordSessionPresence,
  lockSession,
} from '../controllers/settingsController';

const BASE_URI = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI || process.env.MONGO_URI || '';
const ISOLATED_DB_NAME = 'tasksmanager_presence_test';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', sessionValidator);
  app.get('/api/tasks', (_req, res) => res.json({ ok: true }));
  app.post('/api/settings/session/presence', recordSessionPresence);
  app.post('/api/settings/session/lock', lockSession);
  return app;
}

test('Live MongoDB integration: lastPresenceAt persistence, session states, concurrency, and restart safety', async (t) => {
  if (!BASE_URI) {
    t.skip('No TEST_MONGODB_URI, MONGODB_URI, or MONGO_URI configured');
    return;
  }

  try {
    await mongoose.connect(BASE_URI, {
      dbName: ISOLATED_DB_NAME,
      serverSelectionTimeoutMS: 8000,
    });
  } catch (err) {
    t.skip(`MongoDB unavailable: ${(err as Error).message}`);
    return;
  }

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const testTokens: string[] = [];
  const makeToken = (suffix: string) => {
    const tok = `it_presence_${Date.now()}_${suffix}`;
    testTokens.push(tok);
    return tok;
  };

  try {
    const now = Date.now();

    // 1. Active session with Never (0ms) + concurrent heartbeats
    const activeTok = makeToken('active');
    await AuthSession.create({
      sessionToken: activeTok,
      status: 'active',
      loginAt: new Date(now - 600_000),
      lastActiveAt: new Date(now - 600_000),
      lastPresenceAt: new Date(now - 60_000),
      timeoutMsSnapshot: 0,
      expiresAt: null,
    });

    const [hb1, hb2] = await Promise.all([
      fetch(`${baseUrl}/api/settings/session/presence`, {
        method: 'POST',
        headers: { 'x-session-token': activeTok },
      }),
      fetch(`${baseUrl}/api/settings/session/presence`, {
        method: 'POST',
        headers: { 'x-session-token': activeTok },
      }),
    ]);
    assert.equal(hb1.status, 200);
    assert.equal(hb2.status, 200);

    const dbActive = await AuthSession.findOne({ sessionToken: activeTok }).lean();
    assert.ok(dbActive?.lastPresenceAt);
    assert.ok(new Date(dbActive.lastPresenceAt).getTime() >= now - 1000);

    // 2. Expired presence session (>5m) is rejected and persisted as expired even after cache clear (restart)
    const expiredTok = makeToken('expired');
    await AuthSession.create({
      sessionToken: expiredTok,
      status: 'active',
      loginAt: new Date(now - 3_600_000),
      lastActiveAt: new Date(now - 30_000),
      lastPresenceAt: new Date(now - PRESENCE_TIMEOUT_MS - 15_000),
      timeoutMsSnapshot: 0,
      expiresAt: null,
    });

    const expRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { 'x-session-token': expiredTok },
    });
    assert.equal(expRes.status, 401);
    const expBody = (await expRes.json()) as any;
    assert.equal(expBody.error, 'SESSION_EXPIRED');
    assert.equal(expBody.reason, 'presence_timeout');

    // Simulate backend restart (clear in-memory cache) -> still rejected from MongoDB
    invalidateSessionCache();
    const expAfterRestart = await fetch(`${baseUrl}/api/tasks`, {
      headers: { 'x-session-token': expiredTok },
    });
    assert.equal(expAfterRestart.status, 401);

    // 3. Revoked and logged_out sessions are rejected
    const revokedTok = makeToken('revoked');
    const loggedOutTok = makeToken('logged_out');
    await AuthSession.create([
      {
        sessionToken: revokedTok,
        status: 'revoked',
        loginAt: new Date(now - 60_000),
        lastActiveAt: new Date(now - 10_000),
        lastPresenceAt: new Date(now - 10_000),
        timeoutMsSnapshot: 0,
      },
      {
        sessionToken: loggedOutTok,
        status: 'logged_out',
        loginAt: new Date(now - 60_000),
        lastActiveAt: new Date(now - 10_000),
        lastPresenceAt: new Date(now - 10_000),
        timeoutMsSnapshot: 0,
      },
    ]);

    const revRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { 'x-session-token': revokedTok },
    });
    assert.equal(revRes.status, 401);

    const outRes = await fetch(`${baseUrl}/api/tasks`, {
      headers: { 'x-session-token': loggedOutTok },
    });
    assert.equal(outRes.status, 401);
  } finally {
    await AuthSession.deleteMany({ sessionToken: { $in: testTokens } }).catch(() => {});
    server.closeAllConnections();
    server.close();
    await mongoose.disconnect().catch(() => {});
  }
});
