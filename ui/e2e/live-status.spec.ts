import { expect,test } from '@playwright/test';

test('job and email states update from server reads without refresh buttons or mutations', async ({page}) => {
  const now='2026-02-01T10:00:00Z';
  let jobReads=0,emailReads=0,modeReads=0;
  const mutations:string[]=[];
  await page.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()!=='GET'){
      mutations.push(req.method()+' '+path);
      return route.fulfill({status:405,json:{ro:'Metodă invalidă',en:'Invalid method'}});
    }
    if(path==='/api/me')return route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Status fixture',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Admin'],changePassword:false}});
    if(path==='/api/admin/jobs'){
      jobReads++;
      if(jobReads===2)return route.fulfill({status:503,json:{ro:'Server indisponibil',en:'Unavailable'}});
      return route.fulfill({json:[{id:'job',kind:'OcrReport',state:jobReads===1?'Pending':'Completed',attempts:1,due:now,completedAt:jobReads>2?now:null}]});
    }
    if(path==='/api/admin/email'){
      emailReads++;
      return route.fulfill({json:{host:'smtp.example.invalid',port:587,sender:'notify@example.invalid',authentication:true,passwordConfigured:true,configured:true,security:'STARTTLS',baseUrl:'https://example.invalid',testRecipient:'fixture@example.invalid',deliveries:[{id:'mail',state:emailReads===1?'Pending':'Completed',due:now,attempts:1,completedAt:emailReads>1?now:null}]}});
    }
    if(path==='/api/admin/ocr-runtime-mode'){
      modeReads++;
      if(modeReads===1)return route.fulfill({status:503,json:{ro:'Setare indisponibilă',en:'Setting unavailable'}});
      return route.fulfill({json:{mode:'on',source:'default'}});
    }
    if(path==='/api/admin/health'||path==='/api/admin/ocr-metrics')return route.fulfill({json:{}});
    if(['/api/reports','/api/masters','/api/notices','/api/directory','/api/configuration/masters','/api/finance/supplier-ocr-templates'].includes(path))return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  await page.goto('/jobs');
  await expect(page.getByText('Extragere OCR decont · În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizează starea',exact:true})).toHaveCount(0);
  await expect(page.getByText('Unele stări nu au putut fi actualizate. Se va reîncerca automat.',{exact:true})).toBeVisible({timeout:12000});
  await expect(page.getByText('Extragere OCR decont · În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByText('Extragere OCR decont · Finalizat',{exact:true})).toBeVisible({timeout:12000});
  await expect(page.getByText('Unele stări nu au putut fi actualizate. Se va reîncerca automat.',{exact:true})).toHaveCount(0);
  // A failed independent settings GET must not abort the job reads or
  // display a global error. Recovery is an explicit read, never a mutation.
  await page.locator('summary').filter({hasText:'Setări OCR — mod de funcționare'}).click();
  await expect(page.getByText('Setarea nu a putut fi citită. Actualizează înainte de modificare.',{exact:true})).toBeVisible();
  await expect(page.getByRole('combobox',{name:'Mod OCR',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Salvează modul OCR',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Închide mesajul de eroare',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Actualizează setarea',exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Mod OCR',exact:true})).toBeEnabled();
  await expect(page.getByRole('combobox',{name:'Mod OCR',exact:true})).toHaveValue('on');
  await expect(page.getByText('Extragere OCR decont · Finalizat',{exact:true})).toBeVisible();
  await page.goto('/email-settings');
  const history=page.getByRole('region',{name:'Istoric livrări e-mail',exact:true});
  // Match actual delivery records, never identically named filter options.
  const deliveries=history.getByRole('list',{name:'Înregistrări de livrare',exact:true});
  const filter=history.getByRole('combobox',{name:'Stare livrare',exact:true});
  await expect(filter).toHaveValue('all');
  await expect(deliveries.getByRole('listitem')).toHaveCount(1);
  await expect(deliveries.getByText('În așteptare',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizează',exact:true})).toHaveCount(0);
  const oldJobReads=jobReads;
  await expect(deliveries.getByText('Acceptat de serverul SMTP',{exact:true})).toBeVisible({timeout:12000});
  await expect(deliveries.getByText('În așteptare',{exact:true})).toHaveCount(0);
  // A filter must affect records, not pause the live reads or mutate delivery state.
  await filter.selectOption('Pending');
  await expect(deliveries.getByRole('listitem')).toHaveCount(0);
  await expect(history.getByText('Nu există operațiuni e-mail în această selecție.',{exact:true})).toBeVisible();
  const previousEmailReads=emailReads;
  await expect.poll(()=>emailReads,{timeout:12000}).toBeGreaterThan(previousEmailReads);
  await expect(filter).toHaveValue('Pending');
  await expect(deliveries.getByRole('listitem')).toHaveCount(0);
  await filter.selectOption('Completed');
  await expect(deliveries.getByRole('listitem')).toHaveCount(1);
  await expect(deliveries.getByText('Acceptat de serverul SMTP',{exact:true})).toBeVisible();
  await filter.selectOption('all');
  await expect(deliveries.getByRole('listitem')).toHaveCount(1);
  expect(jobReads).toBe(oldJobReads);
  expect(mutations).toEqual([]);
});


test('admin OCR mode saves all three states and reloads the persisted value', async ({page})=>{
  const settings='/api/admin/ocr-runtime-mode';
  let mode='on',source='default';
  const writes:string[]=[];
  await page.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path===settings&&req.method()==='PUT'){
      const input=req.postDataJSON();
      expect(input.expectedMode).toBe(mode);
      expect(input.reason).toBe('Synthetic mode change');
      expect(req.headers()['x-csrf-token']).toBe('synthetic-csrf');
      expect(req.headers()['idempotency-key']).toBeTruthy();
      expect(['off','shadow','on']).toContain(input.mode);
      mode=input.mode;source='saved';writes.push(mode);
      return route.fulfill({json:{mode,source}});
    }
    if(req.method()!=='GET')return route.fulfill({status:405,json:{ro:'Metodă invalidă',en:'Invalid method'}});
    if(path===settings)return route.fulfill({json:{mode,source}});
    if(path==='/api/auth/csrf')return route.fulfill({json:{token:'synthetic-csrf'}});
    if(path==='/api/me')return route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Status fixture',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles:['Admin'],changePassword:false}});
    if(path==='/api/admin/health'||path==='/api/admin/ocr-metrics')return route.fulfill({json:{}});
    if(['/api/admin/jobs','/api/reports','/api/masters','/api/notices','/api/directory','/api/configuration/masters','/api/finance/supplier-ocr-templates'].includes(path))return route.fulfill({json:[]});
    return route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  const panel=page.locator('summary').filter({hasText:'Setări OCR — mod de funcționare'});
  const select=page.getByRole('combobox',{name:'Mod OCR',exact:true});
  const save=page.getByRole('button',{name:'Salvează modul OCR',exact:true});
  await page.goto('/jobs');
  await panel.click();
  await expect(select).toBeEnabled();
  await expect(select).toHaveValue('on');
  await expect(save).toBeDisabled();
  for(const next of ['off','shadow','on']){
    await select.selectOption(next);
    await expect(save).toBeDisabled();
    await page.getByRole('textbox',{name:'Motivul modificării',exact:true}).fill('Synthetic mode change');
    await save.click();
    await expect(page.getByText('Setarea OCR a fost salvată. Se aplică procesărilor noi.',{exact:true})).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(select).toHaveValue(next);
  }
  expect(writes).toEqual(['off','shadow','on']);
  await page.reload();
  await panel.click();
  await expect(select).toBeEnabled();
  await expect(select).toHaveValue('on');
  expect(writes).toEqual(['off','shadow','on']);
});
