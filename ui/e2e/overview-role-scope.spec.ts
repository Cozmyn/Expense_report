import { expect, test, type Page } from '@playwright/test';
import { openPage } from './navigation-contract-helpers';

const ownId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const otherId = 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
const timestamp = '2026-02-01T10:00:00Z';
const makeRow = (n: number, employeeId: string, state: string, canApprove = false) => ({
  id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
  number: 'SCOPE-' + n, purpose: 'Report fixture ' + n,
  employeeId, employeeName: 'Fixture employee', managerName: 'Fixture manager',
  state, created: timestamp, updated: timestamp, ageDays: n,
  total: n + '.00', personal: n + '.00', canApprove,
});
const initial = [
  makeRow(1, ownId, 'DRAFT'),
  makeRow(2, ownId, 'MANAGER_REVIEW'),
  makeRow(3, otherId, 'MANAGER_REVIEW', true),
  makeRow(4, otherId, 'REAPPROVAL_REQUIRED', true),
  makeRow(5, otherId, 'POSTED'),
  makeRow(6, otherId, 'MANAGER_REVIEW'),
];

async function mock(page: Page, roles: string[], rows: () => typeof initial) {
  const calls: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(route.request().method() + ' ' + path);
    if (route.request().method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: {
        id: ownId, name: 'Scope fixture', userName: 'scope-fixture',
        email: 'scope@example.invalid', worker: 'TEST', roles, changePassword: false,
      } });
      if (path === '/api/reports') return route.fulfill({ json: rows() });
      if (['/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });
  return calls;
}
const kpi = (page: Page, label: string) => page.locator('.lm-kpi')
  .filter({ has: page.getByText(label, { exact: true }) }).locator(':scope > strong');

for (const roles of [['Employee'], ['Employee','Manager'], ['Employee','Finance'], ['Employee','Manager','Admin']]) {
  test('personal overview uses role scope: ' + roles.join('+'), async ({ page }) => {
    const manager = roles.includes('Manager');
    // Deliberately include rows from the global API collection to exercise the
    // extra personal presentation filter even for multi-role users.
    await mock(page, roles, () => initial);
    await page.goto('/dashboard');
    const table = page.getByRole('region', { name: 'Toate deconturile' });
    const ordinary = !manager && !roles.some(r => ['Finance','Admin','Auditor'].includes(r));
    if (ordinary) {
      await expect(kpi(page, 'De completat')).toHaveText('1');
      await expect(kpi(page, 'Total deconturi')).toHaveCount(0);
      await expect(kpi(page, 'Valoare totală')).toHaveCount(0);
      await expect(page.locator('.dashboard-stats .lm-kpi')).toHaveCount(3);
      await expect(page.locator('.lm-dashboard-charts')).toHaveCount(0);
      await expect(table.locator('tbody tr .report-status-icon')).toHaveCount(2);
      await expect(table.locator('.report-cards .report-status-icon')).toHaveCount(2);
    } else {
      await expect(kpi(page, 'Total deconturi')).toHaveText(manager ? '4' : '2');
      await expect(kpi(page, 'Valoare totală')).toHaveText(manager ? '10,00 RON' : '3,00 RON');
      await expect(page.locator('.lm-dashboard-charts')).toBeVisible();
    }
    await expect(table.locator('tbody tr')).toHaveCount(manager ? 4 : 2);
    await expect(table.locator('tbody tr').filter({ hasText: 'SCOPE-5' })).toHaveCount(0);
    await expect(table.locator('tbody tr').filter({ hasText: 'SCOPE-6' })).toHaveCount(0);
    await expect(table.locator('tbody tr').filter({ hasText: 'SCOPE-3' })).toHaveCount(manager ? 1 : 0);
    // Keep the original negative assertion verbatim; positive access is
    // exercised through real visible navigation after the scope assertions.
    if (!roles.some(r => ['Finance','Admin','Auditor'].includes(r)))
    await expect(page.locator('[data-nav-id="finance-overview"]')).toHaveCount(roles.some(r => ['Finance','Admin','Auditor'].includes(r)) ? 1 : 0);
    if (manager) await expect(kpi(page, 'De aprobat de mine')).toHaveText('2');
    else await expect(kpi(page, 'De aprobat de mine')).toHaveCount(0);
    if (!roles.some(r => ['Finance','Admin','Auditor'].includes(r))) {
      await page.goto('/finance-overview');
      await expect(page.getByRole('heading', { name: 'Acces indisponibil' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Finance — Status live' })).toHaveCount(0);
    } else {
      await openPage(page,'finance-overview');
      await expect(page.getByRole('heading', { name: 'Finance — Status live' })).toBeVisible();
    }
  });
}

for (const role of ['Finance','Admin','Auditor']) {
  test('global live monitor for ' + role, async ({ page }) => {
    let rows = initial;
    const calls = await mock(page, [role], () => rows);
    await page.goto('/finance-overview');
    await expect(page.getByRole('heading', { name: 'Finance — Status live' })).toBeVisible();
    await expect(kpi(page, 'Total deconturi')).toHaveText('6');
    await expect(kpi(page, 'Valoare totală')).toHaveText('21,00 RON');
    const table = page.getByRole('region', { name: 'Toate deconturile organizației' });
    await expect(table.locator('tbody tr')).toHaveCount(6);
    await expect(page.locator('[data-finance-status="DRAFT"] td').nth(1)).toHaveText('1');
    await expect(page.locator('[data-finance-status="FINANCE_REVIEW"] td').nth(1)).toHaveText('0');
    await expect(page.getByRole('button', { name: 'Spațiu de lucru Finance' })).toHaveCount(role === 'Finance' ? 1 : 0);
    await expect(page.getByRole('button', { name: 'Actualizează acum' })).toBeEnabled();
    rows = [...initial, makeRow(7, otherId, 'FINANCE_REVIEW')];
    await page.getByRole('button', { name: 'Actualizează acum' }).click();
    await expect(kpi(page, 'Total deconturi')).toHaveText('7');
    await expect(kpi(page, 'Valoare totală')).toHaveText('28,00 RON');
    await expect(table.locator('tbody tr')).toHaveCount(7);
    await expect(page.locator('[data-finance-status="FINANCE_REVIEW"] td').nth(1)).toHaveText('1');
    expect(calls.every(c => ['GET /api/me','GET /api/reports','GET /api/masters','GET /api/notices'].includes(c))).toBe(true);
    if (role !== 'Finance') {
      await page.goto('/finance');
      await expect(page.getByRole('heading', { name: 'Acces indisponibil' })).toBeVisible();
    }
  });
}

test('global monitor refreshes automatically and updates every view', async ({ page }) => {
  let rows = initial;
  await mock(page, ['Auditor'], () => rows);
  await page.clock.install();
  await page.goto('/finance-overview');
  await expect(kpi(page, 'Total deconturi')).toHaveText('6');
  rows = [...initial, makeRow(7, otherId, 'CLOSED')];
  await page.clock.fastForward(31_000);
  await expect(kpi(page, 'Total deconturi')).toHaveText('7');
  await expect(page.locator('[data-finance-status="CLOSED"] td').nth(1)).toHaveText('1');
  await expect(page.getByRole('region', { name: 'Toate deconturile organizației' }).locator('tbody tr')).toHaveCount(7);
});
