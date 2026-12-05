import { expect, test } from '@playwright/test';

test('shadcn login controls preserve native validation, labels and persistent errors', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  const username = page.getByLabel('Cod Worker', { exact: true });
  const password = page.getByLabel('Parolă', { exact: true });
  const submit = page.getByRole('button', { name: 'Autentificare', exact: true });
  await expect(username).toHaveAttribute('data-slot', 'input');
  await expect(password).toHaveAttribute('data-slot', 'input');
  await expect(submit).toHaveAttribute('data-slot', 'button');
  await expect(page.locator('.internal-login-panel')).toHaveAttribute('data-slot', 'card');
  await expect(page.locator('label[data-slot="label"]').filter({ hasText: 'Cod Worker' })).toBeVisible();
  expect(await username.evaluate(el => (el as HTMLInputElement).required)).toBe(true);
  expect(await password.evaluate(el => (el as HTMLInputElement).type)).toBe('password');
  expect(await submit.evaluate(el => (el as HTMLButtonElement).type)).toBe('submit');
  await submit.click();
  await expect(username).toBeFocused();
  expect(await username.evaluate(el => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(password).toBeFocused();

  // An intentional intercepted error: no login request reaches the server.
  await page.route('**/api/auth/login', async route => {
    await route.fulfill({ status: 400, json: {
      code: 'test_ui_component_error',
      ro: 'Eroare de verificare a componentei.',
      en: 'Component verification error.',
    } });
  });
  await username.fill('ui-component-check');
  await password.fill('Synthetic-test-value1!');
  await expect(username).toHaveValue('ui-component-check');
  await expect(password).toHaveValue('Synthetic-test-value1!');
  await submit.click();
  const error = page.getByRole('alert').filter({ hasText: 'Eroare de verificare a componentei.' });
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('data-slot', 'alert');
  await expect(username).toHaveValue('ui-component-check');
  await expect(password).toHaveValue('Synthetic-test-value1!');
  // Appearance changes must not clear the existing form or its error.
  await page.getByTestId('theme-mode').click();
  await expect(error).toBeVisible();
  await expect(username).toHaveValue('ui-component-check');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
