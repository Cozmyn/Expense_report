import test from 'node:test';
import assert from 'node:assert/strict';
import { readRoute, routePath, canVisit } from '../src/routes.mjs';
import { workspaceEntries, workspaceEntry, workspaceParent, accessibleWorkspaceEntries,
  relatedWorkspaceEntries, financeWorkspaceIds, financeSettingsIds, administrationGroups,
  workspaceMatches, workspaceTextMatches, workspacePageWindow } from '../src/workspaceCatalog.mjs';

const adminRoutes=['administration','employee-import','cost-centre-owners','finance-currency','finance-vehicles','finance-tax','notification-rules','erp-acceptance','ocr-templates'];
const financeRoutes=['finance-suppliers','card-exceptions'];
test('Dedicated destinations keep the exact pre-existing capability boundary',()=>{
  for(const [routes,allowed] of [[adminRoutes,'Admin'],[financeRoutes,'Finance']]){
    for(const id of routes){
      assert.equal(routePath(readRoute('/'+id)),'/'+id);
      for(const role of ['Admin','Finance','Auditor','Manager','Employee','FinanceReopen','OcrTrainer'])
        assert.equal(canVisit(readRoute('/'+id),[role]),role===allowed,id+' '+role);
      assert.equal(canVisit(readRoute('/'+id),[]),false);
      assert.ok(workspaceEntry(id));
    }
  }
});
test('Every destination and parent has a valid route; administration tasks are complete and unique',()=>{
  assert.equal(new Set(workspaceEntries.map(x=>x.id)).size,workspaceEntries.length);
  for(const entry of workspaceEntries){
    assert.equal(routePath({page:entry.id}),'/'+entry.id);
    assert.equal(routePath({page:workspaceParent(entry.id)}),'/'+entry.parent);
    assert.ok(entry.label.every(Boolean)&&entry.description.every(Boolean));
  }
  const ids=administrationGroups.flatMap(group=>group.ids);
  assert.equal(new Set(ids).size,ids.length);
  for(const id of [...adminRoutes.filter(id=>id!=='administration'),'users','settings','imports','assignments','delegations','jobs','finance-settings','erp-settings','email-settings','audit','finance-overview','policy-settings'])
    assert.ok(ids.includes(id),id);
  assert.deepEqual(accessibleWorkspaceEntries(ids,['Admin']).map(x=>x.id),ids);
  assert.deepEqual(accessibleWorkspaceEntries(ids,['Employee']),[]);
  assert.deepEqual(financeSettingsIds,['finance-currency','finance-vehicles','finance-tax']);
});
test('Context navigation never adds unauthorized destinations',()=>{
  for(const role of ['Admin','Finance','Auditor','Manager','Employee','FinanceReopen','OcrTrainer'])
    for(const {id} of workspaceEntries)
      assert.ok(relatedWorkspaceEntries(id,[role]).every(x=>canVisit({page:x.id},[role])));
  assert.deepEqual(relatedWorkspaceEntries('audit',['Auditor']),[]);
  assert.deepEqual(relatedWorkspaceEntries('finance-overview',['Admin']),[]);
  assert.deepEqual(relatedWorkspaceEntries('finance',['Finance']).map(x=>x.id),financeWorkspaceIds);
  assert.deepEqual(relatedWorkspaceEntries('finance-tax',['Admin']).map(x=>x.id),['finance-settings',...financeSettingsIds]);
});
test('Local matching accepts bilingual words and diacritics without changing the source',()=>{
  assert.equal(workspaceMatches(workspaceEntry('finance-vehicles'),'deductibilitate auto'),true);
  assert.equal(workspaceMatches(workspaceEntry('finance-vehicles'),'vehicle DEDUCTIBILITY'),true);
  assert.equal(workspaceMatches(workspaceEntry('notification-rules'),'reguli inexistente'),false);
  assert.equal(workspaceMatches(workspaceEntry('notification-rules'),'reguli notificare'),true);
  assert.equal(workspaceMatches(workspaceEntry('finance-vehicles'),'random missing'),false);
  assert.equal(workspaceTextMatches(['Ștefan','Centru București'],'bucuresti stefan'),true);
  assert.equal(workspaceTextMatches([null,undefined,1234],'1234'),true);
  assert.equal(workspaceTextMatches(['abc'],'abc absent'),false);
});
test('Paging preserves every row, ordering, identity and handles shrinking results',()=>{
  const rows=Array.from({length:63},(_,i)=>({id:i}));
  assert.deepEqual([0,1,2].flatMap(p=>workspacePageWindow(rows,p).rows),rows);
  assert.equal(workspacePageWindow(rows,1).rows[0],rows[25]);
  assert.deepEqual(workspacePageWindow([],99),{page:0,pages:1,start:0,end:0,rows:[],total:0});
  assert.equal(workspacePageWindow(rows,999).page,2);
  assert.equal(workspacePageWindow(rows,-1).page,0);
  assert.equal(workspacePageWindow(rows,NaN).page,0);
  assert.equal(workspacePageWindow(rows,0,0).rows.length,25);
  assert.deepEqual(workspacePageWindow(rows.slice(0,4),2).rows,rows.slice(0,4));
});
