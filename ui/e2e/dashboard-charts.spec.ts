import { expect, test } from '@playwright/test';

test('dashboard renders native SVG charts from scoped rows, keeps exact KPIs and switches theme', async ({ page }, info) => {
  const width = info.project.name === 'mobile' ? 390 : 1280;
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const employeeId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const user = { id: employeeId, name: 'Chart fixture', userName: 'chart-fixture',
    email: 'chart-fixture@example.invalid', worker: 'TEST', roles: ['Employee','Manager'], changePassword: false };
  const makeReport = (index: number, state: string, created: string, total: string) => ({
    id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0'),
    number: 'TEST-' + index, purpose: 'Chart fixture ' + index, employeeId,
    employeeName: user.name, state, created, updated: created,
    ageDays: 1, total, personal: total, canApprove: false,
  });
  const reports = [
    makeReport(1, 'MANAGER_REVIEW', '2026-01-10T10:00:00Z', '100.10'),
    makeReport(2, 'MANAGER_REVIEW', '2026-02-10T10:00:00Z', '200.20'),
    makeReport(3, 'POSTED', '2026-02-20T10:00:00Z', '300.30'),
  ];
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
  await expect(page.getByRole('heading', { name: 'Privire de ansamblu', exact: true })).toBeVisible();
  const total = page.locator('.lm-kpi').filter({ has: page.getByText('Total deconturi', { exact: true }) });
  await expect(total.locator(':scope > strong')).toHaveText('3');
  const amount = page.locator('.lm-kpi').filter({ has: page.getByText('Valoare totală', { exact: true }) });
  await expect(amount.locator(':scope > strong')).toHaveText('600,60 RON');
  const donut = page.locator('[data-chart-kind="donut"]');
  const bars = page.locator('[data-chart-kind="bar"]');
  await expect(donut.locator('.lm-native-chart')).toBeVisible();
  await expect(bars.locator('.lm-native-chart')).toBeVisible();
  await expect(donut.locator('[data-chart-key="MANAGER_REVIEW"]')).toHaveText('2');
  await expect(donut.locator('[data-chart-key="POSTED"]')).toHaveText('1');
  await expect(bars.locator('[data-chart-key="2026-01"]')).toHaveText('1');
  await expect(bars.locator('[data-chart-key="2026-02"]')).toHaveText('2');
  await expect(bars.locator('svg.lm-native-bar')).toHaveCount(2);
  await expect(donut.locator('[data-chart-center]')).toHaveText('3');
  const month=bars.getByRole('button',{name:/feb.*2026: 2/i});
  await month.focus();
  await page.keyboard.press('Enter');
  await expect(month).toHaveAttribute('aria-pressed','true');
  await expect(bars.locator('.lm-bar-insight')).toContainText('Lună selectată');
  await page.keyboard.press('Escape');
  await expect(month).toHaveAttribute('aria-pressed','false');
  await expect(bars.locator('.lm-bar-insight')).toContainText('Luna cu cele mai multe deconturi');
  await info.attach('dashboard-light-'+info.project.name,{body:await page.locator('.lm-dashboard-charts').screenshot({animations:'disabled'}),contentType:'image/png'});
  await expect(page.locator('.lm-dashboard-charts [class*=apexcharts]')).toHaveCount(0);
  const theme = page.getByTestId('theme-mode');
  await theme.click();
  await theme.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(donut.locator('.lm-native-chart')).toBeVisible();
  await expect(bars.locator('.lm-native-chart')).toBeVisible();
  await expect(donut.locator('[data-chart-key="MANAGER_REVIEW"]')).toHaveText('2');
  await expect(amount.locator(':scope > strong')).toHaveText('600,60 RON');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
  await info.attach('dashboard-dark-'+info.project.name,{body:await page.locator('.lm-dashboard-charts').screenshot({animations:'disabled'}),contentType:'image/png'});
  expect(unexpectedApi).toEqual([]);
});
