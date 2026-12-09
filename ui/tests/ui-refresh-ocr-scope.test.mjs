import test from 'node:test';
import assert from 'node:assert/strict';
import { policy,validateOcrScope,unexpectedScopePaths,matchesOcrBlob } from '../e2e/ui-refresh-git.mjs';

const path='server/DocumentOrientation.cs';
const hash='a'.repeat(40);
const scope={schemaVersion:1,baselineCommit:'6be517e031e9ba11ebe13c2f930db7513cce444d',blobs:{[path]:hash}};
const ui=new Set(['ui/src/main.tsx','ui/src/api.ts']);

test('legacy UI allowlist and invariant checks stay strict without OCR exceptions',()=>{
  const changed=['ui/src/main.tsx','ui/src/api.ts','ui/src/unknown.ts',path,'server/Domain.cs'];
  assert.deepEqual(unexpectedScopePaths(changed,ui,validateOcrScope(undefined)),
    ['ui/src/api.ts','ui/src/unknown.ts',path,'server/Domain.cs']);
});

test('only an exact authorized OCR path and matching blob can enter CI',()=>{
  const changed=[path,'server/DocumentExtraction.cs','server/Finance.cs','server/Migrations/001.sql','ui/src/api.ts'];
  const blobs=validateOcrScope(scope);
  assert.deepEqual(unexpectedScopePaths(changed,ui,blobs,(p,h)=>p===path&&h===hash),changed.slice(1));
  assert.deepEqual(unexpectedScopePaths(changed,ui,blobs,()=>false),changed);
  assert.deepEqual(unexpectedScopePaths(['server/Domain.cs'],ui,new Map([['server/Domain.cs',hash]]),()=>true),['server/Domain.cs']);
});

test('invalid manifests never authorize wildcards, protected paths, or mutable references',()=>{
  for(const name of ['server/*','server/Finance.cs','server/Domain.cs','server/Migrations/001.sql','ui/src/api.ts','../server/DocumentOrientation.cs'])
    assert.throws(()=>validateOcrScope({...scope,blobs:{[name]:hash}}),/Unapproved OCR/);
  assert.throws(()=>validateOcrScope({...scope,blobs:{[path]:'main'}}),/Unapproved OCR/);
  assert.throws(()=>validateOcrScope({...scope,baselineCommit:'main'}),/Exact versioned/);
  assert.throws(()=>validateOcrScope({...scope,schemaVersion:2}),/Exact versioned/);
  assert.throws(()=>validateOcrScope({...scope,blobs:[]}),/Exact versioned/);
});

test('each configured OCR exception binds an exact clean committed blob',()=>{
  const blobs=validateOcrScope(policy.ocrScope);
  assert.ok(blobs.size>0);
  for(const [p,h] of blobs){
    assert.equal(matchesOcrBlob(p,h),true,p);
    const wrong=(h[0]==='0'?'1':'0')+h.slice(1);
    assert.equal(matchesOcrBlob(p,wrong),false,p+' altered blob');
  }
  assert.equal(matchesOcrBlob('server/Domain.cs',hash),false);
});
