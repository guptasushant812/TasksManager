import { test, expect, Page, BrowserContext } from '@playwright/test';

const PRESENCE_TIMEOUT_MS = 5 * 60 * 1000;

interface MockServerState {
  sessions: Map<
    string,
    {
      status: 'active' | 'expired' | 'logged_out';
      lastPresenceAt: number;
      lastActiveAt: number;
      timeoutMsSnapshot: number;
    }
  >;
  presenceCalls: number;
  protectedApiCalls: number;
}

async function attachMockBackend(
  context: BrowserContext,
  state: MockServerState,
  nowFn: () => number
) {
  await context.route('**/api/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const token = req.headers()['x-session-token'] || '';

    if (url.includes('/api/health')) {
      await route.fulfill({ status: 200, json: { status: 'ok' } });
      return;
    }

    if (url.includes('/api/settings/password-status')) {
      await route.fulfill({ status: 200, json: { hasPassword: true } });
      return;
    }

    if (url.includes('/api/settings/verify-password')) {
      const body = req.postDataJSON() || {};
      if (body.password !== '1234') {
        await route.fulfill({
          status: 200,
          json: { valid: false, error: 'Incorrect passcode. Please try again.' },
        });
        return;
      }
      const newToken = `tok_${nowFn()}_${Math.random().toString(36).slice(2, 7)}`;
      const timeoutMsSnapshot = typeof body.timeoutMs === 'number' ? body.timeoutMs : 0;
      const now = nowFn();
      state.sessions.set(newToken, {
        status: 'active',
        lastPresenceAt: now,
        lastActiveAt: now,
        timeoutMsSnapshot,
      });
      await route.fulfill({
        status: 200,
        json: {
          valid: true,
          sessionToken: newToken,
          passwordUpdatedAt: null,
          loginAt: new Date(now).toISOString(),
          timeoutMsSnapshot,
        },
      });
      return;
    }

    if (url.includes('/api/settings/session/lock')) {
      const sess = state.sessions.get(token);
      if (sess) sess.status = 'expired';
      await route.fulfill({ status: 200, json: { success: true } });
      return;
    }

    const sess = state.sessions.get(token);
    if (!sess) {
      await route.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
      return;
    }

    const now = nowFn();
    if (sess.status !== 'active' || now >= sess.lastPresenceAt + PRESENCE_TIMEOUT_MS) {
      sess.status = 'expired';
      await route.fulfill({
        status: 401,
        json: {
          error: 'SESSION_EXPIRED',
          code: 'SESSION_EXPIRED',
          reason: 'presence_timeout',
          expiredAt: sess.lastPresenceAt + PRESENCE_TIMEOUT_MS,
          message: 'Session has expired after being away from TasksManager.',
        },
      });
      return;
    }

    if (url.includes('/api/settings/session/presence')) {
      state.presenceCalls++;
      sess.lastPresenceAt = now;
      await route.fulfill({
        status: 200,
        json: { success: true, lastPresenceAt: now, presenceTimeoutMs: PRESENCE_TIMEOUT_MS },
      });
      return;
    }

    state.protectedApiCalls++;
    if (url.includes('/api/summary')) {
      await route.fulfill({
        status: 200,
        json: {
          inProgress: 1,
          pending: 0,
          completed: 2,
          total: 3,
          overdueFollowUps: 0,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        },
      });
      return;
    }

    if (url.includes('/api/tasks')) {
      await route.fulfill({ status: 200, json: { data: [], total: 0, page: 1, limit: 25 } });
      return;
    }

    await route.fulfill({ status: 200, json: {} });
  });
}

async function unlockInBrowser(page: Page, timeoutMs: number = 0) {
  await page.addInitScript((tMs) => {
    localStorage.setItem('securityConfig', JSON.stringify({ timeoutMs: tMs }));
  }, timeoutMs);
  await page.goto('/');
  await expect(page.locator('#workspace-passcode')).toBeVisible({ timeout: 15000 });
  await page.locator('#workspace-passcode').fill('1234');
  await page.getByRole('button', { name: 'Unlock Workspace' }).click();
  await expect(page.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 10000 });
}

test.describe('Foreground Presence Auto-Lock', () => {
  test('active foreground session with Never (0ms) stays unlocked beyond 5 minutes via 15s heartbeats', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page = await context.newPage();
    await page.clock.install({ time: virtualNow });
    await unlockInBrowser(page, 0);

    for (let i = 0; i < 24; i++) {
      virtualNow += 15_000;
      await page.clock.runFor(15_000);
    }

    await expect(page.locator('#workspace-lock-title')).toHaveCount(0);
    expect(state.presenceCalls).toBeGreaterThanOrEqual(20);
    await context.close();
  });

  test('boundary: 4m59s away remains unlocked; 5m00s locks', async ({ browser }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page = await context.newPage();
    await page.clock.install({ time: virtualNow });
    await unlockInBrowser(page, 0);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true });
      window.dispatchEvent(new Event('blur'));
    });

    virtualNow += 4 * 60 * 1000 + 59 * 1000;
    await page.clock.runFor(4 * 60 * 1000 + 59 * 1000);
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0);

    virtualNow += 1000;
    await page.clock.runFor(1000);
    await expect(page.locator('#workspace-lock-title')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/5 minutes away from TasksManager/i)).toBeVisible();

    await context.close();
  });

  test('return within 4m59s keeps unlocked and resumes heartbeat; >5m01s locks on focus', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page = await context.newPage();
    await page.clock.install({ time: virtualNow });
    await unlockInBrowser(page, 0);

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true });
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });

    virtualNow += 4 * 60 * 1000 + 50 * 1000;
    await page.clock.setFixedTime(virtualNow);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      Object.defineProperty(document, 'hasFocus', { value: () => true, configurable: true });
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0);
    expect(state.presenceCalls).toBeGreaterThanOrEqual(1);

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true });
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
    });

    virtualNow += 5 * 60 * 1000 + 1000;
    await page.clock.setFixedTime(virtualNow);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      Object.defineProperty(document, 'hasFocus', { value: () => true, configurable: true });
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });

    await expect(page.locator('#workspace-lock-title')).toBeVisible({ timeout: 5000 });
    await context.close();
  });

  test('incorrect then correct password verification after automatic presence lock', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page = await context.newPage();
    await page.clock.install({ time: virtualNow });
    await unlockInBrowser(page, 0);

    await page.evaluate(() => {
      Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true });
      window.dispatchEvent(new Event('blur'));
    });
    virtualNow += 5 * 60 * 1000 + 1000;
    await page.clock.runFor(5 * 60 * 1000 + 1000);
    await expect(page.locator('#workspace-lock-title')).toBeVisible();

    await page.locator('#workspace-passcode').fill('9999');
    await page.getByRole('button', { name: 'Unlock Workspace' }).click();
    await expect(page.getByText('Incorrect passcode. Please try again.')).toBeVisible();

    await page.locator('#workspace-passcode').fill('1234');
    await page.getByRole('button', { name: 'Unlock Workspace' }).click();
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 10000 });

    await context.close();
  });

  test('page refresh within 5 minutes stays unlocked; storage tampering cannot bypass backend', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page = await context.newPage();
    await unlockInBrowser(page, 0);

    await page.reload();
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 10000 });

    virtualNow += 6 * 60 * 1000;
    await page.evaluate((freshNow) => {
      const s = JSON.parse(localStorage.getItem('tasksmanager_session') || '{}');
      s.lastPresenceAt = freshNow;
      localStorage.setItem('tasksmanager_session', JSON.stringify(s));
    }, virtualNow);

    await page.reload();
    await expect(page.locator('#workspace-lock-title')).toBeVisible({ timeout: 10000 });

    await context.close();
  });

  test('multi-tab coordination: closing one tab while another stays active keeps workspace unlocked', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const context = await browser.newContext();
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };
    await attachMockBackend(context, state, () => virtualNow);

    const page1 = await context.newPage();
    await unlockInBrowser(page1, 0);

    const page2 = await context.newPage();
    await page2.goto('/');
    await expect(page2.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 10000 });

    await page1.close();
    await expect(page2.locator('#workspace-lock-title')).toHaveCount(0);

    await context.close();
  });

  test('browser close and reopen within 5m vs after 5m using persistent storage state', async ({
    browser,
  }) => {
    let virtualNow = 1_700_000_000_000;
    const state: MockServerState = { sessions: new Map(), presenceCalls: 0, protectedApiCalls: 0 };

    const context1 = await browser.newContext();
    await attachMockBackend(context1, state, () => virtualNow);
    const page1 = await context1.newPage();
    await unlockInBrowser(page1, 0);
    const storageState = await context1.storageState();
    await context1.close();

    virtualNow += 2 * 60 * 1000;
    const context2 = await browser.newContext({ storageState });
    await attachMockBackend(context2, state, () => virtualNow);
    const page2 = await context2.newPage();
    await page2.clock.install({ time: virtualNow });
    await page2.goto('/');
    await expect(page2.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 10000 });
    const storageState2 = await context2.storageState();
    await context2.close();

    virtualNow += 6 * 60 * 1000;
    const context3 = await browser.newContext({ storageState: storageState2 });
    await attachMockBackend(context3, state, () => virtualNow);
    const page3 = await context3.newPage();
    await page3.clock.install({ time: virtualNow });
    await page3.goto('/');
    await expect(page3.locator('#workspace-lock-title')).toBeVisible({ timeout: 10000 });
    await context3.close();
  });
});
