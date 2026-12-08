import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ui=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(join(ui,path),'utf8');
const blob=text=>{const bytes=Buffer.from(text);return createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
const sourceFiles=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>
  entry.isDirectory()?sourceFiles(join(dir,entry.name)):
    entry.isFile()&&/\.[cm]?[jt]sx?$/.test(entry.name)?[join(dir,entry.name)]:[]);
test('5B extracted receipt model remains byte-identical and has one implementation',()=>{
  const model=read('src/features/receipts/receiptModel.ts');
  // The initial module commit 808ff05 reconstructed the complete original
  // main.tsx and ReceiptModal.tsx Git blobs; its reconstruction test passed
  // npm test. Pin the extracted module itself so later independent textual
  // moves of unrelated code do not invalidate that proof.
  assert.equal(blob(model),'3573ff77a8fb0ccc2abdc89f7005c5cd7b7f0ee1');
  assert.match(model,/^export function newReceipt\(\)/m);
  assert.match(model,/^export function receiptWithSource\(/m);
  assert.ok(model.split('\n').length<300);
  const all=sourceFiles(join(ui,'src')).map(path=>readFileSync(path,'utf8')).join('\n');
  assert.equal([...all.matchAll(/\bfunction newReceipt\(/g)].length,1);
  assert.equal([...all.matchAll(/\bfunction receiptWithSource\(/g)].length,1);
  assert.equal([...all.matchAll(/\breceiptWithSource\(editing, r, detail\)/g)].length,2);
  assert.match(read('src/ReceiptModal.tsx'),/export \{ newReceipt \} from '\.\/features\/receipts\/receiptModel';/);
});
