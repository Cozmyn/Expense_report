import { expect, test } from '@playwright/test';

test('public legal pages, translations and downloadable legal inventory do not require authentication', async ({page,request},info) => {
  await page.addInitScript(() => { if (!localStorage.getItem('decont.language')) localStorage.setItem('decont.language','ro'); });
  const result = await request.get('/api/legal/public');
  expect(result.ok()).toBeTruthy();
  const bundle = await result.json();
  expect(bundle.provider.cui).toBe('55448819');
  expect(bundle.documents).toHaveLength(8);
  expect((await request.get('/api/reports')).status()).toBe(401);
  const download=await request.get('/api/legal/public/download');
  expect(download.ok()).toBeTruthy();
  expect((await download.json()).digest).toBe(bundle.digest);
  await page.goto('/legal');
  await expect(page.getByRole('heading',{name:'Identificarea furnizorului'})).toBeVisible();
  await expect(page.getByText('55448819',{exact:true})).toBeVisible();
  await expect(page.locator('.legal-document-list a')).toHaveCount(8);
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await info.attach('legal-center-light-'+info.project.name,{body:await page.screenshot({fullPage:true,animations:'disabled'}),contentType:'image/png'});
  const theme=page.getByTestId('theme-mode');
  const current=await page.locator('html').getAttribute('data-theme');
  if(current!=='dark') {
    await theme.click();
    if(await page.locator('html').getAttribute('data-theme')!=='dark') await theme.click();
  }
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await info.attach('legal-center-dark-'+info.project.name,{body:await page.screenshot({fullPage:true,animations:'disabled'}),contentType:'image/png'});
  const nav=page.getByRole('navigation',{name:'Navigare juridică'});
  for(const d of bundle.documents){
    await nav.locator('a[href="/legal/'+d.id+'"]').click();
    await expect(page.getByRole('heading',{level:1,name:d.title.ro,exact:true})).toBeVisible();
    await expect(page.getByRole('article',{name:d.title.ro})).toBeVisible();
    const contents=page.getByRole('navigation',{name:'Cuprinsul documentului'});
    await expect(contents.getByRole('link')).toHaveCount(d.sections.length);
    await contents.getByRole('link').first().click();
    await expect(page).toHaveURL(/#legal-section-1$/);
    await expect(page.locator('#legal-section-1')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual((page.viewportSize()?.width??1280)+2);
  }
  await nav.getByRole('link',{name:'Confidențialitate',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Informare specifică instalării clientului'})).toBeVisible();
  await page.getByRole('button',{name:'English',exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name:'Privacy and data protection'})).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.getByRole('button',{name:'Română',exact:true}).click();
  await page.goto('/');
  const footer=page.getByRole('contentinfo',{name:'Informații juridice'});
  await expect(footer.getByRole('link',{name:'Termeni și condiții',exact:true})).toHaveAttribute('href','/legal/terms');
  await expect(footer.getByRole('link',{name:'Confidențialitate',exact:true})).toHaveAttribute('target','_blank');
  const inventory=await request.get('/legal-assets/frontend-inventory.json');
  expect(inventory.ok()).toBeTruthy();
  const packages=(await inventory.json()).packages;
  expect(packages.some((p:any)=>p.name==='react')).toBeTruthy();
  expect(packages.some((p:any)=>p.name==='apexcharts'||p.name==='react-apexcharts')).toBeFalsy();
});

test('approved notice acknowledgment requires a deliberate checkbox and submits its exact version', async ({page,request})=>{
  const publicBundle=await (await request.get('/api/legal/public')).json();
  const bundle={...publicBundle,published:true};
  const receipt={version:bundle.version,digest:bundle.digest,acknowledgedAt:null};
  let submissions=0;
  await page.addInitScript(()=>localStorage.setItem('decont.language','ro'));
  await page.route('**/api/legal/public',route=>route.fulfill({json:bundle}));
  await page.route('**/api/auth/csrf',route=>route.fulfill({json:{token:'test-token'}}));
  await page.route('**/api/legal/acknowledgment',async route=>{
    if(route.request().method()==='GET') return route.fulfill({json:receipt});
    submissions++;
    expect(route.request().postDataJSON()).toEqual({version:bundle.version,digest:bundle.digest,confirmed:true});
    expect(route.request().headers()['x-csrf-token']).toBe('test-token');
    expect(route.request().headers()['idempotency-key']).toBeTruthy();
    return route.fulfill({json:{...receipt,acknowledgedAt:'2026-12-03T12:00:00Z'}});
  });
  await page.goto('/legal');
  const confirm=page.getByRole('button',{name:'Am luat la cunoștință',exact:true});
  await expect(confirm).toBeDisabled();
  expect(submissions).toBe(0);
  await page.getByRole('checkbox',{name:'Confirm că am consultat documentele versiunii afișate.'}).check();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status')).toContainText('Confirmare înregistrată');
  expect(submissions).toBe(1);
});
