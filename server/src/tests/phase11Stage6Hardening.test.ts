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
import AuditOutbox from '../models/AuditOutbox';
import RateLimitRecord from '../models/RateLimitRecord';
import { parseClientInfo } from '../utils/deviceParser';
import { getISTDateKey } from '../utils/istDate';
import {
  AuditPersistenceError,
  cancelAuditIntent,
  markAuditMutationCompleted,
  prepareAuditIntent,
  reconcileAuditOutbox,
  recordShareAudit,
  syncSharingIndexes,
} from '../services/shareAccessService';

const TEST_DB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/tasksmanager_phase11_test';

function extractCookie(setCookieHeader: string | null, name: string): string {
  if (!setCookieHeader) return '';
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? `${name}=${match[1]}` : '';
}

test('Stage 6 Hardening: Revoke-Before-Hide, 5-Way Concurrent Login Fencing, Durable Audit Outbox, and Bulk Session Revocation', async (t) => {
  process.env.SHARE_SECRET = 'stage6_test_share_secret_minimum_32_characters';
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
      AuditOutbox.deleteMany({}),
      RateLimitRecord.deleteMany({}),
    ]);

    await syncSharingIndexes();

    // 1. Device parser extracts browserVersion and osVersion
    const parsed = parseClientInfo(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      '192.168.1.42'
    );
    assert.equal(parsed.browser, 'Google Chrome');
    assert.equal(parsed.browserVersion, '131.0.0.0');
    assert.equal(parsed.os, 'Windows');
    assert.equal(parsed.osVersion, '10/11');

    // 2. Revoke-before-hide enforced for both recipients and temporary links
    const recRes = await fetch(`${baseUrl}/api/sharing/recipients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Stage Six User',
        email: 'stage6@example.com',
        customPin: '5678',
        accessType: 'lifetime',
      }),
    });
    assert.equal(recRes.status, 201);
    const rec = (await recRes.json()) as { _id: string };

    const hideActiveRec = await fetch(`${baseUrl}/api/sharing/recipients/${rec._id}/hide`, {
      method: 'POST',
    });
    assert.equal(hideActiveRec.status, 400);

    await fetch(`${baseUrl}/api/sharing/public`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isEnabled: true, mode: 'lifetime' }),
    });
    const tempRes = await fetch(`${baseUrl}/api/sharing/temporary-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Active Temp', durationUnit: 'days', durationValue: 2 }),
    });
    assert.equal(tempRes.status, 201);
    const temp = (await tempRes.json()) as { _id: string; shareUrl: string };

    const hideActiveTemp = await fetch(`${baseUrl}/api/sharing/temporary-links/${temp._id}/hide`, {
      method: 'POST',
    });
    assert.equal(hideActiveTemp.status, 400);

    // 3. Five simultaneous private logins leave exactly ONE active session
    const logins = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        fetch(`${baseUrl}/api/public/recipient/verify-pin`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': `Mozilla/5.0 (Windows NT 10.0) Chrome/13${i}.0.0.0`,
          },
          body: JSON.stringify({ email: 'stage6@example.com', pin: '5678' }),
        })
      )
    );
    for (const res of logins) {
      assert.equal(res.status, 200);
    }

    const activePrivateCount = await SharedSession.countDocuments({
      recipientId: rec._id,
      accessMethod: 'private_recipient',
      status: 'active',
    });
    assert.equal(activePrivateCount, 1);

    // Only one of the 5 cookies should succeed on /tasks; the other 4 must be rejected (403)
    const cookies = logins.map((r) =>
      extractCookie(r.headers.get('set-cookie'), 'tasksmanager_shared_session')
    );
    const taskChecks = await Promise.all(
      cookies.map((cookie) =>
        fetch(`${baseUrl}/api/public/recipient/tasks`, {
          headers: { Cookie: cookie },
        })
      )
    );
    const allowedCount = taskChecks.filter((r) => r.status === 200).length;
    const rejectedCount = taskChecks.filter((r) => r.status === 403).length;
    assert.equal(allowedCount, 1);
    assert.equal(rejectedCount, 4);

    // 4. Public session remains independent alongside private session
    const tempToken = temp.shareUrl.split('/status/')[1];
    const pubEx = await fetch(`${baseUrl}/api/public/links/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tempToken }),
    });
    assert.equal(pubEx.status, 200);
    const pubCookie = extractCookie(pubEx.headers.get('set-cookie'), 'tasksmanager_public_session');
    assert.ok(pubCookie);

    const activePublicCount = await SharedSession.countDocuments({
      accessMethod: 'public_link',
      status: 'active',
    });
    assert.equal(activePublicCount, 1);

    // 5. Audit query supports search, q alias, startDate, endDate, and sessionId (before Clear History hides them)
    const activeSession = await SharedSession.findOne({
      recipientId: rec._id,
      status: 'active',
    }).lean();
    assert.ok(activeSession);

    const todayStr = getISTDateKey(new Date()) || new Date().toISOString().slice(0, 10);
    const auditSearchRes = await fetch(
      `${baseUrl}/api/sharing/audit-logs?q=Stage+Six&sessionId=${activeSession._id}&startDate=${todayStr}&endDate=${todayStr}`
    );
    assert.equal(auditSearchRes.status, 200);
    const auditSearchJson = (await auditSearchRes.json()) as { logs: Array<{ _id: string }> };
    assert.ok(auditSearchJson.logs.length >= 1);

    // 6. Clear History never terminates active sessions even with terminateSharedSessions: true
    const clearRes = await fetch(`${baseUrl}/api/sharing/history/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'all', terminateSharedSessions: true }),
    });
    assert.equal(clearRes.status, 200);
    const clearJson = (await clearRes.json()) as { terminatedSessionCount: number };
    assert.equal(clearJson.terminatedSessionCount, 0);

    const activeAfterClear = await SharedSession.countDocuments({ status: 'active' });
    assert.equal(activeAfterClear, 2);

    // 7. AuditOutbox reconciliation flushes pending records idempotently
    await AuditOutbox.create({
      idempotencyKey: 'stage6-outbox-test-key',
      payload: {
        resourceKey: 'workspace:default',
        eventType: 'public_link_visited',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'success',
        ipAddress: '127.0.0.1',
        browser: 'Chrome',
        os: 'Windows',
        device: 'Desktop',
        details: 'Reconciled from outbox',
        timestamp: new Date(),
        idempotencyKey: 'stage6-outbox-test-key',
      },
      status: 'mutation_completed',
      mutationCompletedAt: new Date(),
    });
    const flushed = await reconcileAuditOutbox();
    assert.equal(flushed, 1);
    const reconciledAudit = await SharedAccessAudit.findOne({
      idempotencyKey: 'stage6-outbox-test-key',
    }).lean();
    assert.ok(reconciledAudit);

    // 8. Bulk session revocation revokes all active shared sessions & is idempotent on repeat / zero sessions
    const revokeAllRes = await fetch(`${baseUrl}/api/sharing/sessions/revoke-all`, {
      method: 'POST',
    });
    assert.equal(revokeAllRes.status, 200);
    const revokeAllJson = (await revokeAllRes.json()) as { revokedCount: number };
    assert.equal(revokeAllJson.revokedCount, 2);
    assert.equal(await SharedSession.countDocuments({ status: 'active' }), 0);

    const revokeAllEmptyRes = await fetch(`${baseUrl}/api/sharing/sessions/revoke-all`, {
      method: 'POST',
    });
    assert.equal(revokeAllEmptyRes.status, 200);
    const revokeAllEmptyJson = (await revokeAllEmptyRes.json()) as { revokedCount: number };
    assert.equal(revokeAllEmptyJson.revokedCount, 0);

    // 9. Verify final SharedSession indexes: no cleanupAt_1 TTL, partial unique index present
    const finalSessionIndexes = await SharedSession.collection.indexes();
    assert.equal(
      finalSessionIndexes.some((idx) => idx.name === 'cleanupAt_1'),
      false
    );
    assert.ok(
      finalSessionIndexes.some(
        (idx) =>
          idx.unique === true &&
          idx.partialFilterExpression?.accessMethod === 'private_recipient' &&
          idx.partialFilterExpression?.status === 'active'
      )
    );

    // 10. Failure-injection tests for AuditOutbox lifecycle & reconciliation
    // 10a. Primary audit write failure after mutation -> 'mutation_completed' outbox -> reconciles once without duplicates
    const origCreate = SharedAccessAudit.create.bind(SharedAccessAudit);
    (SharedAccessAudit as unknown as { create: typeof SharedAccessAudit.create }).create = async () => {
      throw new Error('Injected primary audit failure');
    };
    try {
      await recordShareAudit({
        eventType: 'public_link_visited',
        actorType: 'public_visitor',
        accessMethod: 'public_link',
        outcome: 'success',
        details: 'Injected primary failure event',
        idempotencyKey: 'injected-primary-fail-1',
        strict: true,
      });
    } finally {
      (SharedAccessAudit as unknown as { create: typeof SharedAccessAudit.create }).create = origCreate;
    }

    const pendingOutbox = await AuditOutbox.findOne({
      idempotencyKey: 'injected-primary-fail-1',
      status: 'mutation_completed',
    }).lean();
    assert.ok(pendingOutbox);

    const flushedFirst = await reconcileAuditOutbox();
    assert.equal(flushedFirst, 1);
    const flushedSecond = await reconcileAuditOutbox();
    assert.equal(flushedSecond, 0);
    assert.equal(
      await SharedAccessAudit.countDocuments({ idempotencyKey: 'injected-primary-fail-1' }),
      1
    );

    // 10b. Outbox write failure surfaces AuditPersistenceError (503) before mutation
    const origOutboxCreate = AuditOutbox.create.bind(AuditOutbox);
    (AuditOutbox as unknown as { create: typeof AuditOutbox.create }).create = async () => {
      throw new Error('Injected outbox failure');
    };
    try {
      await assert.rejects(
        () =>
          prepareAuditIntent({
            eventType: 'session_revoked',
            actorType: 'owner',
            outcome: 'success',
            details: 'Should fail before mutation',
          }),
        (err: unknown) => err instanceof AuditPersistenceError && err.status === 503
      );
    } finally {
      (AuditOutbox as unknown as { create: typeof AuditOutbox.create }).create = origOutboxCreate;
    }

    // 10c. Crash after prepareAuditIntent BEFORE mutation -> stale 'prepared' moves to 'recovery_required' with ZERO false audit events
    const stalePreparedKey = await prepareAuditIntent({
      eventType: 'session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: 'Crashed before mutation ran',
      idempotencyKey: 'crashed-before-mutation-1',
    });
    assert.ok(stalePreparedKey);
    const reconciledPrepared = await reconcileAuditOutbox(50, 0);
    assert.equal(reconciledPrepared, 0);
    assert.equal(
      await SharedAccessAudit.countDocuments({ idempotencyKey: 'crashed-before-mutation-1' }),
      0
    );
    const recoveryDoc = await AuditOutbox.findOne({ idempotencyKey: 'crashed-before-mutation-1' }).lean();
    assert.equal(recoveryDoc?.status, 'recovery_required');

    // 10d. Cancelled intent after failed mutation produces ZERO audit events
    const cancelledKey = await prepareAuditIntent({
      eventType: 'session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: 'Mutation threw error',
      idempotencyKey: 'cancelled-after-failed-mutation-1',
    });
    await cancelAuditIntent(cancelledKey);
    assert.equal(await reconcileAuditOutbox(50, 0), 0);
    assert.equal(
      await SharedAccessAudit.countDocuments({ idempotencyKey: 'cancelled-after-failed-mutation-1' }),
      0
    );

    // 10e. Crash AFTER markAuditMutationCompleted BEFORE commitAuditIntent -> reconciled cleanly on restart
    const crashAfterMutationKey = await prepareAuditIntent({
      eventType: 'session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: 'Interrupted after mutation completed',
      idempotencyKey: 'crashed-after-mutation-1',
    });
    await markAuditMutationCompleted(crashAfterMutationKey);
    assert.equal(await reconcileAuditOutbox(50, 0), 1);
    assert.equal(
      await SharedAccessAudit.countDocuments({ idempotencyKey: 'crashed-after-mutation-1' }),
      1
    );

    // 10f. Partial bulk revocation failure records accurate partial failure audit & retry revokes remainder
    await SharedSession.create([
      {
        sessionTokenHash: 'partial_hash_1',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        sessionTokenHash: 'partial_hash_2',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);

    const origUpdateMany = SharedSession.updateMany.bind(SharedSession);
    (SharedSession as unknown as { updateMany: typeof SharedSession.updateMany }).updateMany = (async (
      filter: Record<string, unknown>,
      update: Record<string, unknown>
    ) => {
      await SharedSession.updateOne(
        { sessionTokenHash: 'partial_hash_1', status: 'active' },
        update
      );
      throw new Error('Injected partial updateMany interruption');
    }) as unknown as typeof SharedSession.updateMany;

    try {
      const partialRes = await fetch(`${baseUrl}/api/sharing/sessions/revoke-all`, {
        method: 'POST',
      });
      assert.equal(partialRes.status, 500);
    } finally {
      (SharedSession as unknown as { updateMany: typeof SharedSession.updateMany }).updateMany = origUpdateMany;
    }

    const partialAudit = await SharedAccessAudit.findOne({
      eventType: 'session_revoked',
      outcome: 'failure',
      'metadata.partial': true,
    }).lean();
    assert.ok(partialAudit);
    assert.equal((partialAudit.metadata as Record<string, unknown>).revokedCount, 1);
    assert.equal((partialAudit.metadata as Record<string, unknown>).remainingActiveCount, 1);

    // Retry after interruption revokes the remaining 1 active session idempotently
    const retryRevokeRes = await fetch(`${baseUrl}/api/sharing/sessions/revoke-all`, {
      method: 'POST',
    });
    assert.equal(retryRevokeRes.status, 200);
    const retryRevokeJson = (await retryRevokeRes.json()) as { revokedCount: number };
    assert.equal(retryRevokeJson.revokedCount, 1);
    assert.equal(await SharedSession.countDocuments({ status: 'active' }), 0);

    // 10g. Crash immediately AFTER updateMany BEFORE markAuditMutationCompleted -> reconstructed from revocationBatchId
    const crashSessDocs = await SharedSession.create([
      {
        sessionTokenHash: 'crash_after_update_1',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        sessionTokenHash: 'crash_after_update_2',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);
    const crashTargetIds = crashSessDocs.map((s) => String(s._id));
    const batchKeyFull = 'crash-after-updatemany-full-1';
    await prepareAuditIntent({
      eventType: 'session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: 'Bulk session revocation prepared',
      idempotencyKey: batchKeyFull,
      metadata: {
        recoveryKind: 'bulk_session_revoke',
        targetSessionIds: crashTargetIds,
        targetCount: 2,
      },
    });
    // Execute updateMany and simulate process crash before markAuditMutationCompleted
    await SharedSession.updateMany(
      { _id: { $in: crashSessDocs.map((s) => s._id) }, status: 'active' },
      {
        $set: {
          status: 'revoked',
          revokedAt: new Date(),
          loggedOutAt: new Date(),
          revokedReason: 'Crash simulation',
          revocationBatchId: batchKeyFull,
        },
      }
    );

    const recoveredFullCount = await reconcileAuditOutbox(50, 0);
    assert.equal(recoveredFullCount, 1);
    // Repeated reconciliation must not duplicate
    assert.equal(await reconcileAuditOutbox(50, 0), 0);
    assert.equal(await SharedAccessAudit.countDocuments({ idempotencyKey: batchKeyFull }), 1);

    const recoveredFullAudit = await SharedAccessAudit.findOne({ idempotencyKey: batchKeyFull }).lean();
    assert.equal(recoveredFullAudit?.outcome, 'success');
    assert.equal((recoveredFullAudit?.metadata as Record<string, unknown>)?.recoveredFromBatch, true);
    assert.equal((recoveredFullAudit?.metadata as Record<string, unknown>)?.revokedCount, 2);
    assert.equal((recoveredFullAudit?.metadata as Record<string, unknown>)?.partial, false);

    // 10h. Crash during PARTIAL bulk revocation before markAuditMutationCompleted -> reconstructed as partial failure
    const partialCrashDocs = await SharedSession.create([
      {
        sessionTokenHash: 'crash_partial_update_1',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
      {
        sessionTokenHash: 'crash_partial_update_2',
        accessMethod: 'public_link',
        resourceKey: 'workspace:default',
        status: 'active',
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);
    const batchKeyPartial = 'crash-after-updatemany-partial-1';
    await prepareAuditIntent({
      eventType: 'session_revoked',
      actorType: 'owner',
      outcome: 'success',
      details: 'Bulk session revocation prepared',
      idempotencyKey: batchKeyPartial,
      metadata: {
        recoveryKind: 'bulk_session_revoke',
        targetSessionIds: partialCrashDocs.map((s) => String(s._id)),
        targetCount: 2,
      },
    });
    // Simulate only 1 of 2 sessions revoked before crash
    await SharedSession.updateOne(
      { _id: partialCrashDocs[0]._id },
      {
        $set: {
          status: 'revoked',
          revokedAt: new Date(),
          loggedOutAt: new Date(),
          revokedReason: 'Partial crash simulation',
          revocationBatchId: batchKeyPartial,
        },
      }
    );

    const recoveredPartialCount = await reconcileAuditOutbox(50, 0);
    assert.equal(recoveredPartialCount, 1);
    const recoveredPartialAudit = await SharedAccessAudit.findOne({
      idempotencyKey: batchKeyPartial,
    }).lean();
    assert.equal(recoveredPartialAudit?.outcome, 'failure');
    assert.equal((recoveredPartialAudit?.metadata as Record<string, unknown>)?.partial, true);
    assert.equal((recoveredPartialAudit?.metadata as Record<string, unknown>)?.revokedCount, 1);
    assert.equal(
      (recoveredPartialAudit?.metadata as Record<string, unknown>)?.remainingActiveCount,
      1
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  }
});
