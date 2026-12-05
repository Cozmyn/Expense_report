import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNavigation,searchNavigation,navigationActiveRoot,navigationTrail,workspaceShortcutIds } from '../src/components/layout/workspaceNavigation.mjs';
import { workspaceHubSections,workspaceHub } from '../src/workspaceCatalog.mjs';
import { canVisit,routePath,readRoute } from '../src/routes.mjs';
import { roleCombinations,expectedPages,pageIds } from '../e2e/navigation-contract-fixture.mjs';

const profiles=[
  ['Employee',4,4],['Manager',5,5],['Finance',10,5],
  ['Admin',17,5],['Auditor',6,5],
];
test('shorter sidebar preserves the complete set and two-click paths for all 128 role combinations',()=>{
  for(const roles of roleCombinations){
    const model=buildNavigation(roles),expected=expectedPages(roles),roots=model.roots.map(entry=>entry.id);
    assert.deepEqual([...model.destinations].sort(),[...expected].sort(),roles.join('+'));
    assert.equal(new Set(model.destinations).size,model.destinations.length);
    assert.equal(new Set(roots).size,roots.length);
    assert.ok(roots.every(id=>canVisit({page:id},roles)));
    for(const id of pageIds){
      const route=readRoute('/'+id);
      assert.equal(routePath(route),'/'+id);
      assert.equal(canVisit(route,roles),expected.includes(id));
      if(!expected.includes(id)){
        assert.ok(!searchNavigation(model,id).some(entry=>entry.id===id),id);
        continue;
      }
      const root=navigationActiveRoot(id,roles);
      assert.ok(roots.includes(root),id+' has no visible root for '+roles.join('+'));
      const links=workspaceHubSections(root,roles).flatMap(section=>section.entries);
      if(root!==id)assert.ok(links.some(entry=>entry.id===id),id+' requires more than two clicks');
      assert.ok(links.every(entry=>canVisit({page:entry.id},roles)));
      const crumbs=navigationTrail(id,roles);
      assert.ok(crumbs.every(crumb=>crumb.label.length===2&&crumb.label.every(Boolean)));
      assert.ok(crumbs.every(crumb=>crumb.id===null||canVisit({page:crumb.id},roles)));
      assert.ok(searchNavigation(model,id).some(entry=>entry.id===id));
    }
    const shortcuts=workspaceShortcutIds(model.destinations);
    assert.ok(shortcuts.length<=4&&shortcuts.every(id=>expected.includes(id)));
    assert.equal(model.searchEnabled,model.legacyRootCount>=7);
  }
});
test('sidebar reduction is measured against the actual old registry, not hidden DOM',()=>{
  let before=0,after=0;
  for(const [role,oldCount,newCount] of profiles){
    const model=buildNavigation([role]);
    assert.equal(model.legacyRootCount,oldCount,role);
    assert.equal(model.roots.length,newCount,role);
    before+=oldCount;after+=newCount;
  }
  assert.ok(1-after/before>=.4);
  const combined=buildNavigation(['Finance','Admin']);
  assert.equal(combined.legacyRootCount,21);
  assert.equal(combined.roots.length,6);
  assert.ok(1-combined.roots.length/combined.legacyRootCount>=.4);
});
test('hub groups retain all destinations, bilingual search aliases and exact role boundaries',()=>{
  const finance=buildNavigation(['Finance']),admin=buildNavigation(['Admin']),auditor=buildNavigation(['Auditor']);
  assert.deepEqual(workspaceHubSections('finance',['Finance']).map(section=>section.id),['activities','suppliers','cards','accounting','status']);
  assert.deepEqual(workspaceHubSections('administration',['Admin']).map(section=>section.id),['people','configuration','finance','communication','controls']);
  assert.deepEqual(workspaceHubSections('finance-overview',['Auditor']).flatMap(section=>section.entries.map(entry=>entry.id)),['finance-overview','audit']);
  assert.deepEqual(workspaceHubSections('finance',['Auditor']),[]);
  assert.deepEqual(workspaceHubSections('administration',['Finance']),[]);
  assert.ok(!auditor.roots.some(entry=>entry.id==='finance'));
  assert.equal(workspaceHub('audit',['Auditor']),'finance-overview');
  assert.equal(workspaceHub('audit',['Finance','Admin']),'finance');
  assert.equal(workspaceHub('jobs',['Finance','Admin']),'administration');
  assert.deepEqual(searchNavigation(admin,'STRUCTURA organizationala').map(entry=>entry.id),['assignments']);
  assert.deepEqual(searchNavigation(finance,'exceptii bancare').map(entry=>entry.id),['card-exceptions']);
  assert.deepEqual(searchNavigation(finance,'FX markup reversals').map(entry=>entry.id),['card-exceptions']);
  assert.ok(searchNavigation(finance,'status finance').some(entry=>entry.id==='finance-overview'));
  assert.deepEqual(searchNavigation(admin,'notificari').map(entry=>entry.id).sort(),['email-settings','notification-rules']);
  assert.deepEqual(searchNavigation(auditor,'finance-suppliers'),[]);
  assert.deepEqual(workspaceShortcutIds(finance.destinations),['finance','finance-overview','audit','posting']);
  assert.deepEqual(workspaceShortcutIds(admin.destinations),['finance-overview','jobs','audit','users']);
  assert.deepEqual(workspaceShortcutIds(auditor.destinations),['finance-overview','audit']);
});
test('report detail breadcrumbs preserve workspace and use only already permitted root links',()=>{
  assert.equal(navigationActiveRoot('detail',['Finance'],'finance'),'finance');
  assert.equal(navigationActiveRoot('detail',['Employee']),'reports');
  assert.deepEqual(navigationTrail('detail',['Finance'],'finance','DEMO-001').map(item=>item.id),[null,'finance',null]);
  assert.deepEqual(navigationTrail('detail',['Employee'],undefined,'DEMO-001').map(item=>item.id),[null,'reports',null]);
  assert.deepEqual(navigationTrail('forbidden',['Employee']).map(item=>item.id),[null,null]);
});
