import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalCounts, expenseCurrencyTotals } from '../src/expenseOverview.mjs';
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
