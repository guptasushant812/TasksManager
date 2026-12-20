import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import sharingRoutes from '../routes/sharing';
import publicRoutes from '../routes/public';
import { errorHandler } from '../middleware/errorHandler';
import PublicShareLink from '../models/PublicShareLink';
import TemporaryShareLink from '../models/TemporaryShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import RateLimitRecord from '../models/RateLimitRecord';

const TEST_DB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase10_test';

function extractCookie(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : '';
}

test('Phase 10 Security & Redesign: Single Active Session, Concurrent Login Replacement, Scheduled Access, and Unified Access API', async (t) => {
  process.env.SHARE_SECRET = 'phase10_test_share_secret_minimum_32_characters';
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

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  try {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      TemporaryShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);

    // 1. Scheduled recipient access blocks login until startsAt
    const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const schedRecRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Dr. Scheduled',
        email: 'scheduled.faculty@example.edu',
        customPin: '4242',
        accessType: 'custom_date',
        customStartsAt: futureStart,
        customExpiresAt: futureEnd,
      }),
    });
    assert.equal(schedRecRes.status, 201);
    const schedRec: any = await schedRecRes.json();
    assert.equal(schedRec.effectiveStatus, 'scheduled');

    const earlyLogin = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'scheduled.faculty@example.edu', pin: '4242' }),
    });
    assert.equal(earlyLogin.status, 403);

    // 2. Unified PATCH /access sets startsAt to now -> recipient becomes active
    const activateRes = await fetch(`${baseUrl}/api/sharing/recipients/${schedRec._id}/access`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'set',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
        customStartsAt: new Date(Date.now() - 1000).toISOString(),
      }),
    });
    assert.equal(activateRes.status, 200);
    const activatedRec: any = await activateRes.json();
    assert.equal(activatedRec.effectiveStatus, 'active');

    // 3. Concurrent authentication leaves only 1 active session and logs session_replaced
    const firstLogin = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Chrome/120' },
      body: JSON.stringify({ email: 'scheduled.faculty@example.edu', pin: '4242' }),
    });
    assert.equal(firstLogin.status, 200);
    const firstCookie = extractCookie(
      firstLogin.headers.get('set-cookie'),
      'tasksmanager_shared_session'
    );
    assert.ok(firstCookie);

    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Firefox/120' },
        body: JSON.stringify({ email: 'scheduled.faculty@example.edu', pin: '4242' }),
      }),
      fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Safari/17' },
        body: JSON.stringify({ email: 'scheduled.faculty@example.edu', pin: '4242' }),
      }),
    ]);
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);

    const activeSessionsCount = await SharedSession.countDocuments({
      recipientId: schedRec._id,
      status: 'active',
    });
    assert.equal(activeSessionsCount, 1);

    const displacedCheck = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: firstCookie },
    });
    assert.equal(displacedCheck.status, 403);
    const displacedBody: any = await displacedCheck.json();
    assert.equal(displacedBody.status, 'session_replaced');

    const replacedAudits = await SharedAccessAudit.countDocuments({
      recipientId: schedRec._id,
      eventType: 'session_replaced',
    });
    assert.ok(replacedAudits >= 1);

    // 4. Revoke + Restore via unified PATCH /access
    const revokeRes = await fetch(`${baseUrl}/api/sharing/recipients/${schedRec._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Audit test revoke' }),
    });
    assert.equal(revokeRes.status, 200);

    const restoreRes = await fetch(`${baseUrl}/api/sharing/recipients/${schedRec._id}/access`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'restore',
        accessType: 'lifetime',
      }),
    });
    assert.equal(restoreRes.status, 200);
    const restoredRec: any = await restoreRes.json();
    assert.equal(restoredRec.effectiveStatus, 'active');
    assert.equal(restoredRec.accessType, 'lifetime');

    // 5. Scheduled Temporary Link denies exchange before startsAt
    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });

    const tempSchedRes = await fetch(`${baseUrl}/api/sharing/temporary-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'Scheduled Board',
        durationUnit: 'days',
        durationValue: 3,
        customStartsAt: futureStart,
      }),
    });
    assert.equal(tempSchedRes.status, 201);
    const tempSched: any = await tempSchedRes.json();
    assert.equal(tempSched.effectiveStatus, 'scheduled');
    assert.ok(tempSched.shareUrl);
    const tempToken = String(tempSched.shareUrl).split('/status/')[1];

    const earlyExchange = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tempToken }),
    });
    assert.equal(earlyExchange.status, 403);
  } finally {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      TemporaryShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);
    await mongoose.disconnect();
    server.close();
  }
});
