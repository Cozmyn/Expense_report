import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { serveDemoApi, visualScreens } from './ui-refresh-demo.mjs';

const ui = fileURLToPath(new URL('../',import.meta.url));
const reference = join(ui,'e2e','ui-refresh-baseline');
const manifest = JSON.parse(readFileSync(join(reference,'manifest.json'),'utf8'));
const origin = 'http://127.0.0.1:5080';
const hash = data => createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
export function verifyBaseline() {
  for (const [file,sha] of Object.entries(manifest.unchanged)) {
    if (hash(readFileSync(join(ui,file)))!==sha) throw Error('Stage 1 behavior/source changed: '+file);
  }
  for(const [file,sha] of Object.entries(manifest.css)) {
    if(hash(readFileSync(join(reference,file)))!==sha) throw Error('Frozen reference changed: '+file);
  }
}
export async function buildVisualPair() {
  verifyBaseline();
  const temp=mkdtempSync(join(tmpdir(),'decont-visual-'));
  const cleanup=()=>rmSync(temp,{recursive:true,force:true});
  try {
    const root=join(temp,'reference');
    mkdirSync(root);
    for(const entry of ['src','public','index.html','vite.config.ts','tsconfig.json','package.json'])
      cpSync(join(ui,entry),join(root,entry),{recursive:true});
    symlinkSync(join(ui,'node_modules'),join(root,'node_modules'),'junction');
    for(const file of Object.keys(manifest.css)){
      mkdirSync(dirname(join(root,file)),{recursive:true});
      cpSync(join(reference,file),join(root,file));
    }
    const before=join(temp,'before'),after=join(temp,'after');
    // Explicit output directories: never write to server/wwwroot.
    await build({root,configFile:join(root,'vite.config.ts'),build:{outDir:before,emptyOutDir:true},logLevel:'warn'});
    await build({root:ui,configFile:join(ui,'vite.config.ts'),build:{outDir:after,emptyOutDir:true},logLevel:'warn'});
    return {before,after,cleanup};
  }catch(error){cleanup();throw error;}
}
const mediaTypes={'.js':'text/javascript','.css':'text/css','.html':'text/html','.avif':'image/avif','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.woff2':'font/woff2'};
const extension = name => name.slice(name.lastIndexOf('.'));
export async function captureVisual(browser, dist, screenName, width, theme, language, output) {
  const screen=visualScreens[screenName];
  const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,
    isMobile:width===390,hasTouch:width===390,locale:language==='ro'?'ro-RO':'en-GB',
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
    if(screenName==='dashboard'||screenName==='reports')
      await page.getByText('Lant00001',{exact:true}).first().waitFor({state:'visible'});
    if(screenName==='finance') await page.locator('.finance-ledger tbody tr').first().waitFor({state:'visible'});
    if(screenName==='admin') await page.getByText('DEMO Employee',{exact:true}).first().waitFor({state:'visible'});
    if(screenName==='receipt'){
      const vatResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/vat-validation');
      const rulesResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/rules');
      const supplierResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/suppliers/lookup');
      await page.locator('.saved-expense-row').getByRole('button',{name:language==='ro'?'Editează':'Edit',exact:true}).click();
      await page.locator('.receipt-modal-inline').waitFor({state:'visible'});
      await Promise.all([vatResponse,rulesResponse,supplierResponse]);
    }
    await page.evaluate(async ()=>{
      await document.fonts.ready;
      await Promise.all(Array.from(document.images).filter(img=>img.getAttribute('src')).map(img=>img.decode()));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      window.scrollTo(0,0);
    });
    const state=await page.locator('html').evaluate(el=>({theme:el.dataset.theme,language:el.lang,scrollWidth:document.documentElement.scrollWidth}));
    if(state.theme!==theme||state.language!==language) throw Error('Wrong visual theme or language: '+JSON.stringify(state));
    if(state.scrollWidth>width+2)throw Error('Horizontal page overflow: '+JSON.stringify(state));
    if(pageErrors.length||unexpected.length)throw Error(JSON.stringify({pageErrors,unexpected}));
    const path=new URL(page.url()).pathname;
    const buffer=await page.screenshot({path:output,fullPage:true,animations:'disabled',caret:'hide',scale:'css'});
    // Keep method, complete relative URL (including query), and original body.
    // Sort only parallel request ordering; counts and payload bytes stay exact.
    const calls=journal.map(x=>JSON.stringify(x)).sort();
    writeFileSync(output.replace(/\.png$/,'.json'),JSON.stringify({path,state,calls: calls.map(x=>JSON.parse(x))},null,2));
    return {buffer,calls,path};
  }finally{await context.close();}
}
export async function comparePixels(browser,before,after) {
  const page=await browser.newPage();
  try {
    return await page.evaluate(async ({before,after})=>{
      const image=async value=>createImageBitmap(new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))],{type:'image/png'}));
      const [a,b]=await Promise.all([image(before),image(after)]);
      try{
        if(a.width!==b.width||a.height!==b.height)
          return {ratio:1,before:[a.width,a.height],after:[b.width,b.height],changed:null};
        const pixels=img=>{
          const canvas=new OffscreenCanvas(img.width,img.height),ctx=canvas.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(img,0,0);
          return ctx.getImageData(0,0,img.width,img.height).data;
        };
        const x=pixels(a),y=pixels(b);let changed=0;
        for(let i=0;i<x.length;i+=4) if(x[i]!==y[i]||x[i+1]!==y[i+1]||x[i+2]!==y[i+2]||x[i+3]!==y[i+3])changed++;
        return {ratio:changed/(a.width*a.height),before:[a.width,a.height],after:[b.width,b.height],changed};
      }finally{a.close();b.close();}
    },{before:before.toString('base64'),after:after.toString('base64')});
  }finally{await page.close();}
}
