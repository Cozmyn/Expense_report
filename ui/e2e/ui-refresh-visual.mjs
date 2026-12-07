import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { expect } from '@playwright/test';
import { ui, archiveReference } from './ui-refresh-git.mjs';
import { serveDemoApi, visualScreens } from './ui-refresh-demo.mjs';

const origin = 'http://127.0.0.1:5080';
export async function buildVisualPair(requestedReference) {
  const temp=mkdtempSync(join(tmpdir(),'decont-visual-'));
  const cleanup=()=>rmSync(temp,{recursive:true,force:true});
  try {
    const tar=join(temp,'reference.tar'),checkout=join(temp,'reference');
    mkdirSync(checkout);
    const referenceCommit=archiveReference(tar,requestedReference);
    execFileSync('tar',['-xf',tar,'-C',checkout],{stdio:'inherit',timeout:120_000});
    rmSync(tar);
    const root=join(checkout,'ui');
    // Use identical dependencies when the lock matches. Otherwise install
    // the archived version's own locked dependencies in the temporary tree.
    if(readFileSync(join(root,'package-lock.json')).equals(readFileSync(join(ui,'package-lock.json'))))
      symlinkSync(join(ui,'node_modules'),join(root,'node_modules'),'junction');
    else execFileSync(process.platform==='win32'?'npm.cmd':'npm',['ci','--no-audit','--no-fund'],
      {cwd:root,stdio:'inherit',timeout:180_000,shell:process.platform==='win32'});
    const before=join(temp,'before'),after=join(temp,'after');
    const compile=(source,outDir)=>execFileSync(process.execPath,
      [join(source,'node_modules','vite','bin','vite.js'),'build','--outDir',outDir,'--emptyOutDir','--logLevel','warn'],
      {cwd:source,stdio:'inherit',timeout:180_000});
    // The full reference UI is built from Git, including React sources,
    // config, assets and CSS. Both builds use temp output, never server/wwwroot.
    compile(root,before);
    compile(ui,after);
    return {before,after,referenceCommit,cleanup};
  }catch(error){cleanup();throw error;}
}
const mediaTypes={'.js':'text/javascript','.css':'text/css','.html':'text/html','.avif':'image/avif','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.woff':'font/woff','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.ico':'image/x-icon'};
const extension = name => name.slice(name.lastIndexOf('.'));
const readyImage=async locator=>{
  await expect(locator.first()).toBeVisible();
  await expect.poll(()=>locator.first().evaluate(img=>img.complete&&img.naturalWidth>0)).toBe(true);
};
// Compare only settled renders. This is deliberately not a cross-version
// retry or a tolerance: each build independently has to produce two
// consecutive byte-identical PNGs, including its focus outline.
async function settledScreenshot(page,output,fullPage) {
  const waitForPaint=()=>page.evaluate(async()=>{
    // Drain finite Web Animations / transitions after the interaction.
    // Infinite loading animations are handled by Playwright's screenshot
    // animation option; all readiness assertions have already completed.
    const finite=document.getAnimations().filter(a=>a.playState!=='finished'&&
      a.playState!=='idle'&&Number.isFinite(a.effect?.getComputedTiming().endTime));
    await Promise.allSettled(finite.map(a=>a.finished));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const options={fullPage,animations:'disabled',caret:'hide',scale:'css'};
  await waitForPaint();
  let prior=await page.screenshot(options);
  for(let attempt=0;attempt<5;attempt++){
    await waitForPaint();
    const next=await page.screenshot(options);
    if(prior.equals(next)){
      writeFileSync(output,next);
      return next;
    }
    prior=next;
  }
  writeFileSync(output,prior);
  throw Error('Unstable screenshot within one build: '+output);
}
export async function captureVisual(browser, dist, screenName, width, theme, language, output, scenario=visualScreens[screenName], captureOptions={}) {
  const screen=scenario;
  const ro=language==='ro';
  const context=await browser.newContext({viewport:{width,height:width===1920?1080:844},deviceScaleFactor:1,
    isMobile:width===390,hasTouch:width===390,locale:ro?'ro-RO':'en-GB',
    timezoneId:'UTC',colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});
  const journal=[],unexpected=[],pageErrors=[];
  try {
    await context.addInitScript(({theme,language})=>{
      localStorage.setItem('decont.theme',theme);
      localStorage.setItem('decont.language',language);
    },{theme,language});
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin) {unexpected.push({external:url.origin});return route.abort();}
      if(url.pathname.startsWith('/api/')) return serveDemoApi(route,screen,journal,unexpected);
      if(req.method()!=='GET'){unexpected.push({method:req.method(),url:url.pathname});return route.abort();}
      const file=resolve(dist,'.'+decodeURIComponent(url.pathname));
      if(file!==dist&&!file.startsWith(dist+sep)) {unexpected.push({path:url.pathname});return route.abort();}
      if(req.isNavigationRequest()) return route.fulfill({path:join(dist,'index.html'),contentType:'text/html'});
      if(existsSync(file)&&mediaTypes[extension(file)]) return route.fulfill({path:file,contentType:mediaTypes[extension(file)]});
      unexpected.push({path:url.pathname});
      return route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',error=>pageErrors.push(error.message));
    await page.clock.setFixedTime(new Date('2026-02-02T10:00:00Z'));
    await page.goto(origin+screen.path);
    await page.locator(screen.selector).first().waitFor({state:'visible'});
    if(['dashboard','reports','notifications'].includes(screenName))
      await expect(page.locator('.report-list-number:visible').first()).toHaveText('Lant00001');
    if(screenName==='finance') await expect(page.locator('.finance-ledger tbody tr').first()).toBeVisible();
    if(screenName==='admin') await expect(page.getByText('DEMO Employee',{exact:true}).first()).toBeVisible();
    if(screenName==='reports-empty') await expect(page.getByRole('heading',{name:ro?'Nu sunt deconturi de afișat.':'No reports to display.',exact:true})).toBeVisible();
    if(screenName==='reports-error') await expect(page.getByRole('heading',{name:ro?'Datele nu sunt disponibile încă':'Workspace data is not available yet',exact:true})).toBeVisible();

    if(screen.action==='menu'||screen.action==='menu-search'){
      const nav=page.locator('#primary-navigation');
      if(width===390){
        const opener=page.getByRole('button',{name:ro?'Deschide meniul':'Open menu',exact:true});
        await expect(opener).toBeVisible();
        await opener.click();
        await expect(opener).toHaveAttribute('aria-expanded','true');
      }
      await expect(nav).toBeVisible();
      if(screen.action==='menu-search'){
        const search=nav.getByRole('searchbox');
        await expect(search).toBeVisible();
        await search.fill(ro?'structura organizationala':'organization structure');
        const result=nav.locator('[data-nav-id="assignments"]:visible');
        await expect(result).toHaveCount(1);
        await expect(result).toBeVisible();
      }
    }
    if(screen.action==='edit'||screen.action==='ocr'){
      const vatResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/vat-validation');
      const rulesResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/rules');
      const supplierResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/suppliers/lookup');
      await page.locator('.saved-expense-row').getByRole('button',{name:ro?'Editează':'Edit',exact:true}).click();
      const editor=page.locator('.receipt-modal-inline');
      await expect(editor).toBeVisible();
      await Promise.all([vatResponse,rulesResponse,supplierResponse]);
      await readyImage(editor.locator('.receipt-original img'));
      if(screen.action==='ocr'){
        const unified=editor.locator('.unified-ocr-editor');
        await expect(unified).toBeVisible();
        await expect(unified.locator('form')).toHaveCount(1);
        await expect(unified.locator('.receipt-source-workspace.has-original')).toBeVisible();
        await expect(unified.locator('.receipt-ocr-workspace .ocr-text-line')).toHaveCount(8);
        await expect(unified.locator('.ocr-text-picker')).toHaveAttribute('aria-busy','false');
        await expect(unified.locator('.receipt-original')).toBeVisible();
        // Keep all three existing panes, OCR text, image and actual form
        // in the baseline. Do not select or apply a value.
      }
    }
    if(screen.action==='notifications'){
      await page.getByRole('button',{name:ro?'Notificări':'Notifications',exact:true}).click();
      const panel=page.locator('#notification-list');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.inbox-row')).toHaveCount(1);
      await expect(panel.getByRole('button',{name:ro?'Închide notificările':'Close notifications',exact:true})).toBeFocused();
    }
    if(screen.action==='approval'){
      const approve=page.locator('#manager-decision').getByRole('button',{name:ro?'Aprobă revizia':'Approve revision',exact:true});
      await expect(approve).toBeVisible();
      // Scroll the real trigger to the same semantic anchor in both builds.
      // Automatic click scrolling can choose a different alignment on mobile
      // when the report finishes laying out: the overlay is fixed but its
      // background shifts by hundreds of pixels. Do not mask the background.
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await Promise.all(Array.from(document.images).filter(img=>img.getAttribute('src')).map(img=>img.decode()));
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      await approve.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        window.scrollTo({top:window.scrollY+rect.top+(rect.height-window.innerHeight)/2,behavior:'instant'});
      });
      await expect(approve).toBeInViewport({ratio:1});
      await expect.poll(()=>approve.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        const root=document.scrollingElement;
        const maxScroll=Math.max(0,root.scrollHeight-root.clientHeight);
        const centered=Math.max(0,Math.min(maxScroll,window.scrollY+rect.top+(rect.height-window.innerHeight)/2));
        return Math.abs(window.scrollY-centered);
      }),{message:'Approval trigger centered in the real page (clamped at document ends)'}).toBeLessThanOrEqual(1);
      const approvalScroll=await page.evaluate(()=>window.scrollY);
      await approve.click();
      await expect(page.getByRole('dialog',{name:ro?'Confirmă aprobarea':'Confirm approval',exact:true})).toBeVisible();
      await expect(page.getByRole('button',{name:ro?'Confirmă decizia':'Confirm decision',exact:true})).toBeEnabled();
      await expect.poll(()=>page.evaluate(()=>window.scrollY),{message:'Dialog keeps the pre-click page scroll position'}).toBe(approvalScroll);
      // Capture the real Radix confirmation without committing the decision.
    }
    if(screen.action==='preview'){
      await page.locator('.saved-expense-row').getByRole('button',{name:ro?'Previzualizează':'Preview',exact:true}).click();
      const preview=page.locator('#finance-inline-preview');
      await expect(preview).toBeVisible();
      await readyImage(preview.locator('[data-ui-workflow="finance-original"] img'));
    }
    if(screen.action==='focus'){
      await page.getByLabel(ro?'Cod Worker':'Worker code',{exact:true}).focus();
      await page.keyboard.press('Tab');
      const password=page.getByLabel(ro?'Parolă':'Password',{exact:true});
      await expect(password).toBeFocused();
      expect(await password.evaluate(el=>el.matches(':focus-visible'))).toBe(true);
    }
    if(screen.action==='pointer'){
      if(width===390){
        // Touch hardware has no hover; capture the actual touch-focused
        // control instead of inventing a desktop pointer on mobile.
        const worker=page.getByLabel(ro?'Cod Worker':'Worker code',{exact:true});
        await worker.tap();
        await expect(worker).toBeFocused();
      }else{
        const submit=page.getByRole('button',{name:ro?'Autentificare':'Sign in',exact:true});
        await submit.hover();
        expect(await submit.evaluate(el=>el.matches(':hover'))).toBe(true);
      }
    }
    await page.evaluate(async ()=>{
      await document.fonts.ready;
      await Promise.all(Array.from(document.images).filter(img=>img.getAttribute('src')).map(img=>img.decode()));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    // Preserve the actual interaction viewport for overlays/focus/hover.
    // Regular page captures start at the top and include full content.
    const interaction=['notifications','approval','preview','focus','pointer','menu','menu-search'].includes(screen.action);
    if(!interaction) await page.evaluate(()=>window.scrollTo(0,0));
    if(captureOptions.reportPackPointer){
      // The Step 4 independent mobile screenshots historically leave the
      // mouse pointer over the report-pack link after opening the editor and
      // scrolling to the top. One reference render lost that hover (8,525
      // pixels). Reproduce the observed interaction explicitly in both builds;
      // do not mask, restyle, click, or change any other capture scenario.
      if(screen.action!=='ocr'||width!==390||interaction)throw Error('Report-pack pointer is only for the independent mobile OCR capture');
      const pack=page.getByRole('link',{name:ro?'Dosar decont':'Report pack',exact:true});
      await expect(pack).toBeInViewport({ratio:1});
      await pack.hover();
      await expect.poll(()=>pack.evaluate(el=>el.matches(':hover'))).toBe(true);
      await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
    }
    const state=await page.locator('html').evaluate(el=>{
      const main=document.querySelector('#lm-main-content');
      const workspace=main?.parentElement;
      const box=main?.getBoundingClientRect(),parent=workspace?.getBoundingClientRect();
      const primary=document.querySelector('#primary-navigation');
      const ids=nodes=>Array.from(nodes).map(node=>node.getAttribute('data-nav-id')).filter(Boolean);
      const primaryNodes=Array.from(primary?.querySelectorAll('[data-nav-id]')||[]);
      // Keep the full DOM registry for permission/duplicate checks, and
      // separately count displayed controls when the menu is actually open.
      // Scrolled entries still count; hidden or transparent entries do not.
      const primaryIds=ids(primaryNodes);
      const visiblePrimaryIds=ids(primaryNodes.filter(node=>{
        const rect=node.getBoundingClientRect();
        return rect.width>0&&rect.height>0&&node.checkVisibility({
          checkOpacity:true,checkVisibilityCSS:true,
        });
      }));
      const hubIds=ids(document.querySelectorAll('.lm-workspace-context [data-nav-id],.lm-admin-directory [data-nav-id]'));
      const crumb=document.querySelector('.lm-breadcrumb-trail [aria-current="page"]');
      const visibleTargets=Array.from(document.querySelectorAll(
        '#primary-navigation [data-nav-id],.lm-workspace-context [data-nav-id],.lm-admin-directory [data-nav-id],.lm-breadcrumb-trail a'
      )).filter(node=>{
        const style=getComputedStyle(node),rect=node.getBoundingClientRect();
        return style.visibility==='visible'&&rect.width>0&&rect.height>0;
      }).map(node=>({id:node.getAttribute('data-nav-id')||node.getAttribute('href'),
        width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height}));
      return {theme:el.dataset.theme,language:el.lang,scrollWidth:document.documentElement.scrollWidth,
        viewport:[innerWidth,innerHeight],scrollY:window.scrollY,mainWidth:box?.width??null,workspaceWidth:parent?.width??null,
        centerError:box&&parent?Math.abs((box.left-parent.left)-(parent.right-box.right)):null,
        mainMaxWidth:main?getComputedStyle(main).maxWidth:null,primaryIds,visiblePrimaryIds,hubIds,
        breadcrumbCurrent:crumb?.textContent?.trim()??null,
        hubGroups:Array.from(document.querySelectorAll('.lm-hub-section')).map(group=>group.getAttribute('aria-label')),
        visibleTargets};
    });
    if(state.theme!==theme||state.language!==language) throw Error('Wrong visual theme or language: '+JSON.stringify(state));
    if(state.scrollWidth>width+2)throw Error('Horizontal page overflow: '+JSON.stringify(state));
    const path=new URL(page.url()).pathname;
    const buffer=await settledScreenshot(page,output,!interaction);
    // Diagnose differences in actual painted controls without changing the
    // screenshot, stylesheet, focus, thresholds or application data.
    const paintDiagnostics=await page.evaluate(()=>{
      const properties=['background-color','color','border-top-color','border-right-color',
        'border-bottom-color','border-left-color','border-top-width','border-right-width',
        'border-bottom-width','border-left-width','border-top-left-radius','border-top-right-radius',
        'border-bottom-left-radius','border-bottom-right-radius','outline-color','outline-style',
        'outline-width','outline-offset','box-shadow','opacity','transform','font-family',
        'font-size','font-weight','line-height','appearance'];
      const selector='input,select,textarea,button,[role="dialog"],.ocr-text-line,.field';
      return Array.from(document.querySelectorAll(selector)).filter(el=>el.getClientRects().length>0).map(el=>{
        const style=getComputedStyle(el),r=el.getBoundingClientRect();
        return {tag:el.tagName,classes:el.getAttribute('class')??'',
          rect:[r.x+scrollX,r.y+scrollY,r.width,r.height],
          focusVisible:el.matches(':focus-visible'),
          styles:Object.fromEntries(properties.map(p=>[p,style.getPropertyValue(p)]))};
      });
    });
    writeFileSync(output.replace(/\.png$/,'.paint.json'),JSON.stringify(paintDiagnostics,null,2));
    // Keep method, complete relative URL (including query), and original body.
    // Sort only parallel request ordering; counts and payload bytes stay exact.
    const calls=journal.map(x=>JSON.stringify(x)).sort();
    writeFileSync(output.replace(/\.png$/,'.json'),JSON.stringify({path,state,calls: calls.map(x=>JSON.parse(x)),pageErrors,unexpected},null,2));
    if(pageErrors.length||unexpected.length)throw Error(JSON.stringify({pageErrors,unexpected}));
    return {buffer,calls,path,state};
  }finally{await context.close();}
}
export async function comparePixels(browser,before,after) {
  const page=await browser.newPage();
  try {
    return await page.evaluate(async ({before,after})=>{
      const image=async value=>createImageBitmap(new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))],{type:'image/png'}));
      const [a,b]=await Promise.all([image(before),image(after)]);
      try{
        const pixels=img=>{
          const canvas=new OffscreenCanvas(img.width,img.height),ctx=canvas.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(img,0,0);
          return ctx.getImageData(0,0,img.width,img.height).data;
        };
        const x=pixels(a),y=pixels(b);
        const width=Math.min(a.width,b.width),height=Math.min(a.height,b.height);
        const overlap=width*height,union=a.width*a.height+b.width*b.height-overlap;
        // Pixels outside either image also count as changed. Stage 1
        // separately requires identical dimensions and exactly zero pixels.
        const outsideOverlap=union-overlap;
        let changed=outsideOverlap, overlapChanged=0, maxChannelDelta=0;
        let minX=width,minY=height,maxX=-1,maxY=-1;
        const deltaCounts={one:0,two:0,greaterThanTwo:0};
        for(let row=0;row<height;row++)for(let col=0;col<width;col++){
          const i=(row*a.width+col)*4,j=(row*b.width+col)*4;
          if(x[i]!==y[j]||x[i+1]!==y[j+1]||x[i+2]!==y[j+2]||x[i+3]!==y[j+3]){
            changed++; overlapChanged++;
            const delta=Math.max(Math.abs(x[i]-y[j]),Math.abs(x[i+1]-y[j+1]),
              Math.abs(x[i+2]-y[j+2]),Math.abs(x[i+3]-y[j+3]));
            maxChannelDelta=Math.max(maxChannelDelta,delta);
            deltaCounts[delta===1?'one':delta===2?'two':'greaterThanTwo']++;
            minX=Math.min(minX,col);minY=Math.min(minY,row);
            maxX=Math.max(maxX,col);maxY=Math.max(maxY,row);
          }
        }
        return {ratio:changed/union,before:[a.width,a.height],after:[b.width,b.height],changed,
          diagnostics:{outsideOverlap,overlapChanged,maxChannelDelta,deltaCounts,
            overlapBounds:overlapChanged?[minX,minY,maxX,maxY]:null}};
      }finally{a.close();b.close();}
    },{before:before.toString('base64'),after:after.toString('base64')});
  }finally{await page.close();}
}

// Record the existing isolated CI receipt flows without changing routing,
// UI, server responses or save handlers. No auth headers or upload bytes.
// This is candidate evidence, not a before/after comparison or real pilot.
export async function captureStage4ReceiptEvidence(page, reportId, output) {
  const reportPath='/api/reports/'+reportId;
  const reportOrigin=new URL(page.url()).origin;
  if(reportOrigin!==origin)throw Error('Receipt evidence requires the isolated local CI application');
  const requests=[], byRequest=new Map(), checkpoints=[];
  const onRequest=req=>{
    const url=new URL(req.url()), method=req.method();
    if(url.origin!==reportOrigin || !(url.pathname===reportPath || url.pathname.startsWith(reportPath+'/')) ||
      !['POST','PATCH','PUT','DELETE'].includes(method))return;
    const type=(req.headers()['content-type']||'').split(';')[0];
    const record={method,url:url.pathname+url.search,contentType:type,
      body:type==='application/json'?req.postData():null,status:null};
    requests.push(record);byRequest.set(req,record);
  };
  const onResponse=res=>{
    const record=byRequest.get(res.request());
    if(record)record.status=res.status();
  };
  const onFailed=req=>{
    const record=byRequest.get(req);
    if(record)record.failure=req.failure()?.errorText||'request failed';
  };
  await page.evaluate(()=>{
    const controller=new AbortController(), events=[];
    const options={capture:true,signal:controller.signal};
    for(const type of ['click','change'])document.addEventListener(type,event=>{
      const node=event.target instanceof Element?event.target:null;
      const control=node?.closest('button,input,select,textarea,[role="button"],[role="option"],label,a');
      events.push({type:event.type,trusted:event.isTrusted,tag:control?.tagName||node?.tagName||null,
        field:control?.getAttribute('data-ocr-target')||control?.getAttribute('data-ocr-confirm-field')||null,
        control:control?.getAttribute('aria-label')||null,
        text:control?.matches('button,[role="button"],[role="option"]')?control.textContent?.trim().slice(0,120)||null:null});
    },options);
    window.__stage4ReceiptEvidence={controller,events};
  });
  page.on('request',onRequest);page.on('response',onResponse);page.on('requestfailed',onFailed);
  return {
    async checkpoint(label){
      const events=await page.evaluate(()=>window.__stage4ReceiptEvidence.events);
      checkpoints.push({label,eventEnd:events.length,
        trustedClickEnd:events.filter(e=>e.type==='click'&&e.trusted).length,requestEnd:requests.length});
    },
    async finish(persistedLines){
      const events=await page.evaluate(()=>{
        const state=window.__stage4ReceiptEvidence;
        state.controller.abort();delete window.__stage4ReceiptEvidence;return state.events;
      });
      page.off('request',onRequest);page.off('response',onResponse);page.off('requestfailed',onFailed);
      writeFileSync(output,JSON.stringify({scope:'existing integrated synthetic CI scenario; candidate only',
        clickDefinition:'trusted DOM click events; native selectOption/fill are not counted as clicks; change events recorded separately',
        reportId,events,checkpoints,requests,persistedLines},null,2));
    },
  };
}
