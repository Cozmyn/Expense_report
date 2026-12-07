import { test,expect,type Browser } from '@playwright/test';
import { existsSync,writeFileSync } from 'node:fs';
import { resolve,join,sep,extname } from 'node:path';
import { buildVisualPair } from './ui-refresh-visual.mjs';
import { visualScreens,serveDemoApi } from './ui-refresh-demo.mjs';
import { policy } from './ui-refresh-git.mjs';

// The same existing DEMO-001 fixture in two independently built UIs.
// All traffic is intercepted. No actual OCR, database or production write.
// The original real OCR and platform tests still validate server outcomes.
const origin='http://127.0.0.1:5080';
const types:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.avif':'image/avif','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon'};
const gate=policy.stage4Candidate;
if(!gate)throw Error('Missing Step 4 reference');
let builds:Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async()=>{builds=await buildVisualPair(gate.referenceCommit);});
test.afterAll(()=>builds?.cleanup());
type Selection={field:string;page:number;line:number;valueIndex:number;value:string;text:string};
type Presentation={language:'ro'|'en';theme:'light'|'dark';mobileAudit?:boolean;desktopFooterAudit?:boolean};
const basic:Selection[]=[
  {field:'amount',page:1,line:8,valueIndex:0,value:'121.00',text:'TOTAL 121.00 RON'},
  {field:'date',page:1,line:4,valueIndex:0,value:'2026-02-01',text:'01.02.2026'},
  {field:'currency',page:1,line:8,valueIndex:0,value:'RON',text:'TOTAL 121.00 RON'},
];
const vat:Selection={field:'taxVat:21',page:1,line:7,valueIndex:0,value:'21.00',text:'TVA 21% 21.00 RON'};
const supplier:Selection={field:'cui',page:1,line:2,valueIndex:0,value:'RO9000000011',text:'RO9000000011'};
const invoice:Selection={field:'invoice',page:1,line:3,valueIndex:0,value:'DEMO-001',text:'DEMO-001'};
async function run(browser:Browser,dist:string,after:boolean,width:number,kind:'ro-no-cui'|'ro-company-cui'|'foreign',info:any,bulk=false,failAt=0,race?:'same'|'dependent',presentation:Presentation={language:'ro',theme:'light'}){
  const {language,theme,mobileAudit,desktopFooterAudit}=presentation;
  const tr=(ro:string,en:string)=>language==='ro'?ro:en;
  const scenario=structuredClone(visualScreens['receipt-ocr']);
  const group=scenario.detail.sourceGroups[0],report=scenario.detail.report;
  const selectionPath='/api/reports/'+report.id+'/documents/'+group.bundleId+'/groups/'+group.id+'/select-text';
  const savePath='/api/reports/'+report.id+'/lines/'+report.lines[0].id;
  const journal:any[]=[],unexpected:any[]=[],errors:string[]=[],selections:any[]=[],saves:any[]=[];
  const mappings=bulk?(kind==='ro-company-cui'?[basic[0],basic[1],supplier,invoice,vat,basic[2]]:[basic[0],basic[1],basic[2]]):kind==='ro-company-cui'?[...basic,vat]:basic;
  const safeCount=bulk?mappings.length-1:0;
  let releaseThird=()=>{};
  const thirdResponse=new Promise<void>(resolve=>{releaseThird=resolve;});
  const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,
    isMobile:width<=390,hasTouch:width<=390,locale:tr('ro-RO','en-GB'),colorScheme:theme,
    timezoneId:'UTC',reducedMotion:'reduce',serviceWorkers:'block'});
  try{
    await context.addInitScript(({language,theme})=>{
      localStorage.setItem('decont.language',language);localStorage.setItem('decont.theme',theme);
      (window as any).__stage4Clicks=[];
      (window as any).__stage4FullClicks=[];
      document.addEventListener('click',event=>{
        const node=event.target instanceof Element?event.target:null;
        if(event.isTrusted){const control=node?.closest('button,input,select,textarea,[role="button"],[role="option"],label,a');
          (window as any).__stage4FullClicks.push({tag:control?.tagName||node?.tagName||null,
            field:control?.getAttribute('data-ocr-target')||control?.getAttribute('data-ocr-confirm-field')||null,
            text:control?.matches('button,[role="button"],[role="option"]')?control.textContent?.trim().slice(0,120)||null:null});}
        const el=(event.target as Element|null)?.closest('button');
        if(el)(window as any).__stage4Clicks.push({
          text:el.textContent?.trim(),field:el.getAttribute('data-ocr-target')||el.getAttribute('data-ocr-confirm-field')});
      },true);
    },{language,theme});
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin){unexpected.push({external:url.origin});return route.abort();}
      if(url.pathname===selectionPath&&req.method()==='POST'){
        const step=mappings[selections.length],body=req.postDataJSON();
        const entry={method:req.method(),url:url.pathname+url.search,body:req.postData()};
        selections.push(entry);journal.push(entry);
        if(!step||body.field!==step.field||body.page!==step.page||body.line!==step.line||
          body.valueIndex!==step.valueIndex||body.version!==selections.length||body.reason!==null||
          'correctedValue' in body||!body.attemptId){
          unexpected.push(entry);return route.fulfill({status:409,json:{ro:'Selecție demo neașteptată',en:'Unexpected demo selection'}});
        }
        if(race&&selections.length===3)await thirdResponse;
        if(failAt===selections.length)return route.fulfill({status:409,json:{ro:'Eroare controlată DEMO',en:'Controlled demo error'}});
        // Only acknowledge the exact demo value selected by the real client.
        // This is a transport-contract test, not a mock of server validation.
        return route.fulfill({json:{version:body.version+1,value:step.value}});
      }
      if(url.pathname===savePath&&req.method()==='PATCH'){
        const entry={method:req.method(),url:url.pathname+url.search,body:req.postData()};
        saves.push(entry);journal.push(entry);
        // Observe the actual outgoing save payload. Deliberately reject it:
        // no successful save, fake backend business result or live mutation.
        return route.fulfill({status:409,json:{ro:'Verificare demo: salvarea nu a fost efectuată.',en:'Demo check: receipt was not saved.'}});
      }
      if(url.pathname.startsWith('/api/'))return serveDemoApi(route,scenario,journal,unexpected);
      if(req.method()!=='GET'){unexpected.push({method:req.method(),path:url.pathname});return route.abort();}
      const file=resolve(dist,'.'+decodeURIComponent(url.pathname));
      if(file!==dist&&!file.startsWith(dist+sep)){unexpected.push({path:url.pathname});return route.abort();}
      if(req.isNavigationRequest())return route.fulfill({path:join(dist,'index.html'),contentType:'text/html'});
      if(existsSync(file)&&types[extname(file)])return route.fulfill({path:file,contentType:types[extname(file)]});
      unexpected.push({path:url.pathname});return route.abort();
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-02-02T10:00:00Z'));
    await page.goto(origin+scenario.path);
    await page.locator('.saved-expense-row').getByRole('button',{name:tr('Editează','Edit'),exact:true}).click();
    const editor=page.locator('.unified-ocr-editor');
    await expect(editor).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang',language);
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await expect(editor.locator('form')).toHaveCount(1);
    await expect(editor.locator('.ocr-text-line')).toHaveCount(8);
    await expect(editor.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
    await expect(editor.locator('.receipt-original img')).toBeVisible();
    expect(selections,'No automatic association while opening the receipt').toEqual([]);
    if(kind==='foreign'){
      await editor.getByLabel(tr('Furnizorul este din România?','Is the supplier from Romania?'),{exact:true}).selectOption('no');
    }else{
      await editor.getByLabel(tr('Furnizorul este din România?','Is the supplier from Romania?'),{exact:true}).selectOption('yes');
      const classification=editor.getByLabel(tr('Bonul are înscris CUI-ul companiei?','Does the receipt show the company VAT ID?'),{exact:true});
      if(bulk&&kind==='ro-company-cui')await classification.selectOption('');
      await classification.selectOption(kind==='ro-company-cui'?'yes':'no');
    }
    const drawer=editor.locator('.lm-extracted-text-drawer');
    if(after){
      await expect(drawer).toBeHidden();
      await expect(editor.locator('.lm-ocr-proposals')).toBeVisible();
    }
    expect(selections,'Classification or viewing the proposals does not select OCR text').toEqual([]);
    if(desktopFooterAudit){
      // A bottom-sticky footer in an inline editor on the long report page
      // is pulled over the first fields before its natural position enters
      // the viewport. Check overlap throughout scrolling, not just computed
      // position or a screenshot at one convenient scroll offset.
      const footer=editor.locator('form .receipt-save-footer');
      const heading=editor.locator('.receipt-classification h3');
      const save=footer.getByRole('button',{name:tr('Salvează bonul','Save receipt'),exact:true});
      const cancel=footer.getByRole('button',{name:tr('Anulează','Cancel'),exact:true});
      await expect(editor.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
      await expect(editor.locator('.receipt-save-status')).toBeHidden();
      await expect(editor.locator('.receipt-source-workspace')).toHaveCSS('position','sticky');
      await expect(save).toBeEnabled();
      await expect(cancel).toBeEnabled();
      const geometry=await editor.evaluate(root=>{
        const form=root.querySelector('form')!;
        const footer=form.querySelector<HTMLElement>('.receipt-save-footer')!;
        const targets=Array.from(form.querySelectorAll<HTMLElement>('h3,label,input,select,button,textarea,[role="combobox"]'))
          .filter(el=>!footer.contains(el));
        const start=form.getBoundingClientRect().top+scrollY;
        const end=form.getBoundingClientRect().bottom+scrollY;
        const initial=scrollY,overlaps=[];
        let samples=0;
        for(let y=Math.max(0,start-innerHeight);y<=end;y+=32){
          window.scrollTo({top:y,behavior:'instant'});
          const f=footer.getBoundingClientRect();
          samples++;
          for(const el of targets){
            const r=el.getBoundingClientRect();
            if(!r.width||!r.height)continue;
            // Intersections outside the visible viewport do not hide controls.
            if(Math.min(f.right,r.right,innerWidth)>Math.max(f.left,r.left,0)&&
               Math.min(f.bottom,r.bottom,innerHeight)>Math.max(f.top,r.top,0)){
              overlaps.push({scrollY,tag:el.tagName,label:el.textContent?.trim().slice(0,100),
                target:[r.x,r.y,r.width,r.height],footer:[f.x,f.y,f.width,f.height]});
              break;
            }
          }
        }
        window.scrollTo({top:initial,behavior:'instant'});
        return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,
          footerPosition:getComputedStyle(footer).position,samples,overlaps};
      });
      writeFileSync(info.outputPath('stage4-desktop-footer-'+width+'.json'),JSON.stringify({language,theme,...geometry},null,2));
      expect.soft(geometry.width).toBe(width);
      expect.soft(geometry.samples).toBeGreaterThan(10);
      expect.soft(geometry.scrollWidth).toBeLessThanOrEqual(width+1);
      expect.soft(geometry.overlaps,JSON.stringify(geometry.overlaps.slice(0,3))).toEqual([]);
      await heading.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await expect(heading).toBeInViewport();
      await page.screenshot({path:info.outputPath('desktop-heading-'+width+'.png'),animations:'disabled',caret:'hide'});
      for(const button of [cancel,save]){
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport();
        const hit=await button.evaluate(el=>{
          const r=el.getBoundingClientRect();
          const target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return {width:r.width,height:r.height,reachable:!!target&&(target===el||el.contains(target))};
        });
        expect.soft(hit.width).toBeGreaterThanOrEqual(44);
        expect.soft(hit.height).toBeGreaterThanOrEqual(44);
        expect.soft(hit.reachable).toBe(true);
      }
      await page.screenshot({path:info.outputPath('desktop-footer-'+width+'.png'),animations:'disabled',caret:'hide'});
      expect(selections).toEqual([]);expect(saves).toEqual([]);
      expect(unexpected).toEqual([]);expect(errors).toEqual([]);
      return {path:new URL(page.url()).pathname,controls:null,clicks:[],selections,saves,journal,desktopFooter:geometry};
    }
    if(mobileAudit){
      // Check the actual scrollable application, not innerWidth alone (mobile
      // Chromium can expand its layout viewport when content overflows).
      const source=editor.locator('form .lm-mobile-form-source');
      const returnButton=source.getByRole('button',{name:tr('Vezi originalul','View original'),exact:true});
      const original=editor.locator('.receipt-original img');
      const toolbar=editor.locator('.lm-receipt-source-toolbar');
      const sourceOrder=async (selector:string)=>{
        await expect(toolbar).toBeVisible();
        await expect(editor.locator('.lm-receipt-source-panel:visible')).toHaveCount(1);
        await expect(editor.locator(selector)).toBeVisible();
        const order=await toolbar.evaluate((node,selector)=>{
          const panel=node.parentElement!.querySelector<HTMLElement>(selector)!;
          const controls=node.getBoundingClientRect(),content=panel.getBoundingClientRect();
          return {domBefore:!!(node.compareDocumentPosition(panel)&Node.DOCUMENT_POSITION_FOLLOWING),
            toolbarBottom:controls.bottom,panelTop:content.top,gap:content.top-controls.bottom};
        },selector);
        expect.soft(order.domBefore).toBe(true);
        expect.soft(order.gap,JSON.stringify({width,language,theme,selector,order})).toBeGreaterThanOrEqual(0);
        return order;
      };
      const fields=[
        editor.getByLabel(tr('CUI furnizor','Supplier VAT ID'),{exact:true}),
        editor.getByLabel(tr('Data bonului / documentului','Receipt / document date'),{exact:true}),
        editor.getByLabel(tr('Moneda bonului','Receipt currency'),{exact:true}),
        editor.getByLabel(tr('Total bon în moneda documentului','Receipt total in document currency'),{exact:true}),
      ];
      const geometry=[];
      // Check nominal and enlarged text and the short mobile/keyboard viewport.
      // Keep failure evidence even if the first size is broken.
      for(const size of [{height:844,font:100},{height:844,font:200},{height:440,font:200}]){
        await page.setViewportSize({width,height:size.height});
        await page.evaluate(font=>{document.documentElement.style.fontSize=font+'%';},size.font);
        await expect(returnButton).toBeVisible();
        const originalOrder=await sourceOrder('.receipt-original.lm-receipt-source-panel');
        const layout=await page.evaluate(()=>{
          const root=document.documentElement;
          const bar=document.querySelector<HTMLElement>('.lm-mobile-form-source')!;
          const button=bar.querySelector('button')!;
          const rect=button.getBoundingClientRect();
          return {innerWidth,clientWidth:root.clientWidth,scrollWidth:root.scrollWidth,
            position:getComputedStyle(bar).position,buttonWidth:rect.width,buttonHeight:rect.height};
        });
        expect.soft(Math.max(layout.innerWidth,layout.clientWidth,layout.scrollWidth),JSON.stringify({width,size,layout})).toBeLessThanOrEqual(width+1);
        expect.soft(layout.position).toBe(size.height<=480?'static':'sticky');
        expect.soft(layout.buttonWidth).toBeGreaterThanOrEqual(44);
        expect.soft(layout.buttonHeight).toBeGreaterThanOrEqual(44);
        const checks=[];
        for(const [index,field] of fields.entries()){
          await expect(field).toBeVisible();
          await field.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
          const measured=await field.evaluate(el=>{
            const r=el.getBoundingClientRect();
            const x=r.left+r.width/2,y=r.top+r.height/2;
            const hit=x>=0&&x<innerWidth&&y>=0&&y<innerHeight?document.elementFromPoint(x,y):null;
            const bar=document.querySelector<HTMLElement>('.lm-mobile-form-source')!.getBoundingClientRect();
            return {rect:[r.x,r.y,r.width,r.height],source:[bar.x,bar.y,bar.width,bar.height],
              reachable:!!hit&&(hit===el||el.contains(hit)),sourceCovers:!!hit&&!!hit.closest('.lm-mobile-form-source')};
          });
          checks.push({index,...measured});
          expect.soft(measured.reachable,JSON.stringify({width,size,index,measured})).toBe(true);
          expect.soft(measured.sourceCovers).toBe(false);
        }
        geometry.push({width,...size,layout,checks,originalOrder});
        writeFileSync(info.outputPath('stage4-mobile-access-results.json'),JSON.stringify({language,theme,geometry},null,2));
        await page.screenshot({path:info.outputPath('access-'+width+'-'+size.height+'-'+size.font+'.png'),animations:'disabled',caret:'hide'});
      }
      // Restore the ordinary viewport and verify the actual round trip:
      // source button opens the original, Back to fields restores focus.
      await page.setViewportSize({width,height:844});
      await page.evaluate(()=>{document.documentElement.style.fontSize='100%';});
      const amount=fields[3];
      await amount.focus();
      await amount.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await expect(returnButton).toBeInViewport();
      await returnButton.click();
      await expect(original).toBeVisible();
      await editor.locator('.receipt-original').getByRole('button',{name:tr('Înapoi la câmpuri','Back to fields'),exact:true}).click();
      await expect(amount).toBeFocused();
      // Keep the existing round trip intact. Independently reopen the source
      // and assert both tabs precede the active panel in DOM and visual order.
      await returnButton.click();
      await expect(original).toBeVisible();
      const originalOrder=await sourceOrder('.receipt-original.lm-receipt-source-panel');
      await toolbar.locator('[data-receipt-source-tab="text"]').click();
      await expect(original).toBeHidden();
      const textOrder=await sourceOrder('.lm-extracted-text-drawer');
      await expect(editor.locator('.ocr-text-line').first()).toBeVisible();
      await toolbar.scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath('source-text-order-'+width+'.png'),animations:'disabled',caret:'hide'});
      await toolbar.locator('[data-receipt-source-tab="original"]').click();
      await expect(original).toBeVisible();
      await expect(drawer).toBeHidden();
      const restoredOrder=await sourceOrder('.receipt-original.lm-receipt-source-panel');
      writeFileSync(info.outputPath('stage4-source-order-results.json'),JSON.stringify({
        width,language,theme,originalOrder,textOrder,restoredOrder
      },null,2));
      expect(selections).toEqual([]);expect(saves).toEqual([]);
      expect(unexpected).toEqual([]);expect(errors).toEqual([]);
      return {path:new URL(page.url()).pathname,controls:null,clicks:[],selections,saves,journal,geometry};
    }
    // Count only the same field-association journey, not the whole receipt.
    // The full save/click acceptance remains a separate release requirement.
    await page.evaluate(()=>{(window as any).__stage4Clicks=[];});
    if(after&&bulk){
      const all=editor.locator('[data-ocr-confirm-all]');
      await expect(all).toContainText('('+safeCount+')');
      await expect(editor.locator('[data-ocr-proposal="currency"]')).toHaveAttribute('data-batch-safe','false');
      for(const step of mappings.slice(0,safeCount)){
        const proposal=editor.locator('[data-ocr-proposal="'+step.field+'"]');
        await expect(proposal).toHaveAttribute('data-batch-safe','true');
        await expect(proposal.locator('xpath=ancestor::*[@data-ui-field]')).toHaveCount(1);
      }
      await all.click();
      const batch=editor.locator('.lm-ocr-batch');
      const state=(field:string)=>batch.locator('[data-batch-field="'+field+'"]');
      const captureBatch=async(label:string)=>{
        await batch.scrollIntoViewIfNeeded();
        await expect(batch).toBeInViewport();
        await batch.screenshot({path:info.outputPath(label+'-batch.png'),animations:'disabled',caret:'hide'});
        await page.screenshot({path:info.outputPath(label+'-viewport.png'),animations:'disabled',caret:'hide'});
        await page.screenshot({path:info.outputPath(label+'-full.png'),fullPage:true,animations:'disabled',caret:'hide'});
        return batch.locator('[data-batch-field]').evaluateAll(nodes=>nodes.map(node=>({field:node.getAttribute('data-batch-field'),status:node.getAttribute('data-batch-status'),text:node.textContent})));
      };
      if(race){
        await expect.poll(()=>selections.length).toBe(3);
        await expect(state('cui')).toHaveAttribute('data-batch-status','sending');
        const cui=editor.getByLabel(tr('CUI furnizor','Supplier VAT ID'),{exact:true});
        const currency=editor.getByLabel(tr('Moneda bonului','Receipt currency'),{exact:true});
        try{
          if(race==='same'){await cui.fill('');await expect(cui).toHaveValue('');}
          else{
            await currency.click();
            await page.getByRole('listbox').getByRole('option',{name:'EUR',exact:true}).click();
            await expect(currency).toHaveAttribute('data-value','EUR');
          }
        }finally{releaseThird();}
        await expect(editor.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
        await expect(batch).toContainText((race==='same'?2:3)+'/'+safeCount+tr(' asocieri confirmate — lot oprit',' mappings confirmed — batch stopped'));
        await expect(state('amount')).toHaveAttribute('data-batch-status','confirmed');
        await expect(state('date')).toHaveAttribute('data-batch-status','confirmed');
        await expect(state('cui')).toHaveAttribute('data-batch-status',race==='same'?'manual':'confirmed');
        for(const field of ['invoice','taxVat:21'])await expect(state(field)).toHaveAttribute('data-batch-status','notProcessed');
        if(race==='same')await expect(cui).toHaveValue('');else await expect(currency).toHaveAttribute('data-value','EUR');
        expect(selections).toHaveLength(3);expect(saves).toHaveLength(0);
        expect(unexpected).toEqual([]);expect(errors).toEqual([]);
        const states=await captureBatch('manual-'+race);
        const clicks=await page.evaluate(()=>(window as any).__stage4Clicks);
        return {path:new URL(page.url()).pathname,controls:{cui:await cui.inputValue(),currency:await currency.getAttribute('data-value')},clicks,selections,saves,journal,states};
      }
      if(failAt){
        await expect.poll(()=>selections.length).toBe(failAt);
        await expect(editor.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
        await expect(editor.locator('.lm-ocr-batch')).toContainText((failAt-1)+'/'+safeCount+tr(' asocieri confirmate — lot oprit',' mappings confirmed — batch stopped'));
        await expect(editor.locator('.lm-ocr-proposal-host')).toContainText(tr('Eroare controlată DEMO','Controlled demo error'));
        expect(selections).toHaveLength(failAt);
        expect(saves).toHaveLength(0);
        expect(unexpected).toEqual([]);expect(errors).toEqual([]);
        const clicks=await page.evaluate(()=>(window as any).__stage4Clicks);
        expect(clicks).toHaveLength(1);
        for(const [index,step] of mappings.slice(0,safeCount).entries())await expect(state(step.field)).toHaveAttribute('data-batch-status',index<failAt-1?'confirmed':index===failAt-1?'failed':'notProcessed');
        await expect(editor.locator('[data-ocr-proposal="'+mappings[failAt-1].field+'"]')).toHaveAttribute('data-batch-safe','false');
        const states=await captureBatch('partial-'+failAt);
        return {path:new URL(page.url()).pathname,controls:null,clicks,selections,saves,journal,states};
      }
      await expect.poll(()=>selections.length).toBe(safeCount);
      await expect(editor.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
      for(const step of mappings.slice(0,safeCount))await expect(editor.locator('[data-ocr-target="'+step.field+'"]')).toContainText(tr('Asociat','Mapped'));
    }
    for(const step of after&&bulk?mappings.slice(safeCount):mappings){
      const target=editor.locator('[data-ocr-target="'+step.field+'"]');
      const response=page.waitForResponse(r=>new URL(r.url()).pathname===selectionPath&&r.request().method()==='POST');
      if(after){
        const button=editor.locator('[data-ocr-confirm-field="'+step.field+'"][data-ocr-source="'+step.page+':'+step.line+':'+step.valueIndex+'"]');
        await expect(button).toBeVisible();
        await button.click();
      }else{
        await target.click();
        await editor.locator('.ocr-text-line').filter({hasText:step.text}).click();
      }
      expect((await response).ok()).toBe(true);
      await expect(target).toContainText(tr('Asociat','Mapped'));
      await expect(editor.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
    }
    const clicks=await page.evaluate(()=>(window as any).__stage4Clicks);
    expect(clicks).toHaveLength(after?(bulk?2:mappings.length):mappings.length*2);
    expect(selections).toHaveLength(mappings.length);
    if(after){
      await expect(drawer).toBeHidden();
      await editor.locator('[data-receipt-source-tab="text"]').click();
      await expect(drawer).toBeVisible();
      await expect(editor.locator('.ocr-text-line').first()).toBeVisible();
      expect(selections).toHaveLength(mappings.length);
      await editor.locator('[data-receipt-source-tab="original"]').click();
      await expect(drawer).toBeHidden();
    }
    const controls={
      amount:await editor.getByLabel(tr('Total bon în moneda documentului','Receipt total in document currency'),{exact:true}).inputValue(),
      date:await editor.getByLabel(tr('Data bonului / documentului','Receipt / document date'),{exact:true}).inputValue(),
      currency:await editor.getByLabel(tr('Moneda bonului','Receipt currency'),{exact:true}).getAttribute('data-value'),
    };
    expect(controls.amount).toBe('121.00');expect(controls.date).toBe('2026-02-01');expect(controls.currency).toBe('RON');
    await page.screenshot({path:info.outputPath(kind+'-'+(after?'after':'before')+'.png'),fullPage:true,animations:'disabled',caret:'hide'});
    await expect(editor.locator('.receipt-save-status')).toHaveAttribute('data-save-ready','true');
    const saveResponse=page.waitForResponse(r=>new URL(r.url()).pathname===savePath&&r.request().method()==='PATCH');
    await editor.getByRole('button',{name:tr('Salvează bonul','Save receipt'),exact:true}).click();
    expect((await saveResponse).status()).toBe(409);
    await expect(editor).toBeVisible();
    await expect(editor.locator('.receipt-save-status')).toBeVisible();
    expect(saves).toHaveLength(1);
    expect(unexpected).toEqual([]);expect(errors).toEqual([]);
    const fullReceiptClicks=await page.evaluate(()=>(window as any).__stage4FullClicks);
    expect(fullReceiptClicks.length).toBeGreaterThan(clicks.length);
    return {path:new URL(page.url()).pathname,controls,clicks,fullReceiptClicks,selections,saves,journal};
  }finally{releaseThird();await context.close();}
}
for(const kind of ['ro-no-cui','ro-company-cui','foreign'] as const){
  test('stage 4 exact demo transport and association clicks — '+kind,async({browser},info)=>{
    const width=info.project.name==='mobile'?390:1440;
    const before=await run(browser,builds.before,false,width,kind,info);
    const after=await run(browser,builds.after,true,width,kind,info);
    const reduction=1-after.clicks.length/before.clicks.length;
    writeFileSync(info.outputPath('stage4-transport-results.json'),JSON.stringify({
      referenceCommit:builds.referenceCommit,kind,width,before,after,associationClickReduction:reduction,
      fullClickScope:'trusted DOM clicks from opening the existing demo receipt through attempted save, including source review; not a successful save or real pilot',
      saveOutcome:'deliberately rejected by isolated browser fixture; no real backend write'
    },null,2));
    expect(after.path).toBe(before.path);
    expect(after.controls).toEqual(before.controls);
    expect(after.selections).toEqual(before.selections);
    expect(after.saves).toEqual(before.saves);
    expect(reduction).toBeGreaterThanOrEqual(.4);
  });
}

for(const kind of ['ro-no-cui','ro-company-cui','foreign'] as const){
  test('stage 4 explicit bulk + individual ambiguous source — '+kind,async({browser},info)=>{
    const width=info.project.name==='mobile'?390:1440;
    const before=await run(browser,builds.before,false,width,kind,info,true);
    const after=await run(browser,builds.after,true,width,kind,info,true);
    const reduction=1-after.clicks.length/before.clicks.length;
    writeFileSync(info.outputPath('stage4-bulk-transport-results.json'),JSON.stringify({
      referenceCommit:builds.referenceCommit,kind,width,before,after,associationClickReduction:reduction,
      fullClickScope:'trusted DOM clicks from opening the existing demo receipt through attempted save, including source review; not a successful save or real pilot',
      scope:'existing demo only; association clicks, not entire receipt or real pilot'
    },null,2));
    expect(after.path).toBe(before.path);
    expect(after.controls).toEqual(before.controls);
    expect(after.selections).toEqual(before.selections);
    expect(after.saves).toEqual(before.saves);
    expect(reduction).toBeGreaterThanOrEqual(.4);
  });
}

test('stage 4 bulk stops after the first failed association without saving or continuing the queue',async({browser},info)=>{
  const width=info.project.name==='mobile'?390:1440;
  const result=await run(browser,builds.after,true,width,'ro-company-cui',info,true,2);
  expect(result.selections).toHaveLength(2);
  expect(result.saves).toEqual([]);
  writeFileSync(info.outputPath('stage4-bulk-failure-results.json'),JSON.stringify(result,null,2));
});

test('stage 4 partial batch 2/5 confirmed after third request fails',async({browser},info)=>{
  const width=info.project.name==='mobile'?390:1440;
  const result=await run(browser,builds.after,true,width,'ro-company-cui',info,true,3);
  expect(result.selections).toHaveLength(3);expect(result.saves).toEqual([]);
  writeFileSync(info.outputPath('stage4-partial-third-results.json'),JSON.stringify(result,null,2));
});
for(const race of ['same','dependent'] as const){
  test('stage 4 manual '+race+' edit during third association preserves edits and stops batch',async({browser},info)=>{
    const width=info.project.name==='mobile'?390:1440;
    const result=await run(browser,builds.after,true,width,'ro-company-cui',info,true,0,race);
    expect(result.selections).toHaveLength(3);expect(result.saves).toEqual([]);
    writeFileSync(info.outputPath('stage4-manual-'+race+'-results.json'),JSON.stringify(result,null,2));
  });
}

 
// The original RO/light tests above remain unchanged in coverage and
// assertions. Repeat the same actual 3/5 failure and both in-flight edits
// in the other three language/theme combinations; retain exact API and UI
// status assertions, full-page captures and per-field journal evidence.
for(const presentation of [
  {language:'ro',theme:'dark'}, {language:'en',theme:'light'}, {language:'en',theme:'dark'},
] as const){
  for(const scenario of ['third-failure','same','dependent'] as const){
    test('stage 4 localized partial batch '+scenario+' — '+presentation.language+'/'+presentation.theme,async({browser},info)=>{
      const width=info.project.name==='mobile'?390:1440;
      const result=await run(browser,builds.after,true,width,'ro-company-cui',info,true,
        scenario==='third-failure'?3:0,scenario==='third-failure'?undefined:scenario,presentation);
      expect(result.selections).toHaveLength(3);
      expect(result.saves).toEqual([]);
      writeFileSync(info.outputPath('stage4-localized-batch-results.json'),JSON.stringify({
        presentation,scenario,width,...result
      },null,2));
    });
  }
}
for(const language of ['ro','en'] as const)for(const theme of ['light','dark'] as const){
  test('stage 4 source access and no covered controls at mobile widths — '+language+'/'+theme,async({browser},info)=>{
    const width=info.project.name==='mobile'?390:320;
    const result=await run(browser,builds.after,true,width,'ro-company-cui',info,false,0,undefined,{language,theme,mobileAudit:true});
    expect(result.selections).toEqual([]);expect(result.saves).toEqual([]);
    expect('geometry' in result&&result.geometry).toHaveLength(3);
  });
}

 
// Exercise all original desktop visual widths across both browser projects.
for(const language of ['ro','en'] as const)for(const theme of ['light','dark'] as const){
  test('stage 4 desktop save actions do not cover the inline receipt form — '+language+'/'+theme,async({browser},info)=>{
    const widths=info.project.name==='mobile'?[1024]:[1440,1920];
    for(const width of widths){
      const result=await run(browser,builds.after,true,width,'ro-company-cui',info,false,0,undefined,{language,theme,desktopFooterAudit:true});
      expect(result.selections).toEqual([]);expect(result.saves).toEqual([]);
      expect('desktopFooter' in result&&result.desktopFooter?.width).toBe(width);
    }
  });
}
