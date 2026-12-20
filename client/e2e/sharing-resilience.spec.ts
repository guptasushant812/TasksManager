import { test, expect, Page } from '@playwright/test';

async function initSession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'tasksmanager_session',
      JSON.stringify({
        token: 'e2e_sharing_token',
        loginAt: 1700000000000,
        lastActiveAt: Date.now(),
        timeoutMsSnapshot: 900000,
        passwordUpdatedAt: null,
      })
    );
  });
}

test.describe('SharingPage Data Boundary & Resilience', () => {
  test('renders normally when API returns valid recipient and temporary-link arrays', async ({ page }) => {
    await initSession(page);

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/sharing/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            publicLink: { isEnabled: false, revokedAt: null },
            stats: { activeSessions: 0 },
          }),
        });
      }
      if (path === '/api/sharing/recipients' || path === '/api/sharing/temporary-links') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/sharing');
    await expect(page.getByRole('heading', { name: 'Share & Access Management' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('tab', { name: /Email Recipients 0/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Temporary Links 0/i })).toBeVisible();
    expect(pageErrors).toHaveLength(0);
  });

  test('handles malformed non-array recipients response without uncaught TypeError', async ({ page }) => {
    await initSession(page);

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/sharing/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            publicLink: { isEnabled: false, revokedAt: null },
            stats: { activeSessions: 0 },
          }),
        });
      }
      if (path === '/api/sharing/recipients') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
      }
      if (path === '/api/sharing/temporary-links') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.goto('/sharing');
    await expect(page.getByRole('heading', { name: 'Share & Access Management' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Received an invalid sharing access list response.')).toBeVisible();
    expect(pageErrors).toHaveLength(0);
  });
});
