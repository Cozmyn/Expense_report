import { expect,test,type Page,type Route } from '@playwright/test';

async function fixture(page:Page,roles:string[],handler?:(route:Route,path:string)=>Promise<boolean>){
  const unexpected:string[]=[];
  const calls:string[]=[];
  await page.addInitScript(()=>{localStorage.setItem('decont.language','ro');localStorage.setItem('decont.theme','system');});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    calls.push(req.method()+' '+path);
    if(req.method()==='GET'){
      if(path==='/api/me'){await route.fulfill({json:{id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',name:'Synthetic operator',userName:'fixture',email:'fixture@example.invalid',worker:'TEST',roles,changePassword:false}});return;}
      if(['/api/reports','/api/masters','/api/notices'].includes(path)){await route.fulfill({json:[]});return;}
      if(path==='/api/auth/csrf'){await route.fulfill({json:{token:'synthetic-csrf'}});return;}
    }
    if(handler&&await handler(route,path))return;
    unexpected.push(req.method()+' '+path);
    await route.fulfill({status:404,json:{ro:'Cerere neașteptată',en:'Unexpected request'}});
  });
  return {unexpected,calls};
}
test('Administration directory is searchable, bilingual, responsive and does not fetch unrelated configuration',async({page},info)=>{
  const {unexpected,calls}=await fixture(page,['Admin']);
  await page.goto('/administration');
  await expect(page.getByRole('heading',{name:'Centru de administrare',exact:true})).toBeVisible();
  const directory=page.locator('.lm-admin-directory');
  const search=directory.getByRole('searchbox');
  await expect(directory.locator('.lm-workspace-destination')).toHaveCount(20);
  await search.fill('deductibilitate auto');
  await expect(directory.locator('.lm-workspace-destination')).toHaveCount(1);
  await page.getByRole('button',{name:'Schimbă limba în engleză',exact:true}).click();
  await expect(directory.locator('.lm-workspace-destination')).toContainText('Vehicle deductibility');
  await expect(search).toHaveValue('deductibilitate auto');
  await search.fill('NO-MATCH-123');
  await expect(directory.getByRole('heading',{name:'No matching tasks',exact:true})).toBeVisible();
  await directory.getByRole('button',{name:'Clear search',exact:true}).click();
  await expect(search).toBeFocused();
  await page.getByRole('button',{name:'Switch language to Romanian',exact:true}).click();
  await directory.locator('a[href="/finance-settings"]').click();
  await expect(page).toHaveURL(/\/finance-settings$/);
  await expect(page.locator('.lm-finance-settings-directory .lm-workspace-destination')).toHaveCount(3);
  await page.goBack();
  await expect(page).toHaveURL(/\/administration$/);
  await expect(directory).toBeVisible();
  await page.screenshot({path:info.outputPath('step5-administration-light.png'),fullPage:true});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.screenshot({path:info.outputPath('step5-administration-dark.png'),fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
  expect(calls.every(c=>['GET /api/me','GET /api/reports','GET /api/masters','GET /api/notices'].includes(c))).toBe(true);
  expect(unexpected).toEqual([]);
});

test('Supplier editor is isolated from filters and remains committed even if refresh fails',async({page},info)=>{
  const vendors=Array.from({length:32},(_,i)=>({id:'vendor-'+i,supplier:i===0?'Ștefan furnizor':'Synthetic supplier '+String(i).padStart(2,'0'),cui:String(100000+i),documentDate:'2026-01-03',state:'Pending'}));
  const history=Array.from({length:30},(_,i)=>({id:'account-'+i,cui:String(200000+i),account:'ERP-'+i,from:'2025-01-01',to:null}));
  let committed=false,failRefresh=false;
  const mutations:{path:string,body:any}[]=[];
  const {unexpected}=await fixture(page,['Finance'],async(route,path)=>{
    const method=route.request().method();
    if(method==='GET'&&path==='/api/finance/vendors'){
      await route.fulfill({status:failRefresh?503:200,json:failRefresh?{ro:'Test refresh failure',en:'Test refresh failure'}:vendors.filter(v=>!committed||v.id!=='vendor-0')});return true;
    }
    if(method==='GET'&&path==='/api/finance/vendor-accounts'){await route.fulfill({json:history});return true;}
    if(method==='POST'&&path==='/api/finance/vendors/vendor-0/resolve'){
      mutations.push({path,body:route.request().postDataJSON()});
      committed=true;failRefresh=true;await route.fulfill({json:{ok:true}});return true;
    }
    return false;
  });
  await page.goto('/finance-suppliers');
  const list=page.getByRole('region',{name:'Solicitări furnizori',exact:true});
  await expect(list.locator('tbody tr')).toHaveCount(25);
  await list.getByRole('button',{name:'Pagina următoare',exact:true}).click();
  await expect(list.locator('tbody tr')).toHaveCount(7);
  await list.getByRole('searchbox').fill('stefan');
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await list.getByRole('button',{name:'Asociază cont ERP',exact:true}).click();
  const editor=page.getByRole('region',{name:'Editor cont furnizor',exact:true});
  await expect(editor).toContainText('Ștefan furnizor');
  await editor.getByLabel('Cont furnizor ERP',{exact:true}).fill('ERP-SYNTHETIC');
  await editor.getByLabel('Motiv',{exact:true}).fill('Synthetic mapping verified');
  await expect(list).toHaveCount(0);
  await expect(editor.getByLabel('Cont furnizor ERP',{exact:true})).toHaveValue('ERP-SYNTHETIC');
  await page.screenshot({path:info.outputPath('step5-supplier-editor.png'),fullPage:true});
  page.once('dialog',dialog=>dialog.accept());
  await editor.getByRole('button',{name:'Asociază contul acestui furnizor',exact:true}).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('asocierile sunt blocate');
  expect(mutations).toEqual([{path:'/api/finance/vendors/vendor-0/resolve',body:{account:'ERP-SYNTHETIC',from:'2026-01-03',reason:'Synthetic mapping verified'}}]);
  await expect(list.locator('tbody tr')).toHaveCount(0);
  await list.getByRole('searchbox').fill('Synthetic supplier 31');
  await expect(list.getByRole('button',{name:'Asociază cont ERP',exact:true})).toBeDisabled();
  failRefresh=false;
  await page.getByRole('button',{name:'Actualizează furnizorii',exact:true}).click();
  await expect(list.getByRole('button',{name:'Asociază cont ERP',exact:true})).toBeEnabled();
  await list.getByRole('searchbox').fill('stefan');
  await expect(list.locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button',{name:/Înregistrări conturi ERP/}).click();
  const accounts=page.getByRole('region',{name:'Istoric conturi furnizori ERP',exact:true});
  await expect(accounts.locator('tbody tr')).toHaveCount(25);
  await accounts.getByRole('button',{name:'Pagina următoare',exact:true}).click();
  await expect(accounts.locator('tbody tr')).toHaveCount(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width+2);
  expect(unexpected).toEqual([]);
});

test('Audit pagination does not change the applied export query; unapplied edits block export',async({page})=>{
  const events=Array.from({length:58},(_,i)=>({id:'audit-'+i,at:'2026-01-01T10:00:00Z',actorName:'Synthetic operator',actor:'fixture',action:'Created',entity:'Report',reportNumber:'AUD-'+i,reason:'Synthetic reason '+i,before:'{}',after:'{}'}));
  const {unexpected}=await fixture(page,['Auditor'],async(route,path)=>{
    if(route.request().method()==='GET'&&path==='/api/audit'){
      const q=new URL(route.request().url()).searchParams.get('q');
      await route.fulfill({json:q?events.filter(e=>e.reason.includes(q)):events});return true;
    }
    return false;
  });
  await page.goto('/audit');
  const table=page.getByRole('region',{name:'Rezultate audit',exact:true});
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await expect.poll(()=>table.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'Pagina următoare',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(25);
  await page.getByRole('button',{name:'Pagina următoare',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(8);
  const download=page.locator('a').filter({hasText:'Exportă auditul filtrat CSV'});
  await expect(download).toHaveAttribute('href','/api/audit/export?');
  await page.locator('form input[type="text"]').first().fill('reason 57');
  await expect(download).toHaveAttribute('aria-disabled','true');
  await expect(download).not.toHaveAttribute('href',/./);
  await page.getByRole('button',{name:'Caută în audit',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(download).toHaveAttribute('href','/api/audit/export?q=reason+57');
  expect(unexpected).toEqual([]);
});
