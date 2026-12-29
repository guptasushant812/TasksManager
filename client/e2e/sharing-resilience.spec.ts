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

async function mockStatefulSharingApis(page: Page) {
  let publicEnabled = false;
  let clearTerminateFlag: boolean | undefined;
  let recipients: Array<Record<string, unknown>> = [];
  let tempLinks: Array<Record<string, unknown>> = [];
  let sessions: Array<Record<string, unknown>> = [
    {
      _id: 'sess-priv-1',
      accessMethod: 'private_recipient',
      recipientId: 'rec-1',
      email: 'priya@example.com',
      device: 'Desktop',
      browser: 'Google Chrome',
      browserVersion: '131.0.0.0',
      os: 'Windows',
      osVersion: '10/11',
      ipAddress: '192.168.1.x',
      status: 'active',
      createdAt: '2026-12-22T10:00:00.000Z',
      createdAtIST: '22 Dec 2026, 03:30 PM IST',
      firstLoginAtIST: '22 Dec 2026, 03:30 PM IST',
      lastActiveAt: '2026-12-22T10:05:00.000Z',
      lastActiveAtIST: '22 Dec 2026, 03:35 PM IST',
      expiresAtIST: '29 Dec 2026, 03:30 PM IST',
      isRemembered: true,
    },
    {
      _id: 'sess-pub-1',
      accessMethod: 'public_link',
      device: 'Mobile',
      browser: 'Apple Safari',
      browserVersion: '18.0',
      os: 'iOS',
      osVersion: '18.0',
      ipAddress: '10.0.0.x',
      status: 'active',
      createdAt: '2026-12-22T11:00:00.000Z',
      createdAtIST: '22 Dec 2026, 04:30 PM IST',
      firstLoginAtIST: '22 Dec 2026, 04:30 PM IST',
      lastActiveAt: '2026-12-22T11:01:00.000Z',
      lastActiveAtIST: '22 Dec 2026, 04:31 PM IST',
      expiresAtIST: '23 Dec 2026, 04:30 PM IST',
      isRemembered: false,
    },
  ];
  let audits: Array<Record<string, unknown>> = [
    {
      _id: 'aud-1',
      eventType: 'pin_verified',
      actorType: 'recipient',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: 'rec-1',
      recipientName: 'Priya Sharma',
      recipientEmail: 'priya@example.com',
      sessionId: 'sess-priv-1',
      device: 'Desktop',
      browser: 'Google Chrome',
      os: 'Windows',
      ipAddress: '192.168.1.x',
      details: 'Successful Access PIN authentication',
      timestampIST: '22 Dec 2026, 03:30 PM IST',
    },
  ];

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    if (path === '/api/sharing/config') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          publicLink: {
            mode: 'lifetime',
            isEnabled: publicEnabled,
            effectiveStatus: publicEnabled ? 'active' : 'disabled',
            isExpired: false,
            shareUrl: publicEnabled ? 'http://localhost:3000/status/pubtoken123' : null,
            revokedAt: null,
          },
          stats: {
            totalRecipients: recipients.length,
            activeRecipients: recipients.filter((r) => r.effectiveStatus === 'active').length,
            activeSessions: sessions.filter((s) => s.accessMethod === 'private_recipient' && s.status === 'active').length,
            activePublicSessions: sessions.filter((s) => s.accessMethod === 'public_link' && s.status === 'active').length,
          },
        }),
      });
    }

    if (path === '/api/sharing/public' && method === 'PUT') {
      const body = route.request().postDataJSON() as { isEnabled: boolean };
      publicEnabled = Boolean(body.isEnabled);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          mode: 'lifetime',
          isEnabled: publicEnabled,
          effectiveStatus: publicEnabled ? 'active' : 'disabled',
          isExpired: false,
          shareUrl: publicEnabled ? 'http://localhost:3000/status/pubtoken123' : null,
          revokedAt: null,
        }),
      });
    }

    if (path === '/api/sharing/temporary-links' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tempLinks) });
    }

    if (path === '/api/sharing/temporary-links' && method === 'POST') {
      const body = route.request().postDataJSON() as { label?: string };
      const created = {
        _id: `temp-${tempLinks.length + 1}`,
        label: body.label || null,
        durationUnit: 'days',
        durationValue: 7,
        startsAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        expiresAtIST: '29 Dec 2026, 05:00 PM IST',
        status: 'active',
        effectiveStatus: 'active',
        isExpired: false,
        visitCount: 0,
        activeSessionCount: 0,
        shareUrl: 'http://localhost:3000/status/temptoken123',
      };
      tempLinks = [created, ...tempLinks];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(created) });
    }

    if (path === '/api/sharing/recipients' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(recipients) });
    }

    if (path === '/api/sharing/recipients' && method === 'POST') {
      const body = route.request().postDataJSON() as { name: string; email: string };
      const created = {
        _id: 'rec-1',
        name: body.name,
        email: body.email,
        portalToken: 'portaltok123',
        accessUrl: 'http://localhost:3000/status/portaltok123',
        status: 'active',
        effectiveStatus: 'active',
        accessType: 'duration',
        startsAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        expiresAtIST: '29 Dec 2026, 05:00 PM IST',
        pinCreatedAt: new Date().toISOString(),
        failedAttempts: 0,
        totalAuthentications: 0,
        totalDashboardVisits: 0,
        activeSessionCount: 1,
        generatedPin: '4829',
        emailDelivery: { status: 'not_configured' },
      };
      recipients = [created];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(created) });
    }

    if (path === '/api/sharing/recipients/rec-1/revoke' && method === 'POST') {
      recipients = recipients.map((r) => ({ ...r, status: 'revoked', effectiveStatus: 'revoked' }));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Revoked' }) });
    }

    if (path === '/api/sharing/recipients/rec-1/hide' && method === 'POST') {
      recipients = [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Hidden' }) });
    }

    if (path === '/api/sharing/sessions' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sessions }) });
    }

    if (path.startsWith('/api/sharing/sessions/') && path.endsWith('/revoke') && method === 'POST') {
      const sid = path.split('/')[4];
      sessions = sessions.filter((s) => s._id !== sid);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Revoked' }) });
    }

    if (path === '/api/sharing/audit-logs' && method === 'GET') {
      const searchParam = url.searchParams.get('search') || '';
      const filtered = searchParam
        ? audits.filter((a) => JSON.stringify(a).toLowerCase().includes(searchParam.toLowerCase()))
        : audits;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          logs: filtered,
          pagination: { page: 1, limit: 20, total: filtered.length, totalPages: 1 },
        }),
      });
    }

    if (path === '/api/sharing/history/clear' && method === 'POST') {
      const body = route.request().postDataJSON() as { terminateSharedSessions?: boolean };
      clearTerminateFlag = body.terminateSharedSessions;
      audits = [];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Cleared', hiddenCount: 1, terminatedSessionCount: 0 }),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  return {
    getClearTerminateFlag: () => clearTerminateFlag,
  };
}

test.describe('SharingPage Validation: Workflows, Security Rules, A11y & Responsive', () => {
  test('complete sharing workflows, explicit Public Sharing confirmation, revoke-before-hide, sessions, and audit history', async ({ page }) => {
    await initSession(page);
    const state = await mockStatefulSharingApis(page);

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/sharing');
    await expect(page.getByRole('heading', { name: 'Share & Access' })).toBeVisible({ timeout: 15000 });

    // 1. Temporary Link while Public Sharing is disabled requires explicit confirmation; Cancel keeps it off
    await page.getByRole('button', { name: /Create Temporary Link/i }).click();
    const createDialog = page.getByRole('dialog', { name: 'Create Temporary Link' });
    await expect(createDialog).toBeVisible();
    await createDialog.getByLabel('Link label (optional)').fill('Client Demo');
    await createDialog.getByRole('button', { name: 'Create Temporary Link' }).click();

    const confirmEnable = page.getByRole('alertdialog', {
      name: 'Enable Public Sharing & Create Temporary Link?',
    });
    await expect(confirmEnable).toBeVisible();
    await confirmEnable.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmEnable).toBeHidden();
    await expect(page.getByRole('switch', { name: /Turn on Public Sharing/i })).toHaveAttribute(
      'aria-checked',
      'false'
    );

    // 2. Confirm activation creates Temporary Link and enables Public Sharing
    await createDialog.getByRole('button', { name: 'Create Temporary Link' }).click();
    await confirmEnable.getByRole('button', { name: 'Enable & Create Link' }).click();
    const tempResultDialog = page.getByRole('dialog', { name: 'Temporary Link: Client Demo' });
    await expect(tempResultDialog).toBeVisible();
    await tempResultDialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('switch', { name: /Turn off Public Sharing/i })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // 3. Create email-restricted recipient and enforce revoke-before-hide in row action menu
    await page.getByRole('button', { name: 'Add Person' }).first().click();
    const addPersonDialog = page.getByRole('dialog', { name: 'Add Person' });
    await addPersonDialog.getByLabel("Person's name").fill('Priya Sharma');
    await addPersonDialog.getByLabel('Email address').fill('priya@example.com');
    await addPersonDialog.getByRole('button', { name: 'Create Access' }).click();
    const recResultDialog = page.getByRole('dialog', { name: 'Access Ready for Priya Sharma' });
    await expect(recResultDialog.getByText('4829')).toBeVisible();
    await recResultDialog.getByRole('button', { name: 'Done' }).click();

    const menuBtn = page.getByRole('button', { name: 'Actions for Priya Sharma' });
    await menuBtn.click();
    await expect(page.getByRole('menuitem', { name: 'Hide from List' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Revoke Access' }).click();
    await page
      .getByRole('alertdialog', { name: 'Revoke access for this person?' })
      .getByRole('button', { name: 'Revoke access' })
      .click();
    await expect(page.getByText('Revoked', { exact: true }).first()).toBeVisible();

    await menuBtn.click();
    await page.getByRole('menuitem', { name: 'Hide from List' }).click();
    await page
      .getByRole('alertdialog', { name: 'Hide Priya Sharma from List?' })
      .getByRole('button', { name: 'Hide Person' })
      .click();
    await expect(page.getByText('priya@example.com')).toHaveCount(0);

    // 4. Active Sessions tab: revoke single session
    await page.getByRole('tab', { name: /^Active Sessions/i }).click();
    await expect(page.getByText('priya@example.com')).toBeVisible();
    await page
      .locator('.share-list-row', { hasText: 'priya@example.com' })
      .getByRole('button', { name: 'Revoke Session' })
      .click();
    await page
      .getByRole('alertdialog', { name: 'Revoke this session?' })
      .getByRole('button', { name: 'Revoke session' })
      .click();
    await expect(page.getByText('priya@example.com')).toHaveCount(0);

    // 5. Activity History tab: inspect event details and Clear History without terminating sessions
    await page.getByRole('tab', { name: /^Activity History/i }).click();
    await expect(page.locator('span', { hasText: 'Recipient signed in' })).toBeVisible();
    await page.getByRole('button', { name: 'Details' }).first().click();
    const detailsDialog = page.getByRole('dialog', { name: 'Recipient signed in' });
    await expect(detailsDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(detailsDialog).toBeHidden();

    await page.getByRole('button', { name: 'Clear History' }).click();
    await page
      .getByRole('alertdialog', { name: 'Clear Activity History?' })
      .getByRole('button', { name: 'Clear History' })
      .click();
    expect(state.getClearTerminateFlag()).toBe(false);
    expect(pageErrors).toHaveLength(0);
  });

  test('keyboard navigation, Tab trapping, and responsive viewports (360px, 414px, 768px, 1280px)', async ({ page }) => {
    await initSession(page);
    await mockStatefulSharingApis(page);

    await page.goto('/sharing');
    await expect(page.getByRole('heading', { name: 'Share & Access' })).toBeVisible({ timeout: 15000 });

    const accessTab = page.getByRole('tab', { name: /^Sharing & Access/i });
    const sessionsTab = page.getByRole('tab', { name: /^Active Sessions/i });
    const securityTab = page.getByRole('tab', { name: /^Security/i });
    const activityTab = page.getByRole('tab', { name: /^Activity History/i });

    await accessTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(sessionsTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(securityTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(activityTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(accessTab).toHaveAttribute('aria-selected', 'true');

    const createBtn = page.getByRole('button', { name: /Create Share/i });
    await createBtn.click();
    const dialog = page.getByRole('dialog', { name: 'Create Share' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Tab');
    const focusInsideDialog = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]');
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    expect(focusInsideDialog).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(createBtn).toBeFocused();

    for (const vp of [
      { width: 360, height: 740 },
      { width: 414, height: 896 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(hasOverflow).toBe(false);
    }
  });

  test('handles malformed non-array recipients response without uncaught TypeError', async ({ page }) => {
    await initSession(page);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/sharing/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            publicLink: { isEnabled: false, revokedAt: null },
            stats: { activeSessions: 0, activePublicSessions: 0 },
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

    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/sharing');
    await expect(page.getByRole('heading', { name: 'Share & Access' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Received an invalid sharing access list response.')).toBeVisible();
    expect(pageErrors).toHaveLength(0);
  });
});
