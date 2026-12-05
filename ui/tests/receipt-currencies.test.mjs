import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptCurrencyOptions } from '../src/receiptCurrencies.mjs';

test('all receipt users can choose common and recognized currencies without configured FX', () => {
  const codes=receiptCurrencyOptions([], '', ['AED','USD','EUR','ZAR']);
  assert.deepEqual(codes.slice(0,6), ['RON','EUR','DKK','SEK','MDL','TRY']);
  assert.ok(codes.includes('AED'));
  assert.ok(codes.includes('ZAR'));
  assert.equal(new Set(codes).size,codes.length);
});
test('preserve configured and historical OCR currency codes, never malformed values', () => {
  const masters=[
    {kind:'fx',active:true,code:'XPF'},
    {kind:'fx',active:false,code:'OLD'},
    {kind:'fx',active:true,code:'BAD CODE'},
    {kind:'expenseTypes',active:true,code:'ZZZ'},
  ];
  const codes=receiptCurrencyOptions(masters,'OLD',['EUR','EUR','xy','CAD']);
  assert.ok(codes.includes('XPF'));
  assert.ok(codes.includes('OLD'));
  assert.ok(!codes.includes('BAD CODE'));
  assert.ok(!codes.includes('ZZZ'));
  assert.ok(codes.every(code=>/^[A-Z]{3}$/.test(code)));
  assert.equal(new Set(codes).size,codes.length);
});
