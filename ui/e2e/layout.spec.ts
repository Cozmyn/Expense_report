import { expect, test } from '@playwright/test';

test('workspace shell preserves role navigation, mobile focus, local icons and profile controls', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile';
  const width = mobile ? 390 : 1280;
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const externalIconRequests: string[] = [];
  await page.route(/https?:\/\/(?:api\.iconify\.design|api\.simplesvg\.com|api\.unisvg\.com)\//, async route => {
    externalIconRequests.push(route.request().url());
    await route.abort();
  });
  // This is a presentation-only fixture; no real user or business records are changed.
  const user = {
    id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    name: 'UI Test Employee', userName: 'ui-test', email: 'ui-test@example.invalid',
    worker: 'TEST', roles: ['Employee'], changePassword: false,
  };
  const unexpectedApi: string[] = [];
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: user });
      if (['/api/reports', '/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
    }
    unexpectedApi.push(req.method() + ' ' + path);
    await route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });

  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Privire de ansamblu', exact: true })).toBeVisible();
  const nav = page.locator('#primary-navigation');
  const openMenu = page.getByRole('button', { name: 'Deschide meniul', exact: true });
  const closeMenu = page.getByRole('button', { name: 'Închide meniul', exact: true });
  if (mobile) {
    await expect(nav).toBeHidden();
    await openMenu.click();
    await expect(closeMenu).toBeFocused();
    await expect(openMenu).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Privire de ansamblu', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Utilizatori și acces', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Finance', exact: true })).toHaveCount(0);
  await expect(nav.locator('.lm-nav-icon svg')).toHaveCount(4);
  expect(await nav.getByRole('button', { name: 'Deconturi', exact: true }).evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(18);
  if (!mobile) {
    expect(await page.locator('.lm-sidebar').evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(270, 0);
  }
  if (mobile) {
    await page.keyboard.press('Escape');
    await expect(openMenu).toBeFocused();
    await expect(nav).toBeHidden();
    await expect(openMenu).toHaveAttribute('aria-expanded', 'false');
    await openMenu.click();
    await expect(closeMenu).toBeFocused();
    await closeMenu.click();
    await expect(openMenu).toBeFocused();
    await expect(nav).toBeHidden();
    await expect(openMenu).toHaveAttribute('aria-expanded', 'false');

    // A real touch activation must have the same focus behavior as a click.
    // Check both the reduced-motion and normal-motion presentation paths.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openMenu.tap();
    await expect(closeMenu).toBeFocused();
    await expect(openMenu).toHaveAttribute('aria-expanded', 'true');
    await closeMenu.tap();
    await expect(openMenu).toBeFocused();
    await expect(nav).toBeHidden();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openMenu.click();
    await expect(closeMenu).toBeFocused();
  }
  await nav.getByRole('button', { name: 'Deconturi', exact: true }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(page.getByRole('heading', { name: 'Deconturi', exact: true })).toBeVisible();
  await expect(page.locator('.lm-breadcrumb strong')).toHaveText('Deconturi');
  if (mobile) await expect(nav).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Privire de ansamblu', exact: true })).toBeVisible();
  const notifications = page.getByRole('button', { name: 'Notificări', exact: true });
  await notifications.click();
  await expect(page.locator('#notification-list')).toBeVisible();
  await expect(notifications).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Închide notificările', exact: true }).click();
  await expect(page.locator('#notification-list')).toHaveCount(0);
  await expect(notifications).toHaveAttribute('aria-expanded', 'false');
  const theme = page.getByTestId('theme-mode');
  await theme.click(); // system -> light
  await theme.click(); // light -> dark
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('banner').getByRole('button', { name: 'Profilul meu', exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Profilul meu', exact: true })).toBeVisible();
  await expect(page.locator('.lm-profile-layout')).toBeVisible();
  await page.getByLabel('Limba interfeței', { exact: true }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible();
  await expect(page.getByLabel('Current password', { exact: true })).toHaveAttribute('type', 'password');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
  expect(externalIconRequests).toEqual([]);
  expect(unexpectedApi).toEqual([]);
});
