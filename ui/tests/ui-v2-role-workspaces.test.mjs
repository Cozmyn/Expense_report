import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { navigationMatches, workspaceShortcutIds } from '../src/components/layout/workspaceNavigation.mjs';
import { canVisit, readRoute } from '../src/routes.mjs';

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
test('presentation consumes existing role-filtered menu and does not add a request or persistence', () => {
  const app = read('src/main.tsx');
  const css = read('src/styles/role-workspaces-v2.css');
  const component = read('src/components/dashboard/WorkspaceShortcuts.tsx');
  assert.match(app, /workspaceShortcutIds\(nav\.map/);
  assert.match(app, /nav\.filter\(\(\[id\]: any\) => group\.ids\.includes\(id\)\)\.filter\(isNavigationMatch\)/);
  assert.match(app, /aria-pressed=\{compactSidebar\}/);
  assert.match(app, /navigationSearchRef\.current\?\.focus\(\)/);
  assert.match(css, /@media \(min-width: 761px\)/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.doesNotMatch(component, /\b(?:fetch|api|localStorage|history)\s*\(/);
});
