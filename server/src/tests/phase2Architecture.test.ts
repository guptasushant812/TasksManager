import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { getISTDateKey, toISTISOString } from '../utils/istDate';
import {
  ShareDateValidationError,
  addDurationInIST,
  calculateAccessWindow,
  calculateExtendedExpiration,
  getEffectiveRecipientStatus,
} from '../utils/shareDates';
import {
  ShareConfigError,
  decryptPublicToken,
  encryptPublicToken,
  generatePinSalt,
  generatePublicShareToken,
  generateSecurePin,
  hashPublicToken,
  hashRecipientPin,
  hashSharedSessionToken,
  maskTokenPreview,
  verifyRecipientPin,
} from '../utils/security';
import { maskIpAddress, sanitizeAuditMetadata } from '../services/shareAccessService';
import PublicShareLink from '../models/PublicShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import RateLimitRecord from '../models/RateLimitRecord';
import { sessionValidator } from '../middleware/sessionValidator';

test('istDate converts UTC boundary to exact IST calendar date and ISO string', () => {
  const utcEvening = new Date('2026-12-06T18:45:00.000Z'); // 00:15 AM IST on Dec 7
  assert.equal(getISTDateKey(utcEvening), '2026-12-07');
  assert.equal(toISTISOString(utcEvening), '2026-12-07T00:15:00.000+05:30');
});

test('shareDates handles month-end and leap-year boundary math without overflow', () => {
  const jan31 = new Date('2025-01-31T06:30:00.000Z'); // 12:00 PM IST on Jan 31, 2025
  const plus1MonthNonLeap = addDurationInIST(jan31, 'months', 1);
  assert.equal(getISTDateKey(plus1MonthNonLeap), '2025-02-28');

  const jan31Leap = new Date('2024-01-31T06:30:00.000Z');
  const plus1MonthLeap = addDurationInIST(jan31Leap, 'months', 1);
  assert.equal(getISTDateKey(plus1MonthLeap), '2024-02-29');

  const feb29Leap = new Date('2024-02-29T06:30:00.000Z');
  const plus1Year = addDurationInIST(feb29Leap, 'years', 1);
  assert.equal(getISTDateKey(plus1Year), '2025-02-28');
});

test('shareDates rejects invalid durations and past custom dates', () => {
  const now = new Date('2026-12-06T08:00:00.000Z');

  assert.throws(
    () => calculateAccessWindow({ accessType: 'duration', durationUnit: 'days', durationValue: 0, now }),
    ShareDateValidationError
  );
  assert.throws(
    () => calculateAccessWindow({ accessType: 'duration', durationUnit: 'years', durationValue: 99, now }),
    ShareDateValidationError
  );
  assert.throws(
    () =>
      calculateAccessWindow({
        accessType: 'custom_date',
        customExpiresAt: '2026-12-06T07:59:00.000Z',
        now,
      }),
    ShareDateValidationError
  );

  const existingExp = new Date('2026-12-10T08:00:00.000Z');
  const extended = calculateExtendedExpiration({
    currentExpiresAt: existingExp,
    startsAt: new Date('2026-12-01T08:00:00.000Z'),
    mode: 'duration',
    durationUnit: 'days',
    durationValue: 5,
    now,
  });
  assert.equal(getISTDateKey(extended.expiresAt), '2026-12-15');
});

test('getEffectiveRecipientStatus returns active, expiring_soon, expired, and revoked accurately', () => {
  const now = new Date('2026-12-06T08:00:00.000Z');

  assert.equal(
    getEffectiveRecipientStatus({ status: 'active', expiresAt: new Date('2026-12-10T08:00:00.000Z') }, now),
    'active'
  );
  assert.equal(
    getEffectiveRecipientStatus({ status: 'active', expiresAt: new Date('2026-12-06T20:00:00.000Z') }, now),
    'expiring_soon'
  );
  assert.equal(
    getEffectiveRecipientStatus({ status: 'active', expiresAt: new Date('2026-12-06T07:59:00.000Z') }, now),
    'expired'
  );
  assert.equal(
    getEffectiveRecipientStatus(
      { status: 'revoked', revokedAt: now, expiresAt: new Date('2026-12-10T08:00:00.000Z') },
      now
    ),
    'revoked'
  );
});

test('security generates 4-digit PINs, salted per-recipient HMACs, and domain-separated token hashes', () => {
  process.env.SHARE_SECRET = 'test_share_secret_minimum_32_characters_long';

  for (let i = 0; i < 100; i++) {
    const pin = generateSecurePin();
    assert.match(pin, /^\d{4}$/);
  }

  const saltA = generatePinSalt();
  const saltB = generatePinSalt();
  const hashA = hashRecipientPin('0427', 'rec-1', saltA);
  const hashB = hashRecipientPin('0427', 'rec-2', saltB);

  assert.notEqual(hashA, hashB);
  assert.equal(verifyRecipientPin('0427', 'rec-1', saltA, hashA), true);
  assert.equal(verifyRecipientPin('0428', 'rec-1', saltA, hashA), false);
  assert.equal(verifyRecipientPin('0427', 'rec-2', saltA, hashA), false);

  const rawToken = generatePublicShareToken();
  assert.ok(rawToken.length >= 32);
  assert.equal(maskTokenPreview(rawToken).includes(rawToken), false);

  const encrypted = encryptPublicToken(rawToken);
  assert.equal(decryptPublicToken(encrypted), rawToken);
  assert.equal(decryptPublicToken(`${encrypted}tampered`), null);
  const flippedChar = encrypted.endsWith('0') ? '1' : '0';
  assert.equal(decryptPublicToken(`${encrypted.slice(0, -1)}${flippedChar}`), null);

  assert.notEqual(hashPublicToken(rawToken), hashSharedSessionToken(rawToken));
});

test('security fails closed in production if no share secret is configured', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevShare = process.env.SHARE_SECRET;
  const prevPin = process.env.PIN_SECRET;
  const prevSession = process.env.SESSION_SECRET;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.SHARE_SECRET;
    delete process.env.PIN_SECRET;
    delete process.env.SESSION_SECRET;

    assert.throws(() => hashPublicToken('sample-token'), ShareConfigError);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevShare !== undefined) process.env.SHARE_SECRET = prevShare;
    if (prevPin !== undefined) process.env.PIN_SECRET = prevPin;
    if (prevSession !== undefined) process.env.SESSION_SECRET = prevSession;
  }
});

test('models enforce hidden credential fields, no pinEncrypted, and unique/TTL indexes', () => {
  assert.equal(PublicShareLink.schema.path('tokenHash').options.select, false);
  assert.equal(PublicShareLink.schema.path('tokenCiphertext').options.select, false);

  assert.equal(SharedRecipient.schema.path('pinHash').options.select, false);
  assert.equal(SharedRecipient.schema.path('pinSalt').options.select, false);
  assert.equal(SharedRecipient.schema.path('pinEncrypted'), undefined);

  assert.equal(SharedSession.schema.path('sessionTokenHash').options.select, false);

  const sessionIndexes = SharedSession.schema.indexes();
  assert.ok(!sessionIndexes.some(([fields, opts]) => fields.cleanupAt === 1 && opts.expireAfterSeconds === 0));
  assert.ok(
    sessionIndexes.some(
      ([fields, opts]) =>
        fields.recipientId === 1 &&
        fields.accessMethod === 1 &&
        opts.unique === true &&
        opts.partialFilterExpression?.accessMethod === 'private_recipient' &&
        opts.partialFilterExpression?.status === 'active'
    )
  );

  const rateIndexes = RateLimitRecord.schema.indexes();
  assert.ok(rateIndexes.some(([fields, opts]) => fields.key === 1 && opts.unique === true));
  assert.ok(rateIndexes.some(([fields, opts]) => fields.expiresAt === 1 && opts.expireAfterSeconds === 0));

  const recipientIndexes = SharedRecipient.schema.indexes();
  assert.ok(
    recipientIndexes.some(
      ([fields, opts]) =>
        fields.resourceKey === 1 &&
        fields.email === 1 &&
        opts.unique === true &&
        Boolean(opts.partialFilterExpression)
    )
  );
  assert.ok(SharedAccessAudit.schema.path('outcome'));
});

test('audit sanitizer redacts sensitive keys and masks IP addresses', () => {
  const sanitized = sanitizeAuditMetadata({
    pin: '1234',
    token: 'secret-token',
    sessionToken: 'raw-cookie',
    reason: 'Owner extended access',
    nested: { pinHash: 'abc', unit: 'days' },
  });

  assert.deepEqual(sanitized, {
    pin: '[REDACTED]',
    token: '[REDACTED]',
    sessionToken: '[REDACTED]',
    reason: 'Owner extended access',
    nested: { pinHash: '[REDACTED]', unit: 'days' },
  });

  assert.equal(maskIpAddress('203.0.113.45'), '203.0.113.x');
  assert.equal(maskIpAddress('::ffff:198.51.100.7'), '198.51.100.x');
  assert.equal(maskIpAddress('127.0.0.1'), '127.0.0.1');
});

test('sessionValidator enforces CSRF checks on /api/public mutations while allowing GETs', async () => {
  const createMockRes = () => {
    const state: { statusCode: number; body: any } = { statusCode: 200, body: null };
    return {
      state,
      status(code: number) {
        state.statusCode = code;
        return this;
      },
      json(payload: any) {
        state.body = payload;
        return this;
      },
    };
  };

  let nextCalled = false;
  const evilRes = createMockRes();
  await sessionValidator(
    {
      path: '/public/recipient/verify-pin',
      method: 'POST',
      headers: { origin: 'https://malicious.example.com' },
    } as any,
    evilRes as any,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, false);
  assert.equal(evilRes.state.statusCode, 403);
  assert.equal(evilRes.state.body.error, 'CSRF_BLOCKED');

  let allowedNext = false;
  const goodRes = createMockRes();
  await sessionValidator(
    {
      path: '/public/recipient/verify-pin',
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    } as any,
    goodRes as any,
    () => {
      allowedNext = true;
    }
  );
  assert.equal(allowedNext, true);

  let getNext = false;
  await sessionValidator(
    {
      path: '/public/status/test-token',
      method: 'GET',
      headers: {},
    } as any,
    createMockRes() as any,
    () => {
      getNext = true;
    }
  );
  assert.equal(getNext, true);

  void mongoose;
});
