import test from 'node:test';
import assert from 'node:assert/strict';
import { Request, Response } from 'express';
import Settings from '../models/Settings';
import { updateSettings } from '../controllers/settingsController';

function mockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: unknown) {
      this.body = data;
      return this;
    },
  };
  return res as Response & { statusCode: number; body: any };
}

test('updateSettings persists theme, notificationPreferences, and securityTimeoutMs and ignores stale timestamps', async (t) => {
  const store: any = {
    theme: 'dark',
    themeUpdatedAt: new Date('2026-12-26T10:00:00.000Z'),
    notificationPreferences: {
      overdueAlerts: true,
      escalationAlerts: true,
      soundAlerts: false,
      dailyDigest: true,
      desktopAlerts: false,
    },
    notificationPreferencesUpdatedAt: new Date('2026-12-26T10:00:00.000Z'),
    securityTimeoutMs: 900000,
    securityTimeoutUpdatedAt: new Date('2026-12-26T10:00:00.000Z'),
    async save() {
      return this;
    },
    toObject() {
      return { ...this };
    },
  };

  t.mock.method(Settings, 'findOne', async () => store);

  // Stale theme update (older timestamp) must NOT overwrite newer theme
  const staleReq = {
    body: {
      theme: 'kanso',
      themeUpdatedAt: Date.parse('2026-12-26T09:59:00.000Z'),
    },
  } as Request;
  const staleRes = mockRes();
  await updateSettings(staleReq, staleRes, (err) => {
    throw err;
  });
  assert.equal(staleRes.body.theme, 'dark');

  // Newer theme, notificationPreferences, and securityTimeoutMs update MUST apply
  const newerTs = Date.now();
  const newerReq = {
    body: {
      theme: 'kanso',
      themeUpdatedAt: newerTs,
      notificationPreferences: { soundAlerts: true, overdueAlerts: false },
      notificationPreferencesUpdatedAt: newerTs,
      securityTimeoutMs: 1800000,
      securityTimeoutUpdatedAt: newerTs,
    },
  } as Request;
  const newerRes = mockRes();
  await updateSettings(newerReq, newerRes, (err) => {
    throw err;
  });

  assert.equal(newerRes.body.theme, 'kanso');
  assert.equal(newerRes.body.notificationPreferences.soundAlerts, true);
  assert.equal(newerRes.body.notificationPreferences.overdueAlerts, false);
  assert.equal(newerRes.body.notificationPreferences.escalationAlerts, true);
  assert.equal(newerRes.body.securityTimeoutMs, 1800000);

  // Invalid theme value must be ignored
  const invalidReq = {
    body: {
      theme: 'neon-invalid',
      themeUpdatedAt: newerTs + 1000,
    },
  } as Request;
  const invalidRes = mockRes();
  await updateSettings(invalidReq, invalidRes, (err) => {
    throw err;
  });
  assert.equal(invalidRes.body.theme, 'kanso');
});
