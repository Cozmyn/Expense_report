import { test, expect, request, APIRequestContext, Page } from '@playwright/test';
import { createHash } from 'node:crypto';

async function chooseCurrency(page: Page, control: import('@playwright/test').Locator, code: string) {
  await control.click();
  await page.getByRole('listbox').getByRole('option',{name:code,exact:true}).click();
  await expect(control).toHaveAttribute('data-value',code);
}

const initial = 'Valid-test-Password1!',
  changed = 'Changed-test-Password2!';
async function csrf(c: APIRequestContext) {
  const r = await c.get('/api/auth/csrf');
  expect(r.ok()).toBeTruthy();
  return (await r.json()).token;
}
async function mutation(c: APIRequestContext, path: string, data: any, method = 'POST') {
  const r = await c.fetch(path, {
    method,
    data,
    headers: { 'X-CSRF-TOKEN': await csrf(c), 'Idempotency-Key': crypto.randomUUID() },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.status() === 204 ? null : r.json();
}
// All browser projects and their API fixtures share the CI server's IP.
// Respect the real fixed-window login policy instead of disabling it for tests.
async function retryLimitedLogin<T extends { status(): number; headers(): Record<string, string> }>(
  send: () => Promise<T>,
): Promise<T> {
  const response = await send();
  if (response.status() !== 429) return response;
  const retryAfter = response.headers()['retry-after'];
  const seconds = Number(retryAfter);
  const retryAt = retryAfter && !Number.isFinite(seconds) ? Date.parse(retryAfter) - Date.now() : 0;
  // The server permits ten logins per IP per minute. Its 429 may omit
  // Retry-After; wait a full window plus a margin in that case.
  const delay = Math.max(60_000, Number.isFinite(seconds) ? seconds * 1000 : 0,
    Number.isFinite(retryAt) ? retryAt : 0) + 1_000;
  // Budget only the observed throttle wait, not extra application execution.
  const info = test.info();
  info.setTimeout(info.timeout + delay);
  await new Promise(resolve => setTimeout(resolve, delay));
  return send(); // one bounded retry; other failures must remain visible
}
async function browserLogin(page: Page) {
  const button = page.getByRole('button', { name: 'Autentificare', exact: true });
  const result = await retryLimitedLogin(async () => {
    await expect(button).toBeEnabled();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'),
      button.click(),
    ]);
    return response;
  });
  expect(result.ok(), 'Browser login returned HTTP ' + result.status() + ': ' + await result.text()).toBeTruthy();
}
async function postLogin(c: APIRequestContext, username: string, password: string) {
  const send = async () =>
    c.post('/api/auth/login', {
      data: { username, password },
      headers: { 'X-CSRF-TOKEN': await csrf(c) },
    });
  return retryLimitedLogin(send);
}
async function login(c: APIRequestContext, username: string, password: string) {
  const r = await postLogin(c, username, password);
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}
function pdf(pages: string[][]) {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', ''];
  const pageIds: number[] = [];
  pages.forEach((lines) => {
    const page = objects.length + 1;
    pageIds.push(page);
    objects.push('', '');
    const stream =
      'BT /F1 16 Tf 45 780 Td ' +
      lines
        .map((line, n) => (n ? '0 -38 Td ' : '') + '(' + line.replace(/[\\()]/g, '\\$&') + ') Tj')
        .join(' ') +
      ' ET';
    objects[page] =
      '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream';
  });
  const font = objects.length + 1;
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pageIds.forEach(
    (page) =>
      (objects[page - 1] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${page + 1} 0 R >>`),
  );
  objects[1] =
    '<< /Type /Pages /Kids [' +
    pageIds.map((id) => id + ' 0 R').join(' ') +
    '] /Count ' +
    pages.length +
    ' >>';
  let result = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((v, i) => {
    offsets.push(Buffer.byteLength(result));
    result += i + 1 + ' 0 obj\n' + v + '\nendobj\n';
  });
  const start = Buffer.byteLength(result);
  result +=
    'xref\n0 ' +
    (objects.length + 1) +
    '\n0000000000 65535 f \n' +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
      .join('') +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    start +
    '\n%%EOF';
  return Buffer.from(result);
}
test('Three receipt branches, mixed VAT and evidence enforcement through ERP', async ({
  page,
  browser,
}, info) => {
  const shot = async (p: any, name: string) => {
    await p.evaluate(() => window.scrollTo(0, 0));
    if (info.project.name === 'chromium')
      await p.screenshot({ path: 'test-results/frontend-' + name + '.png', fullPage: true });
  };
  page.on('response', async (r) => {
    if (r.url().includes('/api/') && r.status() >= 400)
      console.log('API failure', r.url(), r.status(), await r.text());
  });
  const suffix = info.project.name;
  const admin = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  const password = process.env.E2E_ADMIN_PASSWORD!;
  let attempt = await postLogin(admin, 'ci-admin', suffix === 'chromium' ? password : changed);
  if (attempt.status() === 401) attempt = await postLogin(admin, 'ci-admin', changed);
  expect(attempt.ok(), await attempt.text()).toBeTruthy();
  const auth = await attempt.json();
  if (auth.changePassword)
    await mutation(admin, '/api/auth/change-password', { current: password, new: changed });
  const create = async (username: string, roles: string[], managerId: string | null = null) =>
    mutation(admin, '/api/admin/users', {
      username,
      name: username,
      email: username + '@example.invalid',
      worker: username,
      managerId,
      active: true,
      roles,
      password: initial,
      reason: 'CI isolated test setup',
    });
  const manager = await create('manager-' + suffix, ['Manager']);
  const employeeRoles = suffix === 'chromium' ? ['Employee','Manager','OcrTrainer'] : ['Employee','OcrTrainer'];
  const employeeUser = await create('employee-' + suffix, employeeRoles, manager.id);
  await create('finance-' + suffix, ['Finance','Employee'], manager.id);
  const master = async (kind: string, code: string, data: any) =>
    mutation(admin, '/api/configuration/masters', {
      kind,
      code,
      nameRo: code,
      nameEn: code,
      json: JSON.stringify(data),
      from: '2020-01-01',
      to: null,
      active: true,
      reason: 'CI synthetic mappings',
    });
  const cat = 'GENERAL-' + suffix,
    cc = 'CC-' + suffix;
  await master('expenseTypes', cat, {});
  await master('costCenters', cc, { erpCode: cc });
  // The mobile fixture tests a supplier already registered in the internal master.
  // The desktop fixture independently tests the unregistered-supplier confirmation flow.
  const matchingSupplier = ((await (await admin.get('/api/configuration/masters')).json()) as any[])
    .find((m: any) => m.kind === 'suppliers' && m.code === '18546294' && m.active);
  if (suffix === 'mobile' && !matchingSupplier)
    await mutation(admin, '/api/configuration/masters', {
      kind: 'suppliers',
      code: '18546294',
      nameRo: 'Synthetic CI supplier',
      nameEn: 'Synthetic CI supplier',
      json: '{}',
      from: '2020-01-01',
      to: null,
      active: true,
      reason: 'CI registered supplier lookup fixture',
    });
  await mutation(admin, '/api/admin/cost-center-owners/' + encodeURIComponent(cc), {
    costCenterCode: cc, managerId: manager.id, reason: 'CI manager ownership',
  }, 'PUT');
  await mutation(admin, '/api/admin/users/' + employeeUser.id, {
    username: 'employee-' + suffix,
    name: 'employee-' + suffix,
    email: 'employee-' + suffix + '@example.invalid',
    worker: 'employee-' + suffix,
    managerId: manager.id,
    costCenter: cc,
    active: true,
    roles: employeeRoles,
    password: null,
    reason: 'CI cost centre allocation',
  }, 'PUT');
  await master('accounting', cat, { mainAccount: 'TEST-GL', localAccount: 'TEST-LOCAL' });
  let settings = (await (await admin.get('/api/configuration/masters')).json()).filter(
    (m: any) => m.kind === 'erpSettings',
  );
  if (!settings.length)
    await master('erpSettings', 'default', {
      approvalReference: 'CI TEST ONLY',
      clearingAccount: 'TEST-CLEARING',
      clearingLocal: 'TEST-CLEARING-LOCAL',
      vatAccount: 'TEST-VAT',
      vatLocal: 'TEST-VAT-LOCAL',
      otherCarNonDedAccount: 'TEST-CAR',
      repairNonDedAccount: 'TEST-REPAIR',
      repairNonDedLocal: 'TEST-REPAIR-LOCAL',
    });
  // Expense entry uses Finance-owned effective tax mapping; avoid creating
  // duplicate mappings that would make the rate ambiguous for employees.
  const existingVat = await (await admin.get('/api/configuration/masters')).json();
  for (const rate of [0, 11, 21])
    if (!existingVat.some((m: any) =>
      m.kind === 'vat' && m.active && JSON.parse(m.json).rate === rate))
      await master('vat', rate + '-' + suffix, {
        rate,
        salesTaxGroup: 'VDOM',
        itemTaxGroup: 'G' + rate,
      });
  const allMasters = await (await admin.get('/api/configuration/masters')).json();
  if (!allMasters.some((m: any) => m.kind === 'fx' && m.code === 'EUR'))
    await (async () => {
      await create('fx-finance-' + suffix, ['Admin']);
      const fxFinance = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
      await login(fxFinance, 'fx-finance-' + suffix, initial);
      await mutation(fxFinance, '/api/auth/change-password', {
        current: initial,
        new: initial + 'New',
      });
      await mutation(fxFinance, '/api/configuration/masters', {
        kind: 'fx',
        code: 'EUR',
        nameRo: 'EUR',
        nameEn: 'EUR',
        json: JSON.stringify({ ronRate: 5 }),
        from: '2020-01-01',
        to: null,
        active: true,
        reason: 'Finance estimated FX setup',
      });
      await fxFinance.dispose();
    })();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Autentificare' })).toBeVisible();
  await shot(page, '01-login');
  await page.getByRole('button', { name: 'Schimbă limba în engleză', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch language to Romanian', exact: true }).click();
  await page.getByLabel('Cod Worker', { exact: true }).fill('employee-' + suffix);
  await page.getByLabel('Parolă', { exact: true }).fill(initial);
  await browserLogin(page);
  await expect(page.getByRole('heading', { name: 'Alege o parolă nouă' })).toBeVisible();
  await page.getByLabel('Parola temporară').fill(initial);
  await page.getByLabel('Parola nouă', { exact: true }).fill(changed);
  await page.getByRole('button', { name: 'Salvează și continuă' }).click();
  await expect(
    page.getByRole('heading', { name: 'Privire de ansamblu', exact: true }),
  ).toBeVisible();
  // Wave 3: task navigation must remain visible per role, even on touch screens.
  const menuTrigger = page.getByRole('button', { name: 'Deschide meniul', exact: true });
  const openedMobileMenu = await menuTrigger.isVisible();
  if (openedMobileMenu) await menuTrigger.click();
  const primaryNav = page.getByRole('navigation', { name: 'Navigare principală' });
  await expect(primaryNav.getByText('Zilnic', { exact: true })).toBeVisible();
  await expect(primaryNav.getByRole('button', { name: 'Deconturi', exact: true })).toBeVisible();
  // Check computed sizes, not just CSS declarations; later selectors used
  // to undo the global font size in the menu and dashboard.
  const readableFont = async (target: import('@playwright/test').Locator, minimum: number) => {
    await expect(target.first()).toBeVisible();
    expect(await target.first().evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(minimum);
  };
  await readableFont(primaryNav.getByRole('button', {name:'Deconturi',exact:true}),18);
  await readableFont(primaryNav.getByText('Zilnic',{exact:true}),16);
  await readableFont(page.locator('.stat-top > span').first(),18);
  await readableFont(page.locator('.stat > strong').first(),28);
  await readableFont(page.locator('.stat small').first(),16);
  await expect(primaryNav.getByRole('button', { name: 'Utilizatori și acces', exact: true })).toHaveCount(0);
  if (openedMobileMenu) {
    await page.keyboard.press('Escape');
    await expect(menuTrigger).toBeFocused();
  }
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/users');
  await expect(page.getByRole('heading', {name:'Acces indisponibil'})).toBeVisible();
  await page.getByRole('button', {name:'Pagina principală', exact:true}).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
  await shot(page, '02-dashboard');
  await expect(page.locator('.report-instructions')).toHaveCount(0);
  await page.getByRole('button', { name: 'Schimbă limba în engleză', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('How does receipt scanning work?', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch language to Romanian', exact: true }).click();
  await page.getByRole('button', { name: 'Decont nou', exact: true }).click();
  const confirmHeader = page.getByRole('button', { name: 'Confirmă și treci la cheltuieli', exact: true });
  const lockedExpenses = page.getByRole('region', { name: 'Cheltuieli blocate', exact: true });
  const receiptEntry = page.getByRole('region', { name: 'Documente și bonuri', exact: true });
  await expect(confirmHeader).toBeVisible();
  await expect(lockedExpenses).toBeVisible();
  await expect(receiptEntry).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Alege fișiere', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Trimite la aprobare', exact: true })).toHaveCount(0);
  const paymentChoice = page.getByLabel('Metoda de plată a decontului', { exact: true });
  await expect(paymentChoice).toHaveValue('');
  await expect(page.getByLabel('Centru de cost al decontului',{exact:true})).toHaveValue('');
  await expect(confirmHeader).toBeDisabled();
  await paymentChoice.selectOption('CompanyCard');
  await expect(confirmHeader).toBeDisabled();
  await expect(lockedExpenses).toBeVisible();
  await paymentChoice.selectOption('Personal');
  await expect(confirmHeader).toBeDisabled();
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await expect(confirmHeader).toBeDisabled();
  await page.getByLabel('Scopul decontului').fill('   ');
  await expect(confirmHeader).toBeDisabled();
  await page.getByLabel('Scopul decontului').fill('Client visit ' + suffix);
  await expect(confirmHeader).toBeEnabled();
  const buttonBox = await confirmHeader.boundingBox();
  const headerBox = await page.locator('.report-header-step').boundingBox();
  const purposeBox = await page.getByLabel('Scopul decontului').boundingBox();
  expect(buttonBox!.x - headerBox!.x).toBeLessThan(30);
  expect(buttonBox!.y).toBeGreaterThan(purposeBox!.y + purposeBox!.height);
  await shot(page, '02b-report-header-locked');
  // A rejected save must not unlock the expense step.
  const headerRoute = '**/api/reports/*';
  await page.route(headerRoute, async route => {
    if (route.request().method() === 'PATCH') {
      await route.fulfill({ status: 400, json: {
        code: 'test_header_rejected', ro: 'Confirmarea de test a fost respinsă.', en: 'Test confirmation rejected.',
      } });
    } else await route.continue();
  });
  await confirmHeader.click();
  await expect(page.getByText('Confirmarea de test a fost respinsă.', { exact: true })).toBeVisible();
  await expect(lockedExpenses).toBeVisible();
  await expect(receiptEntry).toHaveCount(0);
  await page.unroute(headerRoute);
  await confirmHeader.click();
  await expect(receiptEntry).toBeVisible();
  await expect(receiptEntry).toBeFocused();
  await expect(lockedExpenses).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Documente și bonuri', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Alege fișiere', exact: true })).toBeEnabled();
  await expect(receiptEntry.getByRole('button', { name: 'Adaugă documente justificative', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Istoric și aprobări', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ERP', exact: true })).toHaveCount(0);
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  const identityFacts = page.locator('[data-ui-section="report-facts"]');
  await expect(identityFacts.locator('[data-report-fact="employee"] dd')).toHaveText('employee-' + suffix);
  await expect(identityFacts.locator('[data-report-fact="worker"] dd')).toHaveText('employee-' + suffix);
  await expect(identityFacts.locator('input,select,textarea,[contenteditable="true"]')).toHaveCount(0);
  await expect(identityFacts.locator('.report-fact-icon')).toHaveCount(4);
  await expect(page.locator('.lm-page-guide')).toHaveCount(0);
  await expect(page.locator('.report-detail .page-heading .eyebrow')).toHaveText(/^Lant\d{5,}$/);
  await expect(page.locator('.entry-mode-choice')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Client visit ' + suffix, exact: true }),
  ).toBeVisible();
  // UX-02: receipt editor lives in the stable page workspace, not a modal.
  const dialog = page.locator('.receipt-modal-inline');
  const reportUrl = page.url();
  let receiptSequence = 0;
  const begin = async () => {
    await expect(dialog).toHaveCount(0);
    await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Single');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Alege fișiere', exact: true }).click(),
    ]);
    // Cancel/choose is a real file-picker operation; no empty editor exists.
    await expect(dialog).toHaveCount(0);
    receiptSequence++;
    await chooser.setFiles({
      name: 'receipt-' + suffix + '-' + receiptSequence + '.pdf',
      mimeType: 'application/pdf',
      // Both projects share the same database. Keep their genuine distinct
      // synthetic receipts distinct on the probable-duplicate key (supplier,
      // amount, currency, date), without bypassing the Finance control.
      buffer: pdf([['BON FISCAL NR ' + suffix + '-' + receiptSequence,
        suffix === 'mobile' ? '16.10.2026' : '15.10.2026',
        'TOTAL ' + [332,100,10][receiptSequence - 1] + '.00 RON']]),
    });
    await expect(dialog.getByRole('heading', { name: 'Adaugă un bon / document' })).toBeVisible({timeout:90000});
    await expect(page.locator('.report-detail')).toHaveClass(/has-receipt-editor/);
    await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
    await expect(page.getByRole('button', {name:'Trimite la aprobare', exact:true})).toBeDisabled();
    await expect(page.getByLabel('Adaugă PDF sau fotografie', {exact:true})).toHaveCount(0);
    await expect(page.getByRole('region', {name:'Verificarea documentelor', exact:true})).toHaveCount(0);
    await expect(page).toHaveURL(reportUrl);
    await expect(dialog.getByLabel('Metoda de plată', { exact: true })).toHaveCount(0);
    await dialog.getByLabel('Furnizorul este din România?', {exact:true}).selectOption('yes');
    await dialog.getByLabel('Tip cheltuială', { exact: true }).selectOption(cat);
  };
  const assertBlocked = async () => {
    const footer = dialog.locator('.receipt-save-status');
    await expect(footer).toHaveAttribute('data-save-ready', 'false');
    await expect(dialog.locator('.receipt-save-footer')).toHaveCSS('position','static');
    // Use this browser's authenticated session: the independent employee
    // API context is created later in the workflow.
    const receiptCount = async () => {
      const response = await page.request.get('/api' + new URL(reportUrl).pathname);
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).report.lines.length;
    };
    const before = await receiptCount();
    const button = dialog.getByRole('button', {name:'Salvează bonul', exact:true});
    await expect(button).toBeEnabled();
    await button.click();
    const summary = dialog.getByRole('region', {name:'Următorul pas'});
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('alert').filter({hasText:'Bonul nu a fost salvat.'})).toBeVisible();
    expect(await receiptCount()).toBe(before);
  };
  const save = async () => {
    const confirmed = dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ });
    await expect(confirmed).toHaveCount(0);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
    await dialog.getByRole('button', { name: 'Salvează bonul', exact: true }).click();
    await expect(dialog).not.toBeVisible();
  };
  const registryRoute = '**/api/suppliers/validate';
  await page.route(registryRoute, async route => {
    const input = route.request().postDataJSON();
    if (input.date === '2019-01-01')
      await route.fulfill({ status:503, json:{code:'test_registry_unavailable',ro:'Serviciul de test nu răspunde.',en:'Test registry unavailable.'} });
    else
      await route.fulfill({json:{state:'Verified',valid:true,name:'Synthetic CI supplier',provider:'ANAF v9',queryDate:input.date,vatRegistered:false,inactive:true,messageRo:'Furnizor găsit.',messageEn:'Supplier found.'}});
  });
  await begin();
  // Once confirmed, report-level details are read-only during creation.
  const descriptionDraft = dialog.getByLabel('Descriere / justificare', {exact:true});
  await descriptionDraft.fill('Keep this receipt draft');
  await expect(dialog.getByRole('button',{name:'Editează datele generale',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Scopul decontului',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Editează datele decontului',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Client visit ' + suffix,exact:true})).toBeVisible();
  await expect(descriptionDraft).toHaveValue('Keep this receipt draft');
  // Escape must never silently dismiss an inline, unsaved editor.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Adaugă un bon / document' })).toBeVisible();
  await expect(dialog.getByRole('button', {name:'Salvează ciorna', exact:true})).toBeVisible();
  await expect(dialog.getByRole('button', {name:'Salvează și adaugă altă cheltuială', exact:true})).toHaveCount(0);
  await expect(dialog.getByRole('button', {name:'Salvează și următorul', exact:true})).toHaveCount(0);
  await dialog
    .getByLabel('Bonul are înscris CUI-ul companiei?', { exact: true })
    .selectOption('yes');
  await dialog.getByLabel('CUI furnizor', { exact: true }).fill('RO18546294');
  await dialog.getByLabel('Număr bon / document', { exact: true }).fill('B-' + suffix);
  await expect(dialog.getByLabel('Denumire furnizor', {exact:true})).toHaveValue('Synthetic CI supplier', {timeout:30000});
  await expect(dialog.getByLabel('Denumire furnizor', {exact:true})).toHaveAttribute('readonly','');
  await expect(dialog.getByRole('checkbox', {name:/Am verificat CUI-ul/})).toHaveCount(0);
  await dialog
    .getByLabel('Descriere / justificare', { exact: true })
    .fill('Mixed-rate synthetic receipt');
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('335');
  await dialog.getByLabel('TVA 11%', { exact: true }).fill('11');
  await dialog.getByLabel('TVA 21%', { exact: true }).fill('21');
  const receiptDate = dialog.getByLabel('Data bonului / documentului', { exact: true });
  const originalDate = await receiptDate.inputValue();
  await expect(dialog.getByRole('region', {name:'Rezultat verificare externă'})).toHaveCount(0);
  await expect(dialog.getByRole('button', {name:'Verifică prin serviciul extern (opțional)', exact:true})).toHaveCount(0);
  await expect(dialog.getByLabel('CUI furnizor', {exact:true})).toHaveValue('RO18546294');
  await expect(dialog.getByLabel('TVA 21%', {exact:true})).toHaveValue('21');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 2);
  await receiptDate.fill('');
  // Allocation lists remain usable before OCR/date entry; validation
  // still requires a real receipt date and effective master data.
  await expect(dialog.getByLabel('Tip cheltuială', {exact:true})).toHaveValue(cat);
  await expect(dialog.getByLabel('Tip cheltuială', {exact:true}).locator('option[value="' + cat + '"]')).toHaveCount(1);
  const receiptCenter = dialog.getByLabel('Centru de cost al bonului', {exact:true});
  expect(await receiptCenter.locator('option').count()).toBeGreaterThan(1);
  // Missing-date feedback belongs to the save attempt, not the live VAT form.
  await expect(dialog.locator('.receipt-save-status')).not.toBeVisible();
  await expect(receiptDate).toHaveAttribute('aria-invalid','false');
  await expect(dialog.getByText('Completează data bonului pentru a verifica TVA-ul.', {exact: true})).toHaveCount(0);
  await expect(dialog.getByText(/lipsește configurarea contabilă valabilă/)).toHaveCount(0);
  await expect(dialog.getByLabel('Bază 11%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.getByLabel('Bază 21%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.locator('.vat-reconstruction')).toContainText('232,00 RON');
  await assertBlocked();
  await expect(dialog.locator('.receipt-save-status')).toContainText('Completează data bonului / documentului');
  await expect(receiptDate).toHaveAttribute('aria-invalid','true');
  // Date outside configured VAT periods: show the printed arithmetic,
  // but no Finance-only mapping issue to the employee.
  await receiptDate.fill('2019-01-01');
  await expect(dialog.getByText(/lipsește configurarea contabilă valabilă|lipsește maparea contabilă|Finance trebuie să aleagă o mapare contabilă/)).toHaveCount(0);
  await expect(dialog.getByLabel('Bază 11%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.getByLabel('Bază 21%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.locator('.vat-reconstruction')).toContainText('232,00 RON');
  await assertBlocked();
  await receiptDate.fill(originalDate);
  await expect(receiptDate).toHaveAttribute('aria-invalid','false');
  await expect(dialog.locator('.receipt-save-status')).not.toContainText('Completează data bonului / documentului');
  await expect(dialog.getByText('Completează data bonului pentru a verifica TVA-ul.', {exact: true})).toHaveCount(0);
  await expect(dialog.getByLabel('Denumire furnizor', {exact:true})).toHaveValue('Synthetic CI supplier');
  await expect(dialog.getByLabel('Bază 11%', { exact: true })).toHaveAttribute('readonly', '');
  await assertBlocked();
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('332');
  const zeroRateCheck = dialog.getByLabel('Bonul conține poziții la 0% TVA');
  await zeroRateCheck.check();
  const zeroRateSize = await zeroRateCheck.boundingBox();
  expect(zeroRateSize!.width).toBeLessThanOrEqual(24);
  expect(zeroRateSize!.height).toBeLessThanOrEqual(24);
  await expect(dialog.getByLabel('Bază 0%', { exact: true })).toHaveValue(/^(100)(\.0+)?$/);
  await expect(dialog.locator('.receipt-source-workspace .receipt-original')).toBeVisible();
  await expect(dialog.getByLabel('Bază 0%', { exact: true })).toHaveAttribute('readonly', '');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);
  await shot(page, '03-receipt-vat-editor');
  // A server-side validation failure must appear beside Save, and never
  // close the editor or silently lose the entered data.
  const saveButton = dialog.getByRole('button', {name:'Salvează bonul', exact:true});
  await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
  await expect(dialog.getByLabel('CUI furnizor', {exact:true})).toHaveValue('RO18546294');
  await expect(dialog.getByRole('region', {name:'Rezultat verificare externă'})).toHaveCount(0);
  await expect(saveButton).toBeEnabled();
  const receiptCountBeforeRetry = async () => {
    const response = await page.request.get('/api' + new URL(reportUrl).pathname);
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).report.lines.length;
  };
  const beforeRetry = await receiptCountBeforeRetry();
  const receiptRoute = '**/api/reports/*/lines';
  await page.route(receiptRoute, async route => {
    if (route.request().method() === 'POST')
      await route.fulfill({ status:400, json: {
        code:'test_receipt_rejected',
        ro:'Totalul bonului: verifică suma tipărită pe document.',
        en:'Receipt gross: check the printed amount.',
      } });
    else await route.continue();
  });
  await saveButton.click();
  await expect(dialog.locator('.receipt-save-footer')).toContainText('Totalul bonului: verifică suma tipărită pe document.');
  await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('332');
  expect(await receiptCountBeforeRetry()).toBe(beforeRetry);
  await page.unroute(receiptRoute);
  // Removing the mock does not clear the visible error from the first save.
  // Retry through the real submit handler, without changing the receipt values.
  await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'false');
  await expect(dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ })).toHaveCount(0);
  await expect(saveButton).toBeEnabled();
  await saveButton.click();
  await expect(dialog).not.toBeVisible();
  expect(await receiptCountBeforeRetry()).toBe(beforeRetry + 1);
  await begin();
  await dialog
    .getByLabel('Bonul are înscris CUI-ul companiei?', { exact: true })
    .selectOption('no');
  await expect(dialog.getByLabel('CUI furnizor', { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel('Bază 11%', { exact: true })).toHaveCount(0);
  await dialog
    .getByLabel('Descriere / justificare', { exact: true })
    .fill('Romanian receipt without company CUI');
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('100');
  await shot(page, '03b-receipt-without-cui');
  await save();
  await begin();
  await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('no');
  await expect(
    dialog.getByLabel('Bonul are înscris CUI-ul companiei?', { exact: true }),
  ).toHaveCount(0);
  await expect(dialog.getByLabel('CUI furnizor', { exact: true })).toHaveCount(0);
  await dialog
    .getByLabel('Descriere / justificare', { exact: true })
    .fill('Foreign receipt in EUR');
  await chooseCurrency(page, dialog.getByLabel('Moneda bonului', { exact: true }), 'EUR');
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('10');
  await shot(page, '03c-foreign-receipt');
  await save();
  const savedRows = page.locator('.saved-expense-row');
  await expect(savedRows).toHaveCount(3);
  await readableFont(savedRows.first().locator('td').first(),17);
  await readableFont(page.locator('.saved-expense-table thead th').first(),16);
  await readableFont(page.locator('.expense-total-top > strong'),28);
  await expect.poll(async()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
  await expect(savedRows.first()).toContainText('Mixed-rate synthetic receipt');
  for (const name of ['Bon / dată','Furnizor / document','Alocare','TVA','Sumă','Acțiuni'])
    await expect(page.locator('.saved-expense-table').getByRole('columnheader',{name,exact:true})).toHaveCount(1);
  await expect(savedRows.first()).toContainText('B-' + suffix);
  await savedRows.first().getByRole('button',{name:'Detalii bon',exact:true}).click();
  await expect(page.locator('.lm-receipt-expanded')).toContainText('18546294');
  await expect(page.locator('.lm-receipt-expanded')).toContainText('Mixed-rate synthetic receipt');
  await savedRows.first().getByRole('button',{name:'Detalii bon',exact:true}).click();
  expect(await page.locator('.expense-table-scroll').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  await expect(savedRows.first()).toContainText(cc);
  await expect(savedRows.first()).toContainText(cat);
  await expect(page.locator('.expense-table-context')).toContainText('Plată personală');
  await expect(page.locator('.saved-expense-table')).toHaveJSProperty('tagName','TABLE');
  await expect(savedRows.first()).not.toContainText('Aprobator decont');
  await expect(page.locator('[data-expense-total]')).toBeVisible();
  await expect(savedRows.nth(2)).toContainText('EUR');
  await expect(page.getByRole('button', {name:'Calcul și FX', exact:true})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Istoric valori corectate', exact:true})).toHaveCount(0);
  await expect(page.locator('.capture-panel .capture-document')).toHaveCount(0);
  await expect(page.getByRole('region', {name:'Date generale', exact:true})).toHaveCount(0);
  await expect(savedRows.first().getByRole('link',{name:'Original',exact:true})).toBeVisible();
  await savedRows.first().getByRole('button',{name:'Editează',exact:true}).click();
  await expect(dialog.getByRole('heading',{name:'Editează bonul / documentul',exact:true})).toBeVisible();
  await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue(/^332(\.0+)?$/);
  await dialog.getByRole('button',{name:'Închide',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page).toHaveURL(reportUrl);
  await expect(savedRows).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Trimite la aprobare' })).toBeEnabled({
    timeout: 90000,
  });
  await shot(page, '04-report');
  await page.getByRole('button', { name: 'Trimite la aprobare' }).click();
  await expect(page.getByText('La manager', { exact: true }).first()).toBeVisible();
  await page.goto('/dashboard');
  const approvalStat = page.locator('.stat').filter({has:page.getByText('În curs de aprobare',{exact:true})});
  await expect(approvalStat.locator('strong')).toHaveText('1');
  if (suffix === 'chromium') {
    const ownQueue = page.locator('.stat').filter({has:page.getByText('De aprobat de mine',{exact:true})});
    await expect(ownQueue.locator('strong')).toHaveText('0');
  }
  await page.goto(reportUrl);
  const employee = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  await login(employee, 'employee-' + suffix, changed);
  const reports = await (await employee.get('/api/reports')).json();
  const report = reports[0];
  const saved = (await (await employee.get('/api/reports/' + report.id)).json()).report;
  expect(saved.lines).toHaveLength(3);
  expect(saved.lines[0].data.taxes).toHaveLength(3);
  expect(saved.lines[0].data.hasCompanyCui).toBe(true);
  expect(saved.lines[1].data.taxes).toHaveLength(0);
  expect(saved.lines[1].data.hasCompanyCui).toBe(false);
  expect(saved.lines[2].data.country).toBe('ZZ');
  expect(saved.lines[2].estimatedRon).toBe(50);
  expect(saved.attachments).toHaveLength(3);
  expect(saved.attachments.every((a: any) => a.scan === 'Clean' && JSON.parse(a.coveredLines).length === 1)).toBeTruthy();
  const managerClient = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  await login(managerClient, 'manager-' + suffix, initial);
  await mutation(managerClient, '/api/auth/change-password', { current: initial, new: changed });
  let detail = (await (await managerClient.get('/api/reports/' + report.id)).json()).report;
  if (suffix === 'chromium') {
    const ctx = await browser.newContext({ storageState: await managerClient.storageState() });
    const mp = await ctx.newPage();
    await mp.goto('/');
    const bell = mp.getByRole('button', {name:'Notificări',exact:true});
    await bell.click();
    const inbox = mp.locator('#notification-list');
    const pendingNotice = inbox.locator('.notification-item').filter({hasText:report.number}).filter({hasText:'Decont nou de aprobat'});
    await expect(pendingNotice).toBeVisible();
    await pendingNotice.click();
    await expect(mp).toHaveURL(new RegExp('/reports/' + report.id + '$'));
    await expect(mp.getByRole('region',{name:'Verificare manager'})).toBeVisible();
    await mp.getByRole('button', { name: 'Aprobări', exact: true }).click();
    await expect(mp).toHaveURL(/\/approvals$/);
    await mp.locator('.report-link:visible').filter({ hasText: report.purpose }).first().click();
    await expect(mp).toHaveURL(new RegExp('/reports/' + report.id + '$'));
    await mp.goBack();
    await expect(mp).toHaveURL(/\/approvals$/);
    await mp.goForward();
    await expect(mp).toHaveURL(new RegExp('/reports/' + report.id + '$'));
    await mp.reload();
    const sharedUrl = '/reports/' + report.id + '/history';
    const shared = await browser.newContext();
    const sharedPage = await shared.newPage();
    await sharedPage.goto(sharedUrl);
    await expect(sharedPage.getByRole('heading', {name:'Autentificare'})).toBeVisible();
    await sharedPage.getByLabel('Cod Worker', {exact:true}).fill('manager-' + suffix);
    await sharedPage.getByLabel('Parolă', {exact:true}).fill(changed);
    await browserLogin(sharedPage);
    await expect(sharedPage).toHaveURL(new RegExp(sharedUrl+'$'));
    await expect(sharedPage.getByRole('button', {name:'Istoric și aprobări', exact:true})).toHaveClass(/active/);
    await shared.close();
    const managerEvidence = mp.getByRole('region', { name: 'Verificare bonuri și OCR' });
    await expect(managerEvidence).toBeVisible();
    await expect(managerEvidence.getByText('câmpuri OCR identice cu cele salvate')).toBeVisible();
    await expect(managerEvidence.getByRole('button', { name: 'Corectează bonul și câmpurile OCR' })).toHaveCount(0);
    await mp.getByRole('button',{name:'Verifică bonurile',exact:true}).click();
    await expect(managerEvidence).toBeInViewport();
    await mp.getByRole('button',{name:'Previzualizează',exact:true}).first().click();
    const originalPreview = mp.getByRole('region',{name:'Previzualizare bon'});
    await expect(originalPreview).toBeVisible();
    const previewImage = originalPreview.locator('.document-image-stage img');
    await expect(previewImage).toBeVisible();
    await expect.poll(() => previewImage.evaluate((img:HTMLImageElement)=>img.complete && img.naturalWidth>0)).toBe(true);
    await originalPreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
    await mp.getByRole('button',{name:'Mergi la decizie',exact:true}).click();
    await expect(mp.getByRole('region',{name:'Decizia managerului'})).toBeInViewport();
    await expect(mp.getByRole('button', { name: 'Aprobă revizia', exact: true })).toBeEnabled();
    await shot(mp, '05-manager-review');
    await mp.getByRole('button',{name:'Aprobă revizia',exact:true}).click();
    const confirmation = mp.getByRole('dialog',{name:'Confirmă aprobarea'});
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText(report.number);
    await confirmation.getByRole('button',{name:'Anulează',exact:true}).click();
    await expect(mp.getByRole('dialog',{name:'Confirmă aprobarea'})).toHaveCount(0);
    // Language changes must preserve the open report, evidence and decision rights.
    await mp.getByRole('button',{name:'Schimbă limba în engleză',exact:true}).click();
    await expect(mp.getByRole('region',{name:'Manager decision'})).toBeVisible();
    await expect(mp.getByRole('button',{name:'Review receipts',exact:true})).toBeVisible();
    await mp.getByRole('button',{name:'Approve revision',exact:true}).click();
    const englishConfirmation = mp.getByRole('dialog',{name:'Confirm approval'});
    await expect(englishConfirmation).toBeVisible();
    await expect(englishConfirmation).toContainText(report.number);
    await englishConfirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(englishConfirmation).toHaveCount(0);
    await mp.getByRole('button',{name:'Switch language to Romanian',exact:true}).click();
    await mp.getByRole('button',{name:'Aprobă revizia',exact:true}).click();
    await confirmation.getByRole('button',{name:'Confirmă decizia',exact:true}).click();
    await expect(mp.getByText('La Finance',{exact:true}).first()).toBeVisible();
    await expect(mp.getByRole('region',{name:'Decizia managerului'})).toHaveCount(0);
    await mp.getByRole('button',{name:'Aprobări',exact:true}).click();
    await expect(mp.getByRole('region',{name:'Deconturi de aprobat'}).locator('.report-link').filter({hasText:report.purpose})).toHaveCount(0);
    await ctx.close();
  } else {
    await mutation(managerClient, '/api/reports/' + report.id + '/actions/approve', {
      version: detail.version,
    });
  }
  // Real backend notification, in the employee's existing browser session.
  await expect.poll(async()=> (await (await employee.get('/api/notices')).json()).some((n:any)=>n.reportId===report.id&&n.event==='approve'&&!n.read)).toBeTruthy();
  await page.getByRole('button',{name:'Notificări',exact:true}).click();
  const employeeInbox = page.locator('#notification-list');
  const approvedNotice = employeeInbox.locator('.notification-item').filter({hasText:report.number}).filter({hasText:'Decontul tău a fost aprobat'});
  await expect(approvedNotice).toBeVisible();
  await approvedNotice.click();
  await expect(page.getByText('La Finance',{exact:true}).first()).toBeVisible();
  const fin = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  await login(fin, 'finance-' + suffix, initial);
  await mutation(fin, '/api/auth/change-password', { current: initial, new: changed });
  const vendors = await (await fin.get('/api/finance/vendors')).json();
  for (const v of vendors.filter((v: any) => v.reportId === report.id && v.state === 'Pending'))
    await mutation(fin, '/api/finance/vendors/' + v.id + '/resolve', {
      account: 'TEST-VENDOR',
      from: '2020-01-01',
      reason: 'CI confirmed supplier registration',
    });
  let review = await (await fin.get('/api/reports/' + report.id)).json();
  detail = review.report;
  for (const issue of review.issues.filter((i: any) => i.code === 'duplicate_exact'))
    detail = await mutation(
      fin,
      `/api/finance/reports/${report.id}/lines/${issue.lineId}/disposition`,
      {
        version: detail.version,
        kind: 'duplicateAllowed',
        reason: 'CI intentionally reuses a synthetic receipt; approved test exception',
      },
    );
  const financeContext = await browser.newContext({ storageState: await fin.storageState() });
  const financePage = await financeContext.newPage();
  await financePage.goto('/');
  await expect(
    financePage.getByRole('heading', { name: 'Privire de ansamblu', exact: true }),
  ).toBeVisible();
  const financeMenu = financePage.getByRole('button', { name: 'Deschide meniul', exact: true });
  if (await financeMenu.isVisible()) await financeMenu.click();
  await financePage.getByRole('button', { name: 'Finance', exact: true }).click();
  await expect(financePage.getByRole('heading',{name:/Deconturi active/})).toBeVisible();
  await expect(financePage.getByRole('heading',{name:/Deconturi închise în perioadă/})).toHaveCount(0);
  await financePage.getByText('Filtre suplimentare',{exact:true}).click();
  await expect(financePage.getByLabel('Angajat',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Tip plată / card',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Perioada de la',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Perioada până la',{exact:true})).toBeVisible();
  await financePage.getByRole('button',{name:/Arhivă/}).click();
  await expect(financePage.getByRole('heading',{name:'Arhivă deconturi',exact:true})).toBeVisible();
  await financePage.getByRole('button',{name:/Active/}).click();
  const financeRow=financePage.locator('.finance-ledger tbody tr').filter({hasText:report.purpose}).first();
  await financeRow.locator('.report-link').click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '$'));
  await expect(financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Editează',exact:true})).toHaveCount(0);
  await financePage.getByRole('button',{name:'Înapoi la Finance',exact:true}).click();
  await financeRow.getByRole('button',{name:/Editează decontul /}).click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '/edit$'));
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
  const compactViewer = inlinePreview.locator('.document-viewer-compact');
  await expect(compactViewer).toBeVisible();
  const image = compactViewer.locator('.document-image-stage img');
  await expect.poll(() => image.evaluate((img:HTMLImageElement)=>img.complete && img.naturalWidth>0)).toBe(true);
  const fitted = await compactViewer.evaluate(view => {
    const scroll=view.querySelector<HTMLElement>('.document-image-scroll')!;
    const stage=view.querySelector<HTMLElement>('.document-image-stage')!;
    return {height:stage.getBoundingClientRect().height, width:stage.getBoundingClientRect().width,
      viewportHeight:scroll.clientHeight, viewportWidth:scroll.clientWidth, windowHeight:window.innerHeight};
  });
  expect(fitted.height).toBeLessThanOrEqual(Math.min(360,fitted.windowHeight*.42)+2);
  expect(fitted.height).toBeLessThanOrEqual(fitted.viewportHeight+2);
  expect(fitted.width).toBeLessThanOrEqual(fitted.viewportWidth+2);
  expect((await inlinePreview.boundingBox())!.width).toBeLessThanOrEqual(682);
  await compactViewer.getByRole('button',{name:'Mărește',exact:true}).click();
  await expect(compactViewer.locator('output')).toHaveText('125%');
  await expect.poll(async()=> (await compactViewer.locator('.document-image-stage').boundingBox())!.width).toBeGreaterThan(fitted.width);
  // The detail screen, selected receipt and zoom must survive an in-page tab visit.
  const detailUrl = financePage.url();
  await financePage.getByRole('button',{name:'Istoric și aprobări',exact:true}).click();
  await expect(financePage.getByRole('button',{name:'Istoric și aprobări',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(inlinePreview).not.toBeVisible();
  await financePage.getByRole('button',{name:'Cheltuieli',exact:true}).click();
  await expect(financePage).toHaveURL(detailUrl);
  await expect(inlinePreview).toBeVisible();
  await expect(compactViewer.locator('output')).toHaveText('125%');
  await shot(financePage, 'compact-report-preview-restored');
  await compactViewer.getByRole('button',{name:'Încadrează',exact:true}).click();
  await expect(compactViewer.locator('output')).toHaveText('100%');
  await inlinePreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
  await expect(inlinePreview).toHaveCount(0);
  await expect(financePage.getByRole('region', { name: 'Verificare bonuri și OCR' })).toHaveCount(0);
  await financePage.getByRole('button',{name:'Istoric și aprobări',exact:true}).click();
  const financeEvidence = financePage.getByRole('region', { name: 'Verificare bonuri și OCR' });
  await expect(financeEvidence).toBeVisible();
  await expect(financeEvidence.getByRole('button',{name:'Istoric valori corectate',exact:true})).toBeVisible();
  await expect(financeEvidence.getByRole('button', { name: 'Corectează bonul și câmpurile OCR' })).toBeVisible();
  await financeEvidence.getByRole('button', {name:'Corectează bonul și câmpurile OCR'}).click();
  const financeEditor = financePage.locator('.receipt-modal-inline');
  const financeReason = financePage.getByLabel('Motiv corecție Finance', {exact:true});
  await expect(financeReason).toHaveCount(1);
  await expect(financeReason).toBeVisible();
  await expect(financeEditor.getByRole('button', {name:'Salvează bonul', exact:true})).toBeEnabled();
  await financeEditor.getByRole('button', {name:'Salvează bonul', exact:true}).click();
  await expect(financeEditor.getByRole('region', {name:'Următorul pas'})).toContainText('Motivul corecției Finance');
  await financeEditor.getByRole('button', {name:'Închide', exact:true}).click();
  await expect(financeEditor).not.toBeVisible();
  await financePage.getByRole('button', { name: 'Calcul și FX', exact: true }).click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '/edit/financials$'));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'Schimbă limba în engleză', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'Switch language to Romanian', exact: true }).click();
  if (suffix === 'mobile') await financePage.setViewportSize({ width: 390, height: 844 });
  const fxRow = financePage
    .locator('article.expense')
    .filter({
      has: financePage.getByRole('button', { name: 'Confirmă estimarea RON', exact: true }),
    });
  await fxRow
    .getByLabel('Motiv verificare', { exact: true })
    .fill('Finance verified original and final FX');
  await fxRow.getByRole('button', { name: 'Confirmă estimarea RON', exact: true }).click();
  await expect(fxRow.locator('h4').filter({ hasText: 'Istoric calcul și FX' })).toContainText(
    '(1)',
  );
  await fxRow.getByLabel('Curs propus', { exact: true }).fill('5.1');
  await fxRow.getByRole('button', { name: 'Propune ajustarea', exact: true }).click();
  await expect(
    fxRow.getByRole('button', { name: 'Aplică valoarea Finance', exact: true }).first(),
  ).toBeEnabled();
  await fxRow.getByRole('button', { name: 'Aplică valoarea Finance', exact: true }).first().click();
  await expect(fxRow.getByText('51,00 RON', { exact: true })).toBeVisible();
  await fxRow.getByRole('button', { name: 'Confirmă baza și totalul', exact: true }).click();
  await expect(fxRow.locator('h4').filter({ hasText: 'Istoric calcul și FX' })).toContainText(
    '(3)',
  );
  await expect
    .poll(() => financePage.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(financePage.viewportSize()!.width);
  await shot(financePage, '07b-finance-calculations-' + suffix);
  // Dual-role regression: opening an employee's own report from Finance
  // must not fall through to the employee workspace or its edit permissions.
  const ownReport = await mutation(fin, '/api/reports', {purpose:'Own Finance correction '+suffix});
  await financePage.getByRole('button',{name:'Înapoi la Finance',exact:true}).click();
  await financePage.getByRole('button',{name:/Așteptare \/ ciorne/i}).click();
  const ownRow=financePage.locator('.finance-ledger tbody tr').filter({hasText:ownReport.purpose}).first();
  await ownRow.locator('.report-link').click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/'+ownReport.id+'$'));
  // An unsubmitted draft has no review tabs, even when opened from Finance.
  await expect(financePage.getByRole('button',{name:'Calcul și FX',exact:true})).toHaveCount(0);
  await expect(financePage.getByRole('button',{name:'Istoric și aprobări',exact:true})).toHaveCount(0);
  await expect(financePage.getByRole('button',{name:'ERP',exact:true})).toHaveCount(0);
  await expect(financePage.getByRole('button',{name:'Aprobatori',exact:true})).toHaveCount(0);
  await expect(financePage.getByRole('button',{name:'Decont nou',exact:true})).toHaveCount(0);
  await financePage.getByRole('button',{name:'Înapoi la Finance',exact:true}).click();
  await ownRow.getByRole('button',{name:/Editează decontul /}).click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/'+ownReport.id+'/edit$'));
  await financePage.getByLabel('Motiv corecție / reaprobare',{exact:true}).fill('Finance correction of own report');
  await financePage.getByRole('button',{name:'Deschide pentru corecții Finance',exact:true}).click();
  await expect.poll(async()=> (await (await fin.get('/api/reports/'+ownReport.id)).json()).report.state).toBe('FINANCE_CORRECTION');
  await expect(financePage.getByRole('button',{name:'Finalizează verificarea',exact:true})).toHaveCount(0);
  await financePage.reload();
  await expect(financePage.getByRole('button',{name:'Aprobatori',exact:true})).toBeVisible();
  await expect(financePage.getByRole('button',{name:'Calcul și FX',exact:true})).toBeVisible();
  await expect(financePage.getByRole('button',{name:'Istoric și aprobări',exact:true})).toBeVisible();
  await expect(financePage.getByRole('button',{name:'ERP',exact:true})).toBeVisible();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/'+ownReport.id+'/edit
  detail = (await (await fin.get('/api/reports/' + report.id)).json()).report;
  expect(detail.revision).toBe(saved.revision);
  expect(detail.state).toBe('FINANCE_REVIEW');
  expect(detail.lines.find((l: any) => l.data.currency === 'EUR').estimatedRon).toBe(50);
  expect(detail.lines.find((l: any) => l.data.currency === 'EUR').financeRon).toBe(51);
  await mutation(fin, '/api/reports/' + report.id + '/actions/complete', {
    version: detail.version,
  });
  detail = (await (await fin.get('/api/reports/' + report.id)).json()).report;
  const exported = await mutation(fin, '/api/finance/reports/' + report.id + '/export', {
    version: detail.version,
  });
  if (suffix === 'chromium') {
    const ctx = await browser.newContext({ storageState: await fin.storageState() });
    const fp = await ctx.newPage();
    await fp.goto('/');
    await fp.getByRole('button', { name: 'Finance', exact: true }).click();
    await expect(fp.getByRole('heading', { name: 'Activități Finance',exact:true })).toBeVisible();
    await shot(fp, '06-finance-queue');
    await fp.locator('.report-link:visible').filter({ hasText: report.purpose }).first().click();
    await expect(fp.getByRole('heading', { name: report.purpose, exact: true })).toBeVisible();
    await shot(fp, '07-finance-report');
    await fp.getByRole('button', { name: 'ERP', exact: true }).click();
    await fp.getByText('Fișierul Import — toate cele 24 de coloane', { exact: true }).click();
    await expect(fp.getByRole('cell', { name: 'TEST-GL', exact: true }).first()).toBeVisible();
    await shot(fp, '08-erp-preview');
    await fp.getByRole('button', { name: 'Carduri și tranzacții', exact: true }).click();
    await expect(
      fp.getByRole('heading', { name: 'Carduri și tranzacții', exact: true }),
    ).toBeVisible();
    await shot(fp, '09-cards');
    await ctx.close();
  }
  const replay = await mutation(fin, '/api/finance/reports/' + report.id + '/export', {
    version: detail.version,
  });
  expect(replay.batchId).toBe(exported.batchId);
  const postingContext = await browser.newContext({ storageState: await fin.storageState() });
  const pp = await postingContext.newPage();
  await pp.goto('/');
  await expect(pp.getByRole('heading', { name: 'Privire de ansamblu', exact: true })).toBeVisible();
  const postingNav = async (label: string) => {
    const menu = pp.getByRole('button', { name: 'Deschide meniul', exact: true });
    if (await menu.isVisible()) await menu.click();
    await pp.getByRole('button', { name: label, exact: true }).click();
  };
  await postingNav('Situație contabilă');
  await expect(pp.getByRole('heading', { name: 'Situație contabilă', exact: true })).toBeVisible();
  const batchRow = pp
    .getByRole('row')
    .filter({ has: pp.getByRole('button', { name: report.number, exact: true }) });
  await batchRow.getByRole('button', { name: 'Vezi rândurile salvate', exact: true }).click();
  await expect(
    pp.getByRole('heading', { name: 'Rânduri contabile salvate', exact: true }),
  ).toBeVisible();
  await pp.screenshot({ path: info.outputPath('pdf04-accounting-overview.png'), fullPage: true });
  await batchRow.getByRole('button', { name: report.number, exact: true }).click();
  await pp.getByRole('button', { name: 'ERP', exact: true }).click();
  await expect(
    pp.getByText(
      'Export salvat: se afișează valorile istorice ale fișierului, nu mapările curente.',
      { exact: true },
    ),
  ).toBeVisible();
  const trace = pp.locator('.posting-lines article').first();
  await trace.getByText('Sursă și mapare', { exact: true }).click();
  await trace.getByRole('button', { name: 'Vezi documentul sursă', exact: true }).click();
  await expect(
    pp.getByRole('region', { name: 'Previzualizare document', exact: true }),
  ).toBeVisible();
  await pp.screenshot({ path: info.outputPath('pdf04-source-linked-posting.png'), fullPage: true });
  const overflow = await pp.evaluate(() =>
    Array.from(document.querySelectorAll('main *'))
      .map((el) => ({
        tag: el.tagName,
        classes: String(el.className),
        right: el.getBoundingClientRect().right,
        text: el.textContent?.slice(0, 70),
      }))
      .filter((el) => el.right > window.innerWidth + 1)
      .slice(0, 20),
  );
  if (overflow.length) console.log('Posting overflow diagnostics', JSON.stringify(overflow));
  await expect
    .poll(() => pp.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(pp.viewportSize()!.width);
  // Finance can use the operational accounting workspace but cannot open configuration.
  await pp.goto('/finance-settings');
  await expect(pp.getByRole('heading', { name: 'Acces indisponibil', exact:true })).toBeVisible();
  await postingContext.close();
  const configurationContext = await browser.newContext({ storageState: await admin.storageState() });
  const configurationPage = await configurationContext.newPage();
  await configurationPage.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await configurationPage.goto('/finance-settings');
  await expect(configurationPage.getByRole('heading', {name:'Configurare financiară',exact:true})).toBeVisible();
  await configurationPage.locator('.lm-directory-grid a[href="/finance-vehicles"]').click();
  await expect(configurationPage).toHaveURL(/\/finance-vehicles$/);
  const vehicle = configurationPage.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
  await expect(vehicle.locator('h4').first()).toBeVisible();
  await expect(vehicle.getByLabel('Procent deductibil auto', { exact: true })).toHaveValue('50');
  await vehicle.getByLabel('Procent deductibil auto', { exact: true }).fill('75');
  await vehicle.getByLabel('Se aplică din', { exact: true }).fill('2027-02-01');
  await vehicle.getByLabel('Cod deductibil — TVA 21%', { exact: true }).fill('TEST-FUTURE-75');
  await vehicle.getByLabel('Cod nedeductibil — TVA 21%', { exact: true }).fill('TEST-FUTURE-25');
  await vehicle
    .getByLabel('Motiv schimbare procent', { exact: true })
    .fill('Synthetic future vehicle policy');
  await vehicle.getByRole('button', { name: 'Salvează procentul auto', exact: true }).click();
  await expect(vehicle.locator('.simple-row').first()).toContainText(/75(?:[,.]0+)?%/);
  const vehiclePolicies = await (await admin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await configurationPage.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await configurationContext.close();
  const accounting = await fin.get('/api/reports/' + report.id + '/accounting-details');
  expect(accounting.ok()).toBeTruthy();
  expect((await accounting.body()).subarray(0, 2).toString()).toBe('PK');
  const download = await fin.get('/api/batches/' + exported.batchId + '/xlsx');
  expect(download.ok()).toBeTruthy();
  expect((await download.body()).subarray(0, 2).toString()).toBe('PK');
  await mutation(fin, '/api/finance/batches/' + exported.batchId + '/posted', {
    version: exported.report.version,
    reference: 'CI-' + suffix,
  });
  const reportPdfResponse = await employee.get('/api/reports/' + report.id + '/pdf');
  expect(reportPdfResponse.ok(), await reportPdfResponse.text()).toBeTruthy();
  expect((await reportPdfResponse.body()).subarray(0, 5).toString()).toBe('%PDF-');
  const pack = await employee.get('/api/reports/' + report.id + '/pack');
  expect(pack.ok()).toBeTruthy();
  await page.goto('/dashboard');
  // Status and ownership are intentionally separate values in the same cell.
  // Scope the assertion to this report rather than matching any posted expense.
  const postedList = page.getByRole('region', {name:'Toate deconturile'});
  if (suffix === 'chromium') {
    const postedRow = postedList.locator('tbody tr').filter({hasText: report.number});
    await expect(postedRow).toBeVisible();
    await expect(postedRow.locator('.badge')).toHaveText('Postat');
    await expect(postedRow.locator('.report-role-note')).toHaveText('Al meu');
    await expect(postedRow).toContainText('RON');
  } else {
    const reportCard = postedList.locator('.report-cards .report-card').filter({hasText: report.number});
    await expect(reportCard).toBeVisible();
    await expect(reportCard.locator('.badge')).toHaveText('Postat');
    await expect(reportCard).toContainText('RON');
  }
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(page.viewportSize()!.width);
  await shot(page, '02-dashboard');
  await page.screenshot({ path: 'test-results/' + suffix + '-report.png', fullPage: true });
  const ocrReport = await mutation(employee, '/api/reports', {
    purpose: 'OCR multipage ' + suffix,
  });
  await page.goto('/reports/' + ocrReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const pdfFixture = (() => {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R',
      '',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R',
      '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    for (const i of [0, 1]) {
      objects[2 + i * 2] += ' >>';
      const text = [
        'TEST VENDOR ' + (i + 1),
        'INVOICE NO OCR00' + (i + 1) + '-' + suffix,
        '01.01.2026',
        'TOTAL ' + (i + 1) * 10 + '.00 RON',
      ];
      const stream =
        'BT /F1 20 Tf 50 750 Td ' +
        text.map((v, n) => (n ? '0 -40 Td ' : '') + '(' + v + ') Tj').join(' ') +
        ' ET';
      objects[3 + i * 2] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    }
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((v, i) => {
      offsets.push(Buffer.byteLength(pdf));
      pdf += i + 1 + ' 0 obj\n' + v + '\nendobj\n';
    });
    const offset = Buffer.byteLength(pdf);
    pdf +=
      'xref\n0 ' +
      (objects.length + 1) +
      '\n0000000000 65535 f \n' +
      offsets
        .slice(1)
        .map((v) => String(v).padStart(10, '0') + ' 00000 n \n')
        .join('') +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      offset +
      '\n%%EOF';
    return Buffer.from(pdf);
  })();
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'two-invoices-' + suffix + '.pdf',
      mimeType: 'application/pdf',
      buffer: pdfFixture,
    });
  const board = page.getByRole('region', { name: 'Verificarea documentelor', exact: true });
  await expect(dialog).toBeVisible({timeout:90000});
  await expect(board).toHaveCount(0);
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  // The confirmed report header remains visible as a read-only summary
  // throughout receipt entry; never bring back the editable first step.
  await expect(page.locator('.report-header-brief')).toBeVisible();
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Editează datele generale',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Scopul decontului',{exact:true})).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('/reports/' + ocrReport.id + '$'));
  await expect(board.getByRole('button', {name:'Revizuiește și creează bonul', exact:true})).toHaveCount(0);
  // Clean extraction fills the first receipt in the report. The second
  // follows via Save and next without a separate review page.
  await page.screenshot({ path: 'test-results/' + suffix + '-ocr-review.png', fullPage: true });
  for (let n = 0; n < 2; n++) {
    const reviewJson = await employee.get('/api/reports/' + ocrReport.id + '/documents/'
      + ((await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.attachments[0].id)
      + '/review');
    expect(reviewJson.ok(), await reviewJson.text()).toBeTruthy();
    const review = (await reviewJson.json()).review;
    const next = review.candidates.findIndex((g: any) => g.state !== 'Verified');
    expect(next).toBeGreaterThanOrEqual(0);
    await expect(dialog).toBeVisible({ timeout: 90000 });
    await expect(
      dialog.getByLabel('Total bon în moneda documentului', { exact: true }),
    ).toHaveValue(String((n + 1) * 10) + '.00');
    await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('no');
    await dialog.getByLabel('Tip cheltuială', { exact: true }).selectOption(cat);
    await dialog
      .getByLabel('Descriere / justificare', { exact: true })
      .fill('Confirmed OCR page ' + (n + 1));
    const verifiedBefore = (await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.lines.length;
    const confirmed = dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ });
    await expect(confirmed).toHaveCount(0);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
    await dialog.getByRole('button', { name: n === 0 ? 'Salvează și următorul' : 'Salvează bonul', exact: true }).click();
    // Verify each receipt was saved, including automatic next-group entry.
    await expect.poll(async () =>
      ((await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.lines.length),
    ).toBe(verifiedBefore + 1);
    if (n === 0) await expect(dialog).toBeVisible();
    else await expect(dialog).not.toBeVisible();
  }
  const captured = (await (await employee.get('/api/reports/' + ocrReport.id)).json()).report;
  expect(captured.lines).toHaveLength(2);
  const extraction = JSON.parse(captured.attachments[0].ocr);
  expect(extraction.pages).toHaveLength(2);
  expect(extraction.candidates).toHaveLength(2);
  expect(JSON.parse(captured.attachments[0].coveredLines)).toHaveLength(2);
  expect(captured.total).toBe(30);
  // OCR-07: a multipage source remains blocked until a person explicitly
  // confirms the visible receipt count on EVERY page of the original.
  const coverageUrl = '/api/reports/' + ocrReport.id + '/documents/'
    + captured.attachments[0].id + '/review';
  const pendingCoverage = async () => {
    const response = await employee.get(coverageUrl);
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).review.missingCoveragePages.length as number;
  };
  await expect.poll(pendingCoverage).toBe(2);
  for (let remaining = 2; remaining > 0; remaining--) {
    await board.getByRole('button', {
      name: 'Confirm că toate bonurile sunt acoperite', exact: true,
    }).first().click();
    await expect.poll(pendingCoverage).toBe(remaining - 1);
  }
  await expect(page.getByRole('button', { name: 'Trimite la aprobare' })).toBeEnabled();
  await page.getByRole('button', { name: 'Trimite la aprobare' }).click();
  await expect(page.getByText('La manager', { exact: true }).first()).toBeVisible();
  const scannedReport = await mutation(employee, '/api/reports', {
    purpose: 'OCR scanned ' + suffix,
  });
  await page.goto('/reports/' + scannedReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const scanData = await page.evaluate((tag) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 700;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 1200, 700);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 48px Arial';
    [
      'TEST VENDOR',
      'INVOICE NO SCAN-' + tag.toUpperCase(),
      '01.01.2026',
      'TOTAL 10.00 RON',
    ].forEach((line, n) => ctx.fillText(line, 80, 100 + n * 120));
    return canvas.toDataURL('image/png').split(',')[1];
  }, suffix);
  // Exercise the new default intake with a real raster image (PaddleOCR),
  // rather than only testing the PDF text layer or the legacy Single mode.
  await expect(page.getByRole('combobox', {name:'Ce conține documentul?', exact:true})).toHaveValue('Counted');
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // The counted mode must actually read a raster image, not just queue a job.
  // Confirm the detected count before the receipt editor opens.
  try {
    const scanCount = page.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
    await expect(scanCount.getByRole('heading',{name:'OCR a găsit 1 bon',exact:true})).toBeVisible({timeout:90000});
    await expect(scanCount.getByText(/Text OCR disponibil pe 1\/1 pagini/)).toBeVisible();
    await scanCount.getByRole('button',{name:'Da, sunt 1 bon',exact:true}).click();
    await expect(dialog).toBeVisible({timeout:30000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Counted-image OCR diagnostics', JSON.stringify({
      scan:source?.scan, state:extraction?.state,
      pages:extraction?.pages?.map((p:any)=>({number:p.number,error:p.error,boundaryReview:p.boundaryReview})),
      candidates:extraction?.candidates?.length
    }));
    throw error;
  }
  await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('10.00');
  await expect(dialog.locator('.receipt-source-workspace .receipt-original')).toBeVisible();
  await expect(page.getByRole('region', {name:'Verificarea documentelor', exact:true})).toHaveCount(0);
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  await expect(page).toHaveURL(new RegExp('/reports/' + scannedReport.id + '$'));
  const scanSaved = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
  const scanResult = JSON.parse(scanSaved.attachments[0].ocr);
  const scannedTotal = scanResult.candidates[0].fields.amount;
  expect(scannedTotal.value).toBe('10.00');
  expect(scannedTotal.source).toBe('ImageOcr');
  expect(scannedTotal.confidence).toBeGreaterThanOrEqual(0);
  expect(scannedTotal.confidence).toBeLessThanOrEqual(1);
  expect(scannedTotal.box.width).toBeGreaterThan(0);
  await page.screenshot({
    path: 'test-results/' + suffix + '-ocr-scan-geometry.png',
    fullPage: true,
  });
  // Exercise real OCR orientation and low-contrast intake, not a mocked provider.
  for (const mode of ['rotated', 'low-contrast']) {
    const extraReport = await mutation(employee, '/api/reports', {
      purpose: 'OCR ' + mode + ' ' + suffix,
    });
    await page.goto('/reports/' + extraReport.id);
    await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
    const data = await page.evaluate(
      ({ mode, tag }) => {
        const source = document.createElement('canvas');
        source.width = 1200;
        source.height = 900;
        const ctx = source.getContext('2d')!;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 1200, 900);
        ctx.fillStyle = mode === 'low-contrast' ? '#aaaaaa' : 'black';
        ctx.font = 'bold 46px Arial';
        [
          'TEST VENDOR',
          'INVOICE NO ' + mode.toUpperCase() + '-' + tag.toUpperCase(),
          '15.10.2026',
          'DESCRIPTION: OFFICE SUPPLIES',
          'TOTAL 123.45 RON',
        ].forEach((line, n) => ctx.fillText(line, 60, 100 + n * 140));
        if (mode === 'rotated') {
          const rotated = document.createElement('canvas');
          rotated.width = 900;
          rotated.height = 1200;
          const rotate = rotated.getContext('2d')!;
          rotate.translate(0, 1200);
          rotate.rotate(-Math.PI / 2);
          rotate.drawImage(source, 0, 0);
          return rotated.toDataURL('image/png').split(',')[1];
        }
        return source.toDataURL('image/png').split(',')[1];
      },
      { mode, tag: suffix },
    );
    await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Single');
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
    await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
    const result = (await (await employee.get('/api/reports/' + extraReport.id)).json()).report;
    const extracted = JSON.parse(result.attachments[0].ocr);
    expect(extracted.candidates[0].fields.amount.value).toBe('123.45');
    expect(extracted.candidates[0].fields.amount.box.width).toBeGreaterThan(0);
    await page.screenshot({
      path: 'test-results/' + suffix + '-ocr-' + mode + '.png',
      fullPage: true,
    });
  }
  // Close the editor without saving: the same newly uploaded document
  // must not reopen automatically and its compact review action is available.
  await dialog.getByRole('button', {name:'Închide', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  const compact = page.getByRole('region', {name:'Verificarea documentelor', exact:true});
  await expect(compact.getByRole('button', {name:'Revizuiește și creează bonul', exact:true})).toHaveCount(0);
  await expect(compact.locator('[data-ocr-group-id]')).toBeVisible();
  await compact.locator('[data-ocr-group-id]').click();
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  await dialog.getByRole('button', {name:'Închide', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await expect(compact.locator('.ocr-review-layout')).toHaveCount(0);
  // Three receipts on one raster, not three pages. Exercise the real OCR worker,
  // isolated preview, ordinary Save advancing the queue, and explicit Cancel.
  const multiPhotoReport = await mutation(employee, '/api/reports', { purpose: 'Three fiscal crops ' + suffix });
  await page.goto('/reports/' + multiPhotoReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const threeTotals = ['6.50', '4.58', '16.52'];
  // Browser projects share one database: the image bytes and printed dates
  // must differ. A renamed file with identical pixels is still a duplicate.
  const printedDate = suffix === 'mobile' ? '16.10.2026' : '15.10.2026';
  const multiPhoto = await page.evaluate(({totals, printedDate}) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 850;
    const c = canvas.getContext('2d')!;
    for (let i=0; i<3; i++) {
      const x = i * 500;
      c.fillStyle = i === 1 ? '#e1e1e1' : '#ffffff';
      c.fillRect(x, 0, 500, canvas.height);
      c.fillStyle = '#111111'; c.font = 'bold 35px monospace';
      const lines = [
        ['VENDOR ALFA','VENDOR BETA','VENDOR GAMA'][i],
        printedDate, 'ITEM 1', 'TOTAL ' + totals[i] + ' RON', 'BON FISCAL'
      ];
      lines.forEach((line,j) => c.fillText(line, x+14, j === 0 ? 34 : 34+j*150));
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, {totals:threeTotals, printedDate});
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page.getByLabel('Adaugă PDF sau fotografie', {exact:true}).setInputFiles({
    name: 'three-fiscal-' + suffix + '.png', mimeType:'image/png', buffer:Buffer.from(multiPhoto,'base64')
  });
  let photoReview: any = null;
  await expect.poll(async () => {
    const report = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
    const source = report.attachments.find((a:any) => !a.archived);
    if (!source) return 0;
    const response = await employee.get('/api/reports/' + multiPhotoReport.id + '/documents/' + source.id + '/review');
    if (!response.ok()) return 0;
    photoReview = (await response.json()).review;
    return photoReview?.candidates?.length || 0;
  }, {timeout:150000, intervals:[500,1000,2000,3000], message:'Three independent OCR receipts must be detected'}).toBe(3);
  expect(photoReview.duplicateUpload, 'Desktop and mobile fixtures must have different image bytes').toBe(false);
  await expect(dialog).toBeVisible({timeout:30000});
  await expect(dialog.getByText('OCR a detectat 3 bonuri',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toBeVisible();
  expect(photoReview.candidates).toHaveLength(3);
  for (let n=0; n<3; n++) {
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue(threeTotals[n]);
    await expect(dialog.locator('.receipt-position')).toHaveText('Bonul ' + (n+1) + ' din 3');
    const original = dialog.locator('.receipt-source-workspace .receipt-original');
    await expect(original.getByText('Extrasul bonului curent', {exact:true})).toBeVisible();
    const region = photoReview.candidates[n].regions[0];
    expect(Number(region.width) < 1 || Number(region.height) < 1).toBeTruthy();
    // Assert actual crop geometry, not only the toolbar caption. The application
    // uses exact decimal strings; the direct API fixture above returns numbers.
    await expect.poll(async () => original.locator('.document-image-stage').evaluate((stage, r) => {
      const img = stage.querySelector('img');
      if (!img?.complete || !img.naturalWidth) return false;
      const s = stage.getBoundingClientRect(), i = img.getBoundingClientRect();
      return s.width > 0 && s.height > 0 &&
        Math.abs(i.width * Number(r.width) - s.width) < 3 &&
        Math.abs(i.height * Number(r.height) - s.height) < 3 &&
        Math.abs(i.left + i.width * Number(r.x) - s.left) < 3 &&
        Math.abs(i.top + i.height * Number(r.y) - s.top) < 3;
    }, region)).toBe(true);
    if (n === 0) {
      await original.getByRole('button', {name:'Mărește', exact:true}).click();
      await expect(original.locator('output')).toHaveText('125%');
      await original.getByRole('button', {name:'Vezi pagina întreagă', exact:true}).click();
      await original.getByRole('button', {name:'Înapoi la bon', exact:true}).click();
    }
    await dialog.getByLabel('Furnizorul este din România?', {exact:true}).selectOption('no');
    await dialog.getByLabel('Tip cheltuială', {exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare', {exact:true}).fill('Verified fiscal crop ' + (n+1));
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button', {name:'Salvează bonul', exact:true}).click();
    await expect.poll(async () => (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report.lines.length).toBe(n+1);
  }
  await expect(dialog).not.toBeVisible();
  const threeSaved = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
  expect(threeSaved.lines).toHaveLength(3);
  await expect(page.locator('[data-expense-total]')).toHaveText('27,60 RON');
  await page.getByLabel('Adaugă PDF sau fotografie', {exact:true}).setInputFiles({
    name: 'cancel-fiscal-' + suffix + '.pdf', mimeType:'application/pdf',
    buffer:pdf([['CANCEL TEST ' + suffix, printedDate, 'TOTAL 99.10 RON', 'BON FISCAL']])
  });
  await expect(dialog).toBeVisible({timeout:90000});
  await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('99.10');
  await dialog.getByLabel('Descriere / justificare', {exact:true}).fill('Abandoned receipt');
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', {name:'Anulează', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(async () => {
    const r = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
    return r.attachments.filter((a:any) => !a.archived).length;
  }).toBe(1);
  expect((await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report.lines.length).toBe(3);
  // Normal intake: correct the detected count without drawing any region.
  const countedReport = await mutation(employee, '/api/reports', {purpose:'Counted receipts ' + suffix});
  await page.goto('/reports/' + countedReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await expect(page.getByRole('combobox',{name:'Ce conține documentul?',exact:true})).toHaveValue('Counted');
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles({
    name:'counted-'+suffix+'.pdf',mimeType:'application/pdf',
    buffer:pdf([['INVOICE NO COUNT-A-'+suffix,printedDate,'TOTAL 12.00 RON'],['INVOICE NO COUNT-B-'+suffix,printedDate,'TOTAL 23.00 RON']])
  });
  const countPanel=page.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
  await expect(countPanel.getByRole('heading',{name:'OCR a găsit 2 bonuri',exact:true})).toBeVisible({timeout:90000});
  await expect(dialog).toHaveCount(0);
  await countPanel.getByRole('button',{name:'Nu, modific numărul',exact:true}).click();
  await countPanel.getByLabel('Numărul real de bonuri',{exact:true}).fill('3');
  await countPanel.getByRole('button',{name:'Confirmă și începe completarea',exact:true}).click();
  for(const [index,amount] of ['12','23','34'].entries()){
    await expect(dialog).toBeVisible({timeout:30000});
    await expect(dialog.locator('.receipt-position')).toHaveText('Bonul '+(index+1)+' din 3');
    await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
    await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue('');
    await dialog.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
    await dialog.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
    await chooseCurrency(page, dialog.getByLabel('Moneda bonului',{exact:true}), 'RON');
    const textPane = dialog.getByRole('region',{name:'Text extras OCR',exact:true});
    await expect(textPane.locator('.ocr-text-line').filter({hasText:/TOTAL\s+12[.,]00/i})).toBeVisible();
    if (index < 2) {
      await dialog.getByRole('button',{name:'Alege din textul OCR: Total',exact:true}).click();
      const rawAmount = index === 0 ? /TOTAL\s+12[.,]00/i : /TOTAL\s+23[.,]00/i;
      await textPane.locator('.ocr-text-line').filter({hasText:rawAmount}).first().click();
      await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue(amount+'.00');
      await expect(textPane).toHaveAttribute('aria-busy','false');
    } else await dialog.getByLabel('Total bon în moneda documentului',{exact:true}).fill(amount);
    await dialog.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare',{exact:true}).fill('Counted receipt '+index);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button',{name:index<2?'Salvează și următorul':'Salvează bonul',exact:true}).click();
    await expect.poll(async () => (await (await employee.get('/api/reports/'+countedReport.id)).json()).report.lines.length).toBe(index+1);
  }
  await expect(dialog).not.toBeVisible();
  const countedSaved=await (await employee.get('/api/reports/'+countedReport.id)).json();
  expect(countedSaved.report.attachments).toHaveLength(1);
  expect(JSON.parse(countedSaved.report.attachments[0].coveredLines)).toHaveLength(3);
  expect(countedSaved.pendingIntake).toEqual([]);
  // Backward compatibility: seed old manual originals using the retained API,
  // then prove the new UI can finish those existing documents. New uploads
  // never offer the legacy non-OCR mode.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  // Wait for the committed header and refreshed report, not only for the
  // click to dispatch. The fixture's signed uploads use the exact report version.
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Alege fișiere',exact:true})).toBeEnabled();
  await expect.poll(async () => {
    const report=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
    return {payment:report.payment,costCenter:report.costCenter};
  }).toEqual({payment:'Personal',costCenter:cc});
  await expect(page.locator('.entry-mode-choice')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true})).toHaveCount(0);
  const oldSources = [
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ];
  for (const file of oldSources) {
    const current=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
    const grant=await mutation(employee,'/api/reports/'+manualReport.id+'/document-bundles',{
      version:current.version,name:file.name,size:file.buffer.length,mime:file.mimeType,
      hash:createHash('sha256').update(file.buffer).digest('hex'),receiptMode:'Manual'
    });
    const upload=await employee.post('/api'+grant.uploadUrl,{
      multipart:{version:String(current.version),reason:'Legacy manual fixture',file},
      headers:{'X-CSRF-TOKEN':await csrf(employee),'Idempotency-Key':crypto.randomUUID(),'X-Upload-Token':grant.token}
    });
    expect(upload.ok(),await upload.text()).toBeTruthy();
    const uploaded=await upload.json();
    await mutation(employee,'/api/reports/'+manualReport.id+'/document-bundles/'+grant.documentId+'/complete',{
      version:uploaded.version,token:grant.token
    });
    // No race between this historical fixture and the previous scanner job.
    await expect.poll(async () => {
      const report=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
      return report.attachments.find((attachment:any)=>attachment.id===grant.documentId)?.scan;
    },{timeout:90000}).toBe('Clean');
  }
  await page.reload();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeEnabled({timeout:90000});
  const sourceSelect=page.getByLabel('Document justificativ al cheltuielii',{exact:true});
  await expect(sourceSelect.locator('option')).toHaveCount(2,{timeout:90000});
  await sourceSelect.selectOption({label:'manual-source-a-'+suffix+'.pdf'});
  const pane=page.getByRole('complementary',{name:'Documente justificative în previzualizare',exact:true});
  await expect(pane).toContainText('manual-source-a-'+suffix+'.pdf');
  await pane.getByRole('button',{name:'Mărește',exact:true}).click();
  await expect(pane.locator('output')).toHaveText('125%');
  for(const [index,amount] of ['12','23'].entries()){
    await manualAdd.click();
    await expect(dialog).toBeVisible();
    await expect(pane.locator('output')).toHaveText('125%');
    await dialog.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
    await dialog.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
    await dialog.getByLabel('Total bon în moneda documentului',{exact:true}).fill(amount);
    await dialog.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare',{exact:true}).fill('Manually verified '+index);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button',{name:'Salvează bonul',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    await expect(pane.locator('output')).toHaveText('125%');
  }
  const manualSaved=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
  expect(manualSaved.lines).toHaveLength(2);
  expect(manualSaved.attachments).toHaveLength(2);
  expect(manualSaved.attachments.every((a:any)=>a.receiptMode==='Manual' && !a.capture && !a.ocr)).toBeTruthy();
  expect(JSON.parse(manualSaved.attachments.find((a:any)=>a.name.startsWith('manual-source-a')).coveredLines)).toHaveLength(2);
  // Regression: a standard Employee (not a trainer) uploads one real raster
  // image of three synthetic receipts. OCR must run; the count can be fixed
  // without opening text-selection or drawing tools.
  const standardUser = await create('standard-ocr-' + suffix, ['Employee'], manager.id);
  await mutation(admin, '/api/admin/users/' + standardUser.id, {
    username:'standard-ocr-'+suffix,name:'standard-ocr-'+suffix,email:'standard-ocr-'+suffix+'@example.invalid',
    worker:'standard-ocr-'+suffix,managerId:manager.id,costCenter:cc,active:true,roles:['Employee'],password:null,reason:'CI standard OCR fixture'
  }, 'PUT');
  const standardClient = await request.newContext({baseURL:'http://127.0.0.1:5080'});
  await login(standardClient,'standard-ocr-'+suffix,initial);
  await mutation(standardClient,'/api/auth/change-password',{current:initial,new:changed});
  const standardReport = await mutation(standardClient,'/api/reports',{purpose:'Standard three receipts '+suffix});
  const standardContext = await browser.newContext({baseURL:'http://127.0.0.1:5080',storageState:await standardClient.storageState(),
    viewport:page.viewportSize()!,isMobile:suffix==='mobile',hasTouch:suffix==='mobile'});
  const standardPage = await standardContext.newPage();
  await standardPage.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  try {
    await standardPage.goto('/reports/'+standardReport.id);
    await standardPage.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
    await standardPage.getByLabel('Centru de cost al decontului').selectOption(cc);
    await standardPage.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
    await expect(standardPage.locator('.entry-mode-choice')).toHaveCount(0);
    await expect(standardPage.getByText('Citire automată OCR activă pentru toate documentele noi.',{exact:false})).toBeVisible();
    await expect(standardPage.locator('[data-ui-section="report-facts"] input, [data-ui-section="report-facts"] select')).toHaveCount(0);
    await expect(standardPage.getByRole('combobox',{name:'Ce conține documentul?',exact:true})).toHaveCount(0);
    await expect(standardPage.getByRole('button',{name:'Alege fișiere',exact:true})).toBeEnabled();
    await expect(standardPage.getByRole('button',{name:'Istoric și aprobări',exact:true})).toHaveCount(0);
    await expect(standardPage.locator('.report-header-step')).toHaveCount(0);
    // Step 4: chooser/drop parity, invalid format handling and queue cancel.
    // These synthetic files must remain local, never become attachments.
    const dropzone=standardPage.locator('.lm-intake-dropzone');
    await expect(dropzone).toHaveAttribute('data-upload-enabled','true');
    const validDrop=await standardPage.evaluateHandle(()=>{
      const dt=new DataTransfer();
      dt.items.add(new File(['synthetic queue only'],'queue-a.pdf',{type:'application/pdf'}));
      dt.items.add(new File(['synthetic queue only'],'queue-b.png',{type:'image/png'}));
      return dt;
    });
    try {
      await dropzone.dispatchEvent('dragover',{dataTransfer:validDrop});
      await expect(dropzone).toHaveAttribute('data-drag-active','true');
      await dropzone.dispatchEvent('drop',{dataTransfer:validDrop});
    } finally {await validDrop.dispose();}
    const localQueue=standardPage.getByRole('region',{name:'Fișiere pregătite pentru încărcare',exact:true});
    await expect(localQueue.locator('.capture-queued-file')).toHaveCount(2);
    await expect(localQueue.getByText('queue-a.pdf',{exact:true})).toBeVisible();
    await expect(localQueue.getByText('queue-b.png',{exact:true})).toBeVisible();
    await expect(localQueue.getByRole('combobox')).toHaveCount(0);
    const invalidDrop=await standardPage.evaluateHandle(()=>{
      const dt=new DataTransfer();
      dt.items.add(new File(['<svg/>'],'unsupported.svg',{type:'image/svg+xml'}));
      return dt;
    });
    try {await dropzone.dispatchEvent('drop',{dataTransfer:invalidDrop});}
    finally {await invalidDrop.dispose();}
    await expect(standardPage.getByText(/Selecția conține un format neacceptat/)).toBeVisible();
    await expect(localQueue.locator('.capture-queued-file')).toHaveCount(2);
    await shot(standardPage,'step4-intake-queue');
    await localQueue.getByRole('button',{name:'Anulează selecția',exact:true}).click();
    await expect(localQueue).toHaveCount(0);
    expect((await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.attachments).toHaveLength(0);
    const photo=await standardPage.evaluate((tag)=>{
      const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=850;
      const ctx=canvas.getContext('2d')!;ctx.fillStyle='#dedede';ctx.fillRect(0,0,1800,850);
      ['12.00','23.00','34.00'].forEach((amount,n)=>{
        const x=35+n*600;
        ctx.fillStyle='white';ctx.fillRect(x,25,530,790);
        ctx.fillStyle='black';ctx.font='bold 34px Arial';
        ['BON FISCAL', 'MAGAZIN TEST '+String(n+1), 'NR '+tag.toUpperCase()+'-'+String(n+1),
          '15.10.2026', 'TOTAL '+amount+' RON'].forEach((line,i)=>ctx.fillText(line,x+25,115+i*130));
      });
      return canvas.toDataURL('image/png').split(',')[1];
    },'STD-'+suffix);
    await standardPage.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles({
      name:'standard-three-'+suffix+'.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')
    });
    const panel=standardPage.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
    await expect(panel.getByText(/Text OCR disponibil pe 1\/1 pagini/)).toBeVisible({timeout:90000});
    const progress=standardPage.getByRole('progressbar',{name:'Etape OCR finalizate',exact:true});
    await expect(progress).toHaveAttribute('value','4');
    await expect(progress).toHaveAttribute('max','4');
    await expect(progress).toHaveAttribute('aria-valuetext','4/4 etape finalizate');
    const details=(await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report;
    const source=details.attachments[0];
    expect(source.receiptMode).toBe('Counted');
    expect(source.capture).toBe(true);
    expect(source.scan).toBe('Clean');
    expect(JSON.parse(source.ocr).text).toBeUndefined();
    const reviewPath='/api/reports/'+standardReport.id+'/documents/'+source.id;
    const before=(await (await standardClient.get(reviewPath+'/review')).json()).review;
    expect(before.receiptCount.readablePages).toBe(1);
    if(before.receiptCount.detected===3){
      await panel.getByRole('button',{name:'Da, sunt 3 bonuri',exact:true}).click();
    }else{
      if(before.receiptCount.detected>0)await panel.getByRole('button',{name:'Nu, modific numărul',exact:true}).click();
      await panel.getByLabel('Numărul real de bonuri',{exact:true}).fill('3');
      await panel.getByRole('button',{name:'Confirmă și începe completarea',exact:true}).click();
    }
    await expect(standardPage.getByRole('button',{name:'Actualizează verificările',exact:true})).toHaveCount(0);
    const form=standardPage.locator('.receipt-modal-inline');
    for(const [index,amount] of ['12','23','34'].entries()){
      await expect(form.locator('.receipt-position')).toHaveText('Bonul '+(index+1)+' din 3',{timeout:30000});
    await expect(form.locator('.receipt-save-status')).not.toBeVisible();
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
    await expect(form.locator('.receipt-save-footer')).toHaveCSS('position','static');
    const receiptNav=form.getByRole('navigation',{name:'Navigare în bon',exact:true});
    await expect(receiptNav.locator('[data-receipt-nav="ocr"],[data-receipt-nav="finance"]')).toHaveCount(0);
    await expect(receiptNav.locator('.lm-receipt-nav-issue')).toHaveCount(0);
    await expect(form.locator('form')).toHaveCount(1);
    const originalPane=form.locator('.receipt-editor-layout > .receipt-original');
    await expect(originalPane).toBeVisible();
    const picture=await originalPane.boundingBox();
    const fields=await form.locator('form').boundingBox();
    if(suffix==='chromium') expect(picture!.x).toBeGreaterThanOrEqual(fields!.x+fields!.width-2);
    else expect(picture!.y).toBeLessThan(fields!.y);
    if(index===0){
      const beforeSave=await standardClient.get('/api/reports/'+standardReport.id);
      const beforeCount=(await beforeSave.json()).report.lines.length;
      const description=form.getByLabel('Descriere / justificare',{exact:true});
      const supplierCountry=form.getByLabel('Furnizorul este din România?',{exact:true});
      await description.fill('');
      await supplierCountry.selectOption('');
      const invalidLook = async (control: import('@playwright/test').Locator) => control.evaluate(el => {
        const sample=document.createElement('span');
        sample.style.color='var(--lm-danger)';
        el.parentElement!.appendChild(sample);
        const danger=getComputedStyle(sample).color;
        sample.style.color='var(--lm-danger-surface)';
        const tint=getComputedStyle(sample).color;
        sample.remove();
        const style=getComputedStyle(el);
        const label=el.closest('[data-ui-field]')?.querySelector('.field-label-row > label');
        return { border:style.borderTopColor===danger, background:style.backgroundColor===tint,
          label:!!label && getComputedStyle(label).color===danger };
      });
      const red={border:true,background:true,label:true};
      const clear={border:false,background:false,label:false};
      await expect.poll(()=>invalidLook(description)).toEqual(clear);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(clear);
      await form.getByRole('button',{name:'Salvează și următorul',exact:true}).click();
      await expect(form.locator('.receipt-save-status')).toBeVisible();
      await expect(form.locator('.receipt-save-status')).toContainText('Descriere / justificare');
      await expect(receiptNav.locator('[data-receipt-nav="description"] .lm-receipt-nav-issue')).toHaveText('1');
      await expect(description).toHaveAttribute('aria-invalid','true');
      await expect(supplierCountry).toHaveAttribute('aria-invalid','true');
      await expect.poll(()=>invalidLook(description)).toEqual(red);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(red);
      await form.locator('.receipt-save-status').getByRole('button',{name:'Descriere / justificare',exact:true}).click();
      await expect(description).toBeFocused();
      await description.fill('Corrected receipt');
      await expect(receiptNav.locator('[data-receipt-nav="description"] .lm-receipt-nav-issue')).toHaveCount(0);
      await expect(description).toHaveAttribute('aria-invalid','false');
      await expect.poll(()=>invalidLook(description)).toEqual(clear);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(red);
      await supplierCountry.selectOption('no');
      await expect(supplierCountry).toHaveAttribute('aria-invalid','false');
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(clear);
      expect((await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.lines.length).toBe(beforeCount);
    }
      await expect(form.getByRole('region',{name:'Text extras OCR',exact:true})).toHaveCount(0);
      await expect(form.locator('[data-ocr-target]')).toHaveCount(0);
      await expect(form.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
      const review=(await (await standardClient.get(reviewPath+'/review')).json()).review;
      const current=review.candidates.find((g:any)=>g.state==='ReviewRequired'&&!g.expenseId);
      expect((await standardClient.get(reviewPath+'/groups/'+current.id+'/text-lines')).status()).toBe(403);
      await form.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
      await form.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
      const currency=form.getByRole('combobox',{name:'Moneda bonului',exact:true});
      await expect(currency).toBeVisible();
      if(current.fields.currency?.value)await expect(currency).toHaveAttribute('data-value',String(current.fields.currency.value));
      await currency.click();
      const popup=standardPage.getByRole('listbox');
      const options=popup.getByRole('option');
      expect((await options.allTextContents()).slice(0,6)).toEqual(['RON','EUR','DKK','SEK','MDL','TRY']);
      await expect(popup).toBeVisible();
      const viewport=popup.locator('[data-radix-select-viewport]');
      expect(await viewport.evaluate(el=>el.clientHeight)).toBeLessThanOrEqual(200);
      await popup.getByRole('option',{name:'EUR',exact:true}).click();
      await expect(currency).toHaveAttribute('data-value','EUR');
      await chooseCurrency(standardPage,currency,'RON');
      const amountInput=form.getByLabel('Total bon în moneda documentului',{exact:true});
      if(current.fields.amount?.value)await expect(amountInput).toHaveValue(String(current.fields.amount.value));
      await expect(amountInput).toHaveAttribute('type','text');
      await expect(amountInput).toHaveAttribute('inputmode','decimal');
      await amountInput.fill('12,50');
      expect(await amountInput.evaluate((el:HTMLInputElement)=>el.checkValidity())).toBe(false);
      await amountInput.fill('12.50');
      expect(await amountInput.evaluate((el:HTMLInputElement)=>el.checkValidity())).toBe(true);
      await amountInput.press('ArrowUp');
      await amountInput.hover();
      await standardPage.mouse.wheel(0,150);
      await expect(amountInput).toHaveValue('12.50');
      await amountInput.fill(amount);
      await form.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
      await form.getByLabel('Descriere / justificare',{exact:true}).fill('Standard receipt '+index);
      await expect(form.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
      await form.getByRole('button',{name:index<2?'Salvează și următorul':'Salvează bonul',exact:true}).click();
      await expect.poll(async()=> (await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.lines.length).toBe(index+1);
    }
    await expect(form).not.toBeVisible();
    const finished=await (await standardClient.get('/api/reports/'+standardReport.id)).json();
    expect(finished.pendingIntake).toEqual([]);
    expect(JSON.parse(finished.report.attachments[0].coveredLines)).toHaveLength(3);
    expect(await standardPage.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(standardPage.viewportSize()!.width+2);
  } finally { await standardContext.close(); await standardClient.dispose(); }
  // Self-service profile and password change must work on desktop and mobile.
  await page.getByRole('button', { name: 'Profilul meu', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Profilul meu', exact: true })).toBeVisible();
  await page.getByLabel('Limba interfeței', { exact: true }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible();
  await page.getByLabel('Interface language', { exact: true }).selectOption('ro');
  await page.getByLabel('Parola actuală', { exact: true }).fill(changed);
  await page.getByLabel('Parola nouă', { exact: true }).fill('Profile-updated-Password3!');
  await page.getByLabel('Confirmă parola nouă', { exact: true }).fill('Different-password-123!');
  await page.getByRole('button', { name: 'Schimbă parola', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Parolele noi nu coincid');
  await page.getByLabel('Confirmă parola nouă', { exact: true }).fill('Profile-updated-Password3!');
  await page.getByRole('button', { name: 'Schimbă parola', exact: true }).click();
  await expect(
    page.getByText('Parola a fost schimbată. Celelalte sesiuni au fost închise.', { exact: true }),
  ).toBeVisible();
  expect((await employee.get('/api/me')).status()).toBe(401);
  await shot(page, '12-profile');
  await page.evaluate(() => window.dispatchEvent(new Event('decont:session-expired')));
  const expiredBanner = page.locator('.session-expired-banner');
  await expect(expiredBanner).toContainText('Sesiunea a expirat');
  await page.getByLabel('Limba interfeței', { exact: true }).selectOption('en');
  await expect(expiredBanner).toContainText('Your session has expired');
  await page.getByLabel('Interface language', { exact: true }).selectOption('ro');
  await expect(expiredBanner).toContainText('Sesiunea a expirat');
  page.once('dialog', (prompt) => prompt.accept());
  await page.getByRole('button', { name: 'Autentifică-te din nou' }).click();
  await expect(page.getByRole('heading', { name: 'Autentificare', exact: true })).toBeVisible();
  if (suffix === 'chromium') {
    const ctx = await browser.newContext({ storageState: await admin.storageState() });
    const ap = await ctx.newPage();
    await ap.goto('/');
    await ap.getByRole('button', { name: 'Utilizatori și acces', exact: true }).click();
    await expect(
      ap.getByRole('heading', { name: 'Utilizatori și acces', exact: true }),
    ).toBeVisible();
    await shot(ap, '10-users');
    await ap.getByRole('button', { name: 'Master Data', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Master Data',exact:true })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await financePage.getByRole('button',{name:'Aprobatori',exact:true}).click();
  await expect(financePage.getByLabel('Motiv / comentariu obligatoriu',{exact:true})).toBeVisible();
  await expect(financePage.getByRole('button',{name:'Salvează angajatul și aprobatorii',exact:true})).toBeDisabled();
  await expect(financePage.getByRole('button',{name:'Aprobă excepțional (Finance)',exact:true})).toHaveCount(0);
  await financeContext.close();
  detail = (await (await fin.get('/api/reports/' + report.id)).json()).report;
  expect(detail.revision).toBe(saved.revision);
  expect(detail.state).toBe('FINANCE_REVIEW');
  expect(detail.lines.find((l: any) => l.data.currency === 'EUR').estimatedRon).toBe(50);
  expect(detail.lines.find((l: any) => l.data.currency === 'EUR').financeRon).toBe(51);
  await mutation(fin, '/api/reports/' + report.id + '/actions/complete', {
    version: detail.version,
  });
  detail = (await (await fin.get('/api/reports/' + report.id)).json()).report;
  const exported = await mutation(fin, '/api/finance/reports/' + report.id + '/export', {
    version: detail.version,
  });
  if (suffix === 'chromium') {
    const ctx = await browser.newContext({ storageState: await fin.storageState() });
    const fp = await ctx.newPage();
    await fp.goto('/');
    await fp.getByRole('button', { name: 'Finance', exact: true }).click();
    await expect(fp.getByRole('heading', { name: 'Activități Finance',exact:true })).toBeVisible();
    await shot(fp, '06-finance-queue');
    await fp.locator('.report-link:visible').filter({ hasText: report.purpose }).first().click();
    await expect(fp.getByRole('heading', { name: report.purpose, exact: true })).toBeVisible();
    await shot(fp, '07-finance-report');
    await fp.getByRole('button', { name: 'ERP', exact: true }).click();
    await fp.getByText('Fișierul Import — toate cele 24 de coloane', { exact: true }).click();
    await expect(fp.getByRole('cell', { name: 'TEST-GL', exact: true }).first()).toBeVisible();
    await shot(fp, '08-erp-preview');
    await fp.getByRole('button', { name: 'Carduri și tranzacții', exact: true }).click();
    await expect(
      fp.getByRole('heading', { name: 'Carduri și tranzacții', exact: true }),
    ).toBeVisible();
    await shot(fp, '09-cards');
    await ctx.close();
  }
  const replay = await mutation(fin, '/api/finance/reports/' + report.id + '/export', {
    version: detail.version,
  });
  expect(replay.batchId).toBe(exported.batchId);
  const postingContext = await browser.newContext({ storageState: await fin.storageState() });
  const pp = await postingContext.newPage();
  await pp.goto('/');
  await expect(pp.getByRole('heading', { name: 'Privire de ansamblu', exact: true })).toBeVisible();
  const postingNav = async (label: string) => {
    const menu = pp.getByRole('button', { name: 'Deschide meniul', exact: true });
    if (await menu.isVisible()) await menu.click();
    await pp.getByRole('button', { name: label, exact: true }).click();
  };
  await postingNav('Situație contabilă');
  await expect(pp.getByRole('heading', { name: 'Situație contabilă', exact: true })).toBeVisible();
  const batchRow = pp
    .getByRole('row')
    .filter({ has: pp.getByRole('button', { name: report.number, exact: true }) });
  await batchRow.getByRole('button', { name: 'Vezi rândurile salvate', exact: true }).click();
  await expect(
    pp.getByRole('heading', { name: 'Rânduri contabile salvate', exact: true }),
  ).toBeVisible();
  await pp.screenshot({ path: info.outputPath('pdf04-accounting-overview.png'), fullPage: true });
  await batchRow.getByRole('button', { name: report.number, exact: true }).click();
  await pp.getByRole('button', { name: 'ERP', exact: true }).click();
  await expect(
    pp.getByText(
      'Export salvat: se afișează valorile istorice ale fișierului, nu mapările curente.',
      { exact: true },
    ),
  ).toBeVisible();
  const trace = pp.locator('.posting-lines article').first();
  await trace.getByText('Sursă și mapare', { exact: true }).click();
  await trace.getByRole('button', { name: 'Vezi documentul sursă', exact: true }).click();
  await expect(
    pp.getByRole('region', { name: 'Previzualizare document', exact: true }),
  ).toBeVisible();
  await pp.screenshot({ path: info.outputPath('pdf04-source-linked-posting.png'), fullPage: true });
  const overflow = await pp.evaluate(() =>
    Array.from(document.querySelectorAll('main *'))
      .map((el) => ({
        tag: el.tagName,
        classes: String(el.className),
        right: el.getBoundingClientRect().right,
        text: el.textContent?.slice(0, 70),
      }))
      .filter((el) => el.right > window.innerWidth + 1)
      .slice(0, 20),
  );
  if (overflow.length) console.log('Posting overflow diagnostics', JSON.stringify(overflow));
  await expect
    .poll(() => pp.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(pp.viewportSize()!.width);
  // Finance can use the operational accounting workspace but cannot open configuration.
  await pp.goto('/finance-settings');
  await expect(pp.getByRole('heading', { name: 'Acces indisponibil', exact:true })).toBeVisible();
  await postingContext.close();
  const configurationContext = await browser.newContext({ storageState: await admin.storageState() });
  const configurationPage = await configurationContext.newPage();
  await configurationPage.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await configurationPage.goto('/finance-settings');
  await expect(configurationPage.getByRole('heading', {name:'Configurare financiară',exact:true})).toBeVisible();
  await configurationPage.locator('.lm-directory-grid a[href="/finance-vehicles"]').click();
  await expect(configurationPage).toHaveURL(/\/finance-vehicles$/);
  const vehicle = configurationPage.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
  await expect(vehicle.locator('h4').first()).toBeVisible();
  await expect(vehicle.getByLabel('Procent deductibil auto', { exact: true })).toHaveValue('50');
  await vehicle.getByLabel('Procent deductibil auto', { exact: true }).fill('75');
  await vehicle.getByLabel('Se aplică din', { exact: true }).fill('2027-02-01');
  await vehicle.getByLabel('Cod deductibil — TVA 21%', { exact: true }).fill('TEST-FUTURE-75');
  await vehicle.getByLabel('Cod nedeductibil — TVA 21%', { exact: true }).fill('TEST-FUTURE-25');
  await vehicle
    .getByLabel('Motiv schimbare procent', { exact: true })
    .fill('Synthetic future vehicle policy');
  await vehicle.getByRole('button', { name: 'Salvează procentul auto', exact: true }).click();
  await expect(vehicle.locator('.simple-row').first()).toContainText(/75(?:[,.]0+)?%/);
  const vehiclePolicies = await (await admin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await configurationPage.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await configurationContext.close();
  const accounting = await fin.get('/api/reports/' + report.id + '/accounting-details');
  expect(accounting.ok()).toBeTruthy();
  expect((await accounting.body()).subarray(0, 2).toString()).toBe('PK');
  const download = await fin.get('/api/batches/' + exported.batchId + '/xlsx');
  expect(download.ok()).toBeTruthy();
  expect((await download.body()).subarray(0, 2).toString()).toBe('PK');
  await mutation(fin, '/api/finance/batches/' + exported.batchId + '/posted', {
    version: exported.report.version,
    reference: 'CI-' + suffix,
  });
  const reportPdfResponse = await employee.get('/api/reports/' + report.id + '/pdf');
  expect(reportPdfResponse.ok(), await reportPdfResponse.text()).toBeTruthy();
  expect((await reportPdfResponse.body()).subarray(0, 5).toString()).toBe('%PDF-');
  const pack = await employee.get('/api/reports/' + report.id + '/pack');
  expect(pack.ok()).toBeTruthy();
  await page.goto('/dashboard');
  // Status and ownership are intentionally separate values in the same cell.
  // Scope the assertion to this report rather than matching any posted expense.
  const postedList = page.getByRole('region', {name:'Toate deconturile'});
  if (suffix === 'chromium') {
    const postedRow = postedList.locator('tbody tr').filter({hasText: report.number});
    await expect(postedRow).toBeVisible();
    await expect(postedRow.locator('.badge')).toHaveText('Postat');
    await expect(postedRow.locator('.report-role-note')).toHaveText('Al meu');
    await expect(postedRow).toContainText('RON');
  } else {
    const reportCard = postedList.locator('.report-cards .report-card').filter({hasText: report.number});
    await expect(reportCard).toBeVisible();
    await expect(reportCard.locator('.badge')).toHaveText('Postat');
    await expect(reportCard).toContainText('RON');
  }
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(page.viewportSize()!.width);
  await shot(page, '02-dashboard');
  await page.screenshot({ path: 'test-results/' + suffix + '-report.png', fullPage: true });
  const ocrReport = await mutation(employee, '/api/reports', {
    purpose: 'OCR multipage ' + suffix,
  });
  await page.goto('/reports/' + ocrReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const pdfFixture = (() => {
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R',
      '',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R',
      '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    for (const i of [0, 1]) {
      objects[2 + i * 2] += ' >>';
      const text = [
        'TEST VENDOR ' + (i + 1),
        'INVOICE NO OCR00' + (i + 1) + '-' + suffix,
        '01.01.2026',
        'TOTAL ' + (i + 1) * 10 + '.00 RON',
      ];
      const stream =
        'BT /F1 20 Tf 50 750 Td ' +
        text.map((v, n) => (n ? '0 -40 Td ' : '') + '(' + v + ') Tj').join(' ') +
        ' ET';
      objects[3 + i * 2] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    }
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((v, i) => {
      offsets.push(Buffer.byteLength(pdf));
      pdf += i + 1 + ' 0 obj\n' + v + '\nendobj\n';
    });
    const offset = Buffer.byteLength(pdf);
    pdf +=
      'xref\n0 ' +
      (objects.length + 1) +
      '\n0000000000 65535 f \n' +
      offsets
        .slice(1)
        .map((v) => String(v).padStart(10, '0') + ' 00000 n \n')
        .join('') +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      offset +
      '\n%%EOF';
    return Buffer.from(pdf);
  })();
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'two-invoices-' + suffix + '.pdf',
      mimeType: 'application/pdf',
      buffer: pdfFixture,
    });
  const board = page.getByRole('region', { name: 'Verificarea documentelor', exact: true });
  await expect(dialog).toBeVisible({timeout:90000});
  await expect(board).toHaveCount(0);
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  // The confirmed report header remains visible as a read-only summary
  // throughout receipt entry; never bring back the editable first step.
  await expect(page.locator('.report-header-brief')).toBeVisible();
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'Editează datele generale',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Scopul decontului',{exact:true})).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('/reports/' + ocrReport.id + '$'));
  await expect(board.getByRole('button', {name:'Revizuiește și creează bonul', exact:true})).toHaveCount(0);
  // Clean extraction fills the first receipt in the report. The second
  // follows via Save and next without a separate review page.
  await page.screenshot({ path: 'test-results/' + suffix + '-ocr-review.png', fullPage: true });
  for (let n = 0; n < 2; n++) {
    const reviewJson = await employee.get('/api/reports/' + ocrReport.id + '/documents/'
      + ((await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.attachments[0].id)
      + '/review');
    expect(reviewJson.ok(), await reviewJson.text()).toBeTruthy();
    const review = (await reviewJson.json()).review;
    const next = review.candidates.findIndex((g: any) => g.state !== 'Verified');
    expect(next).toBeGreaterThanOrEqual(0);
    await expect(dialog).toBeVisible({ timeout: 90000 });
    await expect(
      dialog.getByLabel('Total bon în moneda documentului', { exact: true }),
    ).toHaveValue(String((n + 1) * 10) + '.00');
    await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('no');
    await dialog.getByLabel('Tip cheltuială', { exact: true }).selectOption(cat);
    await dialog
      .getByLabel('Descriere / justificare', { exact: true })
      .fill('Confirmed OCR page ' + (n + 1));
    const verifiedBefore = (await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.lines.length;
    const confirmed = dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ });
    await expect(confirmed).toHaveCount(0);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
    await dialog.getByRole('button', { name: n === 0 ? 'Salvează și următorul' : 'Salvează bonul', exact: true }).click();
    // Verify each receipt was saved, including automatic next-group entry.
    await expect.poll(async () =>
      ((await (await employee.get('/api/reports/' + ocrReport.id)).json()).report.lines.length),
    ).toBe(verifiedBefore + 1);
    if (n === 0) await expect(dialog).toBeVisible();
    else await expect(dialog).not.toBeVisible();
  }
  const captured = (await (await employee.get('/api/reports/' + ocrReport.id)).json()).report;
  expect(captured.lines).toHaveLength(2);
  const extraction = JSON.parse(captured.attachments[0].ocr);
  expect(extraction.pages).toHaveLength(2);
  expect(extraction.candidates).toHaveLength(2);
  expect(JSON.parse(captured.attachments[0].coveredLines)).toHaveLength(2);
  expect(captured.total).toBe(30);
  // OCR-07: a multipage source remains blocked until a person explicitly
  // confirms the visible receipt count on EVERY page of the original.
  const coverageUrl = '/api/reports/' + ocrReport.id + '/documents/'
    + captured.attachments[0].id + '/review';
  const pendingCoverage = async () => {
    const response = await employee.get(coverageUrl);
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).review.missingCoveragePages.length as number;
  };
  await expect.poll(pendingCoverage).toBe(2);
  for (let remaining = 2; remaining > 0; remaining--) {
    await board.getByRole('button', {
      name: 'Confirm că toate bonurile sunt acoperite', exact: true,
    }).first().click();
    await expect.poll(pendingCoverage).toBe(remaining - 1);
  }
  await expect(page.getByRole('button', { name: 'Trimite la aprobare' })).toBeEnabled();
  await page.getByRole('button', { name: 'Trimite la aprobare' }).click();
  await expect(page.getByText('La manager', { exact: true }).first()).toBeVisible();
  const scannedReport = await mutation(employee, '/api/reports', {
    purpose: 'OCR scanned ' + suffix,
  });
  await page.goto('/reports/' + scannedReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const scanData = await page.evaluate((tag) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 700;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 1200, 700);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 48px Arial';
    [
      'TEST VENDOR',
      'INVOICE NO SCAN-' + tag.toUpperCase(),
      '01.01.2026',
      'TOTAL 10.00 RON',
    ].forEach((line, n) => ctx.fillText(line, 80, 100 + n * 120));
    return canvas.toDataURL('image/png').split(',')[1];
  }, suffix);
  // Exercise the new default intake with a real raster image (PaddleOCR),
  // rather than only testing the PDF text layer or the legacy Single mode.
  await expect(page.getByRole('combobox', {name:'Ce conține documentul?', exact:true})).toHaveValue('Counted');
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // The counted mode must actually read a raster image, not just queue a job.
  // Confirm the detected count before the receipt editor opens.
  try {
    const scanCount = page.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
    await expect(scanCount.getByRole('heading',{name:'OCR a găsit 1 bon',exact:true})).toBeVisible({timeout:90000});
    await expect(scanCount.getByText(/Text OCR disponibil pe 1\/1 pagini/)).toBeVisible();
    await scanCount.getByRole('button',{name:'Da, sunt 1 bon',exact:true}).click();
    await expect(dialog).toBeVisible({timeout:30000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Counted-image OCR diagnostics', JSON.stringify({
      scan:source?.scan, state:extraction?.state,
      pages:extraction?.pages?.map((p:any)=>({number:p.number,error:p.error,boundaryReview:p.boundaryReview})),
      candidates:extraction?.candidates?.length
    }));
    throw error;
  }
  await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('10.00');
  await expect(dialog.locator('.receipt-source-workspace .receipt-original')).toBeVisible();
  await expect(page.getByRole('region', {name:'Verificarea documentelor', exact:true})).toHaveCount(0);
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  await expect(page).toHaveURL(new RegExp('/reports/' + scannedReport.id + '$'));
  const scanSaved = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
  const scanResult = JSON.parse(scanSaved.attachments[0].ocr);
  const scannedTotal = scanResult.candidates[0].fields.amount;
  expect(scannedTotal.value).toBe('10.00');
  expect(scannedTotal.source).toBe('ImageOcr');
  expect(scannedTotal.confidence).toBeGreaterThanOrEqual(0);
  expect(scannedTotal.confidence).toBeLessThanOrEqual(1);
  expect(scannedTotal.box.width).toBeGreaterThan(0);
  await page.screenshot({
    path: 'test-results/' + suffix + '-ocr-scan-geometry.png',
    fullPage: true,
  });
  // Exercise real OCR orientation and low-contrast intake, not a mocked provider.
  for (const mode of ['rotated', 'low-contrast']) {
    const extraReport = await mutation(employee, '/api/reports', {
      purpose: 'OCR ' + mode + ' ' + suffix,
    });
    await page.goto('/reports/' + extraReport.id);
    await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
    const data = await page.evaluate(
      ({ mode, tag }) => {
        const source = document.createElement('canvas');
        source.width = 1200;
        source.height = 900;
        const ctx = source.getContext('2d')!;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 1200, 900);
        ctx.fillStyle = mode === 'low-contrast' ? '#aaaaaa' : 'black';
        ctx.font = 'bold 46px Arial';
        [
          'TEST VENDOR',
          'INVOICE NO ' + mode.toUpperCase() + '-' + tag.toUpperCase(),
          '15.10.2026',
          'DESCRIPTION: OFFICE SUPPLIES',
          'TOTAL 123.45 RON',
        ].forEach((line, n) => ctx.fillText(line, 60, 100 + n * 140));
        if (mode === 'rotated') {
          const rotated = document.createElement('canvas');
          rotated.width = 900;
          rotated.height = 1200;
          const rotate = rotated.getContext('2d')!;
          rotate.translate(0, 1200);
          rotate.rotate(-Math.PI / 2);
          rotate.drawImage(source, 0, 0);
          return rotated.toDataURL('image/png').split(',')[1];
        }
        return source.toDataURL('image/png').split(',')[1];
      },
      { mode, tag: suffix },
    );
    await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Single');
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
    await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
    const result = (await (await employee.get('/api/reports/' + extraReport.id)).json()).report;
    const extracted = JSON.parse(result.attachments[0].ocr);
    expect(extracted.candidates[0].fields.amount.value).toBe('123.45');
    expect(extracted.candidates[0].fields.amount.box.width).toBeGreaterThan(0);
    await page.screenshot({
      path: 'test-results/' + suffix + '-ocr-' + mode + '.png',
      fullPage: true,
    });
  }
  // Close the editor without saving: the same newly uploaded document
  // must not reopen automatically and its compact review action is available.
  await dialog.getByRole('button', {name:'Închide', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  const compact = page.getByRole('region', {name:'Verificarea documentelor', exact:true});
  await expect(compact.getByRole('button', {name:'Revizuiește și creează bonul', exact:true})).toHaveCount(0);
  await expect(compact.locator('[data-ocr-group-id]')).toBeVisible();
  await compact.locator('[data-ocr-group-id]').click();
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  await dialog.getByRole('button', {name:'Închide', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await expect(compact.locator('.ocr-review-layout')).toHaveCount(0);
  // Three receipts on one raster, not three pages. Exercise the real OCR worker,
  // isolated preview, ordinary Save advancing the queue, and explicit Cancel.
  const multiPhotoReport = await mutation(employee, '/api/reports', { purpose: 'Three fiscal crops ' + suffix });
  await page.goto('/reports/' + multiPhotoReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button', { name: 'Confirmă și treci la cheltuieli' }).click();
  const threeTotals = ['6.50', '4.58', '16.52'];
  // Browser projects share one database: the image bytes and printed dates
  // must differ. A renamed file with identical pixels is still a duplicate.
  const printedDate = suffix === 'mobile' ? '16.10.2026' : '15.10.2026';
  const multiPhoto = await page.evaluate(({totals, printedDate}) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500; canvas.height = 850;
    const c = canvas.getContext('2d')!;
    for (let i=0; i<3; i++) {
      const x = i * 500;
      c.fillStyle = i === 1 ? '#e1e1e1' : '#ffffff';
      c.fillRect(x, 0, 500, canvas.height);
      c.fillStyle = '#111111'; c.font = 'bold 35px monospace';
      const lines = [
        ['VENDOR ALFA','VENDOR BETA','VENDOR GAMA'][i],
        printedDate, 'ITEM 1', 'TOTAL ' + totals[i] + ' RON', 'BON FISCAL'
      ];
      lines.forEach((line,j) => c.fillText(line, x+14, j === 0 ? 34 : 34+j*150));
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, {totals:threeTotals, printedDate});
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page.getByLabel('Adaugă PDF sau fotografie', {exact:true}).setInputFiles({
    name: 'three-fiscal-' + suffix + '.png', mimeType:'image/png', buffer:Buffer.from(multiPhoto,'base64')
  });
  let photoReview: any = null;
  await expect.poll(async () => {
    const report = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
    const source = report.attachments.find((a:any) => !a.archived);
    if (!source) return 0;
    const response = await employee.get('/api/reports/' + multiPhotoReport.id + '/documents/' + source.id + '/review');
    if (!response.ok()) return 0;
    photoReview = (await response.json()).review;
    return photoReview?.candidates?.length || 0;
  }, {timeout:150000, intervals:[500,1000,2000,3000], message:'Three independent OCR receipts must be detected'}).toBe(3);
  expect(photoReview.duplicateUpload, 'Desktop and mobile fixtures must have different image bytes').toBe(false);
  await expect(dialog).toBeVisible({timeout:30000});
  await expect(dialog.getByText('OCR a detectat 3 bonuri',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toBeVisible();
  expect(photoReview.candidates).toHaveLength(3);
  for (let n=0; n<3; n++) {
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue(threeTotals[n]);
    await expect(dialog.locator('.receipt-position')).toHaveText('Bonul ' + (n+1) + ' din 3');
    const original = dialog.locator('.receipt-source-workspace .receipt-original');
    await expect(original.getByText('Extrasul bonului curent', {exact:true})).toBeVisible();
    const region = photoReview.candidates[n].regions[0];
    expect(Number(region.width) < 1 || Number(region.height) < 1).toBeTruthy();
    // Assert actual crop geometry, not only the toolbar caption. The application
    // uses exact decimal strings; the direct API fixture above returns numbers.
    await expect.poll(async () => original.locator('.document-image-stage').evaluate((stage, r) => {
      const img = stage.querySelector('img');
      if (!img?.complete || !img.naturalWidth) return false;
      const s = stage.getBoundingClientRect(), i = img.getBoundingClientRect();
      return s.width > 0 && s.height > 0 &&
        Math.abs(i.width * Number(r.width) - s.width) < 3 &&
        Math.abs(i.height * Number(r.height) - s.height) < 3 &&
        Math.abs(i.left + i.width * Number(r.x) - s.left) < 3 &&
        Math.abs(i.top + i.height * Number(r.y) - s.top) < 3;
    }, region)).toBe(true);
    if (n === 0) {
      await original.getByRole('button', {name:'Mărește', exact:true}).click();
      await expect(original.locator('output')).toHaveText('125%');
      await original.getByRole('button', {name:'Vezi pagina întreagă', exact:true}).click();
      await original.getByRole('button', {name:'Înapoi la bon', exact:true}).click();
    }
    await dialog.getByLabel('Furnizorul este din România?', {exact:true}).selectOption('no');
    await dialog.getByLabel('Tip cheltuială', {exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare', {exact:true}).fill('Verified fiscal crop ' + (n+1));
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button', {name:'Salvează bonul', exact:true}).click();
    await expect.poll(async () => (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report.lines.length).toBe(n+1);
  }
  await expect(dialog).not.toBeVisible();
  const threeSaved = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
  expect(threeSaved.lines).toHaveLength(3);
  await expect(page.locator('[data-expense-total]')).toHaveText('27,60 RON');
  await page.getByLabel('Adaugă PDF sau fotografie', {exact:true}).setInputFiles({
    name: 'cancel-fiscal-' + suffix + '.pdf', mimeType:'application/pdf',
    buffer:pdf([['CANCEL TEST ' + suffix, printedDate, 'TOTAL 99.10 RON', 'BON FISCAL']])
  });
  await expect(dialog).toBeVisible({timeout:90000});
  await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('99.10');
  await dialog.getByLabel('Descriere / justificare', {exact:true}).fill('Abandoned receipt');
  page.once('dialog', prompt => prompt.accept());
  await dialog.getByRole('button', {name:'Anulează', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await expect.poll(async () => {
    const r = (await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report;
    return r.attachments.filter((a:any) => !a.archived).length;
  }).toBe(1);
  expect((await (await employee.get('/api/reports/' + multiPhotoReport.id)).json()).report.lines.length).toBe(3);
  // Normal intake: correct the detected count without drawing any region.
  const countedReport = await mutation(employee, '/api/reports', {purpose:'Counted receipts ' + suffix});
  await page.goto('/reports/' + countedReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await expect(page.getByRole('combobox',{name:'Ce conține documentul?',exact:true})).toHaveValue('Counted');
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles({
    name:'counted-'+suffix+'.pdf',mimeType:'application/pdf',
    buffer:pdf([['INVOICE NO COUNT-A-'+suffix,printedDate,'TOTAL 12.00 RON'],['INVOICE NO COUNT-B-'+suffix,printedDate,'TOTAL 23.00 RON']])
  });
  const countPanel=page.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
  await expect(countPanel.getByRole('heading',{name:'OCR a găsit 2 bonuri',exact:true})).toBeVisible({timeout:90000});
  await expect(dialog).toHaveCount(0);
  await countPanel.getByRole('button',{name:'Nu, modific numărul',exact:true}).click();
  await countPanel.getByLabel('Numărul real de bonuri',{exact:true}).fill('3');
  await countPanel.getByRole('button',{name:'Confirmă și începe completarea',exact:true}).click();
  for(const [index,amount] of ['12','23','34'].entries()){
    await expect(dialog).toBeVisible({timeout:30000});
    await expect(dialog.locator('.receipt-position')).toHaveText('Bonul '+(index+1)+' din 3');
    await expect(dialog.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
    await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue('');
    await dialog.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
    await dialog.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
    await chooseCurrency(page, dialog.getByLabel('Moneda bonului',{exact:true}), 'RON');
    const textPane = dialog.getByRole('region',{name:'Text extras OCR',exact:true});
    await expect(textPane.locator('.ocr-text-line').filter({hasText:/TOTAL\s+12[.,]00/i})).toBeVisible();
    if (index < 2) {
      await dialog.getByRole('button',{name:'Alege din textul OCR: Total',exact:true}).click();
      const rawAmount = index === 0 ? /TOTAL\s+12[.,]00/i : /TOTAL\s+23[.,]00/i;
      await textPane.locator('.ocr-text-line').filter({hasText:rawAmount}).first().click();
      await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue(amount+'.00');
      await expect(textPane).toHaveAttribute('aria-busy','false');
    } else await dialog.getByLabel('Total bon în moneda documentului',{exact:true}).fill(amount);
    await dialog.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare',{exact:true}).fill('Counted receipt '+index);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button',{name:index<2?'Salvează și următorul':'Salvează bonul',exact:true}).click();
    await expect.poll(async () => (await (await employee.get('/api/reports/'+countedReport.id)).json()).report.lines.length).toBe(index+1);
  }
  await expect(dialog).not.toBeVisible();
  const countedSaved=await (await employee.get('/api/reports/'+countedReport.id)).json();
  expect(countedSaved.report.attachments).toHaveLength(1);
  expect(JSON.parse(countedSaved.report.attachments[0].coveredLines)).toHaveLength(3);
  expect(countedSaved.pendingIntake).toEqual([]);
  // Backward compatibility: seed old manual originals using the retained API,
  // then prove the new UI can finish those existing documents. New uploads
  // never offer the legacy non-OCR mode.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  // Wait for the committed header and refreshed report, not only for the
  // click to dispatch. The fixture's signed uploads use the exact report version.
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Alege fișiere',exact:true})).toBeEnabled();
  await expect.poll(async () => {
    const report=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
    return {payment:report.payment,costCenter:report.costCenter};
  }).toEqual({payment:'Personal',costCenter:cc});
  await expect(page.locator('.entry-mode-choice')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true})).toHaveCount(0);
  const oldSources = [
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ];
  for (const file of oldSources) {
    const current=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
    const grant=await mutation(employee,'/api/reports/'+manualReport.id+'/document-bundles',{
      version:current.version,name:file.name,size:file.buffer.length,mime:file.mimeType,
      hash:createHash('sha256').update(file.buffer).digest('hex'),receiptMode:'Manual'
    });
    const upload=await employee.post('/api'+grant.uploadUrl,{
      multipart:{version:String(current.version),reason:'Legacy manual fixture',file},
      headers:{'X-CSRF-TOKEN':await csrf(employee),'Idempotency-Key':crypto.randomUUID(),'X-Upload-Token':grant.token}
    });
    expect(upload.ok(),await upload.text()).toBeTruthy();
    const uploaded=await upload.json();
    await mutation(employee,'/api/reports/'+manualReport.id+'/document-bundles/'+grant.documentId+'/complete',{
      version:uploaded.version,token:grant.token
    });
    // No race between this historical fixture and the previous scanner job.
    await expect.poll(async () => {
      const report=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
      return report.attachments.find((attachment:any)=>attachment.id===grant.documentId)?.scan;
    },{timeout:90000}).toBe('Clean');
  }
  await page.reload();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeEnabled({timeout:90000});
  const sourceSelect=page.getByLabel('Document justificativ al cheltuielii',{exact:true});
  await expect(sourceSelect.locator('option')).toHaveCount(2,{timeout:90000});
  await sourceSelect.selectOption({label:'manual-source-a-'+suffix+'.pdf'});
  const pane=page.getByRole('complementary',{name:'Documente justificative în previzualizare',exact:true});
  await expect(pane).toContainText('manual-source-a-'+suffix+'.pdf');
  await pane.getByRole('button',{name:'Mărește',exact:true}).click();
  await expect(pane.locator('output')).toHaveText('125%');
  for(const [index,amount] of ['12','23'].entries()){
    await manualAdd.click();
    await expect(dialog).toBeVisible();
    await expect(pane.locator('output')).toHaveText('125%');
    await dialog.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
    await dialog.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
    await dialog.getByLabel('Total bon în moneda documentului',{exact:true}).fill(amount);
    await dialog.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
    await dialog.getByLabel('Descriere / justificare',{exact:true}).fill('Manually verified '+index);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    await dialog.getByRole('button',{name:'Salvează bonul',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    await expect(pane.locator('output')).toHaveText('125%');
  }
  const manualSaved=(await (await employee.get('/api/reports/'+manualReport.id)).json()).report;
  expect(manualSaved.lines).toHaveLength(2);
  expect(manualSaved.attachments).toHaveLength(2);
  expect(manualSaved.attachments.every((a:any)=>a.receiptMode==='Manual' && !a.capture && !a.ocr)).toBeTruthy();
  expect(JSON.parse(manualSaved.attachments.find((a:any)=>a.name.startsWith('manual-source-a')).coveredLines)).toHaveLength(2);
  // Regression: a standard Employee (not a trainer) uploads one real raster
  // image of three synthetic receipts. OCR must run; the count can be fixed
  // without opening text-selection or drawing tools.
  const standardUser = await create('standard-ocr-' + suffix, ['Employee'], manager.id);
  await mutation(admin, '/api/admin/users/' + standardUser.id, {
    username:'standard-ocr-'+suffix,name:'standard-ocr-'+suffix,email:'standard-ocr-'+suffix+'@example.invalid',
    worker:'standard-ocr-'+suffix,managerId:manager.id,costCenter:cc,active:true,roles:['Employee'],password:null,reason:'CI standard OCR fixture'
  }, 'PUT');
  const standardClient = await request.newContext({baseURL:'http://127.0.0.1:5080'});
  await login(standardClient,'standard-ocr-'+suffix,initial);
  await mutation(standardClient,'/api/auth/change-password',{current:initial,new:changed});
  const standardReport = await mutation(standardClient,'/api/reports',{purpose:'Standard three receipts '+suffix});
  const standardContext = await browser.newContext({baseURL:'http://127.0.0.1:5080',storageState:await standardClient.storageState(),
    viewport:page.viewportSize()!,isMobile:suffix==='mobile',hasTouch:suffix==='mobile'});
  const standardPage = await standardContext.newPage();
  await standardPage.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  try {
    await standardPage.goto('/reports/'+standardReport.id);
    await standardPage.getByLabel('Metoda de plată a decontului',{exact:true}).selectOption('Personal');
    await standardPage.getByLabel('Centru de cost al decontului').selectOption(cc);
    await standardPage.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
    await expect(standardPage.locator('.entry-mode-choice')).toHaveCount(0);
    await expect(standardPage.getByText('Citire automată OCR activă pentru toate documentele noi.',{exact:false})).toBeVisible();
    await expect(standardPage.locator('[data-ui-section="report-facts"] input, [data-ui-section="report-facts"] select')).toHaveCount(0);
    await expect(standardPage.getByRole('combobox',{name:'Ce conține documentul?',exact:true})).toHaveCount(0);
    await expect(standardPage.getByRole('button',{name:'Alege fișiere',exact:true})).toBeEnabled();
    await expect(standardPage.getByRole('button',{name:'Istoric și aprobări',exact:true})).toHaveCount(0);
    await expect(standardPage.locator('.report-header-step')).toHaveCount(0);
    // Step 4: chooser/drop parity, invalid format handling and queue cancel.
    // These synthetic files must remain local, never become attachments.
    const dropzone=standardPage.locator('.lm-intake-dropzone');
    await expect(dropzone).toHaveAttribute('data-upload-enabled','true');
    const validDrop=await standardPage.evaluateHandle(()=>{
      const dt=new DataTransfer();
      dt.items.add(new File(['synthetic queue only'],'queue-a.pdf',{type:'application/pdf'}));
      dt.items.add(new File(['synthetic queue only'],'queue-b.png',{type:'image/png'}));
      return dt;
    });
    try {
      await dropzone.dispatchEvent('dragover',{dataTransfer:validDrop});
      await expect(dropzone).toHaveAttribute('data-drag-active','true');
      await dropzone.dispatchEvent('drop',{dataTransfer:validDrop});
    } finally {await validDrop.dispose();}
    const localQueue=standardPage.getByRole('region',{name:'Fișiere pregătite pentru încărcare',exact:true});
    await expect(localQueue.locator('.capture-queued-file')).toHaveCount(2);
    await expect(localQueue.getByText('queue-a.pdf',{exact:true})).toBeVisible();
    await expect(localQueue.getByText('queue-b.png',{exact:true})).toBeVisible();
    await expect(localQueue.getByRole('combobox')).toHaveCount(0);
    const invalidDrop=await standardPage.evaluateHandle(()=>{
      const dt=new DataTransfer();
      dt.items.add(new File(['<svg/>'],'unsupported.svg',{type:'image/svg+xml'}));
      return dt;
    });
    try {await dropzone.dispatchEvent('drop',{dataTransfer:invalidDrop});}
    finally {await invalidDrop.dispose();}
    await expect(standardPage.getByText(/Selecția conține un format neacceptat/)).toBeVisible();
    await expect(localQueue.locator('.capture-queued-file')).toHaveCount(2);
    await shot(standardPage,'step4-intake-queue');
    await localQueue.getByRole('button',{name:'Anulează selecția',exact:true}).click();
    await expect(localQueue).toHaveCount(0);
    expect((await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.attachments).toHaveLength(0);
    const photo=await standardPage.evaluate((tag)=>{
      const canvas=document.createElement('canvas');canvas.width=1800;canvas.height=850;
      const ctx=canvas.getContext('2d')!;ctx.fillStyle='#dedede';ctx.fillRect(0,0,1800,850);
      ['12.00','23.00','34.00'].forEach((amount,n)=>{
        const x=35+n*600;
        ctx.fillStyle='white';ctx.fillRect(x,25,530,790);
        ctx.fillStyle='black';ctx.font='bold 34px Arial';
        ['BON FISCAL', 'MAGAZIN TEST '+String(n+1), 'NR '+tag.toUpperCase()+'-'+String(n+1),
          '15.10.2026', 'TOTAL '+amount+' RON'].forEach((line,i)=>ctx.fillText(line,x+25,115+i*130));
      });
      return canvas.toDataURL('image/png').split(',')[1];
    },'STD-'+suffix);
    await standardPage.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles({
      name:'standard-three-'+suffix+'.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')
    });
    const panel=standardPage.getByRole('region',{name:'Confirmarea numărului de bonuri',exact:true});
    await expect(panel.getByText(/Text OCR disponibil pe 1\/1 pagini/)).toBeVisible({timeout:90000});
    const progress=standardPage.getByRole('progressbar',{name:'Etape OCR finalizate',exact:true});
    await expect(progress).toHaveAttribute('value','4');
    await expect(progress).toHaveAttribute('max','4');
    await expect(progress).toHaveAttribute('aria-valuetext','4/4 etape finalizate');
    const details=(await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report;
    const source=details.attachments[0];
    expect(source.receiptMode).toBe('Counted');
    expect(source.capture).toBe(true);
    expect(source.scan).toBe('Clean');
    expect(JSON.parse(source.ocr).text).toBeUndefined();
    const reviewPath='/api/reports/'+standardReport.id+'/documents/'+source.id;
    const before=(await (await standardClient.get(reviewPath+'/review')).json()).review;
    expect(before.receiptCount.readablePages).toBe(1);
    if(before.receiptCount.detected===3){
      await panel.getByRole('button',{name:'Da, sunt 3 bonuri',exact:true}).click();
    }else{
      if(before.receiptCount.detected>0)await panel.getByRole('button',{name:'Nu, modific numărul',exact:true}).click();
      await panel.getByLabel('Numărul real de bonuri',{exact:true}).fill('3');
      await panel.getByRole('button',{name:'Confirmă și începe completarea',exact:true}).click();
    }
    await expect(standardPage.getByRole('button',{name:'Actualizează verificările',exact:true})).toHaveCount(0);
    const form=standardPage.locator('.receipt-modal-inline');
    for(const [index,amount] of ['12','23','34'].entries()){
      await expect(form.locator('.receipt-position')).toHaveText('Bonul '+(index+1)+' din 3',{timeout:30000});
    await expect(form.locator('.receipt-save-status')).not.toBeVisible();
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
    await expect(form.locator('.receipt-save-footer')).toHaveCSS('position','static');
    const receiptNav=form.getByRole('navigation',{name:'Navigare în bon',exact:true});
    await expect(receiptNav.locator('[data-receipt-nav="ocr"],[data-receipt-nav="finance"]')).toHaveCount(0);
    await expect(receiptNav.locator('.lm-receipt-nav-issue')).toHaveCount(0);
    await expect(form.locator('form')).toHaveCount(1);
    const originalPane=form.locator('.receipt-editor-layout > .receipt-original');
    await expect(originalPane).toBeVisible();
    const picture=await originalPane.boundingBox();
    const fields=await form.locator('form').boundingBox();
    if(suffix==='chromium') expect(picture!.x).toBeGreaterThanOrEqual(fields!.x+fields!.width-2);
    else expect(picture!.y).toBeLessThan(fields!.y);
    if(index===0){
      const beforeSave=await standardClient.get('/api/reports/'+standardReport.id);
      const beforeCount=(await beforeSave.json()).report.lines.length;
      const description=form.getByLabel('Descriere / justificare',{exact:true});
      const supplierCountry=form.getByLabel('Furnizorul este din România?',{exact:true});
      await description.fill('');
      await supplierCountry.selectOption('');
      const invalidLook = async (control: import('@playwright/test').Locator) => control.evaluate(el => {
        const sample=document.createElement('span');
        sample.style.color='var(--lm-danger)';
        el.parentElement!.appendChild(sample);
        const danger=getComputedStyle(sample).color;
        sample.style.color='var(--lm-danger-surface)';
        const tint=getComputedStyle(sample).color;
        sample.remove();
        const style=getComputedStyle(el);
        const label=el.closest('[data-ui-field]')?.querySelector('.field-label-row > label');
        return { border:style.borderTopColor===danger, background:style.backgroundColor===tint,
          label:!!label && getComputedStyle(label).color===danger };
      });
      const red={border:true,background:true,label:true};
      const clear={border:false,background:false,label:false};
      await expect.poll(()=>invalidLook(description)).toEqual(clear);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(clear);
      await form.getByRole('button',{name:'Salvează și următorul',exact:true}).click();
      await expect(form.locator('.receipt-save-status')).toBeVisible();
      await expect(form.locator('.receipt-save-status')).toContainText('Descriere / justificare');
      await expect(receiptNav.locator('[data-receipt-nav="description"] .lm-receipt-nav-issue')).toHaveText('1');
      await expect(description).toHaveAttribute('aria-invalid','true');
      await expect(supplierCountry).toHaveAttribute('aria-invalid','true');
      await expect.poll(()=>invalidLook(description)).toEqual(red);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(red);
      await form.locator('.receipt-save-status').getByRole('button',{name:'Descriere / justificare',exact:true}).click();
      await expect(description).toBeFocused();
      await description.fill('Corrected receipt');
      await expect(receiptNav.locator('[data-receipt-nav="description"] .lm-receipt-nav-issue')).toHaveCount(0);
      await expect(description).toHaveAttribute('aria-invalid','false');
      await expect.poll(()=>invalidLook(description)).toEqual(clear);
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(red);
      await supplierCountry.selectOption('no');
      await expect(supplierCountry).toHaveAttribute('aria-invalid','false');
      await expect.poll(()=>invalidLook(supplierCountry)).toEqual(clear);
      expect((await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.lines.length).toBe(beforeCount);
    }
      await expect(form.getByRole('region',{name:'Text extras OCR',exact:true})).toHaveCount(0);
      await expect(form.locator('[data-ocr-target]')).toHaveCount(0);
      await expect(form.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toHaveCount(0);
      const review=(await (await standardClient.get(reviewPath+'/review')).json()).review;
      const current=review.candidates.find((g:any)=>g.state==='ReviewRequired'&&!g.expenseId);
      expect((await standardClient.get(reviewPath+'/groups/'+current.id+'/text-lines')).status()).toBe(403);
      await form.getByLabel('Furnizorul este din România?',{exact:true}).selectOption('no');
      await form.getByLabel('Data bonului / documentului',{exact:true}).fill('2026-10-15');
      const currency=form.getByRole('combobox',{name:'Moneda bonului',exact:true});
      await expect(currency).toBeVisible();
      if(current.fields.currency?.value)await expect(currency).toHaveAttribute('data-value',String(current.fields.currency.value));
      await currency.click();
      const popup=standardPage.getByRole('listbox');
      const options=popup.getByRole('option');
      expect((await options.allTextContents()).slice(0,6)).toEqual(['RON','EUR','DKK','SEK','MDL','TRY']);
      await expect(popup).toBeVisible();
      const viewport=popup.locator('[data-radix-select-viewport]');
      expect(await viewport.evaluate(el=>el.clientHeight)).toBeLessThanOrEqual(200);
      await popup.getByRole('option',{name:'EUR',exact:true}).click();
      await expect(currency).toHaveAttribute('data-value','EUR');
      await chooseCurrency(standardPage,currency,'RON');
      const amountInput=form.getByLabel('Total bon în moneda documentului',{exact:true});
      if(current.fields.amount?.value)await expect(amountInput).toHaveValue(String(current.fields.amount.value));
      await expect(amountInput).toHaveAttribute('type','text');
      await expect(amountInput).toHaveAttribute('inputmode','decimal');
      await amountInput.fill('12,50');
      expect(await amountInput.evaluate((el:HTMLInputElement)=>el.checkValidity())).toBe(false);
      await amountInput.fill('12.50');
      expect(await amountInput.evaluate((el:HTMLInputElement)=>el.checkValidity())).toBe(true);
      await amountInput.press('ArrowUp');
      await amountInput.hover();
      await standardPage.mouse.wheel(0,150);
      await expect(amountInput).toHaveValue('12.50');
      await amountInput.fill(amount);
      await form.getByLabel('Tip cheltuială',{exact:true}).selectOption(cat);
      await form.getByLabel('Descriere / justificare',{exact:true}).fill('Standard receipt '+index);
      await expect(form.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
      await form.getByRole('button',{name:index<2?'Salvează și următorul':'Salvează bonul',exact:true}).click();
      await expect.poll(async()=> (await (await standardClient.get('/api/reports/'+standardReport.id)).json()).report.lines.length).toBe(index+1);
    }
    await expect(form).not.toBeVisible();
    const finished=await (await standardClient.get('/api/reports/'+standardReport.id)).json();
    expect(finished.pendingIntake).toEqual([]);
    expect(JSON.parse(finished.report.attachments[0].coveredLines)).toHaveLength(3);
    expect(await standardPage.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(standardPage.viewportSize()!.width+2);
  } finally { await standardContext.close(); await standardClient.dispose(); }
  // Self-service profile and password change must work on desktop and mobile.
  await page.getByRole('button', { name: 'Profilul meu', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Profilul meu', exact: true })).toBeVisible();
  await page.getByLabel('Limba interfeței', { exact: true }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible();
  await page.getByLabel('Interface language', { exact: true }).selectOption('ro');
  await page.getByLabel('Parola actuală', { exact: true }).fill(changed);
  await page.getByLabel('Parola nouă', { exact: true }).fill('Profile-updated-Password3!');
  await page.getByLabel('Confirmă parola nouă', { exact: true }).fill('Different-password-123!');
  await page.getByRole('button', { name: 'Schimbă parola', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Parolele noi nu coincid');
  await page.getByLabel('Confirmă parola nouă', { exact: true }).fill('Profile-updated-Password3!');
  await page.getByRole('button', { name: 'Schimbă parola', exact: true }).click();
  await expect(
    page.getByText('Parola a fost schimbată. Celelalte sesiuni au fost închise.', { exact: true }),
  ).toBeVisible();
  expect((await employee.get('/api/me')).status()).toBe(401);
  await shot(page, '12-profile');
  await page.evaluate(() => window.dispatchEvent(new Event('decont:session-expired')));
  const expiredBanner = page.locator('.session-expired-banner');
  await expect(expiredBanner).toContainText('Sesiunea a expirat');
  await page.getByLabel('Limba interfeței', { exact: true }).selectOption('en');
  await expect(expiredBanner).toContainText('Your session has expired');
  await page.getByLabel('Interface language', { exact: true }).selectOption('ro');
  await expect(expiredBanner).toContainText('Sesiunea a expirat');
  page.once('dialog', (prompt) => prompt.accept());
  await page.getByRole('button', { name: 'Autentifică-te din nou' }).click();
  await expect(page.getByRole('heading', { name: 'Autentificare', exact: true })).toBeVisible();
  if (suffix === 'chromium') {
    const ctx = await browser.newContext({ storageState: await admin.storageState() });
    const ap = await ctx.newPage();
    await ap.goto('/');
    await ap.getByRole('button', { name: 'Utilizatori și acces', exact: true }).click();
    await expect(
      ap.getByRole('heading', { name: 'Utilizatori și acces', exact: true }),
    ).toBeVisible();
    await shot(ap, '10-users');
    await ap.getByRole('button', { name: 'Master Data', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Master Data',exact:true })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
