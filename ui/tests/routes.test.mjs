import test from 'node:test';
import assert from 'node:assert/strict';
import { readRoute, routePath, canVisit } from '../src/routes.mjs';
const id = '12345678-1234-1234-1234-123456789abc';
test('Route round trips for reports, tabs, and workspaces', () => {
  for (const path of ['/dashboard','/reports','/approvals','/finance','/profile','/settings','/cards','/reports/'+id,'/reports/'+id+'/financials','/reports/'+id+'/history','/reports/'+id+'/erp'])
    assert.equal(routePath(readRoute(path)), path);
  assert.deepEqual(readRoute('/'), {page:'dashboard'});
  assert.equal(readRoute('/reports/not-a-guid').page,'not-found');
  assert.equal(readRoute('/reports/'+id+'/other').page,'not-found');
  assert.equal(readRoute('/constructor').page,'not-found');
  assert.equal(readRoute('/api/reports/'+id).page,'not-found');
});
test('Restricted workspace and report ERP tabs require the appropriate roles', () => {
  assert.equal(canVisit(readRoute('/approvals'),['Employee']),false);
  assert.equal(canVisit(readRoute('/approvals'),['Manager']),true);
  assert.equal(canVisit(readRoute('/users'),['Finance']),false);
  assert.equal(canVisit(readRoute('/users'),['Admin']),true);
  assert.equal(canVisit(readRoute('/reports/'+id),['Employee']),true);
  assert.equal(canVisit(readRoute('/reports/'+id+'/financials'),['Employee']),false);
  assert.equal(canVisit(readRoute('/reports/'+id+'/financials'),['Finance']),true);
  assert.equal(canVisit(readRoute('/reports/'+id+'/erp'),['Employee']),false);
  assert.equal(canVisit(readRoute('/reports/'+id+'/erp'),['Auditor']),true);
});

test('Finance report view/edit paths preserve workspace across tabs and require Finance', () => {
  for (const suffix of ['', '/financials', '/approvals', '/history', '/erp', '/edit', '/edit/financials', '/edit/approvals', '/edit/history', '/edit/erp']) {
    const path='/finance/reports/'+id+suffix;
    const route=readRoute(path);
    assert.equal(routePath(route),path);
    assert.equal(route.workspace,'finance');
    assert.equal(route.edit,suffix.startsWith('/edit'));
    assert.equal(canVisit(route,['Employee']),false);
    assert.equal(canVisit(route,['Admin','Auditor']),false);
    assert.equal(canVisit(route,['Employee','Finance']),true);
  }
  assert.equal(readRoute('/finance/reports/'+id+'/edit/invalid').page,'not-found');
  assert.equal(readRoute('/reports/'+id+'/approvals').page,'not-found');
});

test('Finance live overview is read-only and available to Finance, Admin and Auditor, not ordinary employees or managers', () => {
  const route=readRoute('/finance-overview');
  assert.equal(routePath(route), '/finance-overview');
  for (const role of ['Finance','Admin','Auditor']) assert.equal(canVisit(route,[role]),true);
  for (const roles of [[],['Employee'],['Manager'],['Employee','Manager'],['FinanceReopen']]) assert.equal(canVisit(route,roles),false);
  assert.equal(canVisit(readRoute('/finance'),['Admin','Auditor']),false);
  assert.equal(canVisit(readRoute('/finance'),['Finance']),true);
});

test('All administrative configuration routes require Admin; operational Finance routes remain separate', () => {
  const administration = ['/settings','/imports','/users','/assignments','/delegations','/email-settings',
    '/finance-settings','/erp-settings','/policy-settings','/jobs'];
  for (const path of administration) {
    const route = readRoute(path);
    assert.equal(routePath(route),path);
    for(const role of ['Employee','Manager','Finance','Auditor','FinanceReopen','OcrTrainer'])
      assert.equal(canVisit(route,[role]),false,path+' '+role);
    assert.equal(canVisit(route,['Finance','Admin']),true,path);
    assert.equal(canVisit(route,['Admin']),true,path);
  }
  for(const path of ['/finance','/posting','/cards']) {
    assert.equal(canVisit(readRoute(path),['Finance']),true);
    assert.equal(canVisit(readRoute(path),['Admin']),false);
  }
});
