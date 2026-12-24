import { test, expect, Page } from '@playwright/test';

async function seedAuthSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'tasksmanager_session',
      JSON.stringify({
        token: 'e2e_notif_token',
        loginAt: 1700000000000,
        lastActiveAt: Date.now(),
        timeoutMsSnapshot: 900000,
        passwordUpdatedAt: null,
      })
    );
  });
}

test.describe('Notification Center', () => {
  test('deduplicates overlapping alerts, omits Work Snapshot, expands groups, and refreshes cleanly', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await seedAuthSession(page);

    let resolved = false;
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/summary') {
        if (resolved) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              total: 10,
              inProgress: 2,
              pending: 1,
              completed: 7,
              overdueFollowUps: 0,
              escalatedTasks: 0,
              overdueItems: [],
              escalatedItems: [],
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 17,
            inProgress: 10,
            pending: 5,
            completed: 2,
            overdueFollowUps: 6,
            escalatedTasks: 3,
            overdueItems: [
              { _id: '1', taskId: 'TK-0362', title: 'Lab UPS Battery Replacement Approval', priority: 'High', dueDate: null, nextFollowUpDate: '2026-12-23T09:30:00.000Z' },
              { _id: '2', taskId: 'TK-0363', title: 'Semester Exam Hall Seating Plan Verification', priority: 'Medium', dueDate: null, nextFollowUpDate: '2026-12-20T06:30:00.000Z' },
              { _id: '3', taskId: 'TK-0364', title: 'Network Switch Firmware Security Patch', priority: 'High', dueDate: null, nextFollowUpDate: '2026-12-22T04:30:00.000Z' },
              { _id: '4', taskId: 'TK-0365', title: 'Chemistry Lab Fume Hood Duct Inspection', priority: 'Low', dueDate: '2026-12-13T11:30:00.000Z', nextFollowUpDate: null },
              { _id: '5', taskId: 'TK-0369', title: 'Biometric Attendance Terminal Calibration', priority: 'Medium', dueDate: '2026-12-15T11:30:00.000Z', nextFollowUpDate: null },
              { _id: '6', taskId: 'TK-0366', title: 'ERP Attendance Sync Failure Escalation with a very long title that should truncate cleanly', priority: 'High', dueDate: '2026-12-18T12:30:00.000Z', nextFollowUpDate: '2026-12-19T06:30:00.000Z' },
            ],
            escalatedItems: [
              { _id: '6', taskId: 'TK-0366', title: 'ERP Attendance Sync Failure Escalation with a very long title that should truncate cleanly', priority: 'High', followUpCount: 3 },
              { _id: '7', taskId: 'TK-0367', title: 'Library RFID Gate Calibration', priority: 'Medium', followUpCount: 4 },
              { _id: '8', taskId: 'TK-0368', title: 'Department Accreditation SSR Data Compilation', priority: 'High', followUpCount: 3 },
            ],
          }),
        });
      }
      if (url.pathname === '/api/tasks') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 1 } }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/');

    // 6 overdue + 3 escalated with 1 overlap (TK-0366) = 8 unique tasks (not 9)
    const bellBtn = page.locator('.header-notif-btn');
    await expect(bellBtn).toBeVisible();
    await expect(bellBtn.locator('.header-notif-badge')).toHaveText('8');

    await bellBtn.click();
    const dialog = page.getByRole('dialog', { name: 'Notification Center' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('8 Alerts')).toBeVisible();

    // Dashboard duplication removed
    await expect(dialog.getByText('Work Snapshot')).toHaveCount(0);
    await expect(dialog.getByText('Daily Digest')).toHaveCount(0);
    await expect(dialog.getByText(/Active:\s*\d+\s*task/i)).toHaveCount(0);
    await expect(dialog.getByText(/View All Tasks/i)).toHaveCount(0);

    // 3 groups: Overdue & Escalated (1), Overdue Follow-Ups (5), Escalated Tasks (2)
    await expect(dialog.getByRole('heading', { name: 'Overdue & Escalated' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Overdue Follow-Ups' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Escalated Tasks' })).toBeVisible();

    // TK-0366 appears only once
    await expect(dialog.locator('.header-notif-task-id', { hasText: 'TK-0366' })).toHaveCount(1);

    // Overdue Follow-Ups has 5 items -> 2 shown + "Show 3 more" button
    const overdueGroup = dialog.getByRole('region', { name: 'Overdue Follow-Ups' });
    await expect(overdueGroup.locator('.header-notif-task-row')).toHaveCount(2);
    const expandBtn = overdueGroup.getByRole('button', { name: 'Show 3 more' });
    await expandBtn.click();
    await expect(dialog).toBeVisible();
    await expect(overdueGroup.locator('.header-notif-task-row')).toHaveCount(5);

    // Collapse back
    await overdueGroup.getByRole('button', { name: 'Show less' }).click();
    await expect(overdueGroup.locator('.header-notif-task-row')).toHaveCount(2);

    // Check scrolling without horizontal overflow
    const noHorizontalOverflow = await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(noHorizontalOverflow).toBe(true);

    // Refresh when tasks are resolved -> updates to All clear
    resolved = true;
    await dialog.getByRole('button', { name: 'Refresh alerts' }).click();
    await expect(dialog.getByText('All clear')).toBeVisible();
    await expect(dialog.getByText('All tasks & follow-ups on track')).toBeVisible();
    await expect(bellBtn.locator('.header-notif-badge')).toHaveCount(0);

    // Escape closes dialog
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(consoleErrors).toEqual([]);
  });

  test('navigates directly to exact task FollowUpPanel and cleans openTask URL param', async ({ page }) => {
    await seedAuthSession(page);

    const targetTask = {
      _id: 'task-366',
      taskId: 'TK-0366',
      title: 'ERP Attendance Sync Failure Escalation',
      description: '[DUMMY-TEST] Sync failure',
      date: '2026-12-06T03:15:00.000Z',
      dueDate: '2026-12-18T12:30:00.000Z',
      givenBy: 'Principal',
      contactPerson: 'IT Admin',
      priority: 'High',
      workStatus: 'InProgress',
      followUpCount: 3,
      createdAt: '2026-12-06T03:15:00.000Z',
      updatedAt: '2026-12-20T03:15:00.000Z',
    };

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 1,
            inProgress: 1,
            pending: 0,
            completed: 0,
            overdueFollowUps: 1,
            escalatedTasks: 0,
            overdueItems: [
              { _id: 'task-366', taskId: 'TK-0366', title: targetTask.title, priority: 'High', dueDate: targetTask.dueDate, nextFollowUpDate: '2026-12-19T06:30:00.000Z' },
            ],
            escalatedItems: [],
          }),
        });
      }
      if (url.pathname === '/api/tasks') {
        const search = url.searchParams.get('search') || '';
        const list = search === 'TK-0366' ? [targetTask] : [];
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: list, pagination: { page: 1, limit: 20, total: list.length, pages: 1 } }),
        });
      }
      if (url.pathname === '/api/tasks/task-366/follow-ups') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ followUps: [], total: 0 }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/');
    await page.locator('.header-notif-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Notification Center' });
    await dialog.locator('.header-notif-task-row', { hasText: 'TK-0366' }).click();

    await expect(page).toHaveURL(/\/tasks\?/);
    // openTask param is cleaned up after opening FollowUpPanel
    await expect(page).not.toHaveURL(/openTask=/);
    await expect(page.getByText('ERP Attendance Sync Failure Escalation').first()).toBeVisible();
  });

  test('handles single escalated task and invalid openTask gracefully', async ({ page }) => {
    await seedAuthSession(page);

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/summary') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            total: 1,
            inProgress: 1,
            pending: 0,
            completed: 0,
            overdueFollowUps: 0,
            escalatedTasks: 1,
            overdueItems: [],
            escalatedItems: [
              { _id: 'task-367', taskId: 'TK-0367', title: 'Library RFID Gate Calibration', priority: 'Medium', followUpCount: 4 },
            ],
          }),
        });
      }
      if (url.pathname === '/api/tasks') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: [], pagination: { page: 1, limit: 20, total: 0, pages: 1 } }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/tasks?allTime=true&search=TK-9999&openTask=TK-9999');
    await expect(page).not.toHaveURL(/openTask=/);
    await expect(page.getByText(/TK-9999 could not be found/i)).toBeVisible();

    await page.locator('.header-notif-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Notification Center' });
    await expect(dialog.getByText('1 Alert')).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Escalated Tasks' })).toBeVisible();
    await expect(dialog.getByText('Escalated · 4 FUs')).toBeVisible();
  });
});
