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

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase6_test';

test('Phase 6 Activity Audit Log filtering, pagination, immutability, and protection', async (t) => {
  process.env.SHARE_SECRET = 'phase6_test_share_secret_minimum_32_characters';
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

  // Separate protected app with sessionValidator to verify audit log protection
  const guardedApp = express();
  guardedApp.use(express.json());
  guardedApp.use('/api', sessionValidator);
  guardedApp.use('/api/sharing', sharingRoutes);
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

    // 1. Unauthenticated request to /api/sharing/audit-logs is rejected with 401
    const unauthRes = await fetch(`${guardedUrl}/api/sharing/audit-logs`);
    assert.equal(unauthRes.status, 401);

    // 2. Generate mixed public link, recipient, and failure audit events
    const cfgRes = await fetch(`${baseUrl}/api/sharing/config`);
    const cfgData: any = await cfgRes.json();
    const publicToken = cfgData.publicLink.shareUrl.split('/status/')[1];

    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });

    await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: publicToken }),
    });

    const addRecRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Audit Reviewer',
        email: 'reviewer@example.com',
        accessType: 'duration',
        durationUnit: 'days',
        durationValue: 7,
      }),
    });
    const rec: any = await addRecRes.json();

    const wrongPin = rec.generatedPin === '0000' ? '0001' : '0000';
    await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rec.email, pin: wrongPin }),
    });

    await fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rec.email, pin: rec.generatedPin }),
    });

    // 3. Test pagination
    const page1Res = await fetch(`${baseUrl}/api/sharing/audit-logs?page=1&limit=3`);
    assert.equal(page1Res.status, 200);
    const page1Data: any = await page1Res.json();
    assert.equal(page1Data.logs.length, 3);
    assert.ok(page1Data.pagination.total >= 7);
    assert.ok(page1Data.pagination.totalPages >= 3);
    assert.ok(page1Data.logs[0].timestampIST);

    // 4. Test category, outcome, and escaped regex search filters
    const secRes = await fetch(`${baseUrl}/api/sharing/audit-logs?category=security&outcome=failure`);
    assert.equal(secRes.status, 200);
    const secData: any = await secRes.json();
    assert.ok(secData.logs.length >= 1);
    assert.ok(secData.logs.every((l: any) => l.outcome === 'failure'));

    const pubRes = await fetch(`${baseUrl}/api/sharing/audit-logs?category=public_link`);
    assert.equal(pubRes.status, 200);
    const pubData: any = await pubRes.json();
    assert.ok(pubData.logs.every((l: any) => l.eventType.startsWith('public_link_')));

    const searchRes = await fetch(
      `${baseUrl}/api/sharing/audit-logs?search=${encodeURIComponent('reviewer@example.com')}`
    );
    assert.equal(searchRes.status, 200);
    const searchData: any = await searchRes.json();
    assert.ok(searchData.logs.length >= 3);

    // Regex metacharacters in search should not cause error or ReDoS
    const regexRes = await fetch(
      `${baseUrl}/api/sharing/audit-logs?search=${encodeURIComponent('.*[a-z]+(')}`
    );
    assert.equal(regexRes.status, 200);

    // 5. Verify raw PIN and raw public token are never stored in audit logs
    const allAudits = await SharedAccessAudit.find({}).lean();
    const serializedAll = JSON.stringify(allAudits);
    assert.equal(serializedAll.includes(publicToken), false, 'Public token must never appear in audit logs');
    assert.equal(serializedAll.includes(`"${rec.generatedPin}"`), false, 'Raw PIN must never appear in audit logs');

    // 6. Verify SharedAccessAudit immutability pre-update hook rejects modifications
    await assert.rejects(
      () => SharedAccessAudit.updateOne({}, { $set: { details: 'tampered' } }),
      /immutable/i
    );
  } finally {
    await Promise.all([
      PublicShareLink.deleteMany({}),
      SharedRecipient.deleteMany({}),
      SharedSession.deleteMany({}),
      SharedAccessAudit.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => guardedServer.close(() => resolve()));
  }
});
