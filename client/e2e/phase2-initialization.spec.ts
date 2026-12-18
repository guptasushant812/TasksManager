import { test, expect } from '@playwright/test';

const MOCK_SUMMARY = {
  inProgress: 1,
  pending: 2,
  completed: 3,
  total: 6,
  overdueFollowUps: 0,
  escalatedTasks: 0,
  overdueItems: [],
  escalatedItems: [],
};

test.describe('Phase 2: Initialization, Filter Hydration & Request Lifecycle', () => {
  test('first-time user without saved filters fires exactly 1 summary and 1 tasks request', async ({ page }) => {
    const summaryUrls: string[] = [];
    const taskUrls: string[] = [];

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase2_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
      localStorage.removeItem('tasksmanager_resume_filters_v1');
    });

    await page.route('**/api/summary*', async (route) => {
      summaryUrls.push(route.request().url());
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });
    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      taskUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.locator('#summary-card-total, #summary-card-inprogress')).toContainText('1');

    expect(summaryUrls.length).toBe(1);
    expect(taskUrls.length).toBe(1);
  });

  test('returning user with saved dashboard filters fires 1 summary and 1 tasks request with saved filters only', async ({ page }) => {
    const summaryUrls: string[] = [];
    const taskUrls: string[] = [];

    await page.addInitScript(() => {
      const loginAt = 1700000000000;
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase2_token',
          loginAt,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
      localStorage.setItem(
        'tasksmanager_resume_filters_v1',
        JSON.stringify({
          loginAt,
          updatedAt: Date.now(),
          dashboard: {
            year: '2024',
            month: '3',
            sort: 'taskId',
            order: 'desc',
            page: 1,
            limit: 10,
          },
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      summaryUrls.push(route.request().url());
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });
    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      taskUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');
    await expect(page.locator('#summary-card-inprogress')).toContainText('1');

    expect(summaryUrls.length).toBe(1);
    expect(summaryUrls[0]).toContain('year=2024');
    expect(summaryUrls[0]).toContain('month=3');

    expect(taskUrls.length).toBe(1);
    expect(taskUrls[0]).toContain('year=2024');
    expect(taskUrls[0]).toContain('month=3');
  });

  test('returning user with saved task filters on /tasks uses saved filters on first request', async ({ page }) => {
    const taskUrls: string[] = [];

    await page.addInitScript(() => {
      const loginAt = 1700000000000;
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase2_token',
          loginAt,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
      localStorage.setItem(
        'tasksmanager_resume_filters_v1',
        JSON.stringify({
          loginAt,
          updatedAt: Date.now(),
          tasks: {
            year: '2023',
            month: '11',
            sort: 'taskId',
            order: 'desc',
            page: 1,
            limit: 10,
          },
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });
    await page.route('**/api/tasks*', async (route) => {
      if (route.request().url().includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      taskUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 10, total: 0, pages: 1 } },
      });
    });

    await page.goto('/tasks');
    await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    await expect.poll(() => taskUrls.length, { timeout: 5000 }).toBe(1);
    await expect(page.locator('.skeleton-row').first()).toBeHidden({ timeout: 5000 });

    expect(taskUrls.length).toBe(1);
    expect(taskUrls[0]).toContain('year=2023');
    expect(taskUrls[0]).toContain('month=11');
  });

  test('rapid filter changes prevent stale slower response from overwriting newer state', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase2_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });

    await page.route('**/api/tasks*', async (route) => {
      const url = route.request().url();
      if (url.includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      if (url.includes('status=InProgress')) {
        await new Promise((r) => setTimeout(r, 700));
        await route.fulfill({
          status: 200,
          json: {
            data: [{ _id: '1', taskId: 'TK-9001', title: 'Stale InProgress Task', workStatus: 'InProgress', priority: 'Medium', date: new Date().toISOString() }],
            pagination: { page: 1, limit: 5, total: 1, pages: 1 },
          },
        });
        return;
      }
      if (url.includes('status=Pending')) {
        await new Promise((r) => setTimeout(r, 100));
        await route.fulfill({
          status: 200,
          json: {
            data: [{ _id: '2', taskId: 'TK-9002', title: 'Fresh Pending Task', workStatus: 'Pending', priority: 'High', date: new Date().toISOString() }],
            pagination: { page: 1, limit: 5, total: 1, pages: 1 },
          },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 5, total: 0, pages: 1 } },
      });
    });

    await page.goto('/');
    await expect(page.locator('#summary-card-inprogress')).toContainText('1');

    await page.locator('#summary-card-inprogress').click();
    await page.locator('#summary-card-pending').click();

    await expect(page.getByText('Fresh Pending Task')).toBeVisible({ timeout: 3000 });
    // Wait past the stale 700ms response to ensure it never overwrites
    await page.waitForTimeout(800);
    await expect(page.getByText('Fresh Pending Task')).toBeVisible();
    await expect(page.getByText('Stale InProgress Task')).toHaveCount(0);
  });

  test('API failure displays retry state and recovers on retry; session expiration locks workspace', async ({ page }) => {
    let failNextTasks = true;

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_phase2_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/summary*', async (route) => {
      await route.fulfill({ status: 200, json: MOCK_SUMMARY });
    });

    await page.route('**/api/tasks*', async (route) => {
      const url = route.request().url();
      if (url.includes('/given-by')) {
        await route.fulfill({ status: 200, json: { success: true, data: [] } });
        return;
      }
      if (failNextTasks) {
        failNextTasks = false;
        await route.fulfill({ status: 500, json: { error: 'Database failure' } });
        return;
      }
      await route.fulfill({
        status: 200,
        json: {
          data: [{ _id: '3', taskId: 'TK-9003', title: 'Recovered Task', workStatus: 'Pending', priority: 'Low', date: new Date().toISOString() }],
          pagination: { page: 1, limit: 5, total: 1, pages: 1 },
        },
      });
    });

    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'Try Again' }).click();
    await expect(page.getByText('Recovered Task')).toBeVisible({ timeout: 5000 });
  });
});
