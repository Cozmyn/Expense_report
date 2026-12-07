import { expect,test,type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { canVisit, readRoute } from '../src/routes.mjs';
import { browserProfiles,pageIds,expectedPages } from './navigation-contract-fixture.mjs';
import { openPage,revealPrimaryNavigation,expectNoForbiddenMenu } from './navigation-contract-helpers';
import { serveDemoApi,visualScreens } from './ui-refresh-demo.mjs';

const bootstrap=new Set(['/api/me','/api/reports','/api/masters','/api/notices','/api/auth/csrf']);
async function fixture(page:Page,roles:string[]){
  const user={...visualScreens.dashboard.user,roles};
  const scenario={...visualScreens.dashboard,user,detail:visualScreens.detail.detail};
  const calls:any[]=[],unhandled:any[]=[],writes:any[]=[],pageErrors:string[]=[];
  await page.addInitScript(()=>{
    localStorage.setItem('decont.language','ro');
    localStorage.setItem('decont.theme','system');
  });
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  page.on('pageerror',error=>pageErrors.push(error.message));
  // Existing isolated DEMO projection. This suite validates navigation and
  // authorization, not the contents of every page's remote data. Endpoints
  // not in the demo projection return its explicit 404, never a fake success.
  await page.route('**/api/**',async route=>{
    const req=route.request();
    if(req.method()!=='GET'){
      writes.push({method:req.method(),url:new URL(req.url()).pathname,body:req.postData()});
      return route.fulfill({status:403,json:{ro:'Test exclusiv de citire',en:'Read-only test'}});
    }
    await serveDemoApi(route,scenario,calls,unhandled);
  });
  return {calls,unhandled,writes,pageErrors};
}
const blocked=(page:Page)=>page.getByRole('heading',{name:'Acces indisponibil',exact:true});

for(const roles of browserProfiles){
  const profile=roles.join('+');
  test('navigation contract: visible destinations within two clicks — '+profile,async({page},info)=>{
    const trace=await fixture(page,roles);
    const allowed=expectedPages(roles),forbidden=pageIds.filter(id=>!allowed.includes(id));
    const results=[];
    await page.goto('/dashboard');
    await expect(page.getByRole('heading',{name:'Privire de ansamblu',exact:true})).toBeVisible();
    expect(pageIds.filter(id=>canVisit(readRoute('/'+id),roles))).toEqual(allowed);
    try{
      await expectNoForbiddenMenu(page,forbidden);
      const {nav,openingClicks}=await revealPrimaryNavigation(page);
      const search=nav.getByRole('searchbox');
      // When the existing menu provides search, also verify forbidden
      // destinations never become discoverable through it.
      if(await search.isVisible()){
        for(const id of forbidden){
          await search.fill(id);
          await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
          await expectNoForbiddenMenu(page,[id]);
        }
        await search.fill('');
      }
      for(const id of allowed){
        const result=await openPage(page,id);
        results.push(result);
        await expectNoForbiddenMenu(page,forbidden);
      }
      expect(results.map(x=>x.id)).toEqual(allowed);
      expect(trace.writes,'navigation never submits a mutation').toEqual([]);
      expect(trace.pageErrors).toEqual([]);
      if(roles.length===1&&roles[0]==='Auditor'){
        expect(results.some(x=>x.id==='finance-overview')).toBe(true);
        expect(results.some(x=>x.id==='audit')).toBe(true);
        expect(results.some(x=>x.id==='finance')).toBe(false);
      }
      if(openingClicks)expect(openingClicks).toBe(1);
      await page.screenshot({path:info.outputPath('navigation-last-page.png'),animations:'disabled',fullPage:true});
    }finally{
      writeFileSync(info.outputPath('navigation-contract.json'),JSON.stringify({
        roles,expected:allowed,forbidden,results,methodUrlBody:trace.calls,
        unhandledReads:trace.unhandled,writes:trace.writes,pageErrors:trace.pageErrors,
        clickDefinition:'maximum two destination clicks; mobile menu opener counted separately',
      },null,2));
    }
  });

  test('navigation contract: denied direct routes do not fetch workspace data — '+profile,async({page},info)=>{
    const trace=await fixture(page,roles);
    const forbidden=pageIds.filter(id=>!expectedPages(roles).includes(id));
    const results=[];
    // The full role (all permissions) has no denied static routes; that is
    // an asserted empty set, not a skipped test.
    expect(forbidden).toEqual(pageIds.filter(id=>!canVisit(readRoute('/'+id),roles)));
    try{
      for(const id of forbidden){
        const start=trace.calls.length;
        await page.goto('/'+id);
        await expect(blocked(page)).toBeVisible();
        await expect.poll(()=>trace.calls.slice(start).filter(x=>x.url==='/api/me').length).toBeGreaterThan(0);
        await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        await expectNoForbiddenMenu(page,forbidden);
        const requests=trace.calls.slice(start);
        expect(requests.filter(x=>!bootstrap.has(new URL(x.url,'https://demo.invalid').pathname)),
          'denied route '+id+' must not read protected data').toEqual([]);
        results.push({id,path:new URL(page.url()).pathname,requests});
      }
      expect(results.map(x=>x.id)).toEqual(forbidden);
      expect(trace.writes).toEqual([]);
      expect(trace.pageErrors).toEqual([]);
    }finally{
      writeFileSync(info.outputPath('direct-route-contract.json'),JSON.stringify({roles,forbidden,results,writes:trace.writes,pageErrors:trace.pageErrors},null,2));
    }
  });
}
