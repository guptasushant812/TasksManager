import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import sharingRoutes from '../routes/sharing';
import publicRoutes from '../routes/public';
import { sessionValidator } from '../middleware/sessionValidator';
import { errorHandler } from '../middleware/errorHandler';
import PublicShareLink from '../models/PublicShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import RateLimitRecord from '../models/RateLimitRecord';

const TEST_DB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase8_test';

function extractCookie(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : '';
}

test('Phase 8 Security, Access Independence Matrix, and Regression Suite', async (t) => {
  process.env.SHARE_SECRET = 'phase8_test_share_secret_minimum_32_characters';
  process.env.APP_ORIGIN = 'https://portal.tasksmanager.test';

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

  const guardedApp = express();
  guardedApp.use(express.json());
  guardedApp.use('/api', sessionValidator);
  guardedApp.use('/api/sharing', sharingRoutes);
  guardedApp.use('/api/public', publicRoutes);
  guardedApp.use(errorHandler);

  const server = http.createServer(app);
  const guardedServer = http.createServer(guardedApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  await new Promise<void>((resolve) => guardedServer.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const guardedUrl = `http://127.0.0.1:${(guardedServer.address() as { port: number }).port}`;

  try {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);

    // 1. Owner routes reject unauthenticated requests; disallowed Origin is blocked on /api/public mutations
    const ownerRoutes: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/sharing/config' },
      { method: 'PUT', path: '/api/sharing/public' },
      { method: 'POST', path: '/api/sharing/public/regenerate' },
      { method: 'POST', path: '/api/sharing/public/revoke' },
      { method: 'GET', path: '/api/sharing/recipients' },
      { method: 'POST', path: '/api/sharing/recipients' },
      { method: 'GET', path: '/api/sharing/sessions' },
      { method: 'GET', path: '/api/sharing/audit-logs' },
    ];
    for (const route of ownerRoutes) {
      const res = await fetch(`${guardedUrl}${route.path}`, { method: route.method });
      assert.equal(res.status, 401, `Expected 401 on ${route.method} ${route.path}`);
    }

    const csrfBlocked = await fetch(`${guardedUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({ email: 'a@b.com', pin: '0000' }),
    });
    assert.equal(csrfBlocked.status, 403);

    // 2. Matrix Cell 1: Public Enabled + No Recipients
    const enablePubRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });
    assert.equal(enablePubRes.status, 200);
    const pubConfig = (await enablePubRes.json()) as { shareUrl: string };
    assert.ok(pubConfig.shareUrl.startsWith('https://portal.tasksmanager.test/status/'));
    assert.ok(!pubConfig.shareUrl.includes('localhost'));
    const rawPublicToken = pubConfig.shareUrl.split('/status/')[1];

    const exchange1 = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawPublicToken }),
    });
    assert.equal(exchange1.status, 200);
    const pubCookie = extractCookie(exchange1.headers.get('set-cookie'), 'tasksmanager_public_session');
    assert.ok(pubCookie.includes('tasksmanager_public_session='));

    const pubTasks1 = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: pubCookie },
    });
    assert.equal(pubTasks1.status, 200);

    // 3. Matrix Cell 2: Public Enabled + Active Recipients (A & B)
    const addARes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice',
        email: 'alice@example.com',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
      }),
    });
    assert.equal(addARes.status, 201);
    const alice = (await addARes.json()) as { _id: string; generatedPin: string };
    assert.match(alice.generatedPin, /^\d{4}$/);

    const addBRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob',
        email: 'bob@example.com',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
      }),
    });
    assert.equal(addBRes.status, 201);
    const bob = (await addBRes.json()) as { _id: string; generatedPin: string };
    assert.match(bob.generatedPin, /^\d{4}$/);

    // Cross-recipient PIN isolation
    const crossPinRes = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', pin: alice.generatedPin }),
    });
    if (alice.generatedPin !== bob.generatedPin) {
      assert.equal(crossPinRes.status, 401);
    }

    // Alice authenticates twice with the same reusable Access PIN
    const loginA1 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', pin: alice.generatedPin }),
    });
    assert.equal(loginA1.status, 200);
    const aliceCookie = extractCookie(
      loginA1.headers.get('set-cookie'),
      'tasksmanager_shared_session'
    );
    assert.ok(aliceCookie.includes('tasksmanager_shared_session='));

    const loginA2 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', pin: alice.generatedPin }),
    });
    assert.equal(loginA2.status, 200);

    // 4. Matrix Cell 3: Public Disabled + Active Recipients
    const disablePubRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: false }),
    });
    assert.equal(disablePubRes.status, 200);

    const pubTasksBlocked = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: pubCookie },
    });
    assert.equal(pubTasksBlocked.status, 403);

    // Alice still works even though Public Link is disabled
    const aliceTasksWhilePubDisabled = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: extractCookie(loginA2.headers.get('set-cookie'), 'tasksmanager_shared_session') },
    });
    assert.equal(aliceTasksWhilePubDisabled.status, 200);

    // Revoking Alice does not affect Bob
    const revokeAliceRes = await fetch(`${baseUrl}/api/sharing/recipients/${alice._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Regression test revoke' }),
    });
    assert.equal(revokeAliceRes.status, 200);

    const loginBob = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', pin: bob.generatedPin }),
    });
    assert.equal(loginBob.status, 200);
    const bobCookie = extractCookie(
      loginBob.headers.get('set-cookie'),
      'tasksmanager_shared_session'
    );

    // 5. Matrix Cell 4: Public Disabled + All Recipients Revoked
    const revokeBobRes = await fetch(`${baseUrl}/api/sharing/recipients/${bob._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Regression test revoke Bob' }),
    });
    assert.equal(revokeBobRes.status, 200);

    const bobTasksBlocked = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: bobCookie },
    });
    assert.equal(bobTasksBlocked.status, 403);

    // 6. Secret Hygiene: Ensure raw PINs & raw public tokens never appear in DB documents or audit content fields
    const allAuditDocs = await SharedAccessAudit.find({}).lean();
    const allRecipientDocs = await SharedRecipient.find({}).select('+pinHash +pinSalt').lean();
    const allLinkDocs = await PublicShareLink.find({}).select('+tokenHash +tokenCiphertext').lean();

    for (const audit of allAuditDocs) {
      const sensitiveContent = JSON.stringify({
        details: audit.details,
        reason: audit.reason,
        recipientEmail: audit.recipientEmail,
        recipientName: audit.recipientName,
        userAgent: audit.userAgent,
        metadata: audit.metadata,
        previousState: audit.previousState,
        newState: audit.newState,
      });
      assert.ok(!sensitiveContent.includes(rawPublicToken), 'Raw public token leaked into audit logs');
      assert.ok(!sensitiveContent.includes(alice.generatedPin), 'Alice PIN leaked into audit logs');
      assert.ok(!sensitiveContent.includes(bob.generatedPin), 'Bob PIN leaked into audit logs');
    }

    for (const rec of allRecipientDocs) {
      assert.equal((rec as unknown as Record<string, unknown>).pinEncrypted, undefined);
      assert.ok(rec.pinHash && rec.pinHash !== alice.generatedPin && rec.pinHash !== bob.generatedPin);
    }
    for (const link of allLinkDocs) {
      assert.ok(link.tokenHash && link.tokenHash !== rawPublicToken);
    }
  } finally {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);
    await mongoose.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => guardedServer.close(() => resolve()));
  }
});
