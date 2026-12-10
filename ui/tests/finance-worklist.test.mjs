import test from 'node:test';
import assert from 'node:assert/strict';
import { financeBucket, financeInView, financeFilter, financeTotals, financeCsvCell } from '../src/financeWorklist.mjs';
const rows=[
  {id:'review',state:'FINANCE_REVIEW',created:'2025-01-01',personal:'10.01',total:'10.01'},
  {id:'correction',state:'FINANCE_CORRECTION',created:'2025-01-01',total:'1.00'},
  {id:'ready',state:'READY_FOR_ERP',personal:'20.00',total:'20.00'},
  {id:'exported',state:'ERP_EXPORTED',personal:'40.00',total:'40.00'},
  {id:'candidate',state:'POSTED',paymentCandidate:true,personal:'10.02',card:'500.00',total:'510.02'},
  {id:'card',state:'POSTED',paymentCandidate:false,personal:'0.00',total:'70.00'},
  {id:'unverified',state:'POSTED',paymentCandidate:false,personal:'70.00'},
  {id:'closed',state:'CLOSED',paymentCandidate:true,personal:'100.00',closedAt:'2026-03-01'},
  {id:'rejected',state:'REJECTED',updated:'2026-03-10'},
  {id:'draft',state:'DRAFT',paymentCandidate:true,personal:'500.00'},
  {id:'manager',state:'MANAGER_REVIEW'},
];
test('Finance shows only actionable work by default and separates archive and waiting',()=>{
  assert.deepEqual(rows.filter(r=>financeInView(r,'active')).map(r=>r.id),['review','correction','ready','exported','candidate','card','unverified']);
  assert.deepEqual(rows.filter(r=>financeInView(r,'archive')).map(r=>r.id),['closed','rejected']);
  assert.deepEqual(rows.filter(r=>financeInView(r,'waiting')).map(r=>r.id),['draft','manager']);
});
test('Reimbursement list requires posted, open, current confirmed posting metadata and positive personal amount',()=>{
  assert.deepEqual(rows.filter(r=>financeBucket(r)==='payment').map(r=>r.id),['candidate']);
  assert.equal(financeBucket({state:'POSTED',paymentCandidate:true,personal:'0.00'}),'finish');
  assert.equal(financeTotals(rows).payment,'10.02');
});
test('Archive uses closure date; active backlog is not lost by start date',()=>{
  assert.deepEqual(financeFilter(rows,'archive',{from:'2026-03-01',to:'2026-03-05'}).map(r=>r.id),['closed']);
  assert.ok(financeFilter(rows,'active',{from:'2026-03-01',to:'2026-03-05'}).some(r=>r.id==='review'));
  assert.deepEqual(financeFilter(rows,'archive',{from:'2026-04-01',to:'2026-03-01'}),[]);
});
test('Exports retain exact decimals and neutralise spreadsheet formulas in text',()=>{
  assert.equal(financeCsvCell('-123.45',true),'-123.45');
  assert.equal(financeCsvCell("  =1+1"), "\"\x27  =1+1\"");
  assert.equal(financeCsvCell('a"b'),'"a""b"');
});
