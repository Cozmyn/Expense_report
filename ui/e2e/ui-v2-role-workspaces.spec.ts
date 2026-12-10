import { expect, test, type Page } from '@playwright/test';

async function fixture(page: Page, roles: string[]) {
  const calls: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    calls.push(req.method() + ' ' + path);
    if (req.method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: {
        id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Workspace fixture', userName: 'workspace-fixture',
        email: 'workspace@example.invalid', worker: 'TEST', roles, changePassword: false,
      } });
      if (['/api/reports', '/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
    }
    await route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });
  return calls;
}

test('authorized navigation search, reversible desktop rail and mobile navigation', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile';
  const width = mobile ? 390 : 1440;
  await page.setViewportSize({ width, height: 844 });
  const calls = await fixture(page, ['Employee', 'Finance', 'Admin']);
  await page.goto('/dashboard');
  const quick = page.getByRole('region', { name: 'Acces rapid' });
  await expect(quick.getByRole('button')).toHaveCount(4);
  await expect(quick.locator('[data-shortcut-id="finance"]')).toBeVisible();
  await expect(quick.locator('[data-shortcut-id="jobs"]')).toBeVisible();
  const nav = page.locator('#primary-navigation');
  const openMenu = page.getByRole('button', { name: 'Deschide meniul', exact: true });
  const density = page.getByRole('button', { name: 'Meniu compact', exact: true });
  if (mobile) {
    await expect(density).toBeHidden();
    await openMenu.click();
    await expect(page.getByRole('button', { name: 'Închide meniul', exact: true })).toBeFocused();
  }
  const query = nav.getByRole('searchbox', { name: 'Caută în meniu' });
  await query.fill('structura organizationala');
  await expect(nav.getByRole('button', { name: 'Structură organizațională', exact: true })).toBeVisible();
  await expect(nav.locator('[data-nav-id]')).toHaveCount(1);
  await query.fill('NO-MATCH-WORKSPACE');
  await expect(nav.locator('[data-nav-id]')).toHaveCount(0);
  await expect(nav.getByText('Nicio pagină găsită.')).toBeVisible();
  await nav.getByRole('button', { name: 'Șterge filtrul meniului' }).click();
  await expect(query).toBeFocused();
  await expect(nav.getByRole('button', { name: 'Deconturi', exact: true })).toBeVisible();
  if (!mobile) {
    await expect(page.locator('.lm-sidebar')).toHaveCSS('width', '270px');
    await density.click();
    await expect(density).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.lm-sidebar')).toHaveCSS('width', '80px');
    await expect(query).toBeHidden();
    await expect(nav.getByRole('button', { name: 'Deconturi', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('ui-v2-workspace-compact.png'), fullPage: true });
    // The failed trace resolved the second click to aria-pressed=false before
    // activation: screenshot/viewport changes had reset the preference.
    await expect(density).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.lm-sidebar')).toHaveCSS('width', '80px');
    // Exercise a real mobile breakpoint, not a timing workaround.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(density).toBeHidden();
    await openMenu.click();
    await expect(query).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Deconturi', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Închide meniul', exact: true }).click();
    await page.setViewportSize({ width, height: 844 });
    await expect(density).toBeVisible();
    await expect(density).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.lm-sidebar')).toHaveCSS('width', '80px');
    await density.click();
    await expect(density).toHaveAttribute('aria-pressed', 'false');
    await expect(query).toBeVisible();
    // The control remains in the stationary rail, before and after the resize.
    await expect(page.locator('.lm-sidebar').getByRole('button', { name: 'Meniu compact', exact: true })).toBeVisible();
    await density.focus();
    await page.keyboard.press('Space');
    await expect(density).toHaveAttribute('aria-pressed', 'true');
    await expect(density).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(density).toHaveAttribute('aria-pressed', 'false');
    await expect(query).toBeVisible();
  }
  await query.fill('deconturi');
  await nav.getByRole('button', { name: 'Deconturi', exact: true }).click();
  await expect(page).toHaveURL(/\/reports$/);
  if (mobile) await openMenu.click();
  await expect(query).toHaveValue('');
  expect(await nav.locator('[data-nav-id]').count()).toBeGreaterThan(1);
  if (mobile) await page.getByRole('button', { name: 'Închide meniul', exact: true }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(quick).toBeVisible();
  await page.screenshot({ path: info.outputPath('ui-v2-workspace-light.png'), fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: info.outputPath('ui-v2-workspace-dark.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
  expect(calls.every(call => ['GET /api/me','GET /api/reports','GET /api/masters','GET /api/notices'].includes(call))).toBe(true);
});

for (const roles of [['Employee'], ['Employee','Manager'], ['Employee','OcrTrainer'], ['Finance'], ['Admin'], ['Auditor']]) {
  test('quick access preserves role scope: ' + roles.join('+'), async ({ page }, info) => {
    await fixture(page, roles);
    await page.goto('/dashboard');
    const quick = page.locator('.lm-workspace-shortcuts');
    const expected = roles.includes('Finance') ? ['finance','finance-overview','audit','posting']
      : roles.includes('Admin') ? ['finance-overview','jobs','audit','users']
      : roles.includes('Auditor') ? ['finance-overview','audit'] : [];
    await expect(page.locator('#primary-navigation')).toBeAttached();
    const width = info.project.name === 'mobile' ? 390 : 1440;
    await page.setViewportSize({ width, height: 900 });
    const capture = async (label: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
        await page.screenshot({path: info.outputPath(`${label}-${scheme}.png`), fullPage: true, animations: 'disabled'});
      }
      await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    };
    if (!expected.length) {
      await expect(quick).toHaveCount(0);
      if (roles.length === 1) {
        await expect(page.locator('.dashboard-stats .lm-kpi')).toHaveCount(3);
        await expect(page.locator('.lm-dashboard-charts')).toHaveCount(0);
      }
    } else {
      await expect(quick.locator('[data-shortcut-id]')).toHaveCount(expected.length);
      expect(await quick.locator('[data-shortcut-id]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-shortcut-id')))).toEqual(expected);
    }
    await capture('role-'+roles.join('-')+'-dashboard');
    if (expected.length) {
      await quick.locator('[data-shortcut-id="finance-overview"]').click();
      await expect(page).toHaveURL(/\/finance-overview$/);
      await expect(page.getByRole('heading', { name: 'Finance — Status live' })).toBeVisible();
      await capture('role-'+roles.join('-')+'-finance-overview');
    }
  });
}

test('Admin search includes immutable legacy login without changing Worker identity', async ({ page }) => {
  const calls = await fixture(page, ['Admin']);
  const rows = [
    { id: 'legacy-a', name: 'Fictional Employee A', userName: 'legacy-login-a',
      worker: 'WORKER-A', email: 'a@example.invalid', costCenter: 'CC-A',
      active: true, roles: ['Employee'], approvalMode: 'CostCenter' },
    { id: 'legacy-b', name: 'Fictional Employee B', userName: 'legacy-login-b',
      worker: 'WORKER-B', email: 'b@example.invalid', costCenter: 'CC-B',
      active: true, roles: ['Employee'], approvalMode: 'CostCenter' },
  ];
  await page.route('**/api/admin/users', route => {
    calls.push(route.request().method() + ' /api/admin/users');
    return route.request().method() === 'GET'
      ? route.fulfill({ json: rows }) : route.fulfill({ status: 405 });
  });
  await page.route('**/api/configuration/masters', route => {
    calls.push(route.request().method() + ' /api/configuration/masters');
    return route.request().method() === 'GET'
      ? route.fulfill({ json: [] }) : route.fulfill({ status: 405 });
  });
  await page.goto('/dashboard');
  await page.locator('[data-shortcut-id="users"]').click();
  const search = page.getByRole('region', { name: 'Căutare utilizatori' });
  const resultRows = page.locator('.user-account-row');
  await expect(resultRows).toHaveCount(2);
  await search.getByRole('searchbox').fill('legacy-login-a');
  await expect(resultRows).toHaveCount(1);
  await expect(resultRows.first()).toContainText('WORKER-A');
  await expect(search.getByRole('status')).toContainText('1 din 2');
  await search.getByRole('button', { name: 'Resetează filtrele' }).click();
  await expect(resultRows).toHaveCount(2);
  await search.getByRole('searchbox').fill('WORKER-B');
  await expect(resultRows).toHaveCount(1);
  await expect(resultRows.first()).toContainText('Fictional Employee B');
  expect(calls.every(call => call.startsWith('GET '))).toBe(true);
});
