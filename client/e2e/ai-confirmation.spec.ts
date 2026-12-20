import { test, expect, Page } from '@playwright/test';

function makeDrafts(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `draft_${i + 1}`,
    title: `Task item ${i + 1}`,
    description: `Detailed work for item ${i + 1}`,
    givenBy: 'HOD Sir',
    contactPerson: '',
    priority: 'Medium',
    workStatus: 'Pending',
    reason: 'Waiting for approval',
    remarks: '',
    inProgressReason: '',
    pendingReason: 'Waiting for approval',
    completedRemarks: '',
    date: '2026-12-20',
    dueDate: '',
  }));
}

interface MockServerOptions {
  draftCount?: number;
  failIndices?: Set<number>;
  missingIdIndices?: Set<number>;
  failAll?: boolean;
}

async function setupMockApi(page: Page, opts: MockServerOptions = {}) {
  const persistedTasks: Array<{ _id: string; taskId: string; title: string; [k: string]: any }> = [];
  let aiDraftState: any = null;
  let summaryFetchCount = 0;
  let tasksFetchCount = 0;
  let postAttemptCount = 0;

  await page.addInitScript(() => {
    localStorage.setItem(
      'tasksmanager_session',
      JSON.stringify({
        token: 'e2e_ai_confirm_token',
        loginAt: 1700000000000,
        lastActiveAt: Date.now(),
        timeoutMsSnapshot: 900000,
        passwordUpdatedAt: null,
      })
    );
  });

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();

    if (path === '/api/settings') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ preferredAiModel: 'auto', activeAiProvider: 'gemini' }) });
    }

    if (path === '/api/summary') {
      summaryFetchCount++;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          total: persistedTasks.length,
          inProgress: 0,
          pending: persistedTasks.length,
          completed: 0,
          overdueFollowUps: 0,
          escalatedTasks: 0,
          overdueItems: [],
          escalatedItems: [],
        }),
      });
    }

    if (path === '/api/tasks/given-by') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(['HOD Sir']) });
    }

    if (path === '/api/sharing/config') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ publicLink: { isEnabled: false }, stats: { activeSessions: 0 } }) });
    }
    if (path === '/api/sharing/recipients' || path === '/api/sharing/temporary-links') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    }

    if (path === '/api/ai-draft/state') {
      if (method === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ draft: aiDraftState }) });
      }
      if (method === 'PUT') {
        const body = req.postDataJSON();
        aiDraftState = body;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, draft: aiDraftState }) });
      }
      if (method === 'DELETE') {
        aiDraftState = null;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
      }
    }

    if (path === '/api/ai-draft/manual-state') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ drafts: [] }) });
    }

    if (path.startsWith('/api/ai-draft/instruction/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ instruction: '' }) });
    }

    if (path === '/api/ai-draft' && method === 'POST') {
      const drafts = makeDrafts(opts.draftCount ?? 1);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ drafts, providerUsed: 'gemini', modelUsed: 'gemini-2.5-flash' }),
      });
    }

    if (path === '/api/tasks' && method === 'GET') {
      tasksFetchCount++;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [...persistedTasks].reverse(),
          pagination: { page: 1, limit: 50, total: persistedTasks.length, pages: 1 },
        }),
      });
    }

    if (path === '/api/tasks' && method === 'POST') {
      const attemptIdx = postAttemptCount++;
      const body = req.postDataJSON();

      if (opts.failAll || opts.failIndices?.has(attemptIdx)) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: `Simulated save failure at index ${attemptIdx}` }),
        });
      }

      if (opts.missingIdIndices?.has(attemptIdx)) {
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ title: body.title }), // malformed: missing taskId
        });
      }

      const idNum = String(persistedTasks.length + 1).padStart(4, '0');
      const created = {
        _id: `mongo_${idNum}`,
        taskId: `TK-${idNum}`,
        ...body,
      };
      persistedTasks.push(created);
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(created),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  return {
    getPersistedTasks: () => persistedTasks,
    getSummaryFetchCount: () => summaryFetchCount,
    getTasksFetchCount: () => tasksFetchCount,
    getAiDraftState: () => aiDraftState,
  };
}

async function openAiAssistantAndGenerate(page: Page, text = 'Create tasks from notes') {
  await page.locator('#btn-new-task').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /AI Assistant/i }).click();
  const textarea = page.locator('#ai-raw-input');
  await expect(textarea).toBeEnabled();
  await textarea.fill(text);
  await page.getByRole('button', { name: /Structure with AI/i }).click();
  await page.getByRole('button', { name: /Yes, Process/i }).click();
  await expect(page.getByRole('button', { name: /Save \d+ Tasks?/i })).toBeVisible();
}

test.describe('AI Assistant Task Confirmation UX', () => {
  test('A1: Full success with 1 task shows singular heading and Done refreshes parent', async ({ page }) => {
    const tracker = await setupMockApi(page, { draftCount: 1 });
    await page.goto('/');

    const summaryBefore = tracker.getSummaryFetchCount();
    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 1 Task/i }).click();

    await expect(page.getByRole('heading', { name: '1 task added successfully' })).toBeVisible();
    await expect(page.getByText('Your task is saved and ready to review in your workspace.')).toBeVisible();
    // Must not render task ID list inside the confirmation modal
    await expect(page.getByRole('dialog').getByText('TK-0001')).toHaveCount(0);
    // Back button hidden on confirmation
    await expect(page.getByRole('button', { name: 'Back to selection' })).toHaveCount(0);

    expect(tracker.getPersistedTasks()).toHaveLength(1);

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(tracker.getSummaryFetchCount()).toBeGreaterThan(summaryBefore);
  });

  test('A2: Full success with 9 tasks shows plural heading and prevents duplicate submit', async ({ page }) => {
    const tracker = await setupMockApi(page, { draftCount: 9 });
    await page.goto('/');

    await openAiAssistantAndGenerate(page);
    const saveBtn = page.getByRole('button', { name: /Save 9 Tasks/i });
    await saveBtn.click();

    await expect(page.getByRole('heading', { name: '9 tasks added successfully' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Your tasks are saved and ready to review in your workspace.')).toBeVisible();
    expect(tracker.getPersistedTasks()).toHaveLength(9);
  });

  test('B & C: Partial success (5 of 9) + safe retry saves remaining 4 without duplicating first 5', async ({ page }) => {
    // Indices 5, 6, 7, 8 fail on first pass (attempts 0..4 succeed, 5..8 fail)
    const tracker = await setupMockApi(page, {
      draftCount: 9,
      failIndices: new Set([5, 6, 7, 8]),
    });
    await page.goto('/');

    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 9 Tasks/i }).click();

    await expect(page.getByRole('heading', { name: 'Partial success' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('5 of 9 tasks were added to your workspace.')).toBeVisible();
    await expect(page.locator('.ai-confirm-metric-value.saved')).toHaveText('5');
    await expect(page.locator('.ai-confirm-metric-value.failed')).toHaveText('4');

    expect(tracker.getPersistedTasks()).toHaveLength(5);

    // Close modal via Close button
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Reopen AI Assistant: only the 4 failed drafts should remain
    await page.locator('#btn-new-task').click();
    await page.getByRole('button', { name: /AI Assistant/i }).click();

    const retrySaveBtn = page.getByRole('button', { name: /Save 4 Tasks/i });
    await expect(retrySaveBtn).toBeVisible({ timeout: 10000 });
    await retrySaveBtn.click();

    await expect(page.getByRole('heading', { name: '4 tasks added successfully' })).toBeVisible({ timeout: 10000 });
    // Total persisted must be 5 + 4 = 9, with unique titles (no duplicates)
    const persisted = tracker.getPersistedTasks();
    expect(persisted).toHaveLength(9);
    const uniqueTitles = new Set(persisted.map((t) => t.title));
    expect(uniqueTitles.size).toBe(9);
  });

  test('D: Complete failure stays on preview, preserves drafts, and allows retry', async ({ page }) => {
    const tracker = await setupMockApi(page, { draftCount: 2, failAll: true });
    await page.goto('/');

    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 2 Tasks/i }).click();

    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/Your drafts are preserved/i);
    await expect(page.getByRole('button', { name: /Save 2 Tasks/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /added successfully|Partial success/i })).toHaveCount(0);
    expect(tracker.getPersistedTasks()).toHaveLength(0);
  });

  test('E: Incomplete backend response (missing taskId) does not fabricate failed count', async ({ page }) => {
    const tracker = await setupMockApi(page, {
      draftCount: 3,
      missingIdIndices: new Set([2]),
    });
    await page.goto('/');

    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 3 Tasks/i }).click();

    await expect(page.getByRole('heading', { name: 'Partial success' })).toBeVisible();
    await expect(page.getByText('2 tasks confirmed saved to your workspace.')).toBeVisible();
    await expect(page.locator('.ai-confirm-summary-card')).toHaveCount(0);
    expect(tracker.getPersistedTasks()).toHaveLength(2);
  });

  test('Modal closure via X and Escape refreshes parent and restores focus', async ({ page }) => {
    const tracker = await setupMockApi(page, { draftCount: 1 });
    await page.goto('/');

    // Test X button
    const summaryBeforeX = tracker.getSummaryFetchCount();
    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 1 Task/i }).click();
    await expect(page.getByRole('heading', { name: '1 task added successfully' })).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(tracker.getSummaryFetchCount()).toBeGreaterThan(summaryBeforeX);

    // Test Escape key + focus restoration
    const summaryBeforeEsc = tracker.getSummaryFetchCount();
    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 1 Task/i }).click();
    await expect(page.getByRole('heading', { name: '1 task added successfully' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(tracker.getSummaryFetchCount()).toBeGreaterThan(summaryBeforeEsc);
    await expect(page.locator('#btn-new-task')).toBeFocused();
  });

  test('Navigation from /sharing via View Tasks opens /tasks with newest tasks visible', async ({ page }) => {
    await setupMockApi(page, { draftCount: 2 });
    await page.goto('/sharing');

    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 2 Tasks/i }).click();
    await expect(page.getByRole('heading', { name: '2 tasks added successfully' })).toBeVisible();

    await page.getByRole('button', { name: /View Tasks/i }).click();
    await expect(page).toHaveURL(/\/tasks\?allTime=true&sort=taskId&order=desc/, { timeout: 15000 });
    await expect(page.getByText('Task item 2')).toBeVisible({ timeout: 15000 });
  });

  test('Accessibility: ARIA dialog semantics, focus trap, and accessible names', async ({ page }) => {
    await setupMockApi(page, { draftCount: 2, failIndices: new Set([1]) });
    await page.goto('/');

    await openAiAssistantAndGenerate(page);
    await page.getByRole('button', { name: /Save 2 Tasks/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-labelledby', 'new-task-modal-title');
    await expect(dialog.locator('[role="status"][aria-live="polite"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close modal' })).toBeVisible();

    // Verify Tab stays inside dialog
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const isInside = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"]');
        return Boolean(dlg && dlg.contains(document.activeElement));
      });
      expect(isInside).toBe(true);
    }
  });

  const viewports = [
    { name: 'Small mobile 320px', width: 320, height: 640 },
    { name: 'Mobile 375px', width: 375, height: 667 },
    { name: 'Short mobile 375x600', width: 375, height: 600 },
    { name: 'Standard mobile 430px', width: 430, height: 800 },
    { name: 'Tablet 768px', width: 768, height: 900 },
    { name: 'Laptop 1024px', width: 1024, height: 768 },
    { name: 'Desktop 1440px', width: 1440, height: 900 },
  ];

  for (const vp of viewports) {
    test(`Responsive layout (${vp.name}) renders partial success without overflow or clipping`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setupMockApi(page, { draftCount: 9, failIndices: new Set([5, 6, 7, 8]) });
      await page.goto('/');

      await openAiAssistantAndGenerate(page);
      await page.getByRole('button', { name: /Save 9 Tasks/i }).click();
      await expect(page.getByRole('heading', { name: 'Partial success' })).toBeVisible({ timeout: 10000 });

      const metrics = await page.evaluate(() => {
        const docOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
        const modal = document.querySelector('.new-task-modal-box') as HTMLElement | null;
        const modalRect = modal?.getBoundingClientRect();
        const closeBtn = document.querySelector('.new-task-close-btn')?.getBoundingClientRect();
        const primaryBtn = document.querySelector('.ai-confirm-btn-primary')?.getBoundingClientRect();
        const secondaryBtn = document.querySelector('.ai-confirm-btn-secondary')?.getBoundingClientRect();
        return {
          docOverflow,
          modalWidthOk: modalRect ? modalRect.width <= window.innerWidth + 1 : false,
          modalHeightOk: modalRect ? modalRect.height <= window.innerHeight + 1 : false,
          closeBtnVisible: closeBtn ? closeBtn.width > 0 && closeBtn.height > 0 : false,
          primaryBtnVisible: primaryBtn ? primaryBtn.width > 0 && primaryBtn.height >= 40 : false,
          secondaryBtnVisible: secondaryBtn ? secondaryBtn.width > 0 && secondaryBtn.height >= 40 : false,
        };
      });

      expect(metrics.docOverflow).toBe(false);
      expect(metrics.modalWidthOk).toBe(true);
      expect(metrics.modalHeightOk).toBe(true);
      expect(metrics.closeBtnVisible).toBe(true);
      expect(metrics.primaryBtnVisible).toBe(true);
      expect(metrics.secondaryBtnVisible).toBe(true);
    });
  }
});
