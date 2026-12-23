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
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase9_test';

function extractCookie(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : '';
}

test('Phase 9 Redesign: Multi-record Temporary Links, Custom PIN, Returning Reuse, and Clear History', async (t) => {
  process.env.SHARE_SECRET = 'phase9_test_share_secret_minimum_32_characters';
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

    // 1. Enable Public Access (Lifetime) + create 2 independent Temporary Links
    const enablePubRes = await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });
    assert.equal(enablePubRes.status, 200);
    const pubData = (await enablePubRes.json()) as { shareUrl: string };
    const lifetimeToken = pubData.shareUrl.split('/status/')[1];

    const temp1Res = await fetch(`${baseUrl}/api/sharing/temporary-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationUnit: 'days', durationValue: 3 }),
    });
    assert.equal(temp1Res.status, 201);
    const temp1 = (await temp1Res.json()) as { _id: string; shareUrl: string };
    const temp1Token = temp1.shareUrl.split('/status/')[1];

    const temp2Res = await fetch(`${baseUrl}/api/sharing/temporary-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationUnit: 'days', durationValue: 7 }),
    });
    assert.equal(temp2Res.status, 201);
    const temp2 = (await temp2Res.json()) as { _id: string; shareUrl: string };
    const temp2Token = temp2.shareUrl.split('/status/')[1];

    assert.notEqual(lifetimeToken, temp1Token);
    assert.notEqual(lifetimeToken, temp2Token);
    assert.notEqual(temp1Token, temp2Token);

    // 2. Visit temp1 -> increments visitCount & issues session
    const exTemp1 = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: temp1Token }),
    });
    assert.equal(exTemp1.status, 200);
    const temp1Cookie = extractCookie(
      exTemp1.headers.get('set-cookie'),
      'tasksmanager_public_session'
    );
    assert.ok(temp1Cookie);

    const listAfterVisit = await fetch(`${baseUrl}/api/sharing/temporary-links`);
    const listItems = (await listAfterVisit.json()) as Array<{ _id: string; visitCount: number }>;
    const temp1Entry = listItems.find((i) => i._id === temp1._id);
    assert.equal(temp1Entry?.visitCount, 1);

    // 3. Edit temp1 expiration, then revoke temp1 (temp2 & lifetime remain active)
    const patchTemp1 = await fetch(`${baseUrl}/api/sharing/temporary-links/${temp1._id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationUnit: 'days', durationValue: 10 }),
    });
    assert.equal(patchTemp1.status, 200);

    const revokeTemp1 = await fetch(`${baseUrl}/api/sharing/temporary-links/${temp1._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Done with temp1' }),
    });
    assert.equal(revokeTemp1.status, 200);

    const temp1TasksBlocked = await fetch(`${baseUrl}/api/public/links/tasks`, {
      headers: { Cookie: temp1Cookie },
    });
    assert.equal(temp1TasksBlocked.status, 403);

    const exTemp2 = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: temp2Token }),
    });
    assert.equal(exTemp2.status, 200);

    // 4. Disable Public Access -> temp2 blocked & shareUrl omitted in list; re-enable -> temp2 works, temp1 stays revoked
    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: false }),
    });

    const listDisabled = (await (
      await fetch(`${baseUrl}/api/sharing/temporary-links`)
    ).json()) as Array<{ _id: string; shareUrl: string | null }>;
    assert.equal(listDisabled.find((i) => i._id === temp2._id)?.shareUrl, null);

    const exTemp2Disabled = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: temp2Token }),
    });
    assert.equal(exTemp2Disabled.status, 403);

    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true }),
    });
    const exTemp1StillRevoked = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: temp1Token }),
    });
    assert.equal(exTemp1StillRevoked.status, 403);

    // Hide temp1 from view while preserving its audits
    const hideTemp1 = await fetch(`${baseUrl}/api/sharing/temporary-links/${temp1._id}/hide`, {
      method: 'POST',
    });
    assert.equal(hideTemp1.status, 200);
    const listAfterHide = (await (
      await fetch(`${baseUrl}/api/sharing/temporary-links`)
    ).json()) as Array<{ _id: string }>;
    assert.equal(listAfterHide.some((i) => i._id === temp1._id), false);

    // 5. Custom 4-digit Access PIN (with leading zero) & Returning Email Reuse
    const badPinRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kiran',
        email: 'kiran@example.com',
        customPin: '12',
        accessType: 'lifetime',
      }),
    });
    assert.equal(badPinRes.status, 400);

    const goodPinRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kiran',
        email: 'kiran@example.com',
        customPin: '0427',
        accessType: 'lifetime',
      }),
    });
    assert.equal(goodPinRes.status, 201);
    const kiran = (await goodPinRes.json()) as { _id: string; generatedPin: string };
    assert.equal(kiran.generatedPin, '0427');

    // Disable public access again; Kiran still logs in with custom PIN
    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: false }),
    });

    const kiranLogin = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kiran@example.com', pin: '0427' }),
    });
    assert.equal(kiranLogin.status, 200);
    const kiranCookie = extractCookie(
      kiranLogin.headers.get('set-cookie'),
      'tasksmanager_shared_session'
    );
    assert.ok(kiranCookie);

    // Hiding an active recipient is rejected (revoke-before-hide); revoke first, then hide
    const activeHideRes = await fetch(`${baseUrl}/api/sharing/recipients/${kiran._id}/hide`, {
      method: 'POST',
    });
    assert.equal(activeHideRes.status, 400);

    await fetch(`${baseUrl}/api/sharing/recipients/${kiran._id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Revoke before hide' }),
    });
    const hideKiranRes = await fetch(`${baseUrl}/api/sharing/recipients/${kiran._id}/hide`, {
      method: 'POST',
    });
    assert.equal(hideKiranRes.status, 200);

    const reAddRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kiran Updated',
        email: 'kiran@example.com',
        customPin: '9981',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 5,
      }),
    });
    assert.equal(reAddRes.status, 201);
    const kiranReused = (await reAddRes.json()) as { _id: string };
    assert.equal(kiranReused._id, kiran._id);

    // Log in again with new PIN so Kiran has an active session before Clear History
    const kiranLogin2 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kiran@example.com', pin: '9981' }),
    });
    assert.equal(kiranLogin2.status, 200);
    const kiranCookie2 = extractCookie(
      kiranLogin2.headers.get('set-cookie'),
      'tasksmanager_shared_session'
    );

    // 6. Clear History soft-hides audits, NEVER terminates shared sessions, preserves DB records & permission
    const clearRes = await fetch(`${baseUrl}/api/sharing/history/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'recipient',
        targetId: kiran._id,
        terminateSharedSessions: true,
      }),
    });
    assert.equal(clearRes.status, 200);
    const clearBody = (await clearRes.json()) as {
      hiddenCount: number;
      terminatedSessionCount: number;
    };
    assert.ok(clearBody.hiddenCount >= 3);
    assert.equal(clearBody.terminatedSessionCount, 0);

    // Active session remains valid after Clear History
    const sessionAfterClear = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: kiranCookie2 },
    });
    assert.equal(sessionAfterClear.status, 200);

    const kiranLogin3 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kiran@example.com', pin: '9981' }),
    });
    assert.equal(kiranLogin3.status, 200);

    // Hidden audits are preserved in MongoDB and excluded from normal UI history
    const hiddenDbCount = await SharedAccessAudit.countDocuments({
      recipientId: kiran._id,
      isHidden: true,
    });
    assert.ok(hiddenDbCount >= 3);

    const uiHistoryRes = await fetch(`${baseUrl}/api/sharing/recipients/${kiran._id}/history`);
    const uiHistory = (await uiHistoryRes.json()) as {
      audits: Array<{ isHidden?: boolean; eventType: string }>;
    };
    assert.equal(uiHistory.audits.some((a) => a.isHidden === true), false);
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
