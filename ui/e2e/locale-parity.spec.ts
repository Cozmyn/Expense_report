import { expect,test } from '@playwright/test';

test('Romanian and English share report rows, approvals, notifications, reporting, audit and admin jobs',async({page},info)=>{
  const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const other='bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
  const now='2026-02-01T10:00:00Z';
  const report=(n:number,own:boolean,total:string)=>({
    id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
    employeeId:own?id:other,employeeName:own?'Locale fixture':'Employee fixture',number:'LANG-'+n,
    purpose:'Original document description '+n,state:'MANAGER_REVIEW',created:now,updated:now,ageDays:1,
    total,personal:total,canApprove:!own,
  });
  const rows=[report(1,true,'1234.56'),report(2,false,'234.10')];
  const notices=[{id:'11111111-0000-4000-8000-000000000001',reportId:rows[1].id,event:'Submitted',read:false,at:now,reportNumber:rows[1].number,reportPurpose:rows[1].purpose,employeeName:rows[1].employeeName,reportState:rows[1].state}];
  await page.addInitScript(()=>{if(!localStorage.getItem('decont.language'))localStorage.setItem('decont.language','ro');});
  await page.emulateMedia({reducedMotion:'reduce'});
  const calls:string[]=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    calls.push(req.method()+' '+path);
    if(req.method()!=='GET')return route.fulfill({status:405,json:{ro:'Metodă invalidă',en:'Invalid method'}});
    if(path==='/api/me')return route.fulfill({json:{id,name:'Locale fixture',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Employee','Manager','Finance','Admin','Auditor','OcrTrainer'],changePassword:false}});
    if(path==='/api/reports')return route.fulfill({json:rows});
    if(path==='/api/masters')return route.fulfill({json:[]});
    if(path==='/api/notices')return route.fulfill({json:notices});
    if(path==='/api/reporting')return route.fulfill({json:rows.map((r,i)=>({lineId:r.id,reportId:r.id,number:r.number,employee:r.employeeName,date:'2026-02-01',state:r.state,month:'2026-02',category:'FIXTURE',currency:'RON',amount:r.total,finalRon:r.total,costCenter:'CC-1'}))});
    if(path==='/api/preferences/reporting-filters')return route.fulfill({json:{group:'state',q:''}});
    if(path==='/api/audit')return route.fulfill({json:[{id:'a',at:now,actor:'Locale fixture',action:'LegalNoticeAcknowledged',entity:'Legal:test',reason:''}]});
    if(path==='/api/admin/jobs')return route.fulfill({json:[{id:'job',kind:'OcrReport',state:'Failed',attempts:1,due:now,error:''}]});
    if(path==='/api/admin/health'||path==='/api/admin/ocr-metrics')return route.fulfill({json:{}});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  const change=async(to:'ro'|'en')=>{
    await page.getByRole('button',{name:to==='en'?'Schimbă limba în engleză':'Switch language to Romanian',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('lang',to);
  };
  const expectFit=async()=>await expect.poll(()=>page.locator('.lm-main table:visible').evaluateAll(tables=>tables.every(table=>table.scrollWidth<=table.clientWidth+2&&table.parentElement!.scrollWidth<=table.parentElement!.clientWidth+2))).toBe(true);
  const kpi=(title:string)=>page.locator('.lm-kpi').filter({has:page.getByText(title,{exact:true})}).locator(':scope > strong');
  await page.goto('/dashboard');
  await expect(page.getByRole('heading',{name:'Privire de ansamblu',exact:true})).toBeVisible();
  await expect(kpi('Valoare totală')).toHaveText('1.468,66 RON');
  const dataRows=page.locator('tbody tr');
  await expect(dataRows).toHaveCount(2);
  await expectFit();
  await change('en');
  await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible();
  await expect(kpi('Total reports')).toHaveText('2');
  await expect(kpi('Total amount')).toHaveText('1,468.66 RON');
  await expect(dataRows).toHaveCount(2);
  await expect(page.locator('[data-chart-kind="donut"] [data-chart-key="MANAGER_REVIEW"]')).toHaveText('2');
  await expect(page.getByRole('region',{name:'All reports'})).toContainText('Original document description 1');
  await page.getByRole('button',{name:'Notifications',exact:true}).click();
  const inbox=page.locator('#notification-list');
  await expect(inbox.getByText('New report to approve',{exact:true})).toBeVisible();
  await expect(inbox.getByRole('button',{name:'Mark all as read',exact:true})).toBeEnabled();
  await inbox.getByRole('button',{name:'Close notifications',exact:true}).click();
  await page.goto('/approvals');
  await expect(page.getByRole('region',{name:'Reports to approve'}).locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('region',{name:'My expense reports'}).locator('tbody tr')).toHaveCount(1);
  await expectFit();
  await change('ro');
  await expect(page.getByRole('region',{name:'Deconturi de aprobat'}).locator('tbody tr')).toHaveCount(1);
  await change('en');
  await page.goto('/reporting');
  await expect(page.getByRole('heading',{name:'Expense reporting'})).toBeVisible();
  await expect(page.getByLabel('Group by',{exact:true})).toHaveValue('state');
  await expect(page.getByLabel('Group by',{exact:true}).locator('option[value="costCenter"]')).toHaveText('Cost centre');
  await expect(page.getByLabel('Group by',{exact:true}).locator('option[value="cardId"]')).toHaveText('Company card');
  await expect(page.getByLabel('Group by',{exact:true}).locator('option[value="state"]')).toHaveText('Status');
  await expect(page.getByRole('cell',{name:'Manager review',exact:true})).toBeVisible();
  await expect(page.getByRole('cell',{name:'1,468.66',exact:true})).toBeVisible();
  await expectFit();
  await page.goto('/audit');
  await expect(page.getByRole('heading',{name:'Audit log'})).toBeVisible();
  await expect(page.getByLabel('Entity / reason',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Name or username',{exact:true})).toBeVisible();
  await expect(page.getByRole('cell',{name:'Legal notice acknowledged',exact:true})).toBeVisible();
  await expectFit();
  await expect(page.getByText('Audit code: LegalNoticeAcknowledged',{exact:true})).not.toBeVisible();
  await page.getByText('Audit details',{exact:true}).click();
  await expect(page.getByText('Audit code: LegalNoticeAcknowledged',{exact:true})).toBeVisible();
  await page.goto('/jobs');
  await expect(page.getByRole('heading',{name:'System & OCR status'})).toBeVisible();
  await expect(page.getByText('Report OCR extraction · Failed',{exact:true})).toBeVisible();
  await change('ro');
  await expect(page.getByText('Extragere OCR decont · Eșuat',{exact:true})).toBeVisible();
  await change('en');
  await page.goto('/profile');
  await expect(page.getByRole('heading',{name:'My profile'})).toBeVisible();
  await expect(page.getByLabel('Interface language',{exact:true})).toHaveValue('en');
  await expect(page.locator('#lm-main-content').getByText(/OCR Trainer/)).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.getByRole('heading',{name:'My profile'})).toBeVisible();
  expect(calls.every(c=>c.startsWith('GET '))).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual((page.viewportSize()?.width??1280)+2);
  await info.attach('english-profile-'+info.project.name,{body:await page.screenshot({fullPage:true,animations:'disabled'}),contentType:'image/png'});
});
