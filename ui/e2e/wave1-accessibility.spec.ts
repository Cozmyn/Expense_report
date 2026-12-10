import { expect, test } from '@playwright/test';

test.describe('Wave 1 accessibility and narrow viewport smoke checks', () => {
  test('login remains readable and focusable at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Autentificare' })).toBeVisible();
    const username = page.getByLabel('Cod Worker', { exact: true });
    const password = page.getByLabel('Parolă', { exact: true });
    expect(await username.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
    expect(await password.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
    expect(await page.getByRole('heading', { name: 'Autentificare', exact:true }).evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28);
    expect(await page.getByRole('heading', { name: 'Deconturi de cheltuieli', exact:true }).evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28);
    await username.focus();
    await expect(username).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(password).toBeFocused();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(320);
  });

  test('language switch remains accessible on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Autentificare' })).toBeVisible();
    const username = 'locale-fixture';
    const password = 'Synthetic-password-1!';
    await page.getByLabel('Cod Worker', { exact: true }).fill(username);
    await page.getByLabel('Parolă', { exact: true }).fill(password);
    const language = page.getByRole('button', { name: 'Schimbă limba în engleză', exact: true });
    await expect(language).toBeVisible();
    await language.click();
    const heading = page.getByRole('heading', { name: 'Sign in', exact:true });
    await expect(heading).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByLabel('Worker code', { exact: true })).toHaveValue(username);
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password);
    await page.getByRole('button', { name: 'Switch language to Romanian', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Autentificare', exact: true })).toBeVisible();
    await expect(page.getByLabel('Cod Worker', { exact: true })).toHaveValue(username);
    await expect(page.getByLabel('Parolă', { exact: true })).toHaveValue(password);
    await language.click();
    await expect(heading).toBeVisible();
    await page.reload();
    await expect(heading).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await heading.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
  });
});
