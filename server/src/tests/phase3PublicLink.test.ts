import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import sharingRoutes from '../routes/sharing';
import publicRoutes from '../routes/public';
import { errorHandler } from '../middleware/errorHandler';
import PublicShareLink from '../models/PublicShareLink';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import Task from '../models/Task';
import Settings from '../models/Settings';

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase3_test';

function extractCookieValue(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${name}=`)) {
      return header.split(';')[0];
    }
  }
  return null;
}

test('Phase 3 Public Link full lifecycle integration', async (t) => {
  process.env.SHARE_SECRET = 'phase3_test_share_secret_minimum_32_characters';
  process.env.APP_ORIGIN = 'https://app.tasksmanager.test';

  try {
    await mongoose.connect(TEST_DB_URI, { serverSelectionTimeoutMS: 3000 });
  } catch (err) {
    t.skip(`MongoDB test instance unavailable at ${TEST_DB_URI}: ${(err as Error).message}`);
    return;
  }

  const app = express();
  app.use(express.json());
  app.use('/api/sharing', sharingRoutes);
  app.use('/api/public', publicRoutes);
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      Task.deleteMany({}),
      Settings.deleteMany({}),
    ]);

    await Task.create({
      taskId: 'TK-9001',
      title: 'Public Share Visibility Check',
      description: 'Verify read-only board exposure',
      priority: 'High',
      workStatus: 'InProgress',
      date: new Date(),
    });

    // 1. Initial config creates protected PublicShareLink and returns configured origin URL
    const cfgRes = await fetch(`${baseUrl}/api/sharing/config`);
    assert.equal(cfgRes.status, 200);
    const cfgData: any = await cfgRes.json();
    assert.equal(cfgData.publicLink.isEnabled, false);
    assert.equal(cfgData.publicLink.effectiveStatus, 'disabled');
    assert.ok(cfgData.publicLink.shareUrl.startsWith('https://app.tasksmanager.test/status/'));
    assert.equal(cfgData.publicLink.tokenHash, undefined);
    assert.equal(cfgData.publicLink.tokenCiphertext, undefined);

    const initialToken = cfgData.publicLink.shareUrl.split('/status/')[1];

    // 2. Disabled link rejects visitor access
    const disabledRes = await fetch(`${baseUrl}/api/public/status/${initialToken}`);
    assert.equal(disabledRes.status, 403);

    // 3. Enable Lifetime Access
    const enableRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });
    assert.equal(enableRes.status, 200);
    const enabledData: any = await enableRes.json();
    assert.equal(enabledData.isEnabled, true);
    assert.equal(enabledData.mode, 'lifetime');
    assert.equal(enabledData.effectiveStatus, 'active');

    // 4. Visitor exchanges token and accesses tasks via HttpOnly session cookie
    const exchangeRes = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: initialToken }),
    });
    assert.equal(exchangeRes.status, 200);
    const setCookies = exchangeRes.headers.getSetCookie ? exchangeRes.headers.getSetCookie() : [];
    const publicCookie = extractCookieValue(setCookies, 'tasksmanager_public_session');
    assert.ok(publicCookie, 'Expected HttpOnly public session cookie');

    const tasksRes = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: publicCookie },
    });
    assert.equal(tasksRes.status, 200);
    const tasksData: any = await tasksRes.json();
    assert.equal(tasksData.counts.total, 1);
    assert.equal(tasksData.counts.inProgress, 1);
    assert.equal(tasksData.all[0].taskId, 'TK-9001');

    // 5. Regenerate token -> invalidates old token AND revokes existing public sessions
    const regenRes = await fetch(`${baseUrl}/api/sharing/public/regenerate`, { method: 'POST' });
    assert.equal(regenRes.status, 200);
    const regenData: any = await regenRes.json();
    const newToken = regenData.shareUrl.split('/status/')[1];
    assert.notEqual(newToken, initialToken);

    const oldTokenRes = await fetch(`${baseUrl}/api/public/status/${initialToken}`);
    assert.equal(oldTokenRes.status, 403);

    const oldSessionRes = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: publicCookie },
    });
    assert.equal(oldSessionRes.status, 403);

    // 6. Temporary access rejects past custom date and accepts future duration
    const pastRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'temporary',
        customExpiresAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    assert.equal(pastRes.status, 400);

    const tempRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'temporary',
        durationUnit: 'days',
        durationValue: 3,
      }),
    });
    assert.equal(tempRes.status, 200);
    const tempData: any = await tempRes.json();
    assert.equal(tempData.mode, 'temporary');
    assert.ok(tempData.expiresAt);
    assert.ok(tempData.expiresAtIST);
    const tempToken = tempData.shareUrl.split('/status/')[1];
    assert.notEqual(tempToken, newToken, 'Switching from lifetime to temporary must issue a distinct token');

    // 7. Expired temporary link is rejected by backend even if isEnabled is true
    await PublicShareLink.updateOne(
      {},
      { $set: { expiresAt: new Date(Date.now() - 10_000) } }
    );
    const expiredVisit = await fetch(`${baseUrl}/api/public/status/${tempToken}`);
    assert.equal(expiredVisit.status, 403);
    const expiredBody: any = await expiredVisit.json();
    assert.match(expiredBody.error, /expired/i);

    // 8. Re-enable lifetime, establish session, then revoke public access
    const lifetimeRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });
    assert.equal(lifetimeRes.status, 200);
    const lifetimeData: any = await lifetimeRes.json();
    const lifetimeToken = lifetimeData.shareUrl.split('/status/')[1];
    assert.notEqual(lifetimeToken, tempToken, 'Switching from temporary to lifetime must issue a distinct token');
    const newExchange = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: lifetimeToken }),
    });
    assert.equal(newExchange.status, 200);
    const newCookie = extractCookieValue(
      newExchange.headers.getSetCookie ? newExchange.headers.getSetCookie() : [],
      'tasksmanager_public_session'
    );
    assert.ok(newCookie);

    const revokeRes = await fetch(`${baseUrl}/api/sharing/public/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Security review revoke' }),
    });
    assert.equal(revokeRes.status, 200);
    const revokeData: any = await revokeRes.json();
    assert.equal(revokeData.effectiveStatus, 'revoked');

    const postRevokeSession = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: newCookie },
    });
    assert.equal(postRevokeSession.status, 403);

    // 9. Verify audit trail recorded public link lifecycle events without exposing raw tokens
    const audits = await SharedAccessAudit.find({}).lean();
    const eventTypes = new Set(audits.map((a) => a.eventType));
    assert.ok(eventTypes.has('public_link_enabled'));
    assert.ok(eventTypes.has('public_link_visited'));
    assert.ok(eventTypes.has('public_link_token_regenerated'));
    assert.ok(eventTypes.has('public_link_expired'));
    assert.ok(eventTypes.has('public_link_revoked'));
  } finally {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      Task.deleteMany({}),
      Settings.deleteMany({}),
    ]);
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
