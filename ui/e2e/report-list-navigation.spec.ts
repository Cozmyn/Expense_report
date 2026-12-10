import { expect, test } from '@playwright/test';

test('report list is readable, paginated and route changes start at the top', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile';
  const width = mobile ? 390 : 1440;
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const employeeId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const user = { id: employeeId, name: 'Employee fixture', userName: 'report-fixture',
    email: 'reports@example.invalid', worker: 'TEST', roles: ['Employee', 'Manager'], changePassword: false };
  const reports = Array.from({ length: 23 }, (_, index) => {
    const n = index + 1;
    const timestamp = new Date(Date.UTC(2026, 1, n, 10)).toISOString();
    return {
      id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
      number: 'UX-' + String(n).padStart(2, '0'), purpose: 'Report fixture ' + String(n).padStart(2, '0'),
      employeeId, employeeName: user.name, managerName: 'Manager fixture',
      state: n <= 12 ? 'DRAFT' : 'POSTED', created: timestamp, updated: timestamp, ageDays: n,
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

  await page.goto('/reports');
  const list = page.getByRole('region', { name: 'Lista deconturilor' });
  const result = list.getByRole('status');
  const entries = mobile ? list.locator('.report-card') : list.locator('tbody tr');
  await expect(result).toHaveText('1–10 din 23 deconturi');
  await expect(entries).toHaveCount(10);
  await expect(entries.first()).toContainText('UX-23');
  await expect(entries.first()).toBeVisible();
  await expect(entries.first().locator('.report-status-icon')).toHaveAttribute('data-tone', 'success');
  await page.screenshot({ path: info.outputPath('ui-v2-reports-light.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);

  await list.getByRole('button', { name: 'Următor', exact: true }).click();
  await expect(result).toHaveText('11–20 din 23 deconturi');
  await expect(entries.first()).toContainText('UX-13');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await list.getByRole('button', { name: 'Următor', exact: true }).click();
  await expect(result).toHaveText('21–23 din 23 deconturi');
  await expect(entries).toHaveCount(3);
  await expect(list.getByRole('button', { name: 'Următor', exact: true })).toBeDisabled();

  await list.getByRole('combobox', { name: 'Stare', exact: true }).selectOption('DRAFT');
  await expect(result).toHaveText('1–10 din 12 deconturi · 23 în total');
  await expect(entries.first()).toContainText('UX-12');
  await list.getByRole('textbox', { name: 'Caută deconturi' }).fill('UX-01');
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText('UX-01');
  await expect(entries.first().locator('.report-status-icon')).toHaveAttribute('data-tone', 'neutral');
  await list.getByRole('textbox', { name: 'Caută deconturi' }).fill('NO-MATCH-UI-V2');
  const empty = list.locator('[data-slot="state-panel"]');
  await expect(empty).toBeVisible();
  await expect(empty.getByRole('heading', { name: 'Niciun decont găsit.' })).toBeVisible();
  await expect(empty).toHaveAttribute('data-tone', 'info');
  await expect(empty.locator('.lm-state-icon')).toHaveAttribute('aria-hidden', 'true');
  await page.screenshot({ path: info.outputPath('ui-v2-empty-light.png'), fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(empty).toBeVisible();
  await page.screenshot({ path: info.outputPath('ui-v2-empty-dark.png'), fullPage: true });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await list.getByRole('button', { name: 'Resetează', exact: true }).click();
  await expect(result).toHaveText('1–10 din 23 deconturi');
  await expect(entries.first()).toContainText('UX-23');
  await list.getByRole('combobox', { name: 'Ordonează deconturile' }).selectOption('amount-low');
  await expect(entries.first()).toContainText('UX-01');
  await list.getByRole('button', { name: 'Resetează', exact: true }).click();

  const scrollDown = async () => {
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  };
  const go = async (label: string, url: RegExp) => {
    if (mobile) await page.getByRole('button', { name: 'Deschide meniul', exact: true }).click();
    await page.locator('#primary-navigation').getByRole('button', { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  };
  await scrollDown();
  await go('Aprobări', /\/approvals$/);
  await expect(page.getByRole('heading', { name: 'Aprobări', exact: true })).toBeVisible();
  await scrollDown();
  await go('Deconturi', /\/reports$/);
  await expect(result).toHaveText('1–10 din 23 deconturi');
  await scrollDown();
  await page.goBack();
  await expect(page).toHaveURL(/\/approvals$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await scrollDown();
  await page.goForward();
  await expect(page).toHaveURL(/\/reports$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
