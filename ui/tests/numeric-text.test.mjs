import test from 'node:test';
import assert from 'node:assert/strict';
import { numericTextError } from '../src/numericText.mjs';
test('plain decimal text requires dot, never exponent, comma or separators',()=>{
  for(const s of ['0','123','12.50','-12.5','0.000000000001']) assert.equal(numericTextError(s,{step:'any',required:true}),null,s);
  for(const s of ['','1,25','1 234.00','1e3','1.','-','NaN','Infinity','+5','12a']) assert.notEqual(numericTextError(s,{step:'any',required:true}),null,s);
});
test('numeric constraints preserve minimum, maximum, integer counts and exact decimal steps',()=>{
  assert.equal(numericTextError('12.30',{step:'0.01'}),null);
  assert.equal(numericTextError('12.301',{step:'0.01'}),'step');
  assert.equal(numericTextError('3',{min:1,max:50}),null);
  assert.equal(numericTextError('3.5',{min:1,max:50}),'step');
  assert.equal(numericTextError('0',{min:1,max:50}),'min');
  assert.equal(numericTextError('51',{min:1,max:50}),'max');
  assert.equal(numericTextError('',{step:'any'}),null);
});
