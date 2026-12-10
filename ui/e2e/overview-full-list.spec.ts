import { expect, test } from '@playwright/test';

test('overview starts with KPIs, shows the complete scoped list and filters only on demand', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const employeeId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const user = { id: employeeId, name: 'Overview fixture', userName: 'overview-fixture',
    email: 'overview-fixture@example.invalid', worker: 'TEST', roles: ['Employee', 'Manager'], changePassword: false };
  const reports = Array.from({ length: 19 }, (_, index) => {
    const n = index + 1;
    const timestamp = new Date(Date.UTC(2026, 1, n, 10)).toISOString();
    return {
      id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
      number: 'OV-' + String(n).padStart(2, '0'),
      purpose: 'Expense fixture ' + String(n).padStart(2, '0'),
      employeeId, employeeName: user.name, managerName: 'Manager fixture',
      state: n <= 10 ? 'DRAFT' : n <= 15 ? 'MANAGER_REVIEW' : 'POSTED',
      created: timestamp, updated: timestamp, ageDays: n,
      total: n + '.00', personal: n + '.00', canApprove: false,
    };
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: user });
      if (path === '/api/reports') return route.fulfill({ json: reports });
      if (['/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
    }
    await route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });

  await page.goto('/dashboard');
  const stats = page.locator('.dashboard-stats');
  await expect(stats).toBeVisible();
  expect(await stats.evaluate(el => el.previousElementSibling?.classList.contains('page-heading'))).toBe(true);
  await expect(stats.locator('.lm-kpi')).toHaveCount(6);
  await expect(stats.locator('.lm-kpi').first()).toContainText('Total deconturi');
  const total = stats.locator('.lm-kpi').first().locator(':scope > strong');
  await expect(total).toHaveText('19');
  await expect(page.getByRole('heading', { name: 'Ai un decont de completat' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Alte deconturi începute' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Continuă decontul' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Decont nou' })).toBeVisible();

  const table = page.getByRole('region', { name: 'Toate deconturile' });
  const result = table.locator('.report-list-result');
  const rows = table.locator('tbody tr');
  const cards = table.locator('.report-cards .report-card');
  const status = table.getByRole('combobox', { name: 'Stare', exact: true });
  const search = table.getByRole('textbox', { name: 'Caută deconturi' });
  await expect(result).toHaveText('19 din 19 deconturi afișate');
  await expect(rows).toHaveCount(19);
  await expect(cards).toHaveCount(19);
  await expect(status).toHaveValue('');
  await expect(search).toHaveValue('');
  await status.selectOption('DRAFT');
  await expect(result).toHaveText('10 din 19 deconturi afișate');
  await expect(rows).toHaveCount(10);
  await expect(cards).toHaveCount(10);
  await search.fill('OV-09');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('OV-09');
  await table.getByRole('button', { name: 'Resetează', exact: true }).click();
  await expect(result).toHaveText('19 din 19 deconturi afișate');
  await search.fill('OV-19');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('OV-19');
  await table.getByRole('button', { name: 'Resetează', exact: true }).click();
  await expect(rows).toHaveCount(19);
  await expect(total).toHaveText('19');
  await expect(page.locator('[data-chart-kind="donut"]')).toBeVisible();
  await expect(page.locator('[data-chart-kind="bar"]')).toBeVisible();
});
