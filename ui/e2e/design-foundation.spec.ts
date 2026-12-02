import { expect, test } from '@playwright/test';

test('official Tailwind utilities compile and theme preference remains local', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  const html = page.locator('html');
  const login = page.locator('.internal-login');
  const theme = page.getByTestId('theme-mode');
  const username = page.getByLabel('Utilizator', { exact: true });
  const password = page.getByLabel('Parolă', { exact: true });
  await expect(username).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-theme-preference', 'system');
  // This background is a prefixed Tailwind utility, not a legacy CSS rule.
  await expect(login).toHaveCSS('background-color', 'rgb(20, 29, 23)');
  await expect(theme).toHaveCSS('display', 'inline-flex');
  await theme.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(login).toHaveCSS('background-color', 'rgb(244, 238, 230)');
  await theme.click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme-preference', 'dark');
  await expect(login).toHaveCSS('background-color', 'rgb(20, 29, 23)');
  await theme.click();
  await expect(html).toHaveAttribute('data-theme-preference', 'system');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(html).toHaveAttribute('data-theme', 'light');
  await username.focus();
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();
  expect(await username.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
