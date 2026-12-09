import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const blob=text=>{const bytes=Buffer.from(text);return createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
test('5B receipt source panel preserves the exact original JSX and explicit prop wiring',()=>{
  const panel=read('src/features/receipts/ReceiptSourcePanel.tsx');
  const receipt=read('src/ReceiptModal.tsx');
  const start=panel.indexOf('          {!canMapText && original && !expense.manualEntry && (\n');
  const end=panel.lastIndexOf('  </>);\n}');
  assert.ok(start>=0&&end>start);
  assert.equal(blob(panel.slice(start,end)),'e19f39dcf09e5076c396b1f4153c1c3eac30de7a');
  assert.ok(panel.split('\n').length<300);
  assert.doesNotMatch(panel,/\b(?:useState|useEffect|useRef|useCallback|api)\s*\(/);
  const call=receipt.match(/<ReceiptSourcePanel\s+[\s\S]*?\/>/)?.[0];
  assert.ok(call);
  for(const name of ["canMapText","original","expense","sourceExpanded","SourceExpanded","sourceReturn","t","focusedSource","focusedPage","focusedToken","sourceOpen","showReceiptSource","sourceHighlights","activeScanField","scanRequest","finance","financeReason","ocrFields","companyCui","busy","draftReady","OcrSelecting","getSelectionContext","applyText","FP","FT","proposalHost","proposalHints","isMapped","proposalSlots","proposalCurrency","allowBatchProposal","previewOcrField"])assert.ok(call.includes(name+'={'+name+'}'),name+' is passed unchanged');
  assert.equal([...receipt.matchAll(/<ReceiptSourcePanel\b/g)].length,1);
  assert.doesNotMatch(receipt,/<(?:DocumentViewer|OcrTextPicker)\b/);
});
