import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeFieldMessage,passwordProblems} from '../src/formValidation.mjs';
test('native constraints identify the localized frontend field, not a database key',()=>{
  const ro=(a,b)=>a,en=(a,b)=>b;
  assert.equal(nativeFieldMessage({valueMissing:true},{},'Nume complet',ro),'Nume complet: completează acest câmp.');
  assert.equal(nativeFieldMessage({tooShort:true},{minLength:8},'Temporary password',en),'Temporary password: at least 8 characters.');
  assert.equal(nativeFieldMessage({rangeOverflow:true},{max:'100'},'Procent',ro),'Procent: valoarea nu poate depăși 100.');
  assert.equal(passwordProblems('Aa1!abcd',ro),'');
  assert.match(passwordProblems('Aa1!abc',en),/at least 8 characters/);
  assert.match(passwordProblems('abcdefgh',ro),/literă mare.*cifră.*simbol/);
});
