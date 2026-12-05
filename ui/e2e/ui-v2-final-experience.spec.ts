import { expect,test,type Page,type Route } from '@playwright/test';

async function fixture(page:Page,roles:string[],handler:(route:Route,path:string)=>Promise<boolean> = async()=>false){
  const calls:string[]=[];
  const unexpected:string[]=[];
  await page.addInitScript(()=>{localStorage.setItem('decont.language','ro');localStorage.setItem('decont.theme','system');});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    calls.push(req.method()+' '+path);
    if(await handler(route,path))return;
    if(req.method()==='GET'){
      if(path==='/api/me'){await route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Synthetic operator',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles,changePassword:false}});return;}
      if(['/api/reports','/api/masters','/api/notices'].includes(path)){await route.fulfill({json:[]});return;}
      if(path==='/api/auth/csrf'){await route.fulfill({json:{token:'synthetic-csrf'}});return;}
    }
    unexpected.push(req.method()+' '+path);
    await route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  return {calls,unexpected};
}
async function openNavigation(page:Page){
  const menu=page.getByRole('button',{name:'Deschide meniul',exact:true});
  if(await menu.isVisible())await menu.click();
  return page.getByRole('navigation',{name:'Navigare principală',exact:true});
}
test('Page guides and header artwork are absent; navigation remains bilingual, responsive and read-only',async({page},info)=>{
  const {calls,unexpected}=await fixture(page,['Admin'],async(route,path)=>{
    if(path==='/api/finance/currency-policies'){await route.fulfill({json:[]});return true;}
    return false;
  });
  await page.goto('/administration');
  const guide=page.locator('details[data-guide-page="administration"]');
  await expect(guide).toHaveCount(0);
  await expect(page.locator('.lm-page-header-art')).toHaveCount(0);
  await page.screenshot({path:info.outputPath('step6-guide-light-ro.png'),fullPage:true});
  await page.getByRole('button',{name:'Schimbă limba în engleză',exact:true}).click();
  await expect(guide).toHaveCount(0);
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:info.outputPath('step6-guide-dark-en.png'),fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
  await page.getByRole('button',{name:'Switch language to Romanian',exact:true}).click();
  const nav=await openNavigation(page);
  await nav.getByRole('searchbox',{name:'Caută în meniu'}).fill('monede si cursuri');
  await nav.locator('[data-nav-id="finance-currency"]').click();
  await expect(page).toHaveURL(/\/finance-currency$/);
  await expect(page.locator('details[data-guide-page="finance-currency"]')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Administrare monede și rotunjire',exact:true})).toBeVisible();
  expect(calls.every(call=>call.startsWith('GET '))).toBe(true);
  expect(unexpected).toEqual([]);
});
test('Initial read failure does not display an empty workspace; retry restores the intended page',async({page})=>{
  let unavailable=true;
  const {unexpected}=await fixture(page,['Employee'],async(route,path)=>{
    if(path==='/api/reports'&&unavailable){await route.fulfill({status:503,json:{ro:'Citire indisponibilă',en:'Read unavailable'}});return true;}
    return false;
  });
  await page.goto('/reports');
  await expect(page.getByRole('heading',{name:'Datele nu sunt disponibile încă',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Decont nou',exact:true})).toHaveCount(0);
  await expect(page).toHaveURL(/\/reports$/);
  unavailable=false;
  await page.getByRole('button',{name:'Reîncearcă încărcarea datelor',exact:true}).click();
  await expect(page.getByRole('button',{name:'Decont nou',exact:true})).toBeEnabled();
  await expect(page.locator('details[data-guide-page="reports"]')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Datele nu sunt disponibile încă',exact:true})).toHaveCount(0);
  expect(unexpected).toEqual([]);
});
test('Report creation is committed once even when refreshing the workspace fails; direct report reads can retry',async({page})=>{
  const id='12345678-1234-1234-1234-123456789abc';
  let created=false,writes=0,detailReads=0;
  const {unexpected}=await fixture(page,['Employee'],async(route,path)=>{
    if(path==='/api/reports'&&route.request().method()==='POST'){writes++;created=true;await route.fulfill({json:{id}});return true;}
    if(path==='/api/reports'&&created){await route.fulfill({status:503,json:{ro:'Listă indisponibilă',en:'List unavailable'}});return true;}
    if(path==='/api/reports/'+id){detailReads++;await route.fulfill({status:503,json:{ro:'Citire indisponibilă',en:'Read unavailable'}});return true;}
    return false;
  });
  await page.goto('/reports');
  await page.getByRole('button',{name:'Decont nou',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('/reports/'+id+'$'));
  await expect(page.getByRole('heading',{name:'Decont indisponibil',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Unele date pot fi depășite',exact:true})).toBeVisible();
  const before=detailReads;
  await page.getByRole('button',{name:'Reîncearcă deschiderea',exact:true}).click();
  await expect.poll(()=>detailReads).toBeGreaterThan(before);
  await expect(page.getByRole('heading',{name:'Decont indisponibil',exact:true})).toBeVisible();
  expect(writes).toBe(1);
  expect(unexpected).toEqual([]);
});
test('OCR evidence is bound to the successfully looked-up supplier; status updates target only the chosen layout',async({page},info)=>{
  const mutations:{path:string,body:any,query:string}[]=[];
  const layouts:any[]=[];
  const {unexpected}=await fixture(page,['Admin'],async(route,path)=>{
    const req=route.request(),url=new URL(req.url());
    if(path==='/api/finance/supplier-ocr-templates/examples'){
      const cui=url.searchParams.get('cui');
      await route.fulfill({json:[{bundle:cui+'-sample-1',fields:['date','total']},{bundle:cui+'-sample-2',fields:['vendor','tax']}]});return true;
    }
    if(path==='/api/finance/supplier-ocr-templates'&&req.method()==='GET'){await route.fulfill({json:layouts});return true;}
    if(path==='/api/finance/supplier-ocr-templates'&&req.method()==='POST'){
      const body=req.postDataJSON();mutations.push({path,body,query:url.search});
      layouts.push({cui:body.cui,layoutId:body.layoutId,name:body.name,revision:1,enabled:true,examples:body.verifiedGroups});
      await route.fulfill({json:{ok:true}});return true;
    }
    if(path==='/api/finance/supplier-ocr-templates/222222/layout-b/toggle'&&req.method()==='POST'){
      mutations.push({path,body:req.postDataJSON(),query:url.search});layouts[0].enabled=false;
      await route.fulfill({json:{ok:true}});return true;
    }
    return false;
  });
  await page.goto('/ocr-templates');
  const panel=page.locator('[data-ui-workflow="supplier-templates"]');
  const cui=panel.getByLabel('CUI furnizor',{exact:true});
  const lookup=panel.getByRole('button',{name:'Găsește documentele verificate',exact:true});
  const save=panel.getByRole('button',{name:'Creează o versiune nouă',exact:true});
  await cui.fill('111111');await lookup.click();
  await panel.getByRole('checkbox').nth(0).check();await panel.getByRole('checkbox').nth(1).check();
  await panel.getByLabel('Cod șablon/filială',{exact:true}).fill('layout-a');
  await panel.getByLabel('Denumire șablon',{exact:true}).fill('Synthetic layout A');
  await panel.getByLabel('Motiv audit (obligatoriu)',{exact:true}).fill('Checked source A');
  await expect(save).toBeEnabled();
  await cui.fill('222222');
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await expect(save).toBeDisabled();
  await lookup.click();
  await expect(panel.getByRole('checkbox')).toHaveCount(2);
  await expect(panel.getByRole('checkbox').nth(0)).not.toBeChecked();
  await panel.getByRole('checkbox').nth(0).check();await panel.getByRole('checkbox').nth(1).check();
  await panel.getByLabel('Cod șablon/filială',{exact:true}).fill('layout-b');
  await panel.getByLabel('Denumire șablon',{exact:true}).fill('Synthetic layout B');
  await panel.getByLabel('Motiv audit (obligatoriu)',{exact:true}).fill('Checked source B');
  expect(mutations).toHaveLength(0);
  await page.screenshot({path:info.outputPath('step6-ocr-evidence.png'),fullPage:true});
  await save.click();
  await expect(panel.getByText('Versiunea șablonului a fost creată.',{exact:true})).toBeVisible();
  expect(mutations[0].body).toEqual({cui:'222222',layoutId:'layout-b',name:'Synthetic layout B',verifiedGroups:['222222-sample-1','222222-sample-2'],reason:'Checked source B'});
  await panel.getByRole('button',{name:'Dezactivează doar acest șablon',exact:true}).click();
  await expect(panel.getByText('222222 · Synthetic layout B · layout-b',{exact:true})).toBeVisible();
  await panel.getByLabel('Motiv modificare stare',{exact:true}).fill('Retire obsolete layout');
  await panel.getByRole('button',{name:'Confirmă modificarea stării',exact:true}).click();
  await expect(panel.getByText('Starea șablonului a fost modificată.',{exact:true})).toBeVisible();
  expect(mutations).toHaveLength(2);
  expect(mutations[1].query).toBe('?enabled=false');
  expect(mutations[1].body).toEqual({reason:'Retire obsolete layout'});
  expect(unexpected).toEqual([]);
});
test('Admin user read failures lock account edits, and retry is available',async({page})=>{
  let unavailable=true;
  const {unexpected}=await fixture(page,['Admin'],async(route,path)=>{
    if(path==='/api/admin/users'){await route.fulfill({status:unavailable?503:200,json:unavailable?{ro:'Citire indisponibilă',en:'Read unavailable'}:[]});return true;}
    if(path==='/api/configuration/masters'){await route.fulfill({json:[]});return true;}
    return false;
  });
  await page.goto('/users');
  await expect(page.getByText('Utilizatorii nu au putut fi verificați. Modificările sunt blocate.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Cont nou',exact:true})).toBeDisabled();
  unavailable=false;
  await page.getByRole('button',{name:'Actualizează utilizatorii',exact:true}).click();
  await expect(page.getByRole('button',{name:'Cont nou',exact:true})).toBeEnabled();
  expect(unexpected).toEqual([]);
});

test('Manual account editor has no unrelated list and validates missing fields before posting',async({page},info)=>{
  const accounts:any[]=[{id:'old-account',userName:'historic',worker:'OLD',name:'Existing synthetic user',email:'old@example.invalid',active:true,roles:['Employee'],approvalMode:'CostCenter'}];
  const mutations:any[]=[];
  const {unexpected}=await fixture(page,['Admin'],async(route,path)=>{
    if(path==='/api/configuration/masters'){await route.fulfill({json:[]});return true;}
    if(path==='/api/admin/users'){
      if(route.request().method()==='GET'){await route.fulfill({json:accounts});return true;}
      const body=route.request().postDataJSON();mutations.push(body);
      if(body.username==='historic'){await route.fulfill({status:422,json:{code:'user_identifier',ro:'Cod Worker / utilizator: există deja un cont cu acest cod.',en:'Worker code / username: an account already uses this code.'}});return true;}
      accounts.push({...body,id:'new-account',userName:body.username});await route.fulfill({json:{id:'new-account'}});return true;
    }
    return false;
  });
  await page.goto('/users');
  await expect(page.getByText('Existing synthetic user',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Cont nou',exact:true}).click();
  const editor=page.locator('.admin-users-editor');
  await expect(page.locator('.admin-users-list')).toHaveCount(0);
  await expect(page.getByText('Existing synthetic user',{exact:true})).toHaveCount(0);
  const save=editor.getByRole('button',{name:'Salvează contul',exact:true});
  await expect(save).toBeEnabled();
  await save.click();
  const code=editor.getByLabel('Cod Worker / utilizator',{exact:true});
  await expect(code).toHaveAttribute('aria-invalid','true');
  await expect(editor.locator('[data-validation-key="username"] .lm-field-error')).toContainText('Cod Worker / utilizator');
  await expect(editor.getByLabel('Nume complet',{exact:true})).toHaveAttribute('aria-invalid','true');
  expect(mutations).toHaveLength(0);
  await code.fill('historic');
  await editor.getByLabel('Nume complet',{exact:true}).fill('Synthetic new account');
  await editor.getByLabel('E-mail',{exact:true}).fill('new@example.invalid');
  const password=editor.getByLabel('Parolă temporară',{exact:true});
  await expect(password).toHaveAttribute('minlength','8');
  await password.fill('Aa1!abc');
  await save.click();
  await expect(password).toHaveAttribute('aria-invalid','true');
  expect(mutations).toHaveLength(0);
  await password.fill('Aa1!abcd');
  await save.click();
  await expect(editor.locator('[data-validation-key="username"] .lm-field-error')).toContainText('există deja');
  expect(mutations).toHaveLength(1);
  await code.fill('WORKER123');
  await save.click();
  await expect(editor.getByText('Contul a fost salvat.',{exact:true})).toBeVisible();
  expect(mutations).toHaveLength(2);
  expect(mutations[1].username).toBe('WORKER123');
  expect(mutations[1].worker).toBe('WORKER123');
  await page.screenshot({path:info.outputPath('focused-account-editor.png'),fullPage:true});
  await editor.getByRole('button',{name:'Înapoi la utilizatori',exact:true}).click();
  await expect(page.locator('.admin-users-list')).toBeVisible();
  await expect(page.getByText('Existing synthetic user',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Schimbă limba în engleză',exact:true}).click();
  await page.getByRole('button',{name:'New account',exact:true}).click();
  await editor.getByRole('button',{name:'Save account',exact:true}).click();
  await expect(editor.locator('[data-validation-key="username"] .lm-field-error')).toContainText('Worker code / username: complete this field.');
  expect(mutations).toHaveLength(2);
  expect(unexpected).toEqual([]);
});
