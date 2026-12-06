import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewableOcrProposals } from '../src/receiptOcrPresentation.mjs';
const a=Object.freeze({page:1,number:8,text:'TOTAL 121.00 RON',values:{amount:['120.00','121.00'],currency:['RON']}});
const b=Object.freeze({page:2,number:8,text:'TOTAL 121.00 RON',values:{amount:['121.00'],currency:['RON']}});
const c=Object.freeze({page:1,number:5,text:'CUI 9000000046',values:{hasCompanyCui:['9000000046'],cui:['9000000046']}});
const lines=Object.freeze([a,b,c]);
const choices=(line,field)=>(line.values[field]||[]).map((value,index)=>({value,index})).filter(x=>field!=='cui'||x.value!=='9000000046');
test('proposals retain exact source page, line and original index without applying or rounding',()=>{
  const results=reviewableOcrProposals(['amount','currency'],{amount:{value:'121.00',page:1},currency:{value:'RON'}},lines,choices,'9000000046');
  assert.equal(results[0].value,'121.00');
  assert.deepEqual(results[0].sources,[{line:a,index:1,value:'121.00'}]);
  assert.equal(results[1].sources.length,2);
  assert.equal(results[1].sources[0].line,a);
  assert.equal(results[1].sources[1].line,b);
  assert.equal(a.values.amount[0],'120.00');
});
test('ambiguous and unavailable evidence is never silently selected or invented',()=>{
  const result=reviewableOcrProposals(['amount','cui'],{amount:{value:'121.0',page:1},cui:{value:'9000000046',page:1}},lines,choices,'9000000046');
  assert.deepEqual(result.map(p=>p.sources.length),[0,0]);
  assert.equal(reviewableOcrProposals(['amount'],{currency:{value:'RON'}},lines,choices).length,0);
});
test('company classification has an explicit matching source only, never inferred absence',()=>{
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:true,page:1}},lines,choices,'9000000046')[0].sources[0].line,c);
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:false,page:1}},lines,choices,'9000000046')[0].sources.length,0);
  assert.equal(reviewableOcrProposals(['hasCompanyCui'],{hasCompanyCui:{value:'true',page:1}},lines,choices,undefined)[0].sources.length,0);
});
