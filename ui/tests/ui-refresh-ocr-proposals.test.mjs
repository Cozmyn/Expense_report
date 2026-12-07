import test from 'node:test';
import assert from 'node:assert/strict';
import { equivalentOcrValue, reviewableOcrProposals, selectBatchProposals } from '../src/receiptOcrPresentation.mjs';
const a=Object.freeze({page:1,number:8,text:'TOTAL 121.00 RON',values:{amount:['120.00','121.00'],currency:['RON']}});
const b=Object.freeze({page:2,number:8,text:'TOTAL 121.00 RON',values:{amount:['121.00'],currency:['RON']}});
const c=Object.freeze({page:1,number:5,text:'CUI 9000000046',values:{hasCompanyCui:['9000000046'],cui:['9000000046']}});
const lines=Object.freeze([a,b,c]);
const choices=(line,field)=>(line.values[field]||[]).map((value,index)=>({value,index})).filter(x=>field!=='cui'||x.value!=='9000000046');
test('proposals retain exact source page, line and original index without applying or rounding',()=>{
  const results=reviewableOcrProposals(['amount','currency'],{amount:{value:'121.00',page:1},currency:{value:'RON'}},lines,choices,'9000000046','RON');
  assert.equal(results[0].value,'121.00');
  assert.deepEqual(results[0].sources,[{line:a,index:1,value:'121.00'}]);
  assert.equal(results[0].batchSafe,false,'distinct alternatives in the same OCR row remain individual');
  assert.equal(results[1].sources.length,2);
  assert.equal(results[1].batchSafe,false);
  assert.equal(results[1].sources[0].line,a);
  assert.equal(results[1].sources[1].line,b);
  assert.equal(a.values.amount[0],'120.00');
});
test('equivalent amounts retain original server source and precision; unavailable evidence stays unavailable',()=>{
  const result=reviewableOcrProposals(['amount','cui'],{amount:{value:'121,0RON',page:1},cui:{value:'9000000046',page:1}},lines,choices,'9000000046','RON');
  assert.deepEqual(result.map(p=>p.sources.length),[1,0]);
  assert.deepEqual(result[0].sources[0],{line:a,index:1,value:'121.00'});
  assert.equal(result[0].batchSafe,false);
  assert.equal(reviewableOcrProposals(['amount'],{currency:{value:'RON'}},lines,choices).length,0);
});
test('company classification has an explicit matching source only, never inferred absence',()=>{
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:true,page:1}},lines,choices,'9000000046')[0].sources[0].line,c);
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:false,page:1}},lines,choices,'9000000046')[0].sources.length,0);
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:'true',page:1}},lines,choices,undefined)[0].sources.length,0);
});
test('money comparisons are exact decimal equality; no rounding, guessed grouping, foreign currency or partial tokens',()=>{
  for(const [x,y] of [['121,00','121.00'],['121.0','121.00'],['1 234,50RON','1234.5'],['1\u202f234.50','1234,50'],['-121,00','-121.0'],['+00121.00','121']])
    assert.equal(equivalentOcrValue('amount',x,y,'RON'),true,x);
  for(const [x,y] of [['121.01','121.00'],['1,234','1234'],['1.234','1.23'],['1.234,50','1234.50'],['12 34','1234'],['121EUR','121RON'],['TOTAL 121.00','121'],['121.001','121'],['1e2','100'],['-121','121']])
    assert.equal(equivalentOcrValue('amount',x,y,'RON'),false,x);
  assert.equal(equivalentOcrValue('amount','121RON','121',''),false);
  assert.equal(equivalentOcrValue('taxVat:21','21,0','21.00','RON'),true);
});
test('date normalization uses full unambiguous calendar dates, never guesses short years or invalid days',()=>{
  for(const x of ['15.10.2026','15/10/2026','2026-10-15','2026.10.15'])
    assert.equal(equivalentOcrValue('date',x,'2026-10-15'),true,x);
  for(const [x,y] of [['01/02/2026','2026-02-01'],['15.10.26','2026-10-15'],['29.02.2025','2025-02-28'],['31.04.2026','2026-04-30'],['2026-10-16','2026-10-15']])
    assert.equal(equivalentOcrValue('date',x,y),false,x);
  assert.equal(equivalentOcrValue('date','29.02.2024','2024-02-29'),true);
});
test('supplier VAT prefix and document number are not numerically equated',()=>{
  assert.equal(equivalentOcrValue('cui','R0 9000000011','RO9000000011'),true);
  assert.equal(equivalentOcrValue('cui','9000000011','RO9000000011'),false);
  assert.equal(equivalentOcrValue('invoice','001','1'),false);
  assert.equal(equivalentOcrValue('currency','ron','RON'),true);
  assert.equal(equivalentOcrValue('currency','RON EUR','RON'),false);
});
test('bulk includes only unique allowed unconfirmed proposals, preserves original order and indexes',()=>{
  const hints={amount:{value:'121,00',page:2},currency:{value:'RON'},hasCompanyCui:{value:true,page:1},cui:{value:'9000000046',page:1}};
  const proposals=reviewableOcrProposals(['amount','currency','hasCompanyCui','cui'],hints,lines,choices,'9000000046','RON');
  assert.deepEqual(proposals.map(p=>[p.field,p.batchSafe]),[['amount',true],['currency',false],['hasCompanyCui',true],['cui',false]]);
  assert.deepEqual(selectBatchProposals(proposals,()=>false,p=>p.field!=='hasCompanyCui').map(p=>p.field),['amount']);
  assert.deepEqual(selectBatchProposals(proposals,f=>f==='amount',p=>p.field!=='hasCompanyCui'),[]);
  const ambiguous=reviewableOcrProposals(['amount'],{amount:{value:'121.00',page:2,state:'Ambiguous'}},lines,choices,'','RON');
  assert.equal(ambiguous[0].batchSafe,false);
  assert.equal(ambiguous[0].sources.length,1);
});
