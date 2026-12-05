import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildNavigation, navigationMatches, workspaceShortcutIds } from '../src/components/layout/workspaceNavigation.mjs';
import { canVisit, readRoute, routePath } from '../src/routes.mjs';
import { roleCombinations,pageIds,expectedPages } from '../e2e/navigation-contract-fixture.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('navigation search is case/diacritic insensitive and requires all terms', () => {
  assert.equal(navigationMatches('assignments', 'Structură organizațională', 'STRUCTURA organizationala'), true);
  assert.equal(navigationMatches('finance-overview', 'Finance · Status live', 'status finance'), true);
  assert.equal(navigationMatches('email-settings', 'E-mail și notificări', 'notificari'), true);
  assert.equal(navigationMatches('reports', 'Deconturi', 'finance'), false);
  assert.equal(navigationMatches('reports', 'Deconturi', '   '), true);
  assert.equal(navigationMatches('reports', 'Deconturi', 'deconturi admin'), false);
});
test('workspace shortcuts are a bounded, ordered subset of existing allowed navigation', () => {
  assert.deepEqual(workspaceShortcutIds(['dashboard','reports','approvals','profile']), []);
  assert.deepEqual(workspaceShortcutIds(['audit','finance-overview','finance','posting','finance']), ['finance','finance-overview','audit','posting']);
  assert.deepEqual(workspaceShortcutIds(['audit','finance-overview']), ['finance-overview','audit']);
  assert.deepEqual(workspaceShortcutIds(['settings','audit','users','finance-overview','jobs']), ['finance-overview','jobs','audit','users']);
  const candidates = ['dashboard','reports','approvals','finance','finance-overview','jobs','audit','users','posting','settings'];
  for (const roles of [['Employee'], ['Employee','Manager'], ['Finance'], ['Admin'], ['Auditor'], ['Admin','Finance','Manager'], ['OcrTrainer']]) {
    const allowed = candidates.filter(id => canVisit(readRoute('/' + id), roles));
    const links = workspaceShortcutIds(allowed);
    assert.ok(links.length <= 4);
    assert.ok(links.every(id => allowed.includes(id) && canVisit(readRoute('/' + id), roles)));
  }
});
test('navigation model preserves every authorized destination and no forbidden one',()=>{
  for(const roles of roleCombinations){
    const expected=expectedPages(roles),model=buildNavigation(roles);
    const actual=pageIds.filter(id=>canVisit(readRoute('/'+id),roles));
    assert.deepEqual(actual,expected,roles.join('+'));
    assert.equal(new Set(model.destinations).size,model.destinations.length);
    assert.deepEqual([...model.destinations].sort(),[...expected].sort(),roles.join('+'));
    assert.ok(model.roots.every(entry=>expected.includes(entry.id)));
    assert.ok(model.children.every(entry=>expected.includes(entry.id)));
    for(const entry of model.roots){
      assert.ok(entry.label.length===2&&entry.label.every(Boolean),entry.id);
      assert.equal(model.groups.filter(group=>group.ids.includes(entry.id)).length,1,entry.id);
    }
    const shortcuts=workspaceShortcutIds(model.destinations);
    assert.ok(shortcuts.length<=4);
    assert.ok(shortcuts.every(id=>expected.includes(id)));
    for(const id of pageIds)assert.equal(routePath(readRoute('/'+id)),'/'+id,id);
  }
  assert.ok(buildNavigation(['Auditor']).destinations.includes('finance-overview'));
  assert.ok(buildNavigation(['Auditor']).destinations.includes('audit'));
  assert.ok(!buildNavigation(['Auditor']).destinations.includes('finance'));
});
test('all detail tab and edit deep links retain their route and permission contract',()=>{
  const reportId='12345678-1234-1234-1234-123456789abc';
  const personal=['expenses','financials','history','erp'];
  const financeTabs=[...personal,'approvals'];
  for(const roles of roleCombinations){
    for(const tab of personal){
      const base='/reports/'+reportId;
      const canonical=base+(tab==='expenses'?'':'/'+tab);
      for(const path of [...new Set([canonical,base+'/'+tab])]){
        const route=readRoute(path);
        assert.deepEqual(route,{page:'detail',reportId,tab});
        assert.equal(routePath(route),canonical);
        const permitted=!['erp','financials'].includes(tab)||roles.includes('Finance')||roles.includes('Auditor');
        assert.equal(canVisit(route,roles),permitted,path+' '+roles.join('+'));
      }
    }
    for(const edit of [false,true])for(const tab of financeTabs){
      const base='/finance/reports/'+reportId+(edit?'/edit':'');
      const canonical=base+(tab==='expenses'?'':'/'+tab);
      for(const path of [...new Set([canonical,base+'/'+tab])]){
        const route=readRoute(path);
        assert.deepEqual(route,{page:'detail',workspace:'finance',edit,reportId,tab});
        assert.equal(routePath(route),canonical);
        assert.equal(canVisit(route,roles),roles.includes('Finance'),path+' '+roles.join('+'));
      }
    }
  }
});
test('menu presentation retains responsive and motion styles without introducing persistence or requests in shortcuts',()=>{
  const css = read('src/styles/role-workspaces-v2.css');
  const component = read('src/components/dashboard/WorkspaceShortcuts.tsx');
  // The unchanged ui-v2-role-workspaces.spec.ts exercises actual sidebar
  // collapse/expand, aria-pressed, keyboard focus, search clear and resizing.
  assert.match(css, /@media \(min-width: 761px\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.doesNotMatch(component, /\b(?:fetch|api|localStorage|history)\s*\(/);
});
