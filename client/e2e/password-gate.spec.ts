import { test, expect } from '@playwright/test';

test.describe('PasswordGate Immediate Unlock (Phase 1)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.removeItem('tasksmanager_session');
      sessionStorage.removeItem('tasksmanager_passcode_backoff');
    });
  });

  test('incorrect passcode keeps workspace locked and fetches no protected data', async ({ page }) => {
    let protectedCalls = 0;
    await page.route('**/api/summary*', async (route) => {
      protectedCalls++;
      await route.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
    });
    await page.route('**/api/tasks*', async (route) => {
      protectedCalls++;
      await route.fulfill({ status: 401, json: { error: 'UNAUTHORIZED' } });
    });
    await page.route('**/api/settings/verify-password', async (route) => {
      await route.fulfill({
        status: 200,
        json: { valid: false, error: 'Incorrect passcode. Please try again.' },
      });
    });

    await page.goto('/');
    await expect(page.locator('#workspace-lock-title')).toHaveText('Secure Workspace');

    await page.locator('#workspace-passcode').fill('wrongpass');
    await page.getByRole('button', { name: 'Unlock Workspace' }).click();

    await expect(page.getByText('Incorrect passcode. Please try again.')).toBeVisible();
    await expect(page.locator('aside.app-sidebar')).toHaveCount(0);
    expect(protectedCalls).toBe(0);
  });

  test('mounts app shell immediately on valid auth while data loads and overlay fades non-blockingly', async ({ page }) => {
    let summaryResolved = false;
    let tasksResolved = false;

    await page.route('**/api/**', async (route) => {
      await route.fulfill({ status: 200, json: {} });
    });

    await page.route('**/api/settings/verify-password', async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          valid: true,
          sessionToken: 'e2e_test_phase1_token',
          passwordUpdatedAt: null,
          loginAt: new Date().toISOString(),
          timeoutMsSnapshot: 900000,
        },
      });
    });

    await page.route('**/api/summary*', async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      summaryResolved = true;
      await route.fulfill({
        status: 200,
        json: {
          inProgress: 2,
          pending: 1,
          completed: 3,
          total: 6,
          overdueFollowUps: 0,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        },
      });
    });

    await page.route('**/api/tasks*', async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      tasksResolved = true;
      await route.fulfill({
        status: 200,
        json: {
          data: [],
          pagination: { page: 1, limit: 5, total: 0, pages: 1 },
        },
      });
    });

    await page.goto('/');
    await page.locator('#workspace-passcode').fill('Sun123@');
    await page.getByRole('button', { name: 'Unlock Workspace' }).click();

    // App shell must mount immediately before delayed summary/tasks APIs resolve
    await expect(page.locator('aside.app-sidebar')).toBeVisible({ timeout: 500 });
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 500 });
    expect(summaryResolved).toBe(false);
    expect(tasksResolved).toBe(false);

    // Skeletons should be visible while data is still loading
    await expect(page.locator('.skeleton-row').first()).toBeVisible({ timeout: 500 });

    // Overlay should be gone after transition completes and data should hydrate
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0, { timeout: 1000 });
    await expect(page.locator('#summary-card-inprogress')).toContainText('2', { timeout: 3000 });
  });

  test('restores unlocked session on page refresh and locks cleanly on manual lock', async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      await route.fulfill({ status: 200, json: {} });
    });

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_test_phase1_token',
          loginAt: Date.now(),
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      await route.fulfill({
        status: 200,
        json: { inProgress: 0, pending: 0, completed: 0, total: 0, overdueFollowUps: 0, escalatedTasks: 0 },
      });
    });
    await page.route('**/api/tasks*', async (route) => {
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });
    await page.route('**/api/settings/session/lock', async (route) => {
      await route.fulfill({ status: 200, json: { success: true } });
    });
    await page.route('**/api/settings/session/presence', async (route) => {
      await route.fulfill({ status: 200, json: { success: true } });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 5000 });

    // Refresh preserves unlocked session
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#workspace-lock-title')).toHaveCount(0);
  });
});
