import { test, expect } from '@playwright/test';

test.describe('Header Navigation & Actions', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_header_token',
          loginAt: 1700000000000,
          lastActiveAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });

    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 0,
            inProgress: 0,
            pending: 0,
            completed: 0,
            overdueFollowUps: 0,
            escalatedTasks: 0,
            overdueItems: [],
            escalatedItems: [],
          }),
        });
      }
      if (path === '/api/tasks') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: [], pagination: { page: 1, limit: 50, total: 0, pages: 1 } }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });
  });

  test('header components render with proper buttons and actions', async ({ page }) => {
    await page.goto('/');

    // Verify header exists
    const header = page.locator('header.app-header');
    await expect(header).toBeVisible();

    // Verify action buttons
    const shareBtn = page.locator('.header-btn-share');
    await expect(shareBtn).toBeVisible();

    const newTaskBtn = page.locator('#btn-new-task');
    await expect(newTaskBtn).toBeVisible();

    const notifBtn = page.locator('.header-notif-btn');
    await expect(notifBtn).toBeVisible();

    const userBtn = page.locator('.header-user-btn');
    await expect(userBtn).toBeVisible();
  });
});
