import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  intakeFileKind, intakeFileSize, readIntakeOcr, intakeAttention,
  intakeOcrUnavailable, intakeFileAttention, intakeCounts, receiptZoneForField,
  receiptZoneIssues, ocrLinePages, filterOcrLines
} from '../src/receiptWorkbench.mjs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('chooser and drop share the supported document formats and byte-size display',()=>{
  for(const name of ['a.pdf','A.PDF','a.jpg','a.jpeg','a.png','a.heic','a.heif'])
    assert.ok(intakeFileKind({name,type:''}),name);
  assert.equal(intakeFileKind({name:'scan',type:'application/pdf'}),'pdf');
  assert.equal(intakeFileKind({name:'scan',type:'image/jpeg'}),'image');
  assert.equal(intakeFileKind({name:'a.svg',type:'image/svg+xml'}),null);
  assert.equal(intakeFileKind({name:'a.exe',type:''}),null);
  assert.equal(intakeFileKind(null),null);
  assert.equal(intakeFileSize(0,'en-GB'),'0 B');
  assert.equal(intakeFileSize(1536,'en-GB'),'1.5 KiB');
  assert.equal(intakeFileSize(2*1048576,'en-GB'),'2 MiB');
  assert.equal(intakeFileSize(-1),'—');
  assert.equal(intakeFileSize(NaN),'—');
});
test('intake cards reflect the current server state and malformed data is not success',()=>{
  const make=(scan,state)=>({scan,ocr:JSON.stringify({state})});
  assert.equal(intakeAttention('Rejected',null),'attention');
  assert.equal(intakeAttention('AwaitingCompletion',null),'attention');
  assert.equal(intakeAttention('Pending',{state:'ReviewRequired'}),'processing');
  assert.equal(intakeFileAttention(make('Clean','Pending')),'processing');
  assert.equal(intakeFileAttention(make('Clean','Processing')),'processing');
  assert.equal(intakeFileAttention(make('Clean','ReviewRequired')),'review');
  assert.equal(intakeFileAttention(make('Clean','ManualEntryRequired')),'review');
  assert.equal(intakeFileAttention(make('Clean','PartiallyProcessed')),'attention');
  assert.equal(intakeFileAttention(make('Clean','Failed')),'attention');
  assert.equal(readIntakeOcr('{'),null);
  assert.equal(readIntakeOcr('[]'),null);
  assert.equal(readIntakeOcr('{"state":42}'),null);
  assert.equal(intakeOcrUnavailable({scan:'Clean',ocr:'{'}),true);
  assert.equal(intakeOcrUnavailable(make('Clean','FutureState')),true);
  assert.equal(intakeFileAttention(make('Clean','FutureState')),'attention');
  assert.equal(intakeOcrUnavailable({scan:'Clean',ocr:null}),false);
  assert.deepEqual(intakeCounts([make('Clean','Pending'),make('Clean','ReviewRequired'),
    make('Clean','Failed'),{scan:'Clean',ocr:'{'}]),{attention:2,review:1,processing:1});
  assert.deepEqual(intakeCounts([]),{attention:0,review:0,processing:0});
});
test('section badges count unique existing validation fields, not guessed readiness',()=>{
  assert.equal(receiptZoneForField('country'),'details');
  assert.equal(receiptZoneForField('cui'),'category');
  assert.equal(receiptZoneForField('tax:21'),'description');
  assert.equal(receiptZoneForField('project'),'allocation');
  assert.equal(receiptZoneForField('financeFx'),'finance');
  assert.equal(receiptZoneForField('accounting:mainAccount'),'finance');
  assert.equal(receiptZoneForField('evidence'),'save');
  const fields=[{key:'amount'},{key:'amount'},{key:'date'},{key:'tax:21'},{key:'description'},
    {key:'category'},{key:'costCenter'},{key:'ocrVerified'},{key:'evidence'}];
  assert.deepEqual(receiptZoneIssues(fields),{details:2,category:1,description:2,allocation:1,finance:1,ocr:0,original:0,save:1});
  assert.equal(Object.values(receiptZoneIssues([])).reduce((a,b)=>a+b,0),0);
});
test('OCR search, page filtering and compatible-only preserve original identity and order',()=>{
  const first=Object.freeze({page:3,number:8,text:'TOTAL TVA',values:{amount:['12.00','15.00']}});
  const second=Object.freeze({page:1,number:2,text:'Șosea Națională',values:{}});
  const third=Object.freeze({page:3,number:1,text:'Total 15',values:{amount:['15.00']}});
  const lines=Object.freeze([first,second,third]);
  const compatible=line=>!!line.values.amount?.length;
  assert.deepEqual(ocrLinePages(lines),[1,3]);
  assert.deepEqual(ocrLinePages([{page:0},{page:-1},{page:1.5},{page:NaN},{page:2},{page:2}]),[2]);
  assert.deepEqual(filterOcrLines(lines,'  SOSEA NATIONALA ','',false,compatible),[second]);
  const matches=filterOcrLines(lines,'total','3',true,compatible);
  assert.equal(matches[0],first);assert.equal(matches[1],third);
  assert.deepEqual(first.values.amount,['12.00','15.00']);
  assert.deepEqual(filterOcrLines(lines,'','1',true,compatible),[]);
  assert.deepEqual(filterOcrLines(lines,'absent','',false,compatible),[]);
  assert.deepEqual(filterOcrLines(lines,'','',false,()=>{throw Error('must not classify unfiltered lines')}),lines);
});
test('presentation retains permission gates, original geometry, and the one upload and mapping pipeline',()=>{
  const capture=read('src/CapturePanel.tsx'),receipt=read('src/ReceiptModal.tsx'),viewer=read('src/DocumentViewer.tsx'),ocr=read('src/OcrTextPicker.tsx');
  assert.match(capture,/if \(canChooseFiles\) chooseFiles\(Array.from\(event.dataTransfer.files\)\)/);
  assert.match(capture,/chooseFiles\(selected\);/);
  assert.match(capture,/uploadInFlight.current/);
  assert.match(capture,/!unavailable && ocr/);
  assert.match(receipt,/saveAttempted && finalBlocked && !submitting \? receiptZoneIssues\(missingFields\) : null/);
  assert.match(receipt,/canMapText \? \['ocr' as const\]/);
  assert.match(receipt,/lastFormControl.current/);
  assert.match(ocr,/filterOcrLines\(allLines,search,pageFilter,compatibleOnly,line=>choices\(line\).length>0\)/);
  assert.match(ocr,/page: line.page, line: line.number, valueIndex: index/);
  assert.match(ocr,/queue.current = queue.current.then/);
  assert.match(viewer,/if\(crop \|\| event.target!==event.currentTarget/);
  assert.match(viewer,/onRegionSelect\?\.\(selected\)/);
  const css=read('src/styles/receipt-workbench-v2.css');
  assert.doesNotMatch(css,/\.document-image-stage\s*\{|\.receipt-save-footer\s*\{/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/forced-colors:active/);
  assert.match(read('src/main.tsx'),/import '\.\/styles\/receipt-workbench-v2.css'/);
});
