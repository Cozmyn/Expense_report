import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const receipt = readFileSync(new URL('../src/ReceiptModal.tsx', import.meta.url), 'utf8');

test('counted receipt preview labels OCR-filled and manual slots separately', () => {
  assert.match(receipt, /receipt-prefill-badge/);
  assert.match(receipt, /Precompletat de OCR/);
  assert.match(receipt, /Bon de completat manual/);
  assert.match(receipt, /Object\.keys\(expense\.ocrCandidate\?\.fields \|\| \{\}\)\.length > 0/);
});
