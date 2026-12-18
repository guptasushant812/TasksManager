import { test, expect } from '@playwright/test';

const MOCK_SUMMARY = {
  inProgress: 1,
  pending: 1,
  completed: 1,
  total: 3,
  overdueFollowUps: 0,
  escalatedTasks: 0,
  overdueItems: [],
  escalatedItems: [],
};

test.describe('Phase 4: Completion-Based Polling Lifecycle', () => {
  test('slow summary and task responses do not overlap with a second 5s poll', async ({ page }) => {
    let summaryInFlight = 0;
    let summaryOverlapDetected = false;
    let summaryCalls = 0;

    let tasksInFlight = 0;
    let tasksOverlapDetected = false;
    let tasksCalls = 0;

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase4_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      summaryCalls++;
      summaryInFlight++;
      if (summaryInFlight > 1) summaryOverlapDetected = true;
      // First call takes 5.5s (> 5s interval) to prove no overlapping poll fires
      const delay = summaryCalls === 1 ? 5500 : 50;
      await new Promise((r) => setTimeout(r, delay));
      summaryInFlight--;
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });

    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      tasksCalls++;
      tasksInFlight++;
      if (tasksInFlight > 1) tasksOverlapDetected = true;
      const delay = tasksCalls === 1 ? 5500 : 50;
      await new Promise((r) => setTimeout(r, delay));
      tasksInFlight--;
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    // Wait 6.2s: initial 5.5s request completes, and next poll hasn't even fired yet (5s after completion)
    await page.waitForTimeout(6200);
    expect(summaryOverlapDetected).toBe(false);
    expect(tasksOverlapDetected).toBe(false);
    expect(summaryCalls).toBe(1);
    expect(tasksCalls).toBe(1);
  });

  test('normal 5s polling fires next cycle after completion and stops on workspace lock', async ({ page }) => {
    let summaryCalls = 0;
    let tasksCalls = 0;

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase4_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      summaryCalls++;
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });

    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      tasksCalls++;
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.route('**/api/settings/session/lock', async (route) => {
      await route.fulfill({ status: 200, json: { success: true } });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect.poll(() => summaryCalls, { timeout: 5000 }).toBe(1);
    await expect.poll(() => tasksCalls, { timeout: 5000 }).toBe(1);

    // Wait 5.4s -> second 5s poll should have fired once for each
    await page.waitForTimeout(5400);
    expect(summaryCalls).toBe(2);
    expect(tasksCalls).toBe(2);

    // Lock workspace via User menu -> Lock Workspace
    await page.getByRole('button', { name: 'User menu' }).click();
    await page.getByRole('button', { name: /lock workspace/i }).click();
    await expect(page.locator('#workspace-lock-title')).toBeVisible({ timeout: 3000 });

    const callsAtLockSummary = summaryCalls;
    const callsAtLockTasks = tasksCalls;

    // Wait 5.5s while locked -> zero additional polls
    await page.waitForTimeout(5500);
    expect(summaryCalls).toBe(callsAtLockSummary);
    expect(tasksCalls).toBe(callsAtLockTasks);
  });

  test('tab visibility hidden clears polling and visible resumes without duplicate loops', async ({ page }) => {
    let summaryCalls = 0;

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase4_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      summaryCalls++;
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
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
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect.poll(() => summaryCalls, { timeout: 5000 }).toBe(1);

    // Simulate tab hidden
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // Wait 5.5s while hidden -> no poll should fire
    await page.waitForTimeout(5500);
    expect(summaryCalls).toBe(1);

    // Simulate tab visible again -> immediate fresh poll fires once
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await expect.poll(() => summaryCalls, { timeout: 2000 }).toBe(2);
    // Wait 2s to ensure no duplicate loop was created
    await page.waitForTimeout(2000);
    expect(summaryCalls).toBe(2);
  });
});
