import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { extractClientIp } from '../utils/deviceParser';
import { hashAttachmentAccessToken } from '../utils/security';
import AttachmentAccessToken from '../models/AttachmentAccessToken';
import FollowUpAttachment from '../models/FollowUpAttachment';
import AccessRestriction from '../models/AccessRestriction';
import SharedSession from '../models/SharedSession';
import SecurityIncident from '../models/SecurityIncident';
import AuthSession from '../models/AuthSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import { downloadAttachment } from '../controllers/attachmentController';
import { revokeOtherOwnerSessions } from '../controllers/securityController';
import {
  blockAccessIdentity,
  isIdentityBlocked,
  recordSecurityIncident,
  unblockAccessIdentity,
} from '../services/securityIncidentService';

function mockRes() {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200,
    body: null,
    headers,
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: unknown) {
      this.body = data;
      return this;
    },
    send(data: unknown) {
      this.body = data;
      return this;
    },
  };
  return res as Response & { statusCode: number; body: any; headers: Record<string, string> };
}

test('extractClientIp ignores spoofed X-Forwarded-For headers and uses Express req.ip', () => {
  const fakeReq = {
    ip: '203.0.113.42',
    headers: {
      'x-forwarded-for': '198.51.100.1, 198.51.100.2',
    },
    socket: { remoteAddress: '10.0.0.1' },
  } as unknown as Request;

  assert.equal(extractClientIp(fakeReq), '203.0.113.42');
});

test('downloadAttachment rejects invalid, expired, and revoked tokens and serves valid scoped tokens', async (t) => {
  const attId = new mongoose.Types.ObjectId();
  const validRaw = 'valid_scoped_token_123456';
  const validHash = hashAttachmentAccessToken(validRaw);

  t.mock.method(SharedAccessAudit, 'create', async () => ({}));

  // 1. Invalid token -> 403
  t.mock.method(AttachmentAccessToken, 'findOne', async () => null);
  const badReq = { params: { id: attId.toString() }, query: { token: 'invalid' }, headers: {} } as unknown as Request;
  const badRes = mockRes();
  await downloadAttachment(badReq, badRes, (err) => { throw err; });
  assert.equal(badRes.statusCode, 403);

  // 2. Revoked token -> 403
  t.mock.method(AttachmentAccessToken, 'findOne', async () => ({
    tokenPrefix: 'val...456',
    revokedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  }));
  const revReq = { params: { id: attId.toString() }, query: { token: validRaw }, headers: {} } as unknown as Request;
  const revRes = mockRes();
  await downloadAttachment(revReq, revRes, (err) => { throw err; });
  assert.equal(revRes.statusCode, 403);

  // 3. Expired token -> 403
  t.mock.method(AttachmentAccessToken, 'findOne', async () => ({
    tokenPrefix: 'val...456',
    revokedAt: null,
    expiresAt: new Date(Date.now() - 60_000),
  }));
  const expReq = { params: { id: attId.toString() }, query: { token: validRaw }, headers: {} } as unknown as Request;
  const expRes = mockRes();
  await downloadAttachment(expReq, expRes, (err) => { throw err; });
  assert.equal(expRes.statusCode, 403);

  // 4. Valid token -> 200 and increments accessCount
  let savedAccessCount = 0;
  t.mock.method(AttachmentAccessToken, 'findOne', async (q: any) => {
    if (q.tokenHash !== validHash) return null;
    return {
      tokenPrefix: 'val...456',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      accessCount: 0,
      async save(this: any) {
        savedAccessCount = this.accessCount;
      },
    };
  });
  t.mock.method(FollowUpAttachment, 'findById', async () => ({
    _id: attId,
    originalName: 'proof.pdf',
    mimeType: 'application/pdf',
    data: Buffer.from('PDF'),
  }));
  const okReq = { params: { id: attId.toString() }, query: { token: validRaw }, headers: {} } as unknown as Request;
  const okRes = mockRes();
  await downloadAttachment(okReq, okRes, (err) => { throw err; });
  assert.equal(okRes.statusCode, 200);
  assert.equal(savedAccessCount, 1);
});

test('blockAccessIdentity and unblockAccessIdentity enforce link-specific blocks only', async (t) => {
  const activeRestrictions: any[] = [];
  const tempLinkIdA = new mongoose.Types.ObjectId().toString();
  const tempLinkIdB = new mongoose.Types.ObjectId().toString();

  t.mock.method(AccessRestriction, 'findOne', (q: any) => {
    const match = activeRestrictions.find(
      (r) =>
        r.scopeType === q.scopeType &&
        r.linkId === q.linkId &&
        r.identityType === q.identityType &&
        r.identityValue === q.identityValue &&
        r.isActive === true
    );
    if (q.scopeType && typeof q.linkId === 'string') {
      return {
        select: () => ({ lean: async () => match || null }),
        then: (resolve: any) => resolve(match || null),
      } as any;
    }
    return Promise.resolve(match || null);
  });

  t.mock.method(AccessRestriction, 'create', async (doc: any) => {
    const created = { _id: new mongoose.Types.ObjectId(), ...doc };
    activeRestrictions.push(created);
    return created;
  });

  t.mock.method(SharedSession, 'updateMany', async () => ({ modifiedCount: 1 }));

  const { restriction, revokedSessions } = await blockAccessIdentity({
    scopeType: 'temporary_link',
    linkId: tempLinkIdA,
    linkLabel: 'Temp Link A',
    identityType: 'visitor_hash',
    identityValue: 'visitor_abc',
    identityDisplay: 'Visitor #visitor_',
    reason: 'Abuse on Link A',
  });

  assert.equal(revokedSessions, 1);
  const blockedOnA = await isIdentityBlocked({
    scopeType: 'temporary_link',
    linkId: tempLinkIdA,
    identityType: 'visitor_hash',
    identityValue: 'visitor_abc',
  });
  const blockedOnB = await isIdentityBlocked({
    scopeType: 'temporary_link',
    linkId: tempLinkIdB,
    identityType: 'visitor_hash',
    identityValue: 'visitor_abc',
  });

  assert.ok(blockedOnA);
  assert.equal(blockedOnB, null);

  // Unblock
  t.mock.method(AccessRestriction, 'findById', async () => ({
    ...restriction,
    isActive: true,
    async save(this: any) {
      restriction.isActive = this.isActive;
    },
  }));
  const unblocked = await unblockAccessIdentity(String(restriction._id), 'Resolved');
  assert.equal(unblocked?.isActive, false);
});

test('recordSecurityIncident groups repeated attempts into a single incident', async (t) => {
  let stored: any = null;
  t.mock.method(SecurityIncident, 'findOne', async () => stored);
  t.mock.method(SecurityIncident, 'create', async (doc: any) => {
    stored = {
      ...doc,
      async save() {
        return this;
      },
    };
    return stored;
  });

  await recordSecurityIncident({
    incidentKey: 'pin_locked:user@example.com',
    riskLevel: 'high',
    category: 'failed_pin_attempts',
    title: 'Repeated failed PIN attempts',
    summary: '5 failed attempts',
    evidence: 'IP 203.0.113.x',
    affectedScope: 'private_recipient',
  });

  await recordSecurityIncident({
    incidentKey: 'pin_locked:user@example.com',
    riskLevel: 'high',
    category: 'failed_pin_attempts',
    title: 'Repeated failed PIN attempts',
    summary: '6 failed attempts',
    evidence: 'IP 203.0.113.x',
    affectedScope: 'private_recipient',
  });

  assert.equal(stored.attemptCount, 2);
});

test('revokeOtherOwnerSessions preserves current session and revokes others', async (t) => {
  let capturedFilter: any = null;
  t.mock.method(AuthSession, 'find', () => ({
    lean: async () => [{ sessionToken: 'other_token_1' }],
  }));
  t.mock.method(AuthSession, 'updateMany', async (filter: any) => {
    capturedFilter = filter;
    return { modifiedCount: 1 };
  });
  t.mock.method(SharedAccessAudit, 'create', async () => ({}));

  const req = {
    headers: { 'x-session-token': 'current_owner_token' },
  } as unknown as Request;
  const res = mockRes();

  await revokeOtherOwnerSessions(req, res, (err) => { throw err; });
  assert.equal(res.body.success, true);
  assert.equal(res.body.revokedCount, 1);
  assert.deepEqual(capturedFilter.sessionToken, { $ne: 'current_owner_token' });
});
