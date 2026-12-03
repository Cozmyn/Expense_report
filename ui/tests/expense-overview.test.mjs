import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalCounts, expenseCurrencyTotals, personalOverviewReports, canSeeFinanceOverview, financeOverviewTotals } from '../src/expenseOverview.mjs';
test('employee who is also manager sees own submitted reports independently of approval authority', () => {
  const reports = [
    {employeeId:'me',state:'MANAGER_REVIEW',canApprove:false},
    {employeeId:'me',state:'REAPPROVAL_REQUIRED',canApprove:false},
    {employeeId:'other',state:'MANAGER_REVIEW',canApprove:true},
    {employeeId:'other',state:'MANAGER_REVIEW',canApprove:false},
    {employeeId:'me',state:'FINANCE_REVIEW',canApprove:false},
    {employeeId:'me',state:'DRAFT',canApprove:false},
  ];
  assert.deepEqual(approvalCounts(reports,'me'), {own:2,actionable:1,visible:4});
  assert.deepEqual(approvalCounts([{employeeId:'me',state:'MANAGER_REVIEW',canApprove:false}],'me'), {own:1,actionable:0,visible:1});
});
test('original receipt totals preserve exact decimals, credits and currencies', () => {
  const lines = [['RON','6.50'],['RON','4.58'],['RON','16.52'],['EUR','10.00'],['EUR','-1.10']].map(([currency,amount])=>({data:{currency,amount}}));
  assert.deepEqual({...expenseCurrencyTotals(lines)}, {RON:'27.60',EUR:'8.90'});
});

test('personal overview uses own reports plus only the server-authorized approvals for managers', () => {
  const rows=[
    {id:'own',employeeId:'me',state:'DRAFT',canApprove:false},
    {id:'pending',employeeId:'other',state:'MANAGER_REVIEW',canApprove:true},
    {id:'delegated',employeeId:'third',state:'REAPPROVAL_REQUIRED',canApprove:true},
    {id:'historical',employeeId:'other',state:'POSTED',canApprove:false},
    {id:'unassigned',employeeId:'other',state:'MANAGER_REVIEW',canApprove:false}
  ];
  assert.deepEqual(personalOverviewReports(rows,'me',['Employee']).map(r=>r.id),['own']);
  assert.deepEqual(personalOverviewReports(rows,'me',['Employee','Manager']).map(r=>r.id),['own','pending','delegated']);
  assert.deepEqual(personalOverviewReports(rows,'me',['Employee','Finance','Admin']).map(r=>r.id),['own']);
  assert.deepEqual(personalOverviewReports(rows,'me',['Manager','Finance']).map(r=>r.id),['own','pending','delegated']);
  for (const role of ['Finance','Admin','Auditor']) assert.equal(canSeeFinanceOverview([role]),true);
  assert.equal(canSeeFinanceOverview(['Employee','Manager']),false);
});
test('global Finance groups all states, keeps zero states, and sums exact decimal values', () => {
  const known=['DRAFT','MANAGER_REVIEW','REAPPROVAL_REQUIRED','FINANCE_REVIEW','FINANCE_CORRECTION','READY_FOR_ERP','ERP_EXPORTED','POSTED','CLOSED'];
  const rows=[{state:'DRAFT',total:'0.00'},{state:'MANAGER_REVIEW',total:'0.10'},{state:'REAPPROVAL_REQUIRED',total:'0.20'},{state:'FINANCE_REVIEW',total:'20.30'},{state:'ERP_EXPORTED',total:'10.00'},{state:'CLOSED',total:'-1.10'},{state:'NEW_STATE',total:'0.05'}];
  const result=financeOverviewTotals(rows,known);
  assert.equal(result.count,7);assert.equal(result.amount,'29.55');
  assert.equal(result.manager,2);assert.equal(result.finance,1);assert.equal(result.erp,1);assert.equal(result.completed,1);
  assert.deepEqual(result.states.find(s=>s.state==='READY_FOR_ERP'),{state:'READY_FOR_ERP',count:0,amount:'0'});
  assert.deepEqual(result.states.find(s=>s.state==='__other__'),{state:'__other__',count:1,amount:'0.05'});
  assert.equal(result.states.reduce((n,s)=>n+s.count,0),result.count);
});
