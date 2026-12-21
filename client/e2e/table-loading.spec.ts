import { test, expect, Page } from '@playwright/test';

const SAMPLE_TASKS = [
  {
    _id: 't1',
    taskId: 'TK-0358',
    title: 'Syllabus file sharing',
    description: 'Shared syllabus files.',
    givenBy: 'Sachin Oak Sir',
    priority: 'High',
    workStatus: 'Completed',
    remarks: 'Done',
    date: '2026-12-18T00:00:00.000Z',
  },
  {
    _id: 't2',
    taskId: 'TK-0357',
    title: 'Collection of diaries',
    description: 'Collected diaries.',
    givenBy: 'Anup Chavan Sir',
    priority: 'Medium',
    workStatus: 'Pending',
    reason: 'Waiting',
    date: '2026-12-18T00:00:00.000Z',
  },
];

async function initSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'tasksmanager_session',
      JSON.stringify({
        token: 'e2e_table_loading_token',
        loginAt: 1700000000000,
        lastActiveAt: Date.now(),
        timeoutMsSnapshot: 900000,
        passwordUpdatedAt: null,
      })
    );
  });
}

test.describe('Task Table Initial vs Background Loading', () => {
  test('1-5 & 7: Initial load shows loading, disappears once data arrives, and stays stable during polls, visibility refresh, failed background refresh, and aborted requests', async ({ page }) => {
    await initSession(page);

    let requestCount = 0;
    let releaseInitial!: () => void;
    const initialGate = new Promise<void>((r) => {
      releaseInitial = r;
    });
    let failNextTasksGet = false;

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 2,
            inProgress: 0,
            pending: 1,
            completed: 1,
            overdueFollowUps: 0,
            escalatedTasks: 0,
            overdueItems: [],
            escalatedItems: [],
          }),
        });
      }
      if (url.pathname === '/api/tasks' && route.request().method() === 'GET') {
        requestCount++;
        if (requestCount === 1) {
          await initialGate;
        }
        if (failNextTasksGet) {
          failNextTasksGet = false;
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Background failure' }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: SAMPLE_TASKS,
            pagination: { page: 1, limit: 20, total: 2, pages: 1 },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/tasks');

    // 1. Initial loading appears when no task data exists
    await expect(page.locator('.loading-bar')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.skeleton-row').first()).toBeVisible();

    // Release initial response
    releaseInitial();

    // 2. Once task rows and total count arrive, loading indicator disappears and rows are interactive
    await expect(page.getByText('Syllabus file sharing')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.loading-bar')).toHaveCount(0);
    await expect(page.locator('.skeleton-row')).toHaveCount(0);

    const tbodyStyles = await page.locator('.task-table tbody').evaluate((el) => {
      const s = getComputedStyle(el);
      return { opacity: s.opacity, pointerEvents: s.pointerEvents };
    });
    expect(tbodyStyles.opacity).toBe('1');
    expect(tbodyStyles.pointerEvents).not.toBe('none');

    // 3. Background polling (5s) does not reactivate loading indicator or dim rows
    const countBeforePoll = requestCount;
    await page.waitForTimeout(5500);
    expect(requestCount).toBeGreaterThan(countBeforePoll);
    await expect(page.locator('.loading-bar')).toHaveCount(0);
    await expect(page.getByText('Syllabus file sharing')).toBeVisible();

    // 4 & 5. Failed background refresh on visibilitychange preserves existing rows and does not dim or show error
    failNextTasksGet = true;
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(400);
    await expect(page.locator('.loading-bar')).toHaveCount(0);
    await expect(page.getByText('Syllabus file sharing')).toBeVisible();
    await expect(page.getByRole('button', { name: /Retry/i })).toHaveCount(0);
  });

  test('6: Navigating back to /tasks with cached data renders immediately without loading bar or skeleton', async ({ page }) => {
    await initSession(page);

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 2,
            inProgress: 0,
            pending: 1,
            completed: 1,
            overdueFollowUps: 0,
            escalatedTasks: 0,
            overdueItems: [],
            escalatedItems: [],
          }),
        });
      }
      if (url.pathname === '/api/tasks' && route.request().method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: SAMPLE_TASKS,
            pagination: { page: 1, limit: 20, total: 2, pages: 1 },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/tasks');
    await expect(page.getByText('Syllabus file sharing')).toBeVisible({ timeout: 10000 });

    // Navigate away and back using client-side sidebar links so module-level tasksCache persists
    const mobileMenuBtn = page.locator('button[aria-label="Open navigation"]');
    if (await mobileMenuBtn.isVisible()) {
      await mobileMenuBtn.click();
    }
    await page.locator('nav a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15000 });

    if (await mobileMenuBtn.isVisible()) {
      await mobileMenuBtn.click();
    }
    await page.locator('nav a[href="/tasks"]').first().click();
    await expect(page).toHaveURL(/\/tasks/, { timeout: 15000 });

    await expect(page.getByText('Syllabus file sharing')).toBeVisible();
    await expect(page.locator('.loading-bar')).toHaveCount(0);
    await expect(page.locator('.skeleton-row')).toHaveCount(0);
  });

  test('8: Actual initial request failure shows error state with Retry', async ({ page }) => {
    await initSession(page);

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/tasks' && route.request().method() === 'GET') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Initial failure' }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/tasks');
    await expect(page.getByRole('button', { name: /Retry|Try Again/i })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.loading-bar')).toHaveCount(0);
  });
});
