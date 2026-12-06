import { test, expect, type Browser, type Page } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve, join, sep, extname } from 'node:path';
import { buildVisualPair } from './ui-refresh-visual.mjs';
import { serveDemoApi, visualScreens, financeDensityRows, auditDensityRows } from './ui-refresh-demo.mjs';

let builds:Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async()=>{builds=await buildVisualPair();});
test.afterAll(()=>builds?.cleanup());
const origin='http://127.0.0.1:5080';
const types:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.avif':'image/avif','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon'};
const finance={...visualScreens.finance,financeRows:financeDensityRows()};
const admin={...visualScreens.admin};
const audit={...admin,path:'/audit',selector:'.lm-data-view table tbody tr',auditRows:auditDensityRows()};
const auditor={...audit,user:visualScreens['auditor-audit'].user};
type Demo=typeof finance|typeof admin|typeof audit|typeof auditor;
async function session(browser:Browser,width:number,touch:boolean,initial:Demo,language='ro',theme='light',dist=builds.after){
  const context=await browser.newContext({viewport:{width,height:width===1920?1080:844},deviceScaleFactor:1,
    isMobile:touch,hasTouch:touch,locale:language==='ro'?'ro-RO':'en-GB',
    colorScheme:theme,reducedMotion:'reduce',timezoneId:'UTC',serviceWorkers:'block'});
  let current=initial;
  const journal:any[]=[],unexpected:any[]=[],errors:string[]=[];
  // All API requests are intercepted. There is no live backend, database,
  // account login or mutation, even when the regular suite targets UAT.
  await context.addInitScript(({language,theme})=>{
    localStorage.setItem('decont.language',language);
    localStorage.setItem('decont.theme',theme);
  },{language,theme});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin){unexpected.push({external:url.origin});return route.abort();}
    if(url.pathname.startsWith('/api/'))return serveDemoApi(route,current,journal,unexpected);
    if(req.method()!=='GET'){unexpected.push({method:req.method(),path:url.pathname});return route.abort();}
    const file=resolve(dist,'.'+decodeURIComponent(url.pathname));
    if(file!==dist&&!file.startsWith(dist+sep)){unexpected.push({path:url.pathname});return route.abort();}
    if(req.isNavigationRequest())return route.fulfill({path:join(dist,'index.html'),contentType:'text/html'});
    if(existsSync(file)&&types[extname(file)])return route.fulfill({path:file,contentType:types[extname(file)]});
    unexpected.push({path:url.pathname});return route.abort();
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-02-02T10:00:00Z'));
  const show=async(screen:Demo)=>{
    current=screen;
    await page.goto(origin+screen.path);
    await expect(page.locator(screen.selector).first()).toBeVisible();
    if(screen===finance)await expect(page.locator('.finance-ledger tbody > tr')).toHaveCount(25);
    if(screen===audit||screen===auditor)await expect(page.locator('.lm-data-view table tbody > tr')).toHaveCount(25);
    if(screen===admin)await expect(page.getByText('DEMO Employee',{exact:true}).first()).toBeVisible();
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  };
  return {page,context,show,journal,unexpected,errors};
}
const toggle=(page:Page)=>page.locator('.lm-table-density-toggle');
async function geometry(page:Page){
  return page.evaluate(()=>{
    const root=document.documentElement;
    const main=document.querySelector<HTMLElement>('#lm-main-content')!;
    const workspace=main.parentElement!.getBoundingClientRect(),box=main.getBoundingClientRect();
    return {viewport:innerWidth,clientWidth:root.clientWidth,scrollWidth:root.scrollWidth,mainWidth:box.width,
      centerError:Math.abs((box.left-workspace.left)-(workspace.right-box.right))};
  });
}
async function noOverflow(page:Page){
  const expectedWidth=page.viewportSize()?.width;
  if(expectedWidth===undefined)throw new Error('Reflow checks require an explicit viewport');
  // Mobile Chromium can expand innerWidth to the overflowed document width.
  // Neither that expansion nor horizontal page scrolling is valid reflow.
  await expect.poll(async()=>{
    const g=await geometry(page);
    return Math.max(g.scrollWidth-g.viewport,g.scrollWidth-g.clientWidth,
      g.viewport-expectedWidth,g.scrollWidth-expectedWidth,g.clientWidth-expectedWidth);
  },{message:`No horizontal page overflow or viewport expansion beyond ${expectedWidth}px`}).toBeLessThanOrEqual(1);
  const g=await geometry(page);
  expect(g.mainWidth).toBeLessThanOrEqual(1440.5);
  expect(g.centerError).toBeLessThanOrEqual(2);
  return g;
}
// Real page viewport, not a fixed-height table container. Scroll each table
// to the same header anchor for fair comparison, and record the initial
// viewport separately so above-the-fold changes are visible in the report.
async function settle(page:Page){
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
}
async function anchorTable(page:Page,selector:string){
  await page.locator(selector).evaluate((table:HTMLTableElement)=>{
    const top=table.tHead!.getBoundingClientRect().top+window.scrollY;
    window.scrollTo({top,behavior:'instant'});
  });
  await settle(page);
}
async function tableMetrics(page:Page,selector:string){
  return page.locator(selector).evaluate((table:HTMLTableElement)=>{
    const wrapper=table.parentElement!,bounds=wrapper.getBoundingClientRect();
    const header=table.tHead!.rows[0].cells[0].getBoundingClientRect();
    const rows=Array.from(table.tBodies[0].rows);
    const heights=rows.map(row=>row.getBoundingClientRect().height).sort((a,b)=>a-b);
    const topbar=document.querySelector('.lm-topbar')?.getBoundingClientRect();
    const top=Math.max(0,topbar?.bottom??0,header.height>0?header.bottom:0);
    const visible=rows.filter(row=>{const r=row.getBoundingClientRect();return r.top>=top-1&&r.bottom<=innerHeight+1;}).length;
    const style=getComputedStyle(wrapper);
    return {rowCount:rows.length,visible,medianHeight:heights[Math.floor(heights.length/2)],
      minimumHeight:heights[0],maximumHeight:heights[heights.length-1],rowHeights:heights,
      viewportHeight:innerHeight,viewportWidth:innerWidth,headerTop:header.top,headerBottom:header.bottom,
      scrollY:window.scrollY,wrapperHeight:bounds.height,scrollHeight:wrapper.scrollHeight,
      clientHeight:wrapper.clientHeight,maxHeight:style.maxHeight,maxBlockSize:style.maxBlockSize,
      overflowY:style.overflowY,scrollRegion:wrapper.dataset.uiScrollRegion??null,
      tabIndex:wrapper.getAttribute('tabindex'),role:wrapper.getAttribute('role'),
      contents:rows.map(row=>row.textContent),
      actionCount:table.querySelectorAll('tbody button,tbody a,tbody summary,tbody input').length};
  });
}
async function assertPageScroll(page:Page,selector:string,comfort:boolean){
  const m=await tableMetrics(page,selector);
  expect(m.maxHeight,'no artificial vertical cap').toBe('none');
  expect(m.maxBlockSize,'no artificial block-size cap').toBe('none');
  expect(m.scrollHeight-m.clientHeight,'no inner vertical scrollbar').toBeLessThanOrEqual(1);
  if(comfort)expect(m.scrollRegion,'no new scroll region in Comfort').toBeNull();
  return m;
}
async function assertSticky(page:Page,selector:string){
  const table=page.locator(selector);
  await expect(table).toHaveAttribute('data-fit-layout','table');
  await assertPageScroll(page,selector,false);
  await anchorTable(page,selector);
  await expect.poll(()=>table.evaluate((el:HTMLTableElement)=>el.tHead!.rows[0].cells[0].getBoundingClientRect().top)).toBeCloseTo(0,0);
  const oldY=await page.evaluate(()=>window.scrollY);
  await page.evaluate(()=>window.scrollBy({top:160,behavior:'instant'}));
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(oldY+100);
  await expect.poll(()=>table.evaluate((el:HTMLTableElement)=>{
    const th=el.tHead!.rows[0].cells[0];
    return Math.abs(th.getBoundingClientRect().top);
  })).toBeLessThanOrEqual(2);
  await anchorTable(page,selector);
}
async function compareComfortToReference(browser:Browser,screen:Demo,selector:string,touch:boolean,actual:Awaited<ReturnType<typeof tableMetrics>>){
  const ref=await session(browser,touch?390:1920,touch,screen,'ro','light',builds.before);
  try{
    await ref.show(screen);
    const baseline=await tableMetrics(ref.page,selector);
    expect(actual.scrollRegion).toBeNull();
    expect(actual.tabIndex,'existing wrapper keyboard entry is preserved').toBe(baseline.tabIndex);
    expect(actual.role,'existing wrapper role is preserved').toBe(baseline.role);
    expect(actual.overflowY).toBe(baseline.overflowY);
    expect(actual.contents).toEqual(baseline.contents);
    expect(actual.actionCount).toBe(baseline.actionCount);
    expect(ref.unexpected).toEqual([]);
    expect(ref.errors).toEqual([]);
    return baseline;
  }finally{await ref.context.close();}
}
async function mobileTargets(page:Page){
  const targets=await page.locator('.lm-table-density-toggle,.finance-ledger tbody button:not([disabled]),.finance-ledger tbody a.icon,.user-account-row:not([disabled])').evaluateAll(nodes=>
    nodes.filter(el=>el.getClientRects().length>0).map(el=>({name:el.getAttribute('aria-label')||el.textContent?.trim(),w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height})));
  expect(targets.length).toBeGreaterThan(0);
  expect(targets.filter(t=>t.w<43.5||t.h<43.5),'44px touch targets').toEqual([]);
  return targets.length;
}
test('stage 2 density, sticky headers, account isolation and unchanged row content',async({browser},info)=>{
  const touch=info.project.name==='mobile';
  const s=await session(browser,touch?390:1920,touch,finance);
  const report:Record<string,unknown>={project:info.project.name};
  try{
    await s.show(finance);
    const page=s.page,button=toggle(page);
    await expect(button).toHaveAccessibleName('Tabele compacte');
    await expect(button).toHaveAttribute('aria-pressed','false');
    report.financeLayout=await noOverflow(page);
    const initialComfort=await assertPageScroll(page,'.finance-ledger',true);
    report.financeReference=await compareComfortToReference(browser,finance,'.finance-ledger',touch,initialComfort);
    if(!touch)await anchorTable(page,'.finance-ledger');
    const before=await tableMetrics(page,'.finance-ledger'),url=page.url(),requests=s.journal.length;
    await page.screenshot({path:info.outputPath('finance-comfort-viewport.png'),animations:'disabled',caret:'hide'});
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('.lm-shell')).toHaveAttribute('data-table-density','compact');
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    const initialCompact=await assertPageScroll(page,'.finance-ledger',false);
    if(!touch)await anchorTable(page,'.finance-ledger');
    const after=await tableMetrics(page,'.finance-ledger');
    report.finance={initialComfort,initialCompact,comfort:before,compact:after,
      visibleIncrease:before.visible?(after.visible/before.visible)-1:null};
    expect(after.contents).toEqual(before.contents);
    expect(after.actionCount).toBe(before.actionCount);
    expect(page.url()).toBe(url);
    expect(s.journal.length,'density toggle does not perform an API call').toBe(requests);
    if(touch){
      report.touchTargets=await mobileTargets(page);
      expect(after.medianHeight).toBeCloseTo(before.medianHeight,0);
    }else{
      expect(after.medianHeight,'nominal 36px rows may grow for readable text').toBeLessThan(before.medianHeight);
      expect(before.visible,'non-empty reference viewport').toBeGreaterThan(0);
      expect(after.visible,'at least 30% more complete rows in the real page viewport').toBeGreaterThanOrEqual(Math.ceil(before.visible*1.3));
      await assertSticky(page,'.finance-ledger');
    }
    await page.screenshot({path:info.outputPath('finance-compact-viewport.png'),animations:'disabled',caret:'hide'});
    await page.screenshot({path:info.outputPath('finance-compact.png'),animations:'disabled',caret:'hide',fullPage:true});
    await s.show(finance);
    await expect(button).toHaveAttribute('aria-pressed','true');
    await s.show(admin);
    await expect(button).toHaveAttribute('aria-pressed','false');
    const names=await page.locator('.user-account-row').allTextContents();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    expect(await page.locator('.user-account-row').allTextContents()).toEqual(names);
    report.adminLayout=await noOverflow(page);
    if(touch)await mobileTargets(page);
    await s.show(audit);
    await expect(button).toHaveAttribute('aria-pressed','true');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','false');
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    const initialNormal=await assertPageScroll(page,'.lm-data-view table',true);
    report.auditReference=await compareComfortToReference(browser,audit,'.lm-data-view table',touch,initialNormal);
    if(!touch)await anchorTable(page,'.lm-data-view table');
    const normal=await tableMetrics(page,'.lm-data-view table');
    await page.screenshot({path:info.outputPath('admin-audit-comfort-viewport.png'),animations:'disabled',caret:'hide'});
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
    const initialAuditCompact=await assertPageScroll(page,'.lm-data-view table',false);
    if(!touch)await anchorTable(page,'.lm-data-view table');
    const compact=await tableMetrics(page,'.lm-data-view table');
    report.adminAudit={initialComfort:initialNormal,initialCompact:initialAuditCompact,comfort:normal,compact,visibleIncrease:normal.visible?(compact.visible/normal.visible)-1:null};
    expect(compact.contents).toEqual(normal.contents);
    expect(compact.actionCount).toBe(normal.actionCount);
    if(!touch){
      expect(compact.medianHeight).toBeLessThan(normal.medianHeight);
      expect(normal.visible,'non-empty reference viewport').toBeGreaterThan(0);
      expect(compact.visible,'Admin at least 30% more complete rows in the real page viewport').toBeGreaterThanOrEqual(Math.ceil(normal.visible*1.3));
      await assertSticky(page,'.lm-data-view table');
    }
    await page.screenshot({path:info.outputPath('admin-audit-compact-viewport.png'),animations:'disabled',caret:'hide'});
    await page.screenshot({path:info.outputPath('admin-audit-compact.png'),animations:'disabled',caret:'hide',fullPage:true});
    await s.show(auditor);
    await expect(button).toHaveAttribute('aria-pressed','false');
    const auditRequests=s.journal.length;
    const auditorRows=await page.locator('.lm-data-view table tbody tr').allTextContents();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    expect(await page.locator('.lm-data-view table tbody tr').allTextContents()).toEqual(auditorRows);
    expect(s.journal.length,'Auditor preference does not perform an API call').toBe(auditRequests);
    await s.show(auditor);
    await expect(button).toHaveAttribute('aria-pressed','true');
    await s.show(finance);
    await expect(button).toHaveAttribute('aria-pressed','true');
    expect(s.unexpected).toEqual([]);
    expect(s.errors).toEqual([]);
  }finally{
    writeFileSync(info.outputPath('layout-density-results.json'),JSON.stringify(report,null,2));
    await s.context.close();
  }
});
test('stage 2 breakpoint, reflow and 200 percent text checks',async({browser},info)=>{
  const touch=info.project.name==='mobile';
  const widths=touch?[320,390]:[980,1024,1150,1440,1920];
  const result=[];
  for(const width of widths){
    const s=await session(browser,width,touch,finance,'en','dark');
    try{
      for(const screen of [finance,admin,auditor]){
        await s.show(screen);
        await expect(toggle(s.page)).toHaveAccessibleName('Compact tables');
        // Explicitly turn on compact when necessary, then preserve all values.
        if(await toggle(s.page).getAttribute('aria-pressed')!=='true')await toggle(s.page).click();
        const layout=await noOverflow(s.page);
        if(touch)await mobileTargets(s.page);
        await s.page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
        const zoom=await noOverflow(s.page);
        result.push({width,path:screen.path,layout,zoom});
        await s.page.screenshot({path:info.outputPath('reflow-'+width+'-'+screen.path.slice(1)+'-200.png'),animations:'disabled',caret:'hide',fullPage:true});
      }
      expect(s.unexpected).toEqual([]);
      expect(s.errors).toEqual([]);
    }finally{
      writeFileSync(info.outputPath('reflow-results.json'),JSON.stringify(result,null,2));
      await s.context.close();
    }
  }
});

 
// Regression for Admin user rows: text enlargement must not expand the mobile
// layout viewport. Test both persisted density states with the existing demo
// projection, keeping every name, email, role, activity state and action.
for(const language of ['ro','en'])for(const theme of ['light','dark']){
  test(`stage 2 user list reflow at 200 percent — ${language}/${theme}`,async({browser},info)=>{
    const touch=info.project.name==='mobile';
    const widths=touch?[320,390]:[980,1150];
    const results=[];
    try{
      for(const width of widths){
        const s=await session(browser,width,touch,admin,language,theme);
        try{
          await s.show(admin);
          const rows=s.page.locator('.user-account-row');
          await expect(rows).toHaveCount(5);
          const text=await rows.allTextContents();
          await noOverflow(s.page);
          await s.page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
          for(const compact of [false,true]){
            const control=toggle(s.page);
            if(await control.getAttribute('aria-pressed')!==String(compact))await control.click();
            await expect(control).toHaveAttribute('aria-pressed',String(compact));
            await expect(rows).toHaveCount(text.length);
            expect(await rows.allTextContents()).toEqual(text);
            const zoom=await noOverflow(s.page);
            const targets=touch?await mobileTargets(s.page):null;
            results.push({width,language,theme,compact,zoom,rowCount:text.length,touchTargets:targets});
            await s.page.screenshot({path:info.outputPath(`users-${width}-${compact?'compact':'comfort'}-200.png`),animations:'disabled',caret:'hide',fullPage:true});
          }
          expect(s.unexpected).toEqual([]);
          expect(s.errors).toEqual([]);
        }finally{await s.context.close();}
      }
    }finally{
      writeFileSync(info.outputPath('admin-user-reflow-results.json'),JSON.stringify(results,null,2));
    }
  });
}
