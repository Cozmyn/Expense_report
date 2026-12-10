import { expect, type Locator, type Page } from '@playwright/test';
import { routePath } from '../src/routes.mjs';
import { administrationGroups, financeWorkspaceIds } from '../src/workspaceCatalog.mjs';

const adminIds=new Set(administrationGroups.flatMap(group=>[...group.ids]));
const financeIds=new Set(financeWorkspaceIds);
// The href selector also exercises the original, unannotated hub links.
// Locator unions deduplicate an element matching both selectors.
const control=(scope:Locator,id:string)=>scope.locator(
  ':is(button,a)[data-nav-id="'+id+'"]:visible,a[href="'+routePath({page:id})+'"]:visible');
const deniedHeading=(page:Page)=>page.getByRole('heading',{name:/^(Acces indisponibil|Access unavailable)$/});

export async function revealPrimaryNavigation(page:Page){
  const nav=page.locator('#primary-navigation');
  await expect(nav).toBeAttached();
  let openingClicks=0;
  if(!await nav.isVisible()){
    const opener=page.getByRole('button',{name:/^(Deschide meniul|Open menu)$/});
    await opener.click();
    openingClicks++;
  }
  await expect(nav).toBeVisible();
  return {nav,openingClicks};
}

// Count real user clicks after opening the mobile rail, if necessary.
// No goto(target), search fallback, hidden elements, or JS dispatch to bypass
// the visible navigation. A grouped menu must offer a visible hub destination.
export async function openPage(page:Page,id:string){
  if(!/^[a-z][a-z-]*$/.test(id))throw Error('Invalid menu destination: '+id);
  const target=routePath({page:id});
  expect(target,'a real existing route').toBe('/'+id);
  const {nav,openingClicks}=await revealPrimaryNavigation(page);
  const direct=control(nav,id);
  const trail:string[]=[];
  if(await direct.count()){
    await expect(direct).toHaveCount(1);
    await direct.click();
    trail.push(id);
  }else{
    // Finance owns operational pages; the existing Administration directory
    // contains every Admin destination. Auditor can use the live-status hub.
    const candidates=[
      ...(financeIds.has(id)?['finance']:[]),
      ...(adminIds.has(id)?['administration']:[]),
      ...(['audit','finance-overview'].includes(id)?['finance-overview']:[]),
    ].filter((hub,index,all)=>hub!==id&&all.indexOf(hub)===index);
    let chosen:string|undefined;
    for(const hub of candidates){
      if(await control(nav,hub).count()){
        chosen=hub;
        break;
      }
    }
    expect(chosen,'visible hub for '+id).toBeDefined();
    const hub=control(nav,chosen!);
    await expect(hub).toHaveCount(1);
    await hub.click();
    trail.push(chosen!);
    await expect.poll(()=>new URL(page.url()).pathname).toBe(routePath({page:chosen!}));
    await expect(deniedHeading(page)).toHaveCount(0);
    const destination=control(page.locator('#lm-main-content'),id);
    await expect(destination).toHaveCount(1);
    await expect(destination).toBeVisible();
    await destination.click();
    trail.push(id);
  }
  await expect.poll(()=>new URL(page.url()).pathname).toBe(target);
  await expect(page.locator('#lm-main-content')).toBeVisible();
  await expect(deniedHeading(page)).toHaveCount(0);
  expect(trail.length,'navigation clicks from open menu').toBeLessThanOrEqual(2);
  return {id,path:target,clicks:trail.length,openingClicks,trail};
}

// Do not filter by visibility: a hidden, inert, or collapsed unauthorized
// destination is still a failure. Include older href-based hub links.
export async function expectNoForbiddenMenu(page:Page,forbidden:readonly string[]){
  const nodes=page.locator('[data-nav-id],[data-shortcut-id],#primary-navigation a[href],#lm-main-content nav a[href],.lm-admin-directory a[href],.lm-finance-settings-directory a[href]');
  const leaked=await nodes.evaluateAll((elements,ids)=>{
    const denied=new Set(ids);
    return elements.flatMap(element=>{
      const id=element.getAttribute('data-nav-id')||element.getAttribute('data-shortcut-id');
      const href=element.getAttribute('href');
      let path='';
      if(href){try{const url=new URL(href,location.origin);if(url.origin===location.origin)path=url.pathname.slice(1);}catch{}}
      return [id,path].filter(value=>value&&denied.has(value));
    });
  },[...forbidden]);
  expect(leaked,'unauthorized destination in any menu/shortcut/hub DOM').toEqual([]);
}
