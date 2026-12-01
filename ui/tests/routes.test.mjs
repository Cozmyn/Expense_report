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
