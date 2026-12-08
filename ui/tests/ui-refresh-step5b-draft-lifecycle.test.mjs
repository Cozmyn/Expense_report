import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const blob=text=>{const bytes=Buffer.from(text);return createHash('sha1')
  .update('blob '+bytes.length+'\0').update(bytes).digest('hex')};
const moved=[
  {
    "fn": "useReceiptDraftWrites",
    "sha": "1ee009cd34857e3706eb17ca2e0c5007d1729264",
    "first": "  // Crash recovery is opt-in on restore. Never prefer local over server silently.",
    "lines": 60,
    "call": "  const persistDraft = useReceiptDraftWrites({\n    expense, localDraftScope, draftStorageKey, d, taxes, draftReady,\n    modified, latestDraft, lastSaved, draftQueue, draftRevision, draftConflicted,\n    EncryptedBackups, LocalBackupError, DraftSaveFailed, DS, DraftConflictServer, t,\n  });\n"
  },
  {
    "fn": "useReceiptDraftRestore",
    "sha": "31a14551d990a622ea68a37adf283d6c9ec70f31",
    "first": "  useEffect(() => {",
    "lines": 65,
    "call": "  useReceiptDraftRestore({\n    expense, draftStorageKey, d, taxes, draftReady, modified,\n    D, Taxes, DS, lastSaved, draftRevision, DR,\n    saving, draftConflicted, latestDraft, persistDraft, draftTimer, t,\n  });\n"
  },
  {
    "fn": "createReceiptDraftExitHandlers",
    "sha": "f7e7a739a14a510bb980ff2b8272092c4b7d679c",
    "first": "  const requestClose = async (finish: () => void = onClose) => {",
    "lines": 68,
    "call": "  const { requestClose, discardReceipt } = createReceiptDraftExitHandlers({\n    expense, draftStorageKey, localDraftScope, draftReady, busy, ocrSelecting,\n    saving, modified, draftConflicted, DraftError, draftTimer, draftQueue,\n    persistDraft, latestDraft, draftRevision, Submitting, onDiscard, onClose,\n    requestCloseRef, t,\n  });\n"
  }
];
test('5B draft lifecycle preserves exact original blocks and their call positions',()=>{
  const module=read('src/features/receipts/receiptDraftLifecycle.ts');
  const receipt=read('src/ReceiptModal.tsx');
  assert.ok(module.split('\n').length-1<300);
  let previous=-1;
  for(const entry of moved){
    const definition=module.indexOf('export function '+entry.fn+'(');
    assert.ok(definition>=0,entry.fn);
    const start=module.indexOf(entry.first+'\n',definition);
    assert.ok(start>definition,entry.fn+' original block start');
    const body=module.slice(start).split('\n').slice(0,entry.lines).join('\n')+'\n';
    assert.equal(blob(body),entry.sha,entry.fn+' original code');
    const call=receipt.indexOf(entry.call);
    assert.ok(call>previous,entry.fn+' original call order');
    assert.equal(receipt.split(entry.call).length,2);
    previous=call;
  }
  const writes=receipt.indexOf(moved[0].call);
  const focus=receipt.indexOf('const previouslyFocused = document.activeElement instanceof HTMLElement');
  const restore=receipt.indexOf(moved[1].call);
  const rules=receipt.indexOf("'/rules?'");
  const exit=receipt.indexOf(moved[2].call);
  assert.ok(writes<focus&&focus<restore&&restore<rules&&rules<exit,
    'preserve draft/focus/rules/exit order in ReceiptModal');
  assert.doesNotMatch(receipt,/const persistDraft = \(\) =>|const requestClose = async|const discardReceipt = async/);
});
