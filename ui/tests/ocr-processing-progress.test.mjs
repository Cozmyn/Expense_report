import test from 'node:test';
import assert from 'node:assert/strict';
import { ocrProcessingProgress } from '../src/ocrProcessingProgress.mjs';

test('milestones only advance from actual security and OCR states', () => {
  const cases = [
    ['Pending',null,0,'Scanning'],
    ['Clean',{state:'Pending'},1,'Queued'],
    ['Clean',{state:'Processing',stage:'Normalizing',totalPages:0},1,'Normalizing'],
    ['Clean',{state:'Processing',stage:'Rendering',totalPages:3,completedPages:0},2,'Rendering'],
    ['Clean',{state:'Processing',stage:'Extracting',totalPages:3,completedPages:0},2,'Extracting'],
    ['Clean',{state:'Processing',stage:'Extracting',totalPages:3,completedPages:2},2,'Extracting'],
    ['Clean',{state:'Processing',stage:'Extracting',totalPages:3,completedPages:3},3,'Extracting'],
    ['Clean',{state:'Processing',stage:'Validating',totalPages:3,completedPages:3},3,'Validating'],
    ['Clean',{state:'ReviewRequired'},4,'ReviewRequired'],
    ['Clean',{state:'ManualEntryRequired'},4,'ManualEntryRequired'],
    ['Clean',{state:'PartiallyProcessed'},4,'PartiallyProcessed'],
  ];
  for (const [scan,ocr,completed,stage] of cases) {
    const actual=ocrProcessingProgress(scan,ocr);
    assert.equal(actual.completed,completed,stage);
    assert.equal(actual.stage,stage);
  }
});
test('single-page requests never invent intra-page progress', () => {
  const state={state:'Processing',stage:'Extracting',totalPages:1,completedPages:0,failedPages:0};
  for(let n=0;n<100;n++) {
    assert.equal(ocrProcessingProgress('Clean',state).completed,2);
    assert.equal(ocrProcessingProgress('Clean',state).completedPages,0);
  }
  assert.equal(ocrProcessingProgress('Clean',{...state,completedPages:1}).completed,3);
  assert.equal(ocrProcessingProgress('Clean',{state:'ReviewRequired'}).completed,4);
});
test('reported page totals and failures are bounded; rejected and failed do not claim completion', () => {
  assert.deepEqual(ocrProcessingProgress('Clean',{state:'Processing',stage:'Extracting',totalPages:5,completedPages:2,failedPages:1}),
    {stage:'Extracting',completed:2,totalPages:5,completedPages:2,failedPages:1});
  assert.equal(ocrProcessingProgress('Clean',{state:'Processing',stage:'Extracting',totalPages:3,completedPages:9,failedPages:9}).completedPages,3);
  assert.equal(ocrProcessingProgress('Clean',{state:'Failed'}).completed,1);
  assert.equal(ocrProcessingProgress('Rejected',null).completed,0);
  assert.equal(ocrProcessingProgress('AwaitingCompletion',null),null);
  assert.equal(ocrProcessingProgress('Clean',{state:'Processing',stage:'Extracting'}).completedPages,0);
});
