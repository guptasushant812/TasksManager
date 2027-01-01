import { test, expect } from '@playwright/test';

test.describe('TaskScopeNav Active States & Month/Year Selection', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      await route.fulfill({ status: 200, json: {} });
    });
    await page.route('**/api/summary*', async (route) => {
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
      await route.fulfill({
        status: 200,
        json: { data: [], pagination: { page: 1, limit: 50, total: 0, pages: 1 } },
      });
    });
    await page.route('**/api/settings/session/presence', async (route) => {
      await route.fulfill({ status: 200, json: { success: true } });
    });

    await page.addInitScript(() => {
      localStorage.setItem(
        'tasksmanager_session',
        JSON.stringify({
          token: 'e2e_test_scope_token',
          loginAt: Date.now(),
          lastActiveAt: Date.now(),
          lastPresenceAt: Date.now(),
          timeoutMsSnapshot: 900000,
          passwordUpdatedAt: null,
        })
      );
    });
  });

  test('month and year dropdowns keep All Years when picking a month and show accurate active states', async ({
    page,
  }) => {
    await page.goto('/');

    const thisMonthBtn = page.getByRole('button', { name: 'This Month', exact: true });
    const allTimeBtn = page.getByRole('button', { name: 'All Time', exact: true });
    const monthDropdown = page.getByRole('button', { name: 'Filter by month' });
    const yearDropdown = page.getByRole('button', { name: 'Filter by year' });

    await expect(thisMonthBtn).toHaveClass(/active/, { timeout: 10000 });
    await expect(monthDropdown).toBeDisabled();
    await expect(yearDropdown).toBeDisabled();

    // 1. Switch to All Time
    await allTimeBtn.click();
    await expect(allTimeBtn).toHaveClass(/active/);
    await expect(thisMonthBtn).not.toHaveClass(/active/);

    // 2. Select Dec while All Years is selected -> All Time stays active, Dec shows active green color
    await monthDropdown.click();
    await page.getByRole('option', { name: 'Dec' }).click();
    await expect(allTimeBtn).toHaveClass(/active/);
    await expect(thisMonthBtn).not.toHaveClass(/active/);
    await expect(monthDropdown).toHaveClass(/is-filtered/);
    await expect(yearDropdown).not.toHaveClass(/is-filtered/);
    await expect(page.locator('.scope-active-value')).toHaveText('Dec (All Years)');

    // 3. Select 2026 -> All Time stays active, both Dec and 2026 show active green color
    await yearDropdown.click();
    await page.getByRole('option', { name: '2026' }).click();
    await expect(allTimeBtn).toHaveClass(/active/);
    await expect(thisMonthBtn).not.toHaveClass(/active/);
    await expect(monthDropdown).toHaveClass(/is-filtered/);
    await expect(yearDropdown).toHaveClass(/is-filtered/);
    await expect(page.locator('.scope-active-value')).toHaveText('Dec 2026');

    // 4. Switch to All Time, then pick current month WITHOUT picking year -> This Month must NOT activate
    const now = new Date();
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentMonthLabel = shortMonths[now.getMonth()];
    const currentYearLabel = String(now.getFullYear());

    await allTimeBtn.click();
    await expect(allTimeBtn).toHaveClass(/active/);

    await monthDropdown.click();
    await page.getByRole('option', { name: currentMonthLabel }).click();
    await expect(allTimeBtn).toHaveClass(/active/);
    await expect(thisMonthBtn).not.toHaveClass(/active/);
    await expect(monthDropdown).toHaveClass(/is-filtered/);
    await expect(page.locator('.scope-active-value')).toHaveText(`${currentMonthLabel} (All Years)`);

    // 5. Now pick current year -> This Month activates automatically and dropdowns disable
    await yearDropdown.click();
    await page.getByRole('option', { name: currentYearLabel }).click();
    await expect(thisMonthBtn).toHaveClass(/active/);
    await expect(allTimeBtn).not.toHaveClass(/active/);
    await expect(monthDropdown).toBeDisabled();
    await expect(yearDropdown).toBeDisabled();
  });

  test('Month and Year dropdowns do not shift position or flicker when hovered near edges', async ({
    page,
  }) => {
    await page.goto('/');

    const allTimeBtn = page.getByRole('button', { name: 'All Time', exact: true });
    const monthDropdown = page.getByRole('button', { name: 'Filter by month' });
    const yearDropdown = page.getByRole('button', { name: 'Filter by year' });

    await allTimeBtn.click();
    await monthDropdown.click();
    await page.getByRole('option', { name: 'Dec' }).click();
    await yearDropdown.click();
    await page.getByRole('option', { name: '2026' }).click();

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 768, height: 1024 },
      { width: 393, height: 851 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(200);
      for (const dropdown of [monthDropdown, yearDropdown]) {
        await page.mouse.move(0, 0);
        const before = await dropdown.boundingBox();
        expect(before).not.toBeNull();
        // Hover 1px inside bottom-right edge where transform-on-hover would cause jitter
        await page.mouse.move(
          before!.x + before!.width - 1,
          before!.y + before!.height - 1
        );
        await page.waitForTimeout(150);
        const after = await dropdown.boundingBox();
        expect(after).toEqual(before);
      }
    }
  });
});
