import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const blob=text=>{const bytes=Buffer.from(text);return createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
test('5B receipt model is a textual move, preserving both original source blobs',()=>{
  const model=read('src/features/receipts/receiptModel.ts');
  const prefix='type Any = Record<string, any>;\n\n';
  assert.ok(model.startsWith(prefix));
  const split=model.indexOf('\nexport function receiptWithSource(');
  assert.ok(split>prefix.length);
  const fresh=model.slice(prefix.length,split);
  const source=model.slice(split+1).replace(/^export /,'');
  assert.match(fresh,/^export function newReceipt\(\)/);
  assert.match(source,/^function receiptWithSource\(/);
  const main=read('src/main.tsx').replace("import { receiptWithSource } from './features/receipts/receiptModel';\n",'')
    .replace('function ReportDetail({',source+'function ReportDetail({');
  const receipt=read('src/ReceiptModal.tsx').replace("export { newReceipt } from './features/receipts/receiptModel';\n",fresh);
  assert.equal(blob(main),'affd75fe8276e51b7f9dd86d8b507813596bc75c');
  assert.equal(blob(receipt),'4808dd43a32fc142375591250a08ae3a4ef178c2');
  assert.ok(model.split('\n').length<300);
});
