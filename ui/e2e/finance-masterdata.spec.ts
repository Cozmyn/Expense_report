import { expect,test } from '@playwright/test';
import { openPage } from './navigation-contract-helpers';

test('Finance payment and ERP controls and manual master administration are equivalent in both languages',async({page})=>{
  const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const other='bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee';
  const now='2026-02-01T10:00:00Z';
  const row=(n:number,state:string,employeeId:string,canExport:boolean,paymentCandidate=false)=>({
    id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
    number:'TEST-'+n,employeeId,employeeName:'Synthetic employee',purpose:'Synthetic expense '+n,
    state,version:1,created:now,updated:now,postedAt:now,erpReference:'TEST-ERP',canExport,paymentCandidate,
    personal:'12.34',card:'100.00',total:'112.34',pendingPersonal:'0',pendingCard:'0',
    payments:['Personal','CompanyCard'],cardIds:[],approvers:[],receipts:2,
  });
  const ready=row(1,'READY_FOR_ERP',other,true);
  const own=row(2,'READY_FOR_ERP',id,false);
  const posted=row(3,'POSTED',other,false,true);
  const master={id:'master-1',kind:'costCenters',code:'CC-TEST',nameRo:'Centru de test',nameEn:'Test cost centre',from:'2020-01-01',to:null,active:true,json:'{}'};
  const calls:string[]=[];
  await page.addInitScript(()=>{if(!localStorage.getItem('decont.language'))localStorage.setItem('decont.language','ro');});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    calls.push(req.method()+' '+path);
    if(req.method()!=='GET')return route.fulfill({status:405,json:{ro:'Metodă invalidă',en:'Invalid method'}});
    if(path==='/api/me')return route.fulfill({json:{id,name:'Synthetic Finance',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Finance','Admin'],changePassword:false}});
    if(path==='/api/finance/workspace')return route.fulfill({json:[ready,own,posted]});
    if(path==='/api/finance/reimbursements/')return route.fulfill({json:{
      exportEnabled:false,
      candidates:[{reportId:posted.id,number:'PAY-1',employee:'Synthetic beneficiary',amount:'12.34',lastFour:'0000',issue:null},
        {reportId:own.id,number:'PAY-2',employee:'Synthetic missing account',amount:'4.56',lastFour:null,issue:'missing'}],
      accounts:[{userId:other,employee:'Synthetic beneficiary',worker:'TEST',lastFour:'0000',verified:true,canEdit:true,canVerify:false,version:'v1'}],
      lots:[],
    }});
    if(path==='/api/configuration/masters')return route.fulfill({json:[master]});
    if(path==='/api/configuration/import/history')return route.fulfill({json:{rows:[],next:null}});
    if(path==='/api/reports'||path==='/api/masters'||path==='/api/notices'||path==='/api/directory'||path==='/api/finance/vendors'||path==='/api/finance/vendor-accounts')return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  const change=async(to:'ro'|'en')=>{
    await page.getByRole('button',{name:to==='en'?'Schimbă limba în engleză':'Switch language to Romanian',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('lang',to);
  };
  await page.goto('/finance');
  await expect(page.getByRole('heading',{name:'Deconturi active',exact:true})).toBeVisible();
  await expect.poll(()=>page.locator('.finance-focus-table').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:/^ERP de procesat/}).click();
  await page.getByRole('button',{name:'Selectează toate eligibilele',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Selectează decontul TEST-1',exact:true})).toBeChecked();
  await expect(page.getByRole('checkbox',{name:'Selectează decontul TEST-2',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/^Rambursări/}).click();
  const ro=page.getByRole('region',{name:'Rambursări angajați'});
  await expect(ro.getByText('PAY-1',{exact:true})).toBeVisible();
  await expect(ro.getByRole('checkbox',{name:'Selectează decontul PAY-2',exact:true})).toBeDisabled();
  await ro.getByRole('checkbox',{name:'Selectează decontul PAY-1',exact:true}).check();
  await expect(ro.getByRole('button',{name:'Pregătește lotul de rambursare',exact:true})).toBeDisabled();
  await change('en');
  const en=page.getByRole('region',{name:'Employee reimbursements'});
  await expect(en.getByRole('checkbox',{name:'Select report PAY-1',exact:true})).toBeChecked();
  await expect(en.getByRole('checkbox',{name:'Select report PAY-2',exact:true})).toBeDisabled();
  await expect(en.getByText(/Bank export is disabled/)).toBeVisible();
  await en.getByRole('button',{name:'Bank accounts',exact:true}).click();
  await expect(en.getByText('Verified account',{exact:true})).toBeVisible();
  await expect(en.getByText(/0000/)).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByRole('heading',{name:'Master data',exact:true})).toBeVisible();
  await expect(page.getByText('CC-TEST · Test cost centre',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Prepare new version',exact:true}).click();
  await expect(page.getByLabel('Code',{exact:true})).toHaveValue('CC-TEST');
  await change('ro');
  await expect(page.getByLabel('Cod',{exact:true})).toHaveValue('CC-TEST');
  await page.getByRole('button',{name:'Import nomenclatoare',exact:true}).click();
  await expect(page).toHaveURL(/\/imports$/);
  await expect(page.getByRole('heading',{name:'Import nomenclator CSV / XLSX',exact:true})).toBeVisible();
  await expect(page.locator('.master-data-editor')).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Descarcă șablon Excel',exact:true})).toHaveAttribute('href','/api/configuration/import/template/costCenters/xlsx');
  await change('en');
  await expect(page.getByRole('heading',{name:'Import master data CSV / XLSX',exact:true})).toBeVisible();
  expect(calls.every(c=>c.startsWith('GET '))).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual((page.viewportSize()?.width??1280)+2);
});

test('Administration pages and sidebar are restricted to Admin, including direct routes', async ({page}) => {
  let roles=['Finance'];
  const calls:string[]=[];
  await page.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    calls.push(path);
    if(path==='/api/me')return route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Synthetic user',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles,changePassword:false}});
    if(path==='/api/admin/email')return route.fulfill({json:{host:'smtp.example.invalid',port:587,sender:'notify@example.invalid',authentication:true,passwordConfigured:true,configured:true,managedByDeployment:true,security:'STARTTLS',baseUrl:'https://example.invalid',testRecipient:'fixture@example.invalid',deliveries:[]}});
    if(path==='/api/configuration/masters'||path==='/api/masters'||path==='/api/reports'||path==='/api/notices'||path==='/api/directory'||path==='/api/finance/workspace')return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  const roots=['settings','imports','users','assignments','delegations','email-settings','finance-settings','erp-settings','policy-settings','jobs','administration'];
  const restricted=[...roots,'employee-import','cost-centre-owners','finance-currency','finance-vehicles','finance-tax','notification-rules','erp-acceptance','ocr-templates'];
  for(const path of restricted) {
    await page.goto('/'+path);
    await expect(page.getByRole('heading',{name:'Acces indisponibil',exact:true})).toBeVisible();
    await expect(page.locator('[data-nav-id="'+path+'"]')).toHaveCount(0);
  }
  expect(calls.some(p=>p.startsWith('/api/configuration/')||p==='/api/admin/email')).toBe(false);
  await page.goto('/finance');
  await expect(page.getByRole('heading',{name:'Activități Finance',exact:true})).toBeVisible();
  roles=['Admin'];
  await page.goto('/email-settings');
  await expect(page.getByRole('heading',{name:'E-mail și notificări',exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Configurare SMTP',exact:true})).toContainText('smtp.example.invalid');
  await expect(page.getByText('Configurată · ascunsă',{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Istoric livrări e-mail',exact:true})).toBeVisible();
  await page.getByRole('navigation',{name:'Navigare în spațiul de lucru',exact:true}).getByRole('link',{name:'Reguli de notificare',exact:true}).click();
  await expect(page).toHaveURL(/\/notification-rules$/);
  await expect(page.getByRole('heading',{name:'Reguli de notificare',exact:true})).toBeVisible();
  for(const path of roots)await openPage(page,path);
  await expect(page.locator('[data-nav-id="finance"]')).toHaveCount(0);
});
