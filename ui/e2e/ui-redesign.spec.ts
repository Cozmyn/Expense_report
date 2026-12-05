import { expect, test } from '@playwright/test';

test('final login design reflows from 320 to 1920 pixels and supports enlarged text', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  await page.goto('/');
  const username = page.getByLabel('Cod Worker', { exact: true });
  const password = page.getByLabel('Parolă', { exact: true });
  const submit = page.getByRole('button', { name: 'Autentificare', exact: true });
  await expect(username).toBeVisible();
  await username.fill('layout-only-fixture');
  for (const width of [320, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(username).toBeVisible();
    await expect(password).toBeVisible();
    await expect(submit).toBeVisible();
    expect(await username.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
    expect(await submit.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const photo=page.locator('.lm-auth-photo');
  await expect(photo).toBeVisible();
  await expect.poll(()=>photo.evaluate((el:HTMLImageElement)=>el.complete && el.naturalWidth===800)).toBe(true);
  await expect(page.locator('.lm-auth-landscape,.lm-auth-story-art,.lm-auth-story-steps')).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath('login-ai-photo.png'),fullPage:true});
  await page.setViewportSize({ width: 640, height: 900 });
  const initialSize = await username.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await username.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(initialSize * 2 - 0.1);
  await expect(username).toHaveValue('layout-only-fixture');
  await expect(submit).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(642);
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByTestId('theme-mode').click();
  await page.getByTestId('theme-mode').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(username).toHaveValue('layout-only-fixture');
  await username.focus();
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();
  await expect(password).toHaveCSS('outline-style', 'solid');
  expect(await password.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(322);
});

test('workspace keyboard bypass and mobile focus preserve routes at responsive sizes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const user = { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Responsive fixture',
    userName: 'responsive-fixture', email: 'responsive@example.invalid',
    worker: 'TEST', roles: ['Employee'], changePassword: false };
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
  const skip = page.getByRole('link', { name: 'Sari la conținutul principal', exact: true });
  const main = page.getByRole('main');
  const nav = page.locator('#primary-navigation');
  for (const width of [320, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await skip.focus();
    await expect(skip).toBeFocused();
    expect(await skip.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
    if (width <= 760) await expect(nav).toBeHidden();
    else await expect(nav).toBeVisible();
  }
  await page.setViewportSize({ width: 320, height: 720 });
  const open = page.getByRole('button', { name: 'Deschide meniul', exact: true });
  const close = page.getByRole('button', { name: 'Închide meniul', exact: true });
  const last = page.locator('.lm-sidebar').locator('button:visible').last();
  // Exercise both motion preferences. The first Shift+Tab must not be
  // overwritten by an opening-focus callback on a subsequent frame.
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion });
    await open.click();
    await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(last).toBeFocused();
    await page.evaluate(() => new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(last).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await expect(nav).toBeHidden();
    await expect(open).toHaveAttribute('aria-expanded', 'false');
  }
  await page.locator('.lm-topbar .language').click();
  await expect(page.getByRole('link', { name: 'Skip to main content', exact: true })).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(322);
  expect(unexpectedApi).toEqual([]);
});
