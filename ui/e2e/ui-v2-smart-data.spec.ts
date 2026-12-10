import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const ownId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const otherId = 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
const report = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: '00000000-0000-4000-8000-' + String(n).padStart(12, '0'),
  number: 'SMART-' + n, purpose: 'Synthetic report ' + n, employeeId: ownId,
  employeeName: 'Employee fixture', managerName: 'Manager fixture',
  state: 'DRAFT', created: '2026-02-10T10:00:00Z', updated: '2026-02-10T10:00:00Z',
  ageDays: n, total: '10.01', personal: '10.01', card: '0.00', canApprove: false,
  ...overrides,
});
async function fixture(page: Page, roles: string[], rows: unknown[], extras: Record<string,unknown> = {}) {
  const unexpected: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem('decont.language', 'ro');
    localStorage.setItem('decont.theme', 'system');
  });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'GET') {
      if (path === '/api/me') return route.fulfill({ json: {
        id: ownId, name: 'Smart data fixture', userName: 'smart-data-fixture',
        email: 'smart@example.invalid', worker: 'TEST', roles, changePassword: false,
      } });
      if (path === '/api/reports') return route.fulfill({ json: rows });
      if (['/api/masters', '/api/notices'].includes(path)) return route.fulfill({ json: [] });
      if (Object.hasOwn(extras,path)) return route.fulfill({json:extras[path]});
    }
    unexpected.push(req.method() + ' ' + path);
    await route.fulfill({ status: 404, json: { ro: 'Cerere neașteptată', en: 'Unexpected request' } });
  });
  return unexpected;
}

test('large scoped report list: views, exact order, pagination, search, empty state and local scroll', async ({page},info) => {
  const mobile = info.project.name === 'mobile';
  const width = mobile ? 390 : 1440;
  await page.setViewportSize({width,height:844});
  const rows = Array.from({length:63},(_,i)=>report(i+1,i===0?{purpose:'Deplasare Iași Ștefan',total:'100.01'}:i===1?{total:'100.02'}:{}));
  rows.push(report(64,{employeeId:otherId,purpose:'PRIVATE-OTHER',state:'POSTED'}));
  const unexpected = await fixture(page,['Employee','Manager'],rows);
  await page.goto('/dashboard');
  const list = page.getByRole('region',{name:'Toate deconturile',exact:true});
  const result = list.locator('.report-list-result');
  await expect(result).toHaveText('1–50 din 63 deconturi');
  await expect(list.locator('tbody tr')).toHaveCount(50);
  await expect(list.locator('tbody')).not.toContainText('PRIVATE-OTHER');
  await list.locator('.lm-report-display-options > summary').click();
  await expect(list.locator('.lm-report-display-options')).toHaveAttribute('open','');
  const view = list.getByLabel('Mod de afișare',{exact:true});
  const density = list.getByLabel('Densitate tabel',{exact:true});
  const size = list.getByLabel('Deconturi pe pagină',{exact:true});
  // Assert the accessible names explicitly; do not bypass the label contract.
  await expect(view).toBeVisible();
  await expect(density).toBeVisible();
  await expect(size).toBeVisible();
  await view.selectOption('cards');
  await expect(list.locator('.report-cards')).toBeVisible();
  await expect(list.locator('.report-list-table')).toBeHidden();
  await view.selectOption('table');
  await expect(list.locator('.report-cards')).toBeHidden();
  const table = list.getByRole('region',{name:'Tabel deconturi'});
  await expect(table).toBeVisible();
  await density.selectOption('compact');
  await expect(table).toHaveClass(/lm-data-table-compact/);
  await expect.poll(()=>table.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  if(mobile)await expect(table.locator('table')).toHaveAttribute('data-fit-layout','stacked');
  await size.selectOption('25');
  await expect(result).toHaveText('1–25 din 63 deconturi');
  await list.getByRole('button',{name:'Următor',exact:true}).click();
  await expect(result).toHaveText('26–50 din 63 deconturi');
  await expect(result).toBeFocused();
  await list.getByRole('button',{name:'Următor',exact:true}).click();
  await expect(result).toHaveText('51–63 din 63 deconturi');
  await expect(list.locator('tbody tr')).toHaveCount(13);
  await size.selectOption('all');
  await expect(list.locator('tbody tr')).toHaveCount(63);
  await list.getByRole('combobox',{name:'Ordonează deconturile'}).selectOption('amount-high');
  await expect(list.locator('tbody tr').first()).toContainText('SMART-2');
  await expect(table.getByRole('columnheader',{name:'Total',exact:true})).toHaveAttribute('aria-sort','descending');
  const search = list.getByRole('textbox',{name:'Caută deconturi'});
  await search.fill('stefan iasi');
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list.locator('tbody tr')).toContainText('SMART-1');
  await search.fill('PRIVATE-OTHER');
  await expect(list.locator('[data-slot="state-panel"]')).toBeVisible();
  await expect(list.locator('table')).toHaveCount(0);
  await list.getByRole('button',{name:'Resetează',exact:true}).click();
  await expect(search).toBeFocused();
  await expect(list.locator('tbody tr')).toHaveCount(63);
  await size.selectOption('10');
  await view.selectOption('auto');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+2);
  await info.attach('smart-data-light-'+info.project.name,{body:await list.screenshot({animations:'disabled'}),contentType:'image/png'});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await info.attach('smart-data-dark-'+info.project.name,{body:await list.screenshot({animations:'disabled'}),contentType:'image/png'});
  expect(unexpected).toEqual([]);
});

test('explicit chart drill-down preserves highlights, KPI and scope; UTC month and unknown status match exactly',async({page})=>{
  const rows = [
    report(1,{state:'MANAGER_REVIEW',created:'2026-02-01T00:15:00+02:00'}),
    report(2,{state:'MANAGER_REVIEW',created:'2026-02-10T00:00:00Z'}),
    report(3,{state:'POSTED',created:'2026-02-12T00:00:00Z'}),
    report(4,{state:'FUTURE_STATE',created:'2026-03-10T00:00:00Z'}),
    report(5,{employeeId:otherId,state:'POSTED',purpose:'PRIVATE-OTHER'}),
  ];
  const unexpected = await fixture(page,['Employee','Manager'],rows);
  await page.goto('/dashboard');
  const list=page.getByRole('region',{name:'Toate deconturile',exact:true});
  const donut=page.locator('[data-chart-kind="donut"]');
  const bar=page.locator('[data-chart-kind="bar"]');
  const total=page.locator('.lm-kpi').filter({has:page.getByText('Total deconturi',{exact:true})}).locator(':scope > strong');
  await expect(total).toHaveText('4');
  const apply=donut.getByRole('button',{name:'Vezi deconturile',exact:true});
  await expect(apply).toBeDisabled();
  await donut.getByRole('button',{name:/^La manager:/}).click();
  await expect(list.locator('tbody tr')).toHaveCount(4); // pin alone never filters
  await apply.click();
  await expect(list.locator('.report-list-result')).toBeFocused();
  await expect(list.locator('tbody tr')).toHaveCount(2);
  await expect(list.locator('.lm-chart-active-filter')).toContainText('La manager');
  await expect(total).toHaveText('4');
  await list.getByRole('combobox',{name:'Stare',exact:true}).selectOption('POSTED');
  await expect(list.locator('[data-slot="state-panel"]')).toBeVisible();
  await list.getByRole('button',{name:'Șterge filtrul din grafic',exact:true}).click();
  await expect(list.locator('tbody tr')).toHaveCount(1); // status filter preserved
  await list.getByRole('button',{name:'Resetează',exact:true}).click();
  await donut.getByRole('button',{name:/^Alte stări:/}).click();
  await apply.click();
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list.locator('tbody tr')).toContainText('SMART-4');
  await bar.getByRole('button',{name:/ian.*2026: 1/i}).click();
  await bar.getByRole('button',{name:'Vezi deconturile',exact:true}).click();
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list.locator('tbody tr')).toContainText('SMART-1');
  await expect(total).toHaveText('4');
  expect(unexpected).toEqual([]);
});

test('Auditor live overview chart drill-down never alters global KPI or adds writes',async({page})=>{
  const unexpected=await fixture(page,['Auditor'],[report(1,{state:'DRAFT'}),report(2,{employeeId:otherId,state:'POSTED'})]);
  await page.goto('/finance-overview');
  const list=page.getByRole('region',{name:'Toate deconturile organizației',exact:true});
  const total=page.locator('.lm-kpi').filter({has:page.getByText('Total deconturi',{exact:true})}).locator(':scope > strong');
  await expect(total).toHaveText('2');
  const donut=page.locator('[data-chart-kind="donut"]');
  await donut.getByRole('button',{name:/^Postat:/}).click();
  await donut.getByRole('button',{name:'Vezi deconturile',exact:true}).click();
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(list.locator('tbody tr')).toContainText('SMART-2');
  await expect(total).toHaveText('2');
  expect(unexpected).toEqual([]);
});

test('Finance details and active filters preserve cross-page ERP eligibility and selection',async({page},info)=>{
  const financeRows=Array.from({length:35},(_,i)=>report(i+1,{
    state:'READY_FOR_ERP',canExport:i!==34,canEdit:i<2,version:3,employeeId:i<20?ownId:otherId,
    employeeName:i<20?'Employee A':'Employee B',employeeWorker:'WORKER',costCenter:'CC-123',
    receipts:2,approvers:[{name:'Manager fixture',approved:true}],payments:['Personal'],cardIds:[],
  }));
  const unexpected=await fixture(page,['Finance'],[],{'/api/finance/workspace':financeRows});
  await page.goto('/finance');
  await expect(page.locator('.finance-focus-tab')).toHaveCount(7);
  await expect(page.locator('.finance-focus-tab .workflow-icon svg')).toHaveCount(7);
  await expect(page.getByText('Prioritizează activitățile curente;', {exact:false})).toHaveCount(0);
  await expect(page.locator('.lm-page-guide')).toHaveCount(0);
  const tile = page.locator('.finance-focus-tab').first();
  expect(await tile.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(110);
  expect(await tile.locator('svg').evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThanOrEqual(24);
  await info.attach('compact-finance-light-'+info.project.name,{body:await page.locator('.finance-focus-heading, .finance-focus-nav').first().screenshot({animations:'disabled'}),contentType:'image/png'});
  await page.screenshot({path:info.outputPath('compact-finance-light.png'),fullPage:true});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.screenshot({path:info.outputPath('compact-finance-dark.png'),fullPage:true});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await page.locator('[data-worklist="erp"]').click();
  await expect(page.getByRole('link',{name:'Exemplu XLSX de test',exact:true})).toHaveAttribute('href','/api/finance/erp/example.xlsx');
  await expect(page.getByRole('button',{name:'De exportat · 35',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Exportate · nepostate · 0',exact:true})).toBeVisible();
  const table=page.locator('.finance-focus-table');
  await expect(table.locator('tbody tr')).toHaveCount(30);
  await expect.poll(()=>table.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'Selectează toate eligibilele',exact:true}).click();
  const selection=page.locator('.finance-payment-editor p').first();
  await expect(selection).toContainText('34');
  const row=table.locator('tbody tr').first();
  const details=row.getByRole('button',{name:'Detalii',exact:true});
  await details.click();
  await expect(table.locator('.lm-finance-expanded-row td')).toHaveAttribute('colspan','5');
  await expect(table.locator('.finance-row-detail')).toContainText('CC-123');
  await expect(table.locator('.finance-row-detail')).toContainText('Manager fixture');
  await expect(selection).toContainText('34');
  await page.locator('.finance-pagination').getByRole('button',{name:'Următor',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(5);
  await expect(table.locator('input[type="checkbox"]:checked')).toHaveCount(4);
  await expect(selection).toContainText('34');
  await page.getByText('Filtre suplimentare',{exact:true}).click();
  await page.getByLabel('Angajat',{exact:true}).selectOption(ownId);
  await expect(selection).toContainText('0 deconturi');
  await expect(table.locator('tbody tr')).toHaveCount(20);
  await page.getByText('Filtre suplimentare',{exact:true}).click();
  const chip=page.getByRole('button',{name:/Elimină filtrul: Angajat/});
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(chip).toHaveCount(0);
  await expect(page.locator('.finance-extra-filters > summary')).toBeFocused();
  await expect(table.locator('tbody tr')).toHaveCount(30);
  expect(unexpected).toEqual([]);
});

test('ERP selection produces exactly one downloadable workbook',async({page},info)=>{
  let rows=[report(91,{state:'READY_FOR_ERP',canExport:true,version:2,employeeId:otherId,payments:['Personal']}),
    report(92,{state:'READY_FOR_ERP',canExport:true,version:3,employeeId:otherId,payments:['Personal']})];
  await fixture(page,['Finance'],[],{'/api/finance/workspace':rows});
  await page.route('**/api/auth/csrf',route=>route.fulfill({json:{token:'synthetic-csrf-token'}}));
  await page.route('**/api/finance/workspace',route=>route.fulfill({json:rows}));
  let submitted=0;
  const batchId='99999999-aaaa-4bbb-8ccc-111111111111';
  await page.route('**/api/finance/exports/selected',async route=>{
    const body=route.request().postDataJSON();
    expect(body.items).toHaveLength(2);
    expect(body.items.map((x:any)=>x.id).sort()).toEqual(rows.map(x=>x.id).sort());
    expect(body.confirmed).toBe(true);
    submitted++;
    rows=rows.map(r=>({...r,state:'ERP_EXPORTED',canExport:false,erpBatchId:batchId,erpCombined:true}));
    await route.fulfill({json:{count:2,batchId,fileName:'Import-Lant00091-C1-2deconturi.xlsx',results:[]}});
  });
  await page.goto('/finance');
  await page.locator('[data-worklist="erp"]').click();
  const generate=page.getByRole('button',{name:'Generează Excel ERP',exact:true});
  await expect(generate).toBeDisabled();
  await page.getByRole('button',{name:'Selectează toate eligibilele',exact:true}).click();
  await expect(generate).toBeEnabled();
  page.once('dialog',dialog=>dialog.accept());
  await generate.click();
  const download=page.getByRole('link',{name:'Descarcă Excel ERP',exact:true});
  await expect(download).toHaveCount(1);
  await expect(download).toHaveAttribute('href','/api/batches/'+batchId+'/xlsx');
  await expect(download).toHaveAttribute('download',/\.xlsx$/);
  await expect(generate).toBeDisabled();
  await expect(page.getByRole('button',{name:'Exportate · nepostate · 2',exact:true})).toBeVisible();
  expect(submitted).toBe(1);
  await page.screenshot({path:info.outputPath('erp-combined-download.png'),fullPage:true});
});

test('reporting group drill-down narrows details but CSV retains full filtered scope',async({page})=>{
  const receipts=Array.from({length:35},(_,i)=>({
    lineId:'line-'+i,reportId:report(i+1).id,number:'REP-'+i,employee:'Employee fixture',
    date:'2026-02-01',month:i<32?'2026-02':'2026-03',category:'Travel',supplier:i<32?'Supplier A':'Supplier B',
    currency:'RON',amount:'10.01',finalRon:'10.01',
  }));
  const unexpected=await fixture(page,['Employee'],[],{
    '/api/reporting':receipts,'/api/preferences/reporting-filters':{group:'supplier',q:''},
  });
  await page.goto('/reporting');
  const totals=page.getByRole('region',{name:'Totaluri pe grupuri'});
  await expect(totals.locator('tbody tr')).toHaveCount(2);
  const a=totals.getByRole('button',{name:'Supplier A',exact:true});
  await expect(totals.locator('tbody tr').first()).toContainText('320,32');
  const detail=page.getByRole('region',{name:'Detalii bonuri'});
  await a.click();
  await expect(detail.getByRole('heading',{name:'Detalii bonuri'})).toBeFocused();
  await expect(detail.getByRole('status')).toContainText('32 bonuri');
  await expect(detail.locator('.lm-reporting-receipt')).toHaveCount(30);
  await detail.getByRole('button',{name:'Următor',exact:true}).click();
  await expect(detail.locator('.lm-reporting-receipt')).toHaveCount(2);
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportă rezultatele CSV',exact:true}).click();
  const download=await pending;
  const path=await download.path();
  expect(path).not.toBeNull();
  const csv=await readFile(path!,'utf8');
  expect(csv).toContain('REP-34');
  expect(csv).toContain('Supplier B');
  expect(csv.split('\r\n')).toHaveLength(36);
  await detail.getByRole('button',{name:'Toate grupurile',exact:true}).click();
  await expect(detail.getByRole('status')).toContainText('35 bonuri');
  await page.getByLabel('Filtrează rezultatele',{exact:true}).fill('NO-MATCH');
  await expect(page.locator('[data-slot="state-panel"]')).toBeVisible();
  await expect(page.getByRole('button',{name:'Exportă rezultatele CSV',exact:true})).toBeDisabled();
  expect(unexpected).toEqual([]);
});
