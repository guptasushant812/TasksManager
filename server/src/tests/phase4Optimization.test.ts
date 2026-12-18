import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { hashPassword, verifyPassword } from '../utils/security';

test('verifyPassword validates scrypt hashes and rejects invalid inputs', async () => {
  const hash = hashPassword('Sun123@');
  assert.ok(hash.startsWith('scrypt:'));

  assert.equal(await verifyPassword('Sun123@', hash), true);
  assert.equal(await verifyPassword('  Sun123@  ', hash), true);
  assert.equal(await verifyPassword('WrongPass', hash), false);
  assert.equal(await verifyPassword('', hash), false);
  assert.equal(await verifyPassword('Sun123@', ''), false);
  assert.equal(await verifyPassword('Sun123@', 'scrypt:onlytwo'), false);
  assert.equal(await verifyPassword('Sun123@', 'scrypt:salt:abc'), false);
  assert.equal(await verifyPassword('Sun123@', 'scrypt:salt:zzzz'), false);
});

test('verifyPassword preserves legacy SHA-256 hash compatibility', async () => {
  const legacyHash = crypto
    .createHash('sha256')
    .update('tasksmanager_salt_LegacyPass1!')
    .digest('hex');

  assert.equal(await verifyPassword('LegacyPass1!', legacyHash), true);
  assert.equal(await verifyPassword('WrongLegacy', legacyHash), false);
  assert.equal(await verifyPassword('LegacyPass1!', 'not-valid-hex!'), false);
});

test('verifyPassword handles concurrent verifications safely under semaphore limit', async () => {
  const hash = hashPassword('ConcurrentTest1!');
  const results = await Promise.all([
    verifyPassword('ConcurrentTest1!', hash),
    verifyPassword('ConcurrentTest1!', hash),
    verifyPassword('Wrong1', hash),
    verifyPassword('ConcurrentTest1!', hash),
    verifyPassword('Wrong2', hash),
    verifyPassword('ConcurrentTest1!', hash),
  ]);

  assert.deepEqual(results, [true, true, false, true, false, true]);
});
