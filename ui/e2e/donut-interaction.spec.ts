import { expect, test } from '@playwright/test';

test('donut highlights a status without hiding reports or changing totals', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const employeeId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const user = { id: employeeId, name: 'Donut fixture', userName: 'donut-fixture',
    email: 'donut-fixture@example.invalid', worker: 'TEST', roles: ['Employee','Manager'], changePassword: false };
  const reports = ['MANAGER_REVIEW', 'MANAGER_REVIEW', 'POSTED', 'DRAFT'].map((state, index) => ({
    id: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
    number: 'DONUT-' + index, purpose: 'Donut fixture ' + index, employeeId,
    employeeName: user.name, state, created: '2026-02-10T10:00:00Z',
    updated: '2026-02-10T10:00:00Z', ageDays: 1, total: '100.00', personal: '100.00', canApprove: false,
  }));
  const unexpectedApi: string[] = [];
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: user });
      if (path === '/api/reports') return route.fulfill({ json: reports });
      if (['/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
    }
    unexpectedApi.push(req.method() + ' ' + path);
    await route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });

  await page.goto('/dashboard');
  const donut = page.locator('[data-chart-kind="donut"]');
  const plot = donut.locator('.lm-chart-plot');
  const summary = donut.locator('[data-donut-summary]');
  const manager = donut.getByRole('button', { name: /^La manager:/ });
  await expect(plot.locator('.lm-native-chart')).toBeVisible();
  await expect(plot.locator('.lm-native-donut-slice')).toHaveCount(3);
  await expect(summary).toHaveText('4');
  await expect(manager).toHaveAttribute('aria-pressed', 'false');
  await expect(manager.locator('.lm-donut-share')).toContainText('50');
  // Keyboard activation, then a second activation to restore the full view.
  await manager.focus();
  await page.keyboard.press('Enter');
  await expect(manager).toHaveAttribute('aria-pressed', 'true');
  await expect(summary).toHaveText('2');
  await expect(plot).toHaveAttribute('data-highlight-index', '1');
  await expect(plot.locator('[data-slice-index="1"]')).toHaveCSS('opacity', '1');
  await expect(plot.locator('[data-slice-index="0"]')).toHaveCSS('opacity', '0.3');
  await expect(donut.locator('[data-chart-key="POSTED"]')).toHaveText('1');
  await expect(donut.locator('[data-chart-key="DRAFT"]')).toHaveText('1');
  await expect(plot.locator('.lm-native-donut-slice')).toHaveCount(3);
  await page.keyboard.press('Enter');
  await expect(manager).toHaveAttribute('aria-pressed', 'false');
  await expect(summary).toHaveText('4');

  await manager.click();
  await expect(summary).toHaveText('2');
  const theme = page.getByTestId('theme-mode');
  await theme.click();
  await theme.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(plot.locator('.lm-native-chart')).toBeVisible();
  await expect(summary).toHaveText('2');
  await expect(donut.locator('[data-chart-key="MANAGER_REVIEW"]')).toHaveText('2');
  const count = page.locator('.lm-kpi').filter({ has: page.getByText('Total deconturi', { exact: true }) });
  await expect(count.locator(':scope > strong')).toHaveText('4');
  expect(unexpectedApi).toEqual([]);
});
