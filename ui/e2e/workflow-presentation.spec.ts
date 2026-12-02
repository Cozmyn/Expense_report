import { expect, test } from '@playwright/test';

test('styled password recovery preserves native validation, request payload and state on theme switch', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  const requests: unknown[] = [];
  await page.route('**/api/auth/forgot-password', async route => {
    requests.push({ method: route.request().method(), body: route.request().postDataJSON() });
    await route.fulfill({ json: { ro: 'Cerere de test primită.', en: 'Test request received.' } });
  });
  await page.goto('/');
  const recovery = page.locator('[data-ui-workflow="password-recovery"]');
  await recovery.getByRole('button', { name: 'Ai uitat parola?', exact: true }).click();
  const username = recovery.getByLabel('Utilizator', { exact: true });
  const submit = recovery.getByRole('button', { name: 'Solicită linkul de resetare', exact: true });
  await expect(username).toHaveAttribute('data-slot', 'input');
  await expect(submit).toHaveAttribute('data-slot', 'button');
  expect(await username.evaluate(el => (el as HTMLInputElement).required)).toBe(true);
  await submit.click();
  await expect(username).toBeFocused();
  expect(await username.evaluate(el => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
  expect(requests).toEqual([]);
  await username.fill('workflow-fixture');
  await submit.click();
  await expect(recovery.getByRole('status')).toHaveText('Cerere de test primită.');
  expect(requests).toEqual([{ method: 'POST', body: { username: 'workflow-fixture' } }]);
  await page.getByTestId('theme-mode').click();
  await page.getByTestId('theme-mode').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(username).toHaveValue('workflow-fixture');
  await expect(recovery.getByRole('status')).toHaveText('Cerere de test primită.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(requests).toHaveLength(1);
});
