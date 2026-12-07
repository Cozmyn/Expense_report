import { test, expect, request, APIRequestContext } from '@playwright/test';
import { captureStage4ReceiptEvidence } from './ui-refresh-visual.mjs';
const original = process.env.E2E_ADMIN_PASSWORD!,
  changed = 'Changed-test-Password2!',
  temporary = 'Valid-test-Password1!';
async function csrf(c: APIRequestContext) {
  return (await (await c.get('/api/auth/csrf')).json()).token;
}
async function mutate(c: APIRequestContext, path: string, data: any, method = 'POST') {
  const response = await c.fetch('/api' + path, {
    method,
    data,
    headers: { 'X-CSRF-TOKEN': await csrf(c), 'Idempotency-Key': crypto.randomUUID() },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.status() === 204 ? null : response.json();
}
async function login(c: APIRequestContext, name: string, password: string) {
  const send = async () =>
    c.post('/api/auth/login', {
      data: { username: name, password },
      headers: { 'X-CSRF-TOKEN': await csrf(c) },
    });
  let response = await send();
  if (response.status() === 429) {
    await new Promise((resolve) => setTimeout(resolve, 60000));
    response = await send();
  }
  return response;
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
test('PDF02 recorded source-to-expense walkthrough', async ({ browser }, info) => {
  test.setTimeout(360000);
  const clock = Date.now(),
    tag = info.project.name;
  const admin = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  let sign = await login(admin, 'ci-admin', original);
  if (sign.status() === 401) sign = await login(admin, 'ci-admin', changed);
  expect(sign.ok()).toBeTruthy();
  if ((await sign.json()).changePassword)
    await mutate(admin, '/auth/change-password', { current: original, new: changed });
  const create = async (name: string, roles: string[], managerId: string | null = null) =>
    mutate(admin, '/admin/users', {
      username: name,
      name,
      email: name + '@example.invalid',
      worker: name,
      managerId,
      active: true,
      roles,
      password: temporary,
      reason: 'Synthetic OCR demo account',
    });
  const manager = await create('ocr-manager-' + tag, ['Manager']);
  await create('ocr-employee-' + tag, tag === 'chromium' ? ['Employee', 'Finance', 'OcrTrainer'] : ['Employee', 'OcrTrainer'], manager.id);
  const master = async (kind: string, code: string, json: any) =>
    mutate(admin, '/configuration/masters', {
      kind,
      code,
      nameRo: code,
      nameEn: code,
      json: JSON.stringify(json),
      from: '2020-01-01',
      to: null,
      active: true,
      reason: 'Synthetic OCR demo data',
    });
  const category = 'DEMO-FUEL-' + tag,
    cc = 'DEMO-CC-' + tag;
  await master('expenseTypes', category, { ocrKeywords: ['motorina'] });
  await master('costCenters', cc, { erpCode: cc });
  await mutate(admin, '/admin/cost-center-owners/' + encodeURIComponent(cc), {
    costCenterCode: cc,
    managerId: manager.id,
    reason: 'Assign actual approver for PDF02 end-to-end scenario',
  }, 'PUT');
  await master('accounting', category, { mainAccount: 'DEMO-GL', localAccount: 'DEMO-LOCAL' });
  const configured = await (await admin.get('/api/configuration/masters')).json();
  const companyPolicy = configured.find((m: any) => m.kind === 'policies' && m.code === 'company' && m.active);
  const companyCui = companyPolicy ? String(JSON.parse(companyPolicy.json).cui).replace(/\D/g, '') : '9000000046';
  if (!companyPolicy) await master('policies', 'company', { cui: companyCui });
  for (const rate of [0, 11, 21])
    if (!configured.some((m: any) => m.kind === 'vat' && JSON.parse(m.json).rate === rate))
      await master('vat', 'DEMO-' + rate, {
        rate,
        salesTaxGroup: 'TEST',
        itemTaxGroup: 'T' + rate,
      });
  const employee = await request.newContext({ baseURL: 'http://127.0.0.1:5080' });
  expect((await login(employee, 'ocr-employee-' + tag, temporary)).ok()).toBeTruthy();
  await mutate(employee, '/auth/change-password', { current: temporary, new: changed });
  const report = await mutate(employee, '/reports', {
    purpose: 'PDF 02 — verificare documente ' + tag,
  });
  await mutate(
    employee,
    '/reports/' + report.id,
    { version: report.version, purpose: report.purpose, payment: 'Personal', cardId: null, costCenter: cc },
    'PATCH',
  );
  const context = await browser.newContext({
    storageState: await employee.storageState(),
    viewport: tag === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    recordVideo: {
      dir: info.outputPath('demo-video'),
      size: tag === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    },
  });
  const page = await context.newPage();
  await page.route('**/api/suppliers/validate', async route => {
    const input = route.request().postDataJSON();
    const found = String(input.cui).replace(/\D/g,'') === '18546294';
    await route.fulfill({json:{state:found?'Verified':'Unavailable',valid:found?true:null,name:found?'Synthetic vendor':null,queryDate:input.date,vatRegistered:found?true:null,messageRo:'Verificare test.',messageEn:'Test check.'}});
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.route('**/api/masters', async route => {
    const response = await route.fetch();
    const catalogue = await response.json();
    await route.fulfill({response, json: catalogue.filter((m: any) =>
      m.kind !== 'vat' || Number(JSON.parse(m.json).rate) !== 21)});
  });
  await page.goto('/');
  await page.getByRole('button', { name: report.purpose }).click();
  const invoice = (id: string, total = '10.00') => [
    'TEST VENDOR',
    'INVOICE NO ' + id + '-' + tag,
    '15.10.2026',
    'TOTAL ' + total + ' RON',
  ];
  const batch = [
    [
      'TEST VENDOR',
      'INVOICE NO FIRST-' + tag,
      'CUI R0 18546294',
      'CLIENT VAT ID RO' + companyCui,
      '15.10.2026',
      'DESCRIPTION: motorina',
      'TVA 21% 100.00 21.00',
      'TOTAL 121.00 RON',
    ],
    invoice('SECOND').map(line => line.replace(' RON', '')),
    ['TEST VENDOR', 'INVOICE NO MULTI-' + tag, '15.10.2026', 'Page 1 of 3'],
    ['Page 2 of 3', 'Continuation itemization'],
    ['Page 3 of 3', 'TOTAL 30.00 RON'],
    invoice('SIX'),
    [
      'BON FISCAL NR TOP-' + tag,
      '15.10.2026',
      'TOTAL 10.00 RON',
      '',
      '',
      '',
      'BON FISCAL NR BOTTOM-' + tag,
      '15.10.2026',
      'TOTAL 20.00 RON',
    ],
    invoice('EIGHT'),
    invoice('NINE'),
    invoice('TEN'),
    ['COVER SHEET', 'Non-expense supporting paper'],
  ];
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).waitFor({state:'visible'});
  const step4Evidence=await captureStage4ReceiptEvidence(page,report.id,info.outputPath('stage4-pdf02-real-candidate.json'));
  await step4Evidence.checkpoint('before PDF02 upload');
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page
    .getByLabel('Adaugă PDF sau fotografie', { exact: true })
    .setInputFiles({
      name: 'synthetic-batch-' + tag + '.pdf',
      mimeType: 'application/pdf',
      buffer: pdf(batch),
    });
  const board = page.getByRole('region', { name: 'Verificarea documentelor', exact: true });
  const dialog = page.locator('.receipt-modal-inline');
  // This PDF contains an unassigned cover page and requires explicit
  // exception handling; clean uploads take the direct editor path.
  await expect(board.locator('.ocr-group-tools')).toBeVisible({timeout:180000});
  await expect(dialog).not.toBeVisible();
  await expect(board.getByRole('button',{name:'Verificare avansată: pagini și grupare',exact:true})).toHaveCount(0);
  await expect(board.locator('.ocr-review-layout')).toBeVisible();
  const picker = board.getByRole('group', { name: 'Selectează bonul pentru verificare' });
  await expect(picker.getByRole('button')).toHaveCount(9, {timeout:180000});
  const detail = async () =>
    (await (await employee.get('/api/reports/' + report.id)).json()).report;
  const source = (await detail()).attachments[0];
  const review = async () =>
    (await (await employee.get(`/api/reports/${report.id}/documents/${source.id}/review`)).json())
      .review;
  expect((await review()).unassignedPages).toEqual([11]);
  const screenshot = async (name: string) =>
    page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true });
  await screenshot('01-segmentation-board');
  const reason = board.getByLabel('Motivul modificării grupării', { exact: true });
  await reason.fill('Synthetic cover page verified');
  await board.getByRole('button', { name: 'Marchează justificativă', exact: true }).click();
  await expect.poll(async () => (await review()).unassignedPages.length).toBe(0);
  const select = async (predicate: (g: any) => boolean) => {
    const state = await review();
    await expect(board.locator('fieldset.ocr-review-controls')).toBeEnabled();
    await expect(picker.getByRole('button')).toHaveCount(state.candidates.length);
    for (let n = 0; n < state.candidates.length; n++)
      if (predicate(state.candidates[n])) {
        await picker.getByRole('button').nth(n).click();
        await board
          .getByRole('checkbox', { name: 'Selectează documentul ' + (n + 1), exact: true })
          .check();
      }
  };
  await reason.fill('Demonstrate invoice split and merge');
  await select((g) => g.pages.join(',') === '3,4,5');
  await board.getByLabel('Pagini pentru separare', { exact: true }).fill('3');
  await board.getByRole('button', { name: 'Separă paginile', exact: true }).click();
  await expect.poll(async () => (await review()).candidates.length).toBe(10);
  await select((g) => g.pages.some((n: number) => n >= 3 && n <= 5));
  await board.getByRole('button', { name: 'Unește documentele selectate', exact: true }).click();
  await expect.poll(async () => (await review()).candidates.length).toBe(9);
  await reason.fill('Correct two mistakenly merged receipts');
  await select((g) => g.pages.length === 1 && [1, 2].includes(g.pages[0]));
  await board.getByRole('button', { name: 'Unește documentele selectate', exact: true }).click();
  await expect.poll(async () => (await review()).candidates.length).toBe(8);
  await select((g) => g.pages.join(',') === '1,2');
  await board.getByLabel('Pagini pentru separare', { exact: true }).fill('2');
  await board.getByRole('button', { name: 'Separă paginile', exact: true }).click();
  await expect.poll(async () => (await review()).candidates.length).toBe(9);
  await screenshot('02-regrouped-source-lineage');
  await board
    .locator('.ocr-fields')
    .first()
    .getByRole('button', { name: 'Arată sursa câmpului' })
    .first()
    .click();
  await expect(board.getByRole('img').first()).toBeVisible();
  await screenshot('03-field-source-highlight');
  const sourceGroups = await review();
  await picker.getByRole('button').nth(sourceGroups.candidates.findIndex((g: any) => g.pages.includes(1))).click();
  await board.getByRole('button', { name: 'Completează bonul', exact:true }).click();
  await expect(page.locator('.capture-panel .receipt-modal-inline')).toBeVisible();
  // General details were confirmed before uploading the source and remain locked.
  await expect(page.locator('.report-header-brief')).toContainText('Confirmate');
  await expect(page.locator('.report-header-step')).toHaveCount(0);
  await expect(dialog.getByRole('button', {name:'Editează datele generale', exact:true})).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('/reports/' + report.id + '$'));
  await expect(board.getByRole('button', {name:'Revizuiește și creează bonul', exact:true})).toHaveCount(0);
  const textMapper = dialog.getByRole('region', { name: 'Completare din text OCR' });
  await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('yes');
  const companyVat = dialog.getByLabel('Bonul are înscris CUI-ul companiei?', { exact: true });
  await expect(companyVat).toHaveValue('yes');
  await companyVat.selectOption('');
  await expect(textMapper).toBeVisible();
  const extractedDrawer=textMapper.locator('.lm-extracted-text-drawer');
  await expect(extractedDrawer).toBeHidden();
  await expect.poll(async()=>textMapper.locator('.ocr-text-line').count()).toBeGreaterThan(0);
  expect(await textMapper.locator('.ocr-text-line').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
  expect(await dialog.getByLabel('Total bon în moneda documentului',{exact:true}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(17);
  await expect(textMapper.locator('[data-ocr-target]')).toHaveCount(4);
  // Step 4: a single form and context-preserving navigation. Opening the
  // document and filtering its text must not write any source associations.
  const navigation=dialog.getByRole('navigation',{name:'Navigare în bon',exact:true});
  await expect(navigation).toBeVisible();
  await expect(navigation.locator('[data-receipt-nav="finance"]')).toHaveCount(0);
  await expect(navigation.locator('.lm-receipt-nav-issue')).toHaveCount(0);
  await expect(textMapper.locator('form')).toHaveCount(1);
  const navDescription=dialog.getByLabel('Descriere / justificare',{exact:true});
  const priorDescription=await navDescription.inputValue();
  await navDescription.focus();
  await navigation.locator('[data-receipt-nav="original"]').click();
  await expect(navigation.locator('[data-receipt-nav="original"]')).toHaveAttribute('aria-current','location');
  const navOriginal=textMapper.locator('.receipt-original');
  const imageScroll=navOriginal.locator('.document-image-scroll');
  const originalImage=imageScroll.locator('img');
  await expect(originalImage).toBeVisible();
  await expect.poll(()=>originalImage.evaluate(el=>(el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth>0)).toBe(true);
  const originalSrc=await originalImage.getAttribute('src');
  await expect(navOriginal.locator('output')).toHaveText('100%');
  await imageScroll.focus();
  await imageScroll.press('Equal');
  await expect(navOriginal.locator('output')).toHaveText('125%');
  await imageScroll.press('0');
  await expect(navOriginal.locator('output')).toHaveText('100%');
  await expect(originalImage).toHaveAttribute('src',originalSrc!);
  await navOriginal.getByRole('button',{name:'Înapoi la câmpuri',exact:true}).click();
  await expect(navDescription).toBeFocused();
  await expect(navDescription).toHaveValue(priorDescription);
  await expect(navigation.locator('[data-receipt-nav="description"]')).toHaveAttribute('aria-current','location');
  let filterWrites=0;
  const observeFilterWrites=(req:import('@playwright/test').Request)=>{
    if(req.url().endsWith('/select-text') && req.method()==='POST')filterWrites++;
  };
  page.on('request',observeFilterWrites);
  try {
    await textMapper.locator('[data-ocr-target="amount"]').click();
    const lines=textMapper.locator('.ocr-text-line');
    const allCount=await lines.count();
    expect(allCount).toBeGreaterThan(0);
    const matching=textMapper.getByRole('button',{name:'Doar valori compatibile',exact:true});
    await matching.click();
    await expect(matching).toHaveAttribute('aria-pressed','true');
    await expect.poll(()=>lines.count()).toBeGreaterThan(0);
    await expect(lines.filter({hasText:/TOTAL\s+121[.,]00/i})).not.toHaveCount(0);
    await expect(textMapper.locator('.ocr-line-needs-value')).toHaveCount(0);
    expect(await lines.count()).toBeLessThanOrEqual(allCount);
    await textMapper.getByRole('searchbox').fill('NO-MATCH-STEP4-000');
    await expect(lines).toHaveCount(0);
    await expect(textMapper.getByText('Niciun rând găsit.',{exact:true})).toBeVisible();
    await textMapper.getByRole('button',{name:'Resetează filtrele OCR',exact:true}).click();
    await expect(textMapper.getByRole('searchbox')).toBeFocused();
    await expect(matching).toHaveAttribute('aria-pressed','false');
    await expect(lines).toHaveCount(allCount);
    expect(filterWrites).toBe(0);
  } finally {page.off('request',observeFilterWrites);}
  await screenshot('03-step4-receipt-workbench');
  await expect(dialog.getByLabel('Motiv corecție Finance', {exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Motiv corecție Finance', {exact:true})).toHaveCount(0);
  await expect(dialog.getByText('Mapare contabilă Finance (opțional)', {exact:true})).toHaveCount(0);
  // A date can be mapped even before the CUI decision, and a delayed
  // selection must not freeze the next field or its original OCR rows.
  let releaseSelection!: () => void;
  let receivedSelection = false;
  const holdSelection = new Promise<void>(resolve => { releaseSelection = resolve; });
  await page.route('**/select-text', async route => {
    if (!receivedSelection) {
      receivedSelection = true;
      await holdSelection;
    }
    await route.continue();
  });
  const firstDate = textMapper.locator('[data-ocr-target="date"]');
  const firstAmount = textMapper.locator('[data-ocr-target="amount"]');
  await firstDate.click();
  await textMapper.getByRole('searchbox').fill('15.10.2026');
  await textMapper.locator('.ocr-text-line').first().click();
  await expect.poll(() => receivedSelection).toBeTruthy();
  await expect(firstAmount).toBeEnabled();
  await expect(dialog.getByLabel('Descriere / justificare', {exact:true})).toBeEditable();
  await firstAmount.click();
  await textMapper.getByRole('searchbox').fill('TOTAL');
  // Compare against the configured physical test viewport, not innerWidth:
  // Chromium mobile can enlarge innerWidth to accommodate overflowing content.
  // Check while another OCR selection is pending and the missing-field summary
  // has both its warning and synchronization text rendered.
  const layoutWidth = page.viewportSize()!.width;
  await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(layoutWidth + 2);
  await textMapper.locator('.ocr-text-line').filter({hasText:/TOTAL\s+121[.,]00/i}).first().click();
  releaseSelection();
  await expect(firstDate).toContainText('Asociat');
  await expect(firstAmount).toContainText('Asociat');
  await expect(textMapper.getByRole('region',{name:'Text extras OCR'})).toHaveAttribute('aria-busy','false');
  await page.unroute('**/select-text');
  // A compatible, recognized value must still be editable directly in the
  // OCR pane. The raw OCR row is not overwritten or used to teach a false rule.
  await firstAmount.click();
  await textMapper.getByRole('searchbox').fill('TOTAL');
  const totalRow = textMapper.locator('.ocr-text-row').filter({hasText:/TOTAL\s+121[.,]00/i}).first();
  await totalRow.getByRole('button', {name:/Editează valoarea din rândul OCR/}).click();
  const editableOcrValue = textMapper.getByLabel('Valoare corectată', {exact:true});
  await expect(editableOcrValue).toHaveValue('121.00');
  await editableOcrValue.fill('121.01');
  await textMapper.getByRole('button',{name:'Aplică valoarea corectată',exact:true}).click();
  await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue('121.01');
  await expect.poll(async()=> (await review()).candidates.find((g:any)=>g.pages.includes(1)).fields.amount.source).toBe('HumanTextCorrected');
  await expect(totalRow).toContainText(/TOTAL\s+121[.,]00/i);
  await totalRow.locator('.ocr-text-line').click();
  await expect(dialog.getByLabel('Total bon în moneda documentului',{exact:true})).toHaveValue('121.00');
  await expect(textMapper.getByRole('region',{name:'Text extras OCR'})).toHaveAttribute('aria-busy','false');
  await expect(companyVat).toHaveValue('');
  await expect(textMapper.locator('[data-ocr-target="hasCompanyCui"]')).toBeVisible();
  // OCR may prefill a description, but the employee must be able to remove
  // it. Keep the missing-field and blocked-save regression checks intact.
  const description = dialog.getByLabel('Descriere / justificare', { exact: true });
  await expect(description).toHaveValue('motorina');
  await description.fill('');
  await expect(description).toHaveValue('');
  const blockedSummary = dialog.getByRole('region', {name:'Următorul pas'});
  const missingDescription = blockedSummary.getByRole('button', {name:'Descriere / justificare', exact:true});
  await expect(blockedSummary).not.toBeVisible();
  await expect(dialog.locator('.receipt-save-footer')).toHaveCSS('position','static');
  await expect(description).toHaveAttribute('aria-invalid','false');
  const countBeforeBlockedSave = (await detail()).lines.length;
  const incompleteSave = dialog.getByRole('button', {name:'Salvează bonul', exact:true});
  await expect(incompleteSave).toBeEnabled();
  await incompleteSave.click();
  await expect(blockedSummary).toBeFocused();
  await expect(blockedSummary.getByRole('alert').filter({hasText:'Bonul nu a fost salvat.'})).toBeVisible();
  await expect(missingDescription).toBeVisible();
  await missingDescription.click();
  await expect(description).toBeFocused();
  expect((await detail()).lines.length).toBe(countBeforeBlockedSave);
  // A supplier CUI is not the company's CUI. Without company CUI, only
  // the four basic OCR targets remain; no supplier identity or VAT inputs.
  await companyVat.selectOption('no');
  await expect(textMapper.locator('[data-ocr-target]')).toHaveCount(4);
  await expect(textMapper.locator('[data-ocr-target="cui"]')).toHaveCount(0);
  await expect(textMapper.locator('[data-ocr-target="taxVat:21"]')).toHaveCount(0);
  await expect(dialog.getByLabel('CUI furnizor', { exact: true })).not.toBeVisible();
  await expect(dialog.getByLabel('TVA 21%', { exact: true })).not.toBeVisible();
  await screenshot('03a-without-company-cui');
  // Confirm printed company identity directly from the raw OCR text.
  const companyTarget = textMapper.locator('[data-ocr-target="hasCompanyCui"]');
  await companyTarget.click();
  await textMapper.getByRole('searchbox').fill(companyCui);
  await textMapper.locator('.ocr-text-line').first().click();
  await expect(companyVat).toHaveValue('yes');
  await expect(companyTarget).toContainText('Asociat');
  await expect.poll(async () => {
    const field = (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.hasCompanyCui;
    return {value: field.value, source: field.source, anchor: field.textAnchor ?? null};
  }).toEqual({value:'true',source:'HumanTextSelected',anchor:null});
  await expect(textMapper.locator('[data-ocr-target]')).toHaveCount(8);
  await expect(textMapper.locator('[data-ocr-target="description"]')).toHaveCount(0);
  // Currency can be chosen without selecting a source row.
  const manualCurrency = textMapper.getByLabel('Moneda bonului', {exact:true});
  await expect(manualCurrency).toHaveCount(1);
  await textMapper.getByRole('button',{name:'Șterge moneda',exact:true}).click();
  await expect(dialog.getByLabel('Moneda bonului', {exact:true})).toHaveAttribute('data-value','');
  await manualCurrency.click();
  await page.getByRole('listbox').getByRole('option',{name:'RON',exact:true}).click();
  await expect(dialog.getByLabel('Moneda bonului', {exact:true})).toHaveAttribute('data-value','RON');
  // Radix restores focus asynchronously after closing its portal. The form's
  // focus handler selects the corresponding OCR field. Wait for the actual
  // close/focus-restoration contract before choosing a different field.
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(manualCurrency).toBeFocused();
  // Selecting supplier CUI must never offer the known company CUI.
  const supplierCuiTarget = textMapper.locator('[data-ocr-target="cui"]');
  await supplierCuiTarget.click();
  await expect(supplierCuiTarget).toHaveAttribute('aria-pressed','true');
  await expect(textMapper.locator('.ocr-source-heading strong')).toHaveText('CUI furnizor');
  await textMapper.getByRole('searchbox').fill(companyCui);
  const companyLine = textMapper.locator('.ocr-text-line').first();
  await expect(companyLine).toBeEnabled();
  await companyLine.click();
  const manualValue = textMapper.getByLabel('Valoare corectată', { exact: true });
  await expect(manualValue).toBeVisible();
  // Invalid correction must stay in the form, without an unnecessary 422.
  let invalidSelectionRequests = 0;
  const countInvalidSelection = (req: import('@playwright/test').Request) => {
    if (req.url().endsWith('/select-text') && req.method() === 'POST') invalidSelectionRequests++;
  };
  await expect(textMapper.getByRole('region',{name:'Text extras OCR'})).toHaveAttribute('aria-busy','false');
  page.on('request', countInvalidSelection);
  await manualValue.fill(companyCui);
  await textMapper.getByRole('button', { name: 'Aplică valoarea corectată', exact: true }).click();
  // The incomplete-save summary and the OCR correction error are independent
  // accessible alerts. Verify the correction in its own region.
  const sourceAlert = textMapper.getByRole('region', {name:'Text extras OCR'}).getByRole('alert');
  await expect(sourceAlert).toHaveText('CUI-ul companiei nu poate fi CUI-ul furnizorului.');
  await expect(blockedSummary.getByRole('alert').filter({hasText:'Bonul nu a fost salvat.'})).toBeVisible();
  expect(invalidSelectionRequests).toBe(0);
  page.off('request', countInvalidSelection);
  // R0 in the OCR source is a prefix recognition error, not an invalid CUI.
  // Select the real raw line with one click; persist canonical RO and retain
  // the untouched original text in the server's field provenance.
  await textMapper.getByRole('searchbox').fill('R0 18546294');
  const supplierLine = textMapper.locator('.ocr-text-line').filter({hasText:/R0\s+18546294/i});
  await expect(supplierLine).toBeVisible();
  await supplierLine.click();
  await expect(dialog.getByLabel('CUI furnizor', {exact:true})).toHaveValue('RO18546294');
  await expect(textMapper.getByText(/Prefix OCR corectat: R0 → RO/)).toBeVisible();
  await expect.poll(async () => {
    const field = (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.cui;
    return {value:field.value, raw:field.rawValue, source:field.source};
  }).toEqual({value:'RO18546294', raw:'CUI R0 18546294', source:'HumanTextSelected'});
  // Field first, then choose from the original OCR text. A unique match is
  // applied immediately; ambiguous amounts require an explicit value choice.
  const amountTarget = textMapper.locator('[data-ocr-target="amount"]');
  await amountTarget.click();
  await expect(amountTarget).toHaveAttribute('aria-pressed', 'true');
  await textMapper.getByRole('searchbox').fill('TOTAL');
  const totalLine = textMapper.locator('.ocr-text-line:not(:disabled)').filter({hasText: /TOTAL\s+121[.,]00/i}).first();
  await totalLine.click();
  await expect(dialog.getByLabel('Total bon în moneda documentului', { exact: true })).toHaveValue(/^121(\.0+)?$/);
  await expect(amountTarget).toContainText('Asociat');
  await expect.poll(async () => (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.amount.source).toBe('HumanTextSelected');
  // Re-enter the same field: search resets and all source rows remain available.
  await amountTarget.click();
  await expect(textMapper.getByRole('searchbox')).toHaveValue('');
  // The new explicit filter is off after re-entering a field, so manual-only
  // source rows remain available (the purpose of the original regression).
  await expect(textMapper.getByRole('button',{name:'Doar valori compatibile',exact:true})).toHaveAttribute('aria-pressed','false');
  await textMapper.getByRole('searchbox').fill('DESCRIPTION');
  const unparsed = textMapper.locator('.ocr-text-line').first();
  await expect(unparsed).toBeEnabled();
  await unparsed.click();
  await manualValue.fill('120,50');
  await textMapper.getByRole('button', { name: 'Aplică valoarea corectată', exact: true }).click();
  await expect(dialog.getByLabel('Total bon în moneda documentului', { exact: true })).toHaveValue(/^120\.50$/);
  await expect.poll(async () => {
    const field = (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.amount;
    return { source: field.source, anchor: field.textAnchor ?? null };
  }).toEqual({source: 'HumanTextCorrected', anchor: null});
  // Remap to the original printed total. A new exact association replaces
  // the manual correction and retains the normal learning provenance.
  await amountTarget.click();
  await textMapper.getByRole('searchbox').fill('TOTAL');
  await totalLine.click();
  await expect(dialog.getByLabel('Total bon în moneda documentului', { exact: true })).toHaveValue(/^121(\.0+)?$/);
  await expect.poll(async () => (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.amount.source).toBe('HumanTextSelected');
  const vatTarget = textMapper.locator('[data-ocr-target="taxVat:21"]');
  await vatTarget.click();
  await textMapper.getByRole('searchbox').fill('TVA');
  const vatLine = textMapper.locator('.ocr-text-line:not(:disabled)').filter({hasText: /100[.,]00.*21[.,]00/}).first();
  await expect(vatLine).toBeEnabled();
  // Ambiguous monetary rows show the distinct values immediately; selecting
  // the exact VAT no longer requires first expanding the row.
  const choices = textMapper.getByRole('group', {name: 'Valori disponibile'});
  await expect(choices.getByRole('button', {name: '100.00', exact: true})).toBeVisible();
  await choices.getByRole('button', {name: '21.00', exact: true}).click();
  await expect(vatTarget).toContainText('Asociat');
  await expect.poll(async () => (await review()).candidates.find((g: any) => g.pages.includes(1)).fields['taxVat:21'].value).toBe('21.00');
  await expect(textMapper.getByLabel('Moneda bonului', {exact:true})).toHaveCount(1);
  await expect(textMapper.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveCount(1);
  await expect(textMapper.getByLabel('CUI furnizor', {exact:true})).toHaveCount(1);
  await expect(textMapper.getByLabel('TVA 21%', {exact:true})).toHaveCount(1);
  await expect(textMapper.getByLabel('Descriere / justificare', {exact:true})).toHaveCount(1);
  const originalPane = textMapper.locator('.receipt-source-workspace .receipt-original');
  const sourcePane = textMapper.locator('#receipt-ocr-text');
  const originalTab=textMapper.locator('[data-receipt-source-tab="original"]');
  const textTab=textMapper.locator('[data-receipt-source-tab="text"]');
  await expect(extractedDrawer).toBeVisible();
  await expect(originalPane).toBeHidden();
  await originalTab.click();
  await expect(originalPane.getByRole('img')).toBeVisible();
  const originalMaxHeight=await originalPane.locator('.document-image-scroll').evaluate(el=>getComputedStyle(el).maxHeight);
  const originalImageSrc=await originalPane.locator('img').getAttribute('src');
  if(tag==='chromium'){
    const picture=await originalPane.boundingBox(),form=await textMapper.locator('form').boundingBox();
    expect(form!.x).toBeGreaterThan(picture!.x+picture!.width-2);
  }
  await textTab.click();
  await expect(sourcePane).toBeVisible();
  await expect(originalPane).toBeHidden();
  if(tag==='chromium'){
    const raw=await sourcePane.boundingBox(),form=await textMapper.locator('form').boundingBox();
    expect(form!.x).toBeGreaterThan(raw!.x+raw!.width-2);
    await dialog.getByLabel('Descriere / justificare',{exact:true}).scrollIntoViewIfNeeded();
    await expect(textMapper.locator('.receipt-source-workspace')).toBeInViewport();
  }
  await originalTab.click();
  await expect(originalPane.getByRole('img')).toBeVisible();
  await expect(originalPane.locator('img')).toHaveAttribute('src',originalImageSrc!);
  await expect(originalPane.locator('.document-image-scroll')).toHaveCSS('max-height',originalMaxHeight);
  // Manual entry does not require any OCR row at all and removes the mapped badge.
  await textMapper.getByLabel('Total bon în moneda documentului', {exact:true}).fill('120.00');
  await expect(amountTarget).not.toContainText('Asociat');
  await amountTarget.click();
  await textMapper.getByRole('searchbox').fill('TOTAL');
  await totalLine.click();
  await expect(amountTarget).toContainText('Asociat');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 2);
  await screenshot('03b-field-first-text-mapping');
  await dialog.getByLabel('CUI furnizor', { exact: true }).fill('RO 18546294');
  const merchant = dialog.getByLabel('Denumire furnizor', {exact:true});
  await expect(merchant).not.toHaveValue('', {timeout:30000});
  await expect(merchant).toHaveAttribute('readonly','');
  await expect(dialog.getByRole('checkbox', {name:/Am verificat CUI-ul/})).toHaveCount(0);
  await dialog.getByLabel('Tip cheltuială', { exact: true }).selectOption(category);
  // Subsequent OCR mappings and classification changes must not restore the
  // description that the operator intentionally cleared.
  await expect(description).toHaveValue('');
  await description.fill('Synthetic human correction demonstration');
  await expect(description).toHaveValue('Synthetic human correction demonstration');
  await dialog.getByLabel('Total bon în moneda documentului', { exact: true }).fill('12.10');
  await expect(dialog.getByLabel('Bază 21%', { exact: true })).toHaveAttribute('readonly', '');
  await dialog.getByLabel('TVA 21%', { exact: true }).fill('2.10');
  await expect(dialog.getByLabel('Bază 21%', { exact: true })).toHaveValue(/^10(\.0+)?$/);
  await screenshot('04-vat-correction');
  // Reproduce the reported HTTP 400: no effective VAT mapping while the
  // document date is blank. Saving the draft must retain VAT by printed rate.
  const dateInput = dialog.getByLabel('Data bonului / documentului', {exact:true});
  await dateInput.fill('');
  await description.fill('');
  await expect(dialog.getByLabel('Bază 21%', {exact:true})).toHaveValue(/^10(\.0+)?$/);
  const [savedDraft] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith('/fields') && response.request().method() === 'PATCH'),
    dialog.getByRole('button', { name: 'Salvează ciorna', exact: true }).click(),
  ]);
  expect(savedDraft.ok(), await savedDraft.text()).toBeTruthy();
  await expect(dialog).not.toBeVisible();
  await step4Evidence.checkpoint('first receipt draft saved');
  const draft = (await review()).candidates.find((g: any) => g.pages.includes(1)).correctedExpense;
  expect(draft.description).toBe('');
  expect(draft.taxes.find((tax: any) => Number(tax.printedRate) === 21)).toMatchObject({
    rateId:'00000000-0000-0000-0000-000000000000',
  });
  const firstGroup = (await review()).candidates.find((g: any) => g.pages.includes(1));
  await board.locator('[data-ocr-group-id="' + firstGroup.id + '"]').click();
  await expect(dialog.getByLabel('Total bon în moneda documentului', { exact: true })).toHaveValue('12.10');
  await expect(dialog.getByLabel('TVA 21%', {exact:true})).toHaveValue(/^2\.10$/);
  // Reopening the stored draft must respect a deliberate deletion rather
  // than repopulating it with the original OCR suggestion.
  await expect(description).toHaveValue('');
  await description.fill('Synthetic human correction demonstration');
  await dateInput.fill('2026-10-15');
  await expect(dialog.getByText(/lipsește configurarea contabilă|lipsește maparea contabilă|Finance trebuie să aleagă o mapare contabilă/)).toHaveCount(0);
  await expect(merchant).not.toHaveValue('', {timeout:30000});
  await expect(dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ })).toHaveCount(0);
  await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
  await dialog.getByRole('button', { name: 'Salvează bonul', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await step4Evidence.checkpoint('first receipt saved');
  // Reopen the authorized trainer's existing saved receipt.
  await page.getByRole('button', {name:'Editează', exact:true}).first().click();
  await expect(textMapper).toBeVisible();
  await expect(textMapper.getByLabel('Total bon în moneda documentului', {exact:true})).toHaveValue('12.10');
  await expect(description).toHaveValue('Synthetic human correction demonstration');
  const reopenedDate = textMapper.locator('[data-ocr-target="date"]');
  await reopenedDate.click();
  await textMapper.getByRole('searchbox').fill('15.10.2026');
  await textMapper.locator('.ocr-text-line').first().click();
  await expect(reopenedDate).toContainText('Asociat');
  await expect.poll(async () => (await review()).candidates.find((g: any) => g.pages.includes(1)).fields.date.source).toBe('HumanTextSelected');
  const recheck = dialog.getByRole('checkbox', {name:/Am verificat CUI-ul/});
  if (await recheck.isVisible()) await recheck.check();
  await expect(dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ })).toHaveCount(0);
  await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
  await dialog.getByRole('button', {name:'Salvează bonul', exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await step4Evidence.checkpoint('first receipt reopened and saved');
  let checkedMultiPageFilter=false;
  for (let step = 1; step < 9; step++) {
    const state = await review();
    const next = state.candidates.find((g: any) => g.state === 'ReviewRequired');
    await board.locator('[data-ocr-group-id="' + next.id + '"]').click();
    if (step === 1) {
      // Complete a real domestic receipt WITHOUT company CUI, proving that
      // supplier name, invoice number, CUI and VAT are not prerequisites.
      await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('yes');
      await dialog.getByLabel('Bonul are înscris CUI-ul companiei?', { exact: true }).selectOption('no');
      await expect(textMapper.locator('[data-ocr-target]')).toHaveCount(4);
      await textMapper.getByLabel('Moneda bonului', {exact:true}).click();
       await page.getByRole('listbox').getByRole('option',{name:'RON',exact:true}).click();
      await expect(dialog.getByLabel('Moneda bonului', {exact:true})).toHaveAttribute('data-value','RON');
    } else if (step === 2) {
      // A printed code with no prefix is retained after explicit non-VAT confirmation.
      await dialog.getByLabel('Furnizorul este din România?', {exact:true}).selectOption('yes');
      await dialog.getByLabel('Bonul are înscris CUI-ul companiei?', {exact:true}).selectOption('yes');
      const code = dialog.getByLabel('CUI furnizor', {exact:true});
      await code.fill('RO 1');
      await expect(dialog.getByText(/Format CUI incorect/)).toHaveCount(0);
      await code.fill('RO 123456789012345');
      await expect(dialog.getByText(/Format CUI incorect/)).toHaveCount(0);
      await code.fill('RO 12A');
      const feedback = dialog.locator('.receipt-save-status');
      await expect(feedback).not.toBeVisible();
      await expect(code).toHaveAttribute('aria-invalid','false');
      const beforeInvalidCui = (await detail()).lines.length;
      await dialog.getByRole('button', {name:'Salvează bonul', exact:true}).click();
      await expect(feedback).toBeVisible();
      await expect(feedback).toContainText(/Format CUI incorect/);
      await expect(code).toHaveAttribute('aria-invalid','true');
      expect((await detail()).lines.length).toBe(beforeInvalidCui);
      await code.fill('123456789012345');
      await expect(code).toHaveAttribute('aria-invalid','false');
      await expect(feedback).not.toContainText(/Format CUI incorect/);
      await expect(dialog.getByLabel('TVA 21%', {exact:true})).toHaveCount(0);
      await expect(dialog.getByLabel('Tratament TVA document', {exact:true})).toHaveCount(0);
      await dialog.getByLabel('Denumire furnizor', {exact:true}).fill('Synthetic non-VAT supplier');
      await dialog.getByLabel('Număr bon / document', {exact:true}).fill('NONVAT-' + tag);
      await expect(dialog.getByRole('checkbox', {name:/Confirm că furnizorul nu este înregistrat/})).toHaveCount(0);
    } else await dialog.getByLabel('Furnizorul este din România?', { exact: true }).selectOption('no');
    if(!checkedMultiPageFilter && next.pages.length>1){
      // A real multi-page source group: choices are derived from actual text
      // lines, not merely the document's page count or synthetic options.
      const sourceText=await employee.get('/api/reports/'+report.id+'/documents/'+source.id+'/groups/'+next.id+'/text-lines');
      expect(sourceText.ok()).toBeTruthy();
      const raw=(await sourceText.json()).lines as {page:number;number:number;text:string}[];
      const actualPages=[...new Set(raw.map(line=>line.page))].sort((a,b)=>a-b);
      if(actualPages.length>1){
        // The extracted text is collapsed by default in each new receipt.
        if(!await extractedDrawer.isVisible())await textMapper.locator('[data-receipt-source-tab="text"]').click();
        const filter=textMapper.getByRole('combobox',{name:'Pagina textului OCR',exact:true});
        await expect(filter).toBeVisible();
        const lines=textMapper.locator('.ocr-text-line');
        await expect(lines).toHaveCount(raw.length);
        const selectedPage=actualPages[actualPages.length-1];
        await filter.selectOption(String(selectedPage));
        await expect(lines).toHaveCount(raw.filter(line=>line.page===selectedPage).length);
        const renderedNumbers=await lines.locator('.ocr-line-number').allTextContents();
        expect(renderedNumbers).toEqual(raw.filter(line=>line.page===selectedPage).map(line=>line.page+':'+line.number));
        await textMapper.getByRole('button',{name:'Resetează filtrele OCR',exact:true}).click();
        await expect(lines).toHaveCount(raw.length);
        checkedMultiPageFilter=true;
      }
    }
    await dialog.getByLabel('Tip cheltuială', { exact: true }).selectOption(category);
      await dialog
      .getByLabel('Descriere / justificare', { exact: true })
      .fill('Verified synthetic source group ' + step);
    await expect(dialog.getByRole('checkbox', { name: /Am verificat gruparea paginilor/ })).toHaveCount(0);
    await expect(dialog.locator('.receipt-save-status')).toHaveAttribute('data-save-ready', 'true');
  await dialog.getByRole('button', { name: 'Salvează bonul', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await step4Evidence.checkpoint('source group '+step+' saved');
  }
  expect(checkedMultiPageFilter, 'The fixture must exercise a real multi-page OCR text group').toBe(true);
  const verified = await detail();
  expect(verified.lines).toHaveLength(9);
  const pendingMapping = verified.lines.flatMap((l: any) => l.data.taxes).find((tax: any) => Number(tax.printedRate) === 21);
  expect(pendingMapping).toMatchObject({rateId:'00000000-0000-0000-0000-000000000000'});
  expect(Number(pendingMapping.vat)).toBe(2.1);
  expect(Number(pendingMapping.base)).toBe(10);
  const withoutCompanyCui = verified.lines.find((l: any) => l.data.country === 'RO' && l.data.hasCompanyCui === false);
  expect(withoutCompanyCui).toBeTruthy();
  expect(withoutCompanyCui.data.cui).toBeNull();
  expect(withoutCompanyCui.data.taxes).toEqual([]);
  const nonVat = verified.lines.find((l: any) => l.data.supplierVatRegistered === false);
  expect(nonVat?.data).toMatchObject({cui:'123456789012345', hasCompanyCui:true, supplierConfirmed:true, taxes:[]});
  let pageCoverage = await review();
  expect(pageCoverage.coverageRequired).toBe(true);
  expect(pageCoverage.missingCoveragePages).toHaveLength(11);
  for (let left = 11; left > 0; left--) {
    await board.getByRole('button',
      { name: 'Confirm că toate bonurile sunt acoperite', exact: true }).first().click();
    await expect.poll(async () => (await review()).missingCoveragePages.length).toBe(left - 1);
  }
  pageCoverage = await review();
  expect(pageCoverage.missingCoveragePages).toEqual([]);

  const ids = verified.lines.map((l: any) => l.id).sort();
  await expect(board).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Istoric valori corectate',exact:true})).toHaveCount(0);
  await expect(page.locator('.saved-expense-row')).toHaveCount(9);
  // Correction evidence remains available to the authorized audit API.
  const corrections = await (
    await employee.get(`/api/reports/${report.id}/documents/${source.id}/feedback`)
  ).json();
  expect(
    corrections.some((entry: any) =>
      entry.fields.some(
        (f: any) => f.field === 'vat.21.vat' && Number(f.raw) === 21 && Number(f.verified) === 2.1,
      ),
    ),
  ).toBeTruthy();
  await screenshot('05-verified-values-and-history');
  await step4Evidence.checkpoint('all nine receipts saved and coverage confirmed');
  await step4Evidence.finish(verified.lines);
  const beforeRetry = (await review()).attempts;
  await mutate(employee, '/reports/' + report.id + '/documents/' + source.id + '/extract', {
    version: (await detail()).version, reason: 'CI verifies OCR retries preserve saved evidence',
  });
  await expect.poll(async () => {
    const current = (await detail()).attachments.find((a: any) => a.id === source.id);
    return JSON.parse(current.ocr).state;
  }, {timeout:180000}).not.toMatch(/^(Pending|Processing)$/);
  expect((await review()).attempts).toBeGreaterThanOrEqual(beforeRetry);
  expect((await detail()).lines.map((l: any) => l.id).sort()).toEqual(ids);
  expect((await review()).candidates).toHaveLength(9);
  await screenshot('06-retry-stable-expense-ids');
  expect((await review()).unassignedPages).toEqual([]);
  await expect(
    page.getByRole('button', { name: 'Trimite la aprobare', exact: true }),
  ).toBeEnabled();
  await info.attach('pdf02-measurement', {
    body: JSON.stringify({
      synthetic: true,
      pages: 11,
      groups: 9,
      verified: 9,
      unassigned: 0,
      retryPreservedIds: true,
      elapsedMilliseconds: Date.now() - clock,
    }),
    contentType: 'application/json',
  });
  // Separate an incorrectly grouped PDF page via the real browser drawing
  // controls. Use the existing authenticated employee, not a mock API.
  const splitReport = await mutate(employee, '/reports', {purpose:'Manual same-page split '+tag});
  await mutate(employee, '/reports/'+splitReport.id, {version:splitReport.version,purpose:splitReport.purpose,
    payment:'Personal',cardId:null,costCenter:cc}, 'PATCH');
  await page.goto('/reports/'+splitReport.id);
  await page.getByRole('combobox', {name:'Ce conține documentul?', exact:true}).selectOption('Multiple');
  await page.getByLabel('Adaugă PDF sau fotografie',{exact:true}).setInputFiles({
    name:'manual-split-'+tag+'.pdf',mimeType:'application/pdf',
    buffer:pdf([['STORE ALFA '+tag,'BON FISCAL NR MANUAL-A','TOTAL 10.00 RON','','','','STORE BETA '+tag,'BON FISCAL NR MANUAL-B','TOTAL 20.00 RON']])
  });
  const splitReview = async () => {
    const r = (await (await employee.get('/api/reports/'+splitReport.id)).json()).report;
    if (!r.attachments.length) return null;
    const response = await employee.get('/api/reports/'+splitReport.id+'/documents/'+r.attachments[0].id+'/review');
    return response.ok() ? (await response.json()).review : null;
  };
  await expect.poll(async()=> (await splitReview())?.candidates?.length || 0,{timeout:90000}).toBeGreaterThan(0);
  let splitState = await splitReview();
  if (splitState.candidates.length > 1) {
    // Reproduce a single mistakenly combined group, regardless of the initial
    // automatic segmentation outcome for this synthetic page.
    await mutate(employee, '/reports/'+splitReport.id+'/documents/'+splitState.id+'/groups', {
      version:splitState.version,action:'merge',groups:splitState.candidates.map((g:any)=>g.id),reason:'Synthetic combined receipt for manual separation'
    });
    await page.reload();
    splitState = await splitReview();
  }
  expect(splitState.candidates).toHaveLength(1);
  const parentId = splitState.candidates[0].id;
  await expect(page.getByRole('button',{name:'Selectează manual bonurile',exact:true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:'Selectează manual bonurile',exact:true}).click();
  const splitPanel=page.getByRole('region',{name:'Separare manuală bonuri',exact:true});
  await expect(splitPanel).toBeVisible();
  await expect(splitPanel.getByRole('button',{name:'Delimitează regiunea',exact:true})).toHaveCount(0);
  await splitPanel.getByLabel('Câte bonuri sunt în document?',{exact:true}).fill('3');
  await splitPanel.getByText('Selectare cu tastatura',{exact:true}).click();
  const keyboardRegion = splitPanel.getByRole('group',{name:'Regiune accesibilă prin tastatură',exact:true});
  const draw = async (y:string,height:string) => {
    await keyboardRegion.getByLabel('Stânga (%)',{exact:true}).fill('2');
    await keyboardRegion.getByLabel('Sus (%)',{exact:true}).fill(y);
    await keyboardRegion.getByLabel('Lățime (%)',{exact:true}).fill('94');
    await keyboardRegion.getByLabel('Înălțime (%)',{exact:true}).fill(height);
    await keyboardRegion.getByRole('button',{name:'Confirmă regiunea',exact:true}).click();
  };
  await draw('2','23');
  await draw('27','35');
  await expect(splitPanel.getByRole('status').filter({hasText:'Bonuri delimitate'})).toHaveText('Bonuri delimitate: 2/3');
  const saveSelection = splitPanel.getByRole('button',{name:'Salvează și recitește OCR',exact:true});
  await expect(saveSelection).toBeDisabled();
  await draw('70','20');
  await expect(splitPanel.getByRole('status').filter({hasText:'Bonuri delimitate'})).toHaveText('Bonuri delimitate: 3/3');
  await splitPanel.getByRole('button',{name:'Elimină bonul 3',exact:true}).click();
  await expect(saveSelection).toBeDisabled();
  await splitPanel.getByLabel('Câte bonuri sunt în document?',{exact:true}).fill('2');
  await splitPanel.getByRole('button',{name:'Editează bonul 2',exact:true}).click();
  await expect(saveSelection).toBeDisabled();
  await draw('27','35');
  await expect(saveSelection).toBeEnabled();
  await expect(splitPanel.getByRole('list',{name:'Bonuri selectate',exact:true}).getByRole('listitem')).toHaveCount(2);
  await saveSelection.click();
  await expect.poll(async()=> (await splitReview())?.candidates?.length || 0,{timeout:90000}).toBe(2);
  await expect(page.getByText('Bonurile au fost separate și recitite individual. Verifică fiecare bon înainte de salvare.',{exact:true})).toBeVisible({timeout:90000});
  splitState=await splitReview();
  expect(splitState.candidates.map((g:any)=>g.fields.amount?.value)).toEqual(['10.00','20.00']);
  expect(splitState.candidates.every((g:any)=>g.parents.includes(parentId))).toBeTruthy();
  for(const [index,g] of splitState.candidates.entries()) {
    const lines=await (await employee.get('/api/reports/'+splitReport.id+'/documents/'+splitState.id+'/groups/'+g.id+'/text-lines')).json();
    expect(lines.lines.some((l:any)=>l.text.includes(index===0?'10.00':'20.00'))).toBeTruthy();
    expect(lines.lines.some((l:any)=>l.text.includes(index===0?'20.00':'10.00'))).toBeFalsy();
  }
  await context.close();
  await employee.dispose();
  await admin.dispose();
});
