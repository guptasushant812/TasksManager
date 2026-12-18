import { test, expect } from '@playwright/test';

const SEED_SESSION = () => {
  localStorage.setItem(
    'tasksmanager_session',
    JSON.stringify({
      token: 'e2e_phase3_token',
      loginAt: 1700000000000,
      lastActiveAt: Date.now(),
      timeoutMsSnapshot: 900000,
      passwordUpdatedAt: null,
    })
  );
};

test.describe('Phase 3: Progressive Loading & Dashboard UX', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(SEED_SESSION);
  });

  test('shows skeletons on primary and secondary summary cards while loading, then renders genuine zeros', async ({ page }) => {
    await page.route('**/api/summary*', async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.fulfill({
        status: 200,
        json: {
          inProgress: 0,
          pending: 0,
          completed: 0,
          total: 0,
          overdueFollowUps: 0,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        },
      });
    });
    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');

    // Shell is immediately visible while summary is still loading
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.locator('#summary-card-inprogress .skeleton')).toBeVisible();
    await expect(page.locator('#summary-card-overdue .skeleton')).toBeVisible();
    await expect(page.locator('#summary-card-escalated .skeleton')).toBeVisible();
    await expect(page.locator('#summary-card-overdue')).toContainText('Loading metrics...');

    // After API resolves with genuine zeros, skeletons are gone and zeros render
    await expect(page.locator('#summary-card-inprogress .skeleton')).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator('#summary-card-inprogress')).toContainText('0');
    await expect(page.locator('#summary-card-overdue')).toContainText('0');
    await expect(page.locator('#summary-card-overdue')).toContainText('No overdue items');
  });

  test('summary failure shows error banner and retry without blocking TaskTable; retry prevents duplicate clicks', async ({ page }) => {
    let failSummary = true;
    let summaryCalls = 0;

    await page.route('**/api/summary*', async (route) => {
      summaryCalls++;
      if (failSummary) {
        await route.fulfill({ status: 500, json: { error: 'Summary query failed' } });
        return;
      }
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({
        status: 200,
        json: {
          inProgress: 4,
          pending: 2,
          completed: 1,
          total: 7,
          overdueFollowUps: 1,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        },
      });
    });

    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          data: [
            {
              _id: 't1',
              taskId: 'TK-3001',
              title: 'Independent Task Row',
              workStatus: 'InProgress',
              priority: 'High',
              date: new Date().toISOString(),
            },
          ],
          pagination: { page: 1, limit: 5, total: 1, pages: 1 },
        },
      });
    });

    await page.goto('/');

    // TaskTable loads independently even when summary fails
    await expect(page.getByText('Independent Task Row')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('summary-error-banner')).toBeVisible();
    await expect(page.locator('#summary-card-inprogress')).toContainText('—');
    await expect(page.locator('#summary-card-overdue')).toContainText('—');

    const callsBeforeRetry = summaryCalls;
    failSummary = false;

    const retryBtn = page.getByTestId('summary-error-banner').locator('button');
    await retryBtn.click();
    // Clicking Retry clears the error state immediately and transitions back to skeletons, preventing duplicate clicks
    await expect(page.getByTestId('summary-error-banner')).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator('#summary-card-inprogress')).toContainText('4', { timeout: 3000 });
    await expect(page.locator('#summary-card-overdue')).toContainText('1');
    expect(summaryCalls).toBe(callsBeforeRetry + 1);
  });

  test('background refresh keeps existing values visible without flashing skeletons', async ({ page }) => {
    let callCount = 0;

    await page.route('**/api/summary*', async (route) => {
      callCount++;
      if (callCount > 1) {
        await new Promise((r) => setTimeout(r, 400));
      }
      await route.fulfill({
        status: 200,
        json: {
          inProgress: callCount === 1 ? 5 : 6,
          pending: 1,
          completed: 2,
          total: callCount === 1 ? 8 : 9,
          overdueFollowUps: 0,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        },
      });
    });

    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');
    await expect(page.locator('#summary-card-inprogress')).toContainText('5');

    // Trigger refresh via ScopeBar sync button
    await page.locator('.scope-btn-sync').first().click();
    // Existing value remains visible (no skeleton flash) while refreshing
    await expect(page.locator('#summary-card-inprogress .skeleton')).toHaveCount(0);
    await expect(page.locator('#summary-card-inprogress')).toContainText('6', { timeout: 3000 });
  });
});
