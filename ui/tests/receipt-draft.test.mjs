import test from 'node:test';
import assert from 'node:assert/strict';
import { draftVatRows, draftVatRate, UNMAPPED_VAT_ID } from '../src/receiptDraftTaxes.mjs';
import { correctionIssue } from '../src/ocrCorrection.mjs';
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
