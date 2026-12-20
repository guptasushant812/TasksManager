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

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase5_test';

function extractCookieValue(setCookieHeaders: string[], name: string): string | null {
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${name}=`)) {
      return header.split(';')[0];
    }
  }
  return null;
}

test('Phase 5 Shared Session lifecycle, visit deduplication, and granular revocation', async (t) => {
  process.env.SHARE_SECRET = 'phase5_test_share_secret_minimum_32_characters';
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
      taskId: 'TK-9200',
      title: 'Session Lifecycle Task',
      priority: 'High',
      workStatus: 'InProgress',
      date: new Date(),
    });

    const addRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Session Tester',
        email: 'session@example.com',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
      }),
    });
    assert.equal(addRes.status, 201);
    const rec: any = await addRes.json();

    // 1. Create two independent device sessions for the same recipient
    const login1 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Chrome/120.0' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin, rememberMe: false }),
    });
    assert.equal(login1.status, 200);
    const cookie1 = extractCookieValue(
      login1.headers.getSetCookie ? login1.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookie1);

    const login2 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 iPhone Safari/604.1' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin, rememberMe: true }),
    });
    assert.equal(login2.status, 200);
    const cookie2 = extractCookieValue(
      login2.headers.getSetCookie ? login2.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookie2);

    // 2. Single active session enforcement: login2 replaces cookie1 immediately
    const replacedSess = await fetch(`${baseUrl}/api/public/recipient/session`, {
      headers: { Cookie: cookie1 },
    });
    assert.equal(replacedSess.status, 200);
    const replacedSessData: any = await replacedSess.json();
    assert.equal(replacedSessData.authenticated, false);
    assert.equal(replacedSessData.status, 'session_replaced');

    const replacedTasks = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookie1 },
    });
    assert.equal(replacedTasks.status, 403);
    const replacedTasksData: any = await replacedTasks.json();
    assert.equal(replacedTasksData.status, 'session_replaced');

    const checkSess = await fetch(`${baseUrl}/api/public/recipient/session`, {
      headers: { Cookie: cookie2 },
    });
    assert.equal(checkSess.status, 200);
    const checkSessData: any = await checkSess.json();
    assert.equal(checkSessData.authenticated, true);

    // 3. Visit deduplication prevents reload inflation
    const visit1 = await fetch(`${baseUrl}/api/public/recipient/visit`, {
      method: 'POST',
      headers: { Cookie: cookie2 },
    });
    assert.equal(visit1.status, 200);
    const visit2 = await fetch(`${baseUrl}/api/public/recipient/visit`, {
      method: 'POST',
      headers: { Cookie: cookie2 },
    });
    assert.equal(visit2.status, 200);
    const visit2Data: any = await visit2.json();
    assert.equal(visit2Data.deduplicated, true);

    const updatedRec = await SharedRecipient.findById(rec._id).lean();
    assert.equal(updatedRec?.totalDashboardVisits, 1);

    // 4. List active sessions without exposing sessionTokenHash (only 1 active session exists)
    const listSessRes = await fetch(`${baseUrl}/api/sharing/sessions?recipientId=${rec._id}`);
    assert.equal(listSessRes.status, 200);
    const listSessData: any = await listSessRes.json();
    assert.equal(listSessData.sessions.length, 1);
    assert.equal(listSessData.sessions[0].sessionTokenHash, undefined);

    // 5. Revoke active session -> blocks cookie2
    const activeSession = listSessData.sessions[0];
    const revokeOneRes = await fetch(`${baseUrl}/api/sharing/sessions/${activeSession._id}/revoke`, {
      method: 'POST',
    });
    assert.equal(revokeOneRes.status, 200);

    const tasksAfterRevoke2 = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookie2 },
    });
    assert.equal(tasksAfterRevoke2.status, 403);

    // 6. Bulk disconnect all sessions for recipient without revoking recipient PIN
    const loginForBulk = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin }),
    });
    assert.equal(loginForBulk.status, 200);
    const cookieForBulk = extractCookieValue(
      loginForBulk.headers.getSetCookie ? loginForBulk.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookieForBulk);

    const revokeAllRes = await fetch(`${baseUrl}/api/sharing/recipients/${rec._id}/revoke-sessions`, {
      method: 'POST',
    });
    assert.equal(revokeAllRes.status, 200);
    const revokeAllData: any = await revokeAllRes.json();
    assert.equal(revokeAllData.revokedCount, 1);

    const activeCookieAfterBulk = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookieForBulk },
    });
    assert.equal(activeCookieAfterBulk.status, 403);

    // 7. Recipient can still log in again with the same PIN, then explicit logout invalidates cookie
    const login3 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin }),
    });
    assert.equal(login3.status, 200);
    const cookie3 = extractCookieValue(
      login3.headers.getSetCookie ? login3.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookie3);

    const logoutRes = await fetch(`${baseUrl}/api/public/recipient/logout`, {
      method: 'POST',
      headers: { Cookie: cookie3 },
    });
    assert.equal(logoutRes.status, 200);

    const reuseAfterLogout = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookie3 },
    });
    assert.equal(reuseAfterLogout.status, 403);

    // 8. Expired session logs session_expired and rejects request
    const login4 = await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin }),
    });
    assert.equal(login4.status, 200);
    const cookie4 = extractCookieValue(
      login4.headers.getSetCookie ? login4.headers.getSetCookie() : [],
      'tasksmanager_shared_session'
    );
    assert.ok(cookie4);

    await SharedSession.updateOne(
      { recipientId: rec._id, status: 'active' },
      { $set: { expiresAt: new Date(Date.now() - 5000) } }
    );
    const expiredSessTasks = await fetch(`${baseUrl}/api/public/recipient/tasks`, {
      headers: { Cookie: cookie4 },
    });
    assert.equal(expiredSessTasks.status, 403);

    const expiredAudit = await SharedAccessAudit.findOne({ eventType: 'session_expired' }).lean();
    assert.ok(expiredAudit, 'Expected session_expired audit log entry');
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
