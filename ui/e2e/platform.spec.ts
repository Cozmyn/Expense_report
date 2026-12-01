import { test, expect, request, APIRequestContext, Page } from '@playwright/test';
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
      worker: 'TEST-WORKER',
      managerId,
      active: true,
      roles,
      password: initial,
      reason: 'CI isolated test setup',
    });
  const manager = await create('manager-' + suffix, ['Manager']);
  const employeeRoles = suffix === 'chromium' ? ['Employee','Manager'] : ['Employee'];
  const employeeUser = await create('employee-' + suffix, employeeRoles, manager.id);
  await create('finance-' + suffix, ['Finance']);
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
    worker: 'TEST-WORKER',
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
      await create('fx-finance-' + suffix, ['Finance']);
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
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Română', exact: true }).click();
  await page.getByLabel('Utilizator', { exact: true }).fill('employee-' + suffix);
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
  const ocrHelp = page.locator('.report-instructions .quick-help').filter({
    hasText: 'Cum citește aplicația un bon?',
  });
  await expect(ocrHelp.locator('summary')).toBeVisible();
  await expect(ocrHelp).not.toHaveAttribute('open', '');
  await ocrHelp.locator('summary').click();
  await expect(ocrHelp.getByText(/OCR poate greși sau poate rata câmpuri/)).toBeVisible();
  await ocrHelp.locator('summary').click();
  await page.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByText('How does receipt scanning work?', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await page.getByRole('button', { name: 'Decont nou', exact: true }).click();
  const confirmHeader = page.getByRole('button', { name: 'Confirmă și treci la cheltuieli', exact: true });
  const lockedExpenses = page.getByRole('region', { name: 'Cheltuieli blocate', exact: true });
  const receiptEntry = page.getByRole('region', { name: 'Documente și bonuri', exact: true });
  await expect(confirmHeader).toBeVisible();
  await expect(lockedExpenses).toBeVisible();
  await expect(receiptEntry).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adaugă bon / document', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Trimite la aprobare', exact: true })).toHaveCount(0);
  const paymentChoice = page.getByLabel('Metoda de plată a decontului', { exact: true });
  await expect(paymentChoice).toHaveValue('Personal');
  await paymentChoice.selectOption('CompanyCard');
  await expect(confirmHeader).toBeDisabled();
  await expect(lockedExpenses).toBeVisible();
  await paymentChoice.selectOption('Personal');
  await page.getByLabel('Scopul decontului').fill('Client visit ' + suffix);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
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
  await expect(page.getByRole('button', { name: 'Adaugă bon / document', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Nume angajat', { exact: true })).toHaveValue('employee-' + suffix);
  await expect(page.getByLabel('LantID', { exact: true })).toHaveValue('TEST-WORKER');
  await expect(
    page.getByRole('heading', { name: 'Client visit ' + suffix, exact: true }),
  ).toBeVisible();
  // UX-02: receipt editor lives in the stable page workspace, not a modal.
  const dialog = page.locator('.receipt-modal-inline');
  const reportUrl = page.url();
  let receiptSequence = 0;
  const begin = async () => {
    await expect(dialog).toHaveCount(0);
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Adaugă bon / document', exact: true }).click(),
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
  await begin();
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
  if (suffix === 'chromium') {
    const confirm = dialog.getByRole('checkbox', { name: /Am verificat CUI-ul/ });
    await expect(confirm).toBeVisible();
    await dialog.getByLabel('Denumire furnizor', { exact: true }).fill('Synthetic CI supplier');
    await assertBlocked();
    await confirm.check();
  } else {
    await expect(dialog.getByLabel('Denumire furnizor', { exact: true })).toHaveValue(
      'Synthetic CI supplier',
    );
    // The printed merchant stays editable; the fiscal registry cannot
    // silently overwrite the user's supplier name (UX-05).
    await expect(dialog.getByLabel('Denumire furnizor', { exact: true })).not.toHaveAttribute(
      'readonly',
      '',
    );
  }
  await dialog
    .getByLabel('Descriere / justificare', { exact: true })
    .fill('Mixed-rate synthetic receipt');
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('335');
  await dialog.getByLabel('TVA 11%', { exact: true }).fill('11');
  await dialog.getByLabel('TVA 21%', { exact: true }).fill('21');
  const receiptDate = dialog.getByLabel('Data bonului / documentului', { exact: true });
  const originalDate = await receiptDate.inputValue();
  // The actual ANAF HTTP contract is tested with a synthetic handler in
  // backend tests. Here exercise the receipt interaction without network.
  const registryRoute = '**/api/suppliers/validate';
  const registryRequests: any[] = [];
  await page.route(registryRoute, async route => {
    registryRequests.push(route.request().postDataJSON());
    if (registryRequests.length === 1)
      await route.fulfill({ json: {
        state:'Verified', valid:true, name:'Synthetic registry name',
        provider:'ANAF v9', queryDate:originalDate, vatRegistered:false,
        vatOnCash:false, inactive:true, splitVat:null, eInvoice:true,
        messageRo:'Furnizor găsit în registrul ANAF la data bonului.',
        messageEn:'Supplier found on receipt date.',
      } });
    else
      await route.fulfill({ status:503, json:{
        code:'test_registry_unavailable', ro:'Serviciul de test ANAF nu răspunde.', en:'Test registry unavailable.',
      } });
  });
  await expect(dialog.getByText('Verificare suplimentară a furnizorului', {exact:true})).toBeVisible();
  const registryButton = dialog.getByRole('button', {name:'Verifică prin serviciul extern (opțional)', exact:true});
  const registryResult = dialog.getByRole('region', {name:'Rezultat verificare externă'});
  const printedName = await dialog.getByLabel('Denumire furnizor', {exact:true}).inputValue();
  expect(registryRequests).toHaveLength(0);
  await registryButton.click();
  await expect(registryResult).toContainText('Synthetic registry name');
  await expect(registryResult).toContainText('ANAF v9 · ' + originalDate);
  await expect(registryResult).toContainText('Necomunicat');
  await expect(registryResult).toContainText('ANAF indică un contribuabil inactiv');
  await expect(registryResult).toContainText('Statutul TVA din ANAF diferă');
  expect(registryRequests).toEqual([{cui:'RO18546294', date:originalDate}]);
  await expect(dialog.getByLabel('Denumire furnizor', {exact:true})).toHaveValue(printedName);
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
  await expect(registryResult).toHaveCount(0);
  await expect(registryButton).toBeDisabled();
  await expect(dialog.getByText('Completează data bonului pentru a verifica TVA-ul.', {exact: true})).toBeVisible();
  await expect(dialog.getByText(/lipsește configurarea contabilă valabilă/)).toHaveCount(0);
  await expect(dialog.getByLabel('Bază 11%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.getByLabel('Bază 21%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.locator('.vat-reconstruction')).toContainText('232,00 RON');
  await assertBlocked();
  // Date outside configured VAT periods: show the printed arithmetic,
  // but no Finance-only mapping issue to the employee.
  await receiptDate.fill('2019-01-01');
  await expect(dialog.getByText(/lipsește configurarea contabilă valabilă|lipsește maparea contabilă|Finance trebuie să aleagă o mapare contabilă/)).toHaveCount(0);
  await expect(dialog.getByLabel('Bază 11%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.getByLabel('Bază 21%', {exact:true})).toHaveValue('100.00');
  await expect(dialog.locator('.vat-reconstruction')).toContainText('232,00 RON');
  await assertBlocked();
  await receiptDate.fill(originalDate);
  await expect(dialog.getByText('Completează data bonului pentru a verifica TVA-ul.', {exact: true})).toHaveCount(0);
  // Changing the document date invalidates the supplier confirmation. Restore
  // the required manual confirmation after the date-specific lookup completes.
  if (suffix === 'chromium') {
    const confirmSupplier = dialog.getByRole('checkbox', { name: /Am verificat CUI-ul/ });
    await expect(confirmSupplier).toBeVisible();
    await confirmSupplier.check();
  }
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
  // External failure is independent from the internal supplier lookup and
  // must not change the ready-to-save state or reset the selected tax ID.
  await expect(registryResult).toHaveCount(0);
  await registryButton.click();
  await expect(dialog.getByText(/Verificarea externă nu a reușit:/)).toContainText('Serviciul de test ANAF nu răspunde.');
  await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
  await expect(dialog.getByLabel('CUI furnizor', {exact:true})).toHaveValue('RO18546294');
  expect(registryRequests).toHaveLength(2);
  await page.unroute(registryRoute);
  await expect(saveButton).toBeEnabled();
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
  await page.unroute(receiptRoute);
  await save();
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
  await dialog.getByLabel('Moneda bonului', { exact: true }).selectOption('EUR');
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
  for (const name of ['Data','Nr. document','Tip document','Furnizor','CUI furnizor','Țară','CUI companie pe bon','Categorie','Descriere','Centru de cost','TVA document','Sumă','Acțiuni'])
    await expect(page.locator('.saved-expense-table').getByRole('columnheader',{name,exact:true})).toBeVisible();
  await expect(savedRows.first()).toContainText('B-' + suffix);
  await expect(savedRows.first()).toContainText('18546294');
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
    await sharedPage.getByLabel('Utilizator', {exact:true}).fill('manager-' + suffix);
    await sharedPage.getByLabel('Parolă', {exact:true}).fill(changed);
    await browserLogin(sharedPage);
    await expect(sharedPage).toHaveURL(new RegExp(sharedUrl+'$'));
    await expect(sharedPage.getByRole('button', {name:'Istoric și aprobări', exact:true})).toHaveClass(/active/);
    await shared.close();
    const managerEvidence = mp.getByRole('region', { name: 'Verificare bonuri și OCR' });
    await expect(managerEvidence).toBeVisible();
    await expect(managerEvidence.getByText('câmpuri OCR identice cu cele salvate')).toBeVisible();
    await expect(managerEvidence.getByRole('button', { name: 'Corectează bonul și câmpurile OCR' })).toHaveCount(0);
    await expect(mp.getByRole('button', { name: 'Aprobă revizia', exact: true })).toBeVisible();
    await shot(mp, '05-manager-review');
    await ctx.close();
  }
  await mutation(managerClient, '/api/reports/' + report.id + '/actions/approve', {
    version: detail.version,
  });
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
  await expect(financePage.getByLabel('Angajat',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Tip plată / card',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Perioada de la',{exact:true})).toBeVisible();
  await expect(financePage.getByLabel('Perioada până la',{exact:true})).toBeVisible();
  await expect(financePage.getByRole('heading',{name:/Deconturi active/})).toBeVisible();
  await expect(financePage.getByRole('heading',{name:/Deconturi închise în perioadă/})).toBeVisible();
  const financeRow=financePage.locator('.finance-ledger tbody tr').filter({hasText:report.purpose}).first();
  await financeRow.locator('.report-link').click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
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
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '/edit/financials);
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await expect(financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Editează',exact:true})).toHaveCount(0);
  await financePage.getByRole('button',{name:'Înapoi la Finance',exact:true}).click();
  await financeRow.getByRole('button',{name:/Editează decontul /}).click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '/edit
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
  await inlinePreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
  await expect(inlinePreview).toHaveCount(0);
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
  await expect(financePage).toHaveURL(new RegExp('/reports/' + report.id + '/financials$'));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
  await inlinePreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
  await expect(inlinePreview).toHaveCount(0);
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
  await expect(financePage).toHaveURL(new RegExp('/reports/' + report.id + '/financials$'));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await expect(financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Editează',exact:true})).toHaveCount(0);
  await financePage.getByRole('button',{name:'Înapoi la Finance',exact:true}).click();
  await financeRow.getByRole('button',{name:/Editează decontul /}).click();
  await expect(financePage).toHaveURL(new RegExp('/finance/reports/' + report.id + '/edit
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
  await inlinePreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
  await expect(inlinePreview).toHaveCount(0);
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
  await expect(financePage).toHaveURL(new RegExp('/reports/' + report.id + '/financials$'));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
));
  await financePage.locator('.saved-expense-row').first().getByRole('button',{name:'Previzualizează',exact:true}).click();
  const inlinePreview = financePage.getByRole('region',{name:'Previzualizare bon',exact:true});
  await expect(inlinePreview).toBeVisible();
  await inlinePreview.getByRole('button',{name:'Închide previzualizarea',exact:true}).click();
  await expect(inlinePreview).toHaveCount(0);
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
  await expect(financePage).toHaveURL(new RegExp('/reports/' + report.id + '/financials$'));
  await financePage.reload();
  await expect(financePage.getByRole('button', { name: 'Calcul și FX', exact: true })).toHaveClass(/active/);
  await expect(
    financePage.getByRole('heading', { name: 'Calcul și curs valutar', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'RO', exact: true }).click();
  await expect(
    financePage.getByRole('heading', { name: 'Calculations & exchange rates', exact: true }),
  ).toBeVisible();
  await financePage.getByRole('button', { name: 'EN', exact: true }).click();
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
    await expect(fp.getByRole('heading', { name: 'Verificare financiară' })).toBeVisible();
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
  await postingNav('Configurare Finance');
  const vehicle = pp.getByRole('heading', { name: 'Deductibilitate auto', exact: true }).locator('..');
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
  const vehiclePolicies = await (await fin.get('/api/finance/vehicle-deductibility')).json();
  expect(vehiclePolicies.versions.some((v: any) => JSON.parse(v.json).percentage === 75 && v.from === '2027-02-01')).toBeTruthy();
  await pp.screenshot({ path: info.outputPath('pdf04-vehicle-percentage.png'), fullPage: true });
  await postingContext.close();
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
  if (suffix === 'chromium') {
    await expect(page.getByRole('cell', { name: 'Postat', exact: true })).toBeVisible();
  } else {
    const reportCard = page.locator('.report-cards .report-card').filter({ hasText: report.purpose });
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
  await expect(page.getByRole('heading', {name:'Date generale', exact:true})).toBeVisible();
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
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'scan-' + suffix + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(scanData, 'base64'),
    });
  // New clean scan goes straight to the unified editor; no preliminary
  // viewer and no click on Review and create is required. Include the
  // extraction state in a failure rather than waiting on an absent editor
  // without showing the cause (no receipt fields or secrets in diagnostics).
  try {
    await expect(dialog).toBeVisible({timeout:90000});
  } catch (error) {
    const report = (await (await employee.get('/api/reports/' + scannedReport.id)).json()).report;
    const source = report.attachments[0];
    const extraction = source?.ocr ? JSON.parse(source.ocr) : null;
    console.log('Single-image OCR diagnostics', JSON.stringify({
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
    await page
      .getByLabel('Adaugă PDF sau fotografie', { exact: true })
      .setInputFiles({
        name: mode + '-' + suffix + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(data, 'base64'),
      });
    await expect(dialog).toBeVisible({timeout:90000});
    await expect(dialog.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('123.45');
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
  await expect(dialog.getByRole('button',{name:'Selectează din nou bonurile',exact:true})).toBeVisible();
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
  // Manual mode uploads a reusable original before any expense, never queues
  // recognition, and leaves the same viewer mounted after each saved expense.
  const manualReport = await mutation(employee, '/api/reports', {purpose:'Manual originals ' + suffix});
  await page.goto('/reports/' + manualReport.id);
  await page.getByLabel('Centru de cost al decontului').selectOption(cc);
  await page.getByRole('button',{name:'Confirmă și treci la cheltuieli'}).click();
  await page.getByRole('radio',{name:'Fără OCR (completare manuală)',exact:true}).check();
  const manualAdd=page.getByRole('button',{name:'Adaugă cheltuială manuală',exact:true});
  await expect(manualAdd).toBeDisabled();
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles([
    {name:'manual-source-a-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL A '+suffix,'TOTAL 12.00 RON'],['MANUAL B '+suffix,'TOTAL 23.00 RON']])},
    {name:'manual-source-b-'+suffix+'.pdf',mimeType:'application/pdf',buffer:pdf([['MANUAL C '+suffix,'TOTAL 34.00 RON']])},
  ]);
  await page.getByRole('button',{name:/Încarcă fișierele selectate/}).click();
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
    await ap.getByRole('button', { name: 'Nomenclatoare', exact: true }).click();
    await expect(ap.getByRole('heading', { name: 'Nomenclatoare și reguli' })).toBeVisible();
    await shot(ap, '11-master-data');
    await ctx.close();
  }
  await admin.dispose();
  await employee.dispose();
  await managerClient.dispose();
  await fin.dispose();
});
