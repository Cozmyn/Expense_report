import test from 'node:test';
import assert from 'node:assert/strict';
import { draftVatRows, draftVatRate, UNMAPPED_VAT_ID } from '../src/receiptDraftTaxes.mjs';
import { correctionIssue, receiptCui, ocrReceiptCui } from '../src/ocrCorrection.mjs';
test('Incomplete OCR draft never serializes an empty GUID or loses the printed rate', () => {
  const mapped = 'e4d341e2-7637-4e31-b9f2-4c5ea890bcab';
  const rows = draftVatRows([
    {pct:21, rateId:'', vat:'21.00', state:3},
    {pct:11, rateId:mapped, vat:'11.00', state:3},
  ], () => '100.00');
  assert.deepEqual(rows[0], {rateId:UNMAPPED_VAT_ID, printedRate:21, base:'100.00', vat:'21.00', state:3});
  assert.deepEqual(rows[1], {rateId:mapped, base:'100.00', vat:'11.00', state:3});
  assert.equal(draftVatRate(JSON.parse(JSON.stringify(rows[0])), []), 21);
  assert.equal(draftVatRate(rows[1], [{id:mapped, json:'{"rate":11}'}]), 11);
});
test('Obvious invalid OCR corrections are rejected locally without requiring a request', () => {
  assert.equal(correctionIssue('cui','RO 9000000046','9000000046'),'company');
  assert.equal(correctionIssue('cui','18546294','9000000046'),null);
  assert.equal(correctionIssue('date','31.02.2026'),'date');
  assert.equal(correctionIssue('date','1 / 2 / 26'),null);
  assert.equal(correctionIssue('date','29.02.2024'),null);
  assert.equal(correctionIssue('amount','TOTAL 121,00'),'amount');
  assert.equal(correctionIssue('amount','1 234,50'),null);
  assert.equal(correctionIssue('taxVat:21','2.10'),null);
  assert.equal(correctionIssue('currency','lei'),null);
});

test('supplier CUI accepts printed RO prefix, spaces and arbitrary digit counts', () => {
  for (const value of ['RO1', 'RO 123456789012345', 'ro\u00a018546295', '1', '123456789012345']) {
    assert.equal(correctionIssue('cui', value), null);
  }
  assert.equal(receiptCui(' RO 123456789012345 '), 'RO123456789012345');
  assert.equal(receiptCui('ro\u202f1'), 'RO1');
  for (const value of ['', 'RO', 'RO 12A', '12 34', 'RO 123.45', 'DE123']) {
    assert.equal(correctionIssue('cui', value), 'cui');
  }
  assert.equal(correctionIssue('cui', 'RO 9000000046', '9000000046'), 'company');
});

test('OCR R0 prefix is corrected without modifying digits or accepting other OCR errors', () => {
  for (const [raw, expected] of [['R018546294','RO18546294'], ['r0 1','RO1'], ['R0 000123','RO000123'], ['R0 123456789012345','RO123456789012345'], ['000123','000123']]) {
    assert.equal(ocrReceiptCui(raw), expected);
    assert.equal(correctionIssue('cui',raw), null);
  }
  for (const raw of ['R0', 'R0 12A', 'RO12O34', 'R0 12 34']) {
    assert.equal(ocrReceiptCui(raw), null);
    assert.equal(correctionIssue('cui',raw), 'cui');
  }
  assert.equal(receiptCui('R0 18546294'), null);
  assert.equal(correctionIssue('cui','R0 9000000046','9000000046'),'company');
});
