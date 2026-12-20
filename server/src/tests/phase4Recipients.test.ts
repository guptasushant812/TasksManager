import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import sharingRoutes from '../routes/sharing';
import publicRoutes from '../routes/public';
import { errorHandler } from '../middleware/errorHandler';
import PublicShareLink from '../models/PublicShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import RateLimitRecord from '../models/RateLimitRecord';
import Task from '../models/Task';

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase4_test';

function extractCookieValue(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${name}=`)) {
      return header.split(';')[0];
    }
  }
  return null;
}

test('Phase 4 Private Recipients, Reusable Access PIN, Lockouts, and Independence', async (t) => {
  process.env.SHARE_SECRET = 'phase4_test_share_secret_minimum_32_characters';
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
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
      Task.deleteMany({}),
    ]);

    await Task.create({
      taskId: 'TK-9100',
      title: 'Private Recipient Board Task',
      priority: 'Medium',
      workStatus: 'Pending',
      date: new Date(),
    });

    // 1. Add Recipient A & Recipient B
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
    const recA: any = await addARes.json();
    assert.match(recA.generatedPin, /^\d{4}$/);
    assert.equal(recA.pinHash, undefined);
    assert.equal(recA.pinSalt, undefined);
    assert.equal(recA.pinEncrypted, undefined);
    assert.ok(['sent', 'failed', 'not_configured'].includes(recA.emailDelivery.status));

    // Duplicate active recipient rejected
    const dupRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Clone',
        email: 'ALICE@example.com',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
      }),
    });
    assert.equal(dupRes.status, 409);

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
    const recB: any = await addBRes.json();

    // 2. Cross-recipient PIN rejection (Alice's PIN cannot unlock Bob's email)
    const crossRes = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', pin: recA.generatedPin === '0000' ? '0001' : recA.generatedPin }),
    });
    // Even if by 1/10000 chance pins collided, skip assertion only in that rare event; otherwise expect 401
    if (recA.generatedPin !== recB.generatedPin) {
      assert.equal(crossRes.status, 401);
    }

    // 3. Correct Email + Reusable PIN authentication works multiple times
    const authA1 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', pin: recA.generatedPin, rememberMe: false }),
    });
    assert.equal(authA1.status, 200);
    const cookieA1 = extractCookieValue(
      authA1.headers.getSetCookie ? authA1.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookieA1);

    const authA2 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', pin: recA.generatedPin, rememberMe: true }),
    });
    assert.equal(authA2.status, 200, 'Access PIN must remain reusable after first login');
    const cookieA2 = extractCookieValue(
      authA2.headers.getSetCookie ? authA2.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookieA2);

    // 4. Access Independence: Disabling public link does NOT block Alice's recipient session
    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: false }),
    });
    const aliceTasksRes = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookieA2 },
    });
    assert.equal(aliceTasksRes.status, 200);
    const aliceTasks: any = await aliceTasksRes.json();
    assert.equal(aliceTasks.counts.total, 1);

    // 5. PIN Regeneration invalidates old PIN and existing session immediately
    const regenPinRes = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/regenerate-pin`, {
      method: 'POST',
    });
    assert.equal(regenPinRes.status, 200);
    const regenPinData: any = await regenPinRes.json();
    assert.match(regenPinData.generatedPin, /^\d{4}$/);

    const oldSessAfterRegen = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookieA2 },
    });
    assert.equal(oldSessAfterRegen.status, 403);

    if (regenPinData.generatedPin !== recA.generatedPin) {
      const oldPinAttempt = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@example.com', pin: recA.generatedPin }),
      });
      assert.equal(oldPinAttempt.status, 401);
    }

    // 6. Brute-force rate limiting & lockout on Bob (1 cross-recipient failure + 4 more = 5 -> 429)
    const wrongPin = recB.generatedPin === '9999' ? '9998' : '9999';
    for (let i = 1; i <= 3; i++) {
      const failRes = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'bob@example.com', pin: wrongPin }),
      });
      assert.equal(failRes.status, 401);
    }
    const fifthFail = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', pin: wrongPin }),
    });
    assert.equal(fifthFail.status, 429);
    const fifthBody: any = await fifthFail.json();
    assert.equal(fifthBody.locked, true);
    assert.ok(fifthBody.remainingSeconds > 0);

    // Correct PIN for Bob is also blocked while locked out
    const blockedValidPin = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', pin: recB.generatedPin }),
    });
    assert.equal(blockedValidPin.status, 429);

    // 7. Extend Alice's access
    const prevExp = new Date(recA.expiresAt).getTime();
    const extendRes = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'duration', durationUnit: 'days', durationValue: 5 }),
    });
    assert.equal(extendRes.status, 200);
    const extendedRec: any = await extendRes.json();
    assert.ok(new Date(extendedRec.expiresAt).getTime() > prevExp);

    // 8. Revoking Alice blocks Alice without affecting Bob
    const revokeA = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Project completed' }),
    });
    assert.equal(revokeA.status, 200);

    const aliceRevokedLogin = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', pin: regenPinData.generatedPin }),
    });
    assert.equal(aliceRevokedLogin.status, 403);

    // 9. Expired recipient cannot be restored without new expiration; restoring with duration succeeds
    await SharedRecipient.updateOne(
      { _id: recA._id },
      { $set: { status: 'expired', revokedAt: null, expiresAt: new Date(Date.now() - 10_000) } }
    );
    const restoreFail = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(restoreFail.status, 400);

    const restoreOk = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationUnit: 'days', durationValue: 3 }),
    });
    assert.equal(restoreOk.status, 200);

    // 10. Reveal PIN endpoint is disabled
    const revealRes = await fetch(`${baseUrl}/api/sharing/recipients/${recA._id}/reveal-pin`);
    assert.equal(revealRes.status, 410);

    // 11. Audit events recorded properly (recipient_added, pin_generated, pin_regenerated, pin_locked, access_extended, etc.)
    const audits = await SharedAccessAudit.find({}).lean();
    const types = new Set(audits.map((a) => a.eventType));
    assert.ok(types.has('recipient_added'));
    assert.ok(types.has('pin_generated'));
    assert.ok(types.has('pin_verified'));
    assert.ok(types.has('pin_regenerated'));
    assert.ok(types.has('pin_locked'));
    assert.ok(types.has('suspicious_attempt'));
    assert.ok(types.has('access_extended'));
    assert.ok(types.has('recipient_revoked'));
    assert.ok(types.has('recipient_restored'));
  } finally {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
      Task.deleteMany({}),
    ]);
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
