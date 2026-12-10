import test from 'node:test';
import assert from 'node:assert/strict';
import { add, sub, sum, formatMoney, compare, minimum, receiptVatPreview } from '../src/decimal.mjs';
test('Exact financial sums preserve cents beyond JavaScript integer precision', () => {
  assert.equal(add('9007199254740993.01', '0.02'), '9007199254740993.03');
  assert.equal(sum(['0.1', '0.2']), '0.3');
  assert.equal(sub('-1.01', '-0.01'), '-1.00');
  assert.equal(compare('9007199254740993', '9007199254740992'), 1);
  assert.equal(minimum('-1.01', '-1.00'), '-1.01');
});
test('RO and EN formatting remains exact and handles signed rounding', () => {
  assert.equal(formatMoney('1234.565'), '1.234,57');
  assert.equal(formatMoney('-1234.565', 'en-GB'), '-1,234.57');
  assert.equal(formatMoney('9007199254740993.01'), '9.007.199.254.740.993,01');
  assert.throws(() => add('1e3', '1'));
});
test('Finance rate master JSON preserves exact decimal lexemes', async () => {
  const { masterJson } = await import('../src/decimal.mjs');
  assert.equal(
    masterJson({ ronRate: '5.123456789012', active: true }),
    '{"ronRate":5.123456789012,"active":true}',
  );
});
test('Legacy snapshot money tokens remain exact while counts retain numeric types', async () => {
  const { parseFinancialJson } = await import('../src/decimal.mjs');
  const result = parseFinancialJson(
    '{"version":3,"amount":9007199254740993.01,"taxes":[{"base":0.10,"vat":0.02}],"description":"quoted \\\"amount\\\":123","active":true}',
  );
  assert.equal(result.version, 3);
  assert.equal(parseFinancialJson('{"page":1,"versions":[],"total":0}').total, 0);
  assert.equal(result.amount, '9007199254740993.01');
  assert.equal(result.taxes[0].base, '0.10');
  assert.equal(result.description, 'quoted "amount":123');
  assert.equal(result.active, true);
  assert.throws(() => parseFinancialJson('{"amount":1e3}'));
  assert.equal(
    Object.getPrototypeOf(parseFinancialJson('{"__proto__":{"x":true}}')),
    Object.prototype,
  );
});

test('VAT entry preview reconstructs gross without accounting mapping IDs', () => {
  const result = receiptVatPreview([{pct:0,vat:'0'},{pct:11,vat:'11'},{pct:21,vat:'21'}], '232', false);
  assert.deepEqual(result.bases, {0:'0.00',11:'100.00',21:'100.00'});
  assert.equal(result.reconstructed, '232.00');
  assert.equal(result.difference, '0.00');
  assert.equal(receiptVatPreview([{pct:21,vat:'1.00'}], '5.76', false).bases[21], '4.76');
  assert.equal(receiptVatPreview([{pct:21,vat:'-1.00'}], '-5.76', false).bases[21], '-4.76');
  assert.equal(receiptVatPreview([{pct:21,vat:'21'}], '', false).bases[21], '100.00');
});
test('VAT zero-rate residual requires explicit confirmation and cannot conceal a mismatch', () => {
  const rows = [{pct:0,vat:'0'},{pct:11,vat:'11'},{pct:21,vat:'21'}];
  assert.equal(receiptVatPreview(rows, '282', false).difference, '-50.00');
  const zero = receiptVatPreview(rows, '282', true);
  assert.equal(zero.bases[0], '50.00');
  assert.equal(zero.difference, '0.00');
  const invalid = receiptVatPreview(rows, '200', true);
  assert.equal(invalid.bases[0], null);
  assert.equal(invalid.zeroInvalid, true);
  assert.equal(invalid.difference, '32.00');
  const partial = receiptVatPreview([{pct:11,vat:''},{pct:21,vat:'21'}], '232', false);
  assert.equal(partial.bases[11], null);
  assert.equal(partial.bases[21], '100.00');
  assert.equal(partial.difference, null);
  const negative = receiptVatPreview([{pct:21,vat:'-21'}], '-171', true);
  assert.equal(negative.bases[0], '-50.00');
  assert.equal(negative.difference, '0.00');
});
