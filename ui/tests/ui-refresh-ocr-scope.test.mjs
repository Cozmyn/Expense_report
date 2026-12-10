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

// The Docker UI build copies only ui/ and server/Legal/legal-content.json.
// These unit tests exercise the real verifier with a deterministic command
// runner; the existing Playwright source-scope tests verify the actual Git tree.
function gitFixture(p,h,{mode='100644',kind='blob',missing=false,dirty=false,unavailable=false}={}){
  const calls=[];
  const run=(args,options)=>{
    calls.push({args,options});
    if(unavailable)throw Error('Git unavailable');
    if(args[0]==='ls-tree')return missing?'':mode+' '+kind+' '+h+'\t'+p+'\n';
    if(args[0]==='diff'){
      if(dirty)throw Error('Modified file');
      return '';
    }
    throw Error('Unexpected Git command');
  };
  return {run,calls};
}

test('every configured OCR pin requires the exact clean regular-file blob',()=>{
  const blobs=validateOcrScope(policy.ocrScope);
  assert.ok(blobs.size>0);
  for(const [p,h] of blobs){
    const fixture=gitFixture(p,h);
    assert.equal(matchesOcrBlob(p,h,fixture.run),true,p);
    assert.deepEqual(fixture.calls,[
      {args:['ls-tree','HEAD','--',p],options:{encoding:'utf8'}},
      {args:['diff','--quiet','--no-ext-diff','HEAD','--',p],options:{stdio:'ignore'}},
    ]);
    const wrong=(h[0]==='0'?'1':'0')+h.slice(1);
    assert.equal(matchesOcrBlob(p,wrong,gitFixture(p,h).run),false,p+' altered blob');
  }
});

test('missing files, dirty files, invalid modes and unavailable Git fail closed',()=>{
  for(const options of [{missing:true},{dirty:true},{mode:'100755'},{mode:'120000'},{kind:'tree'},{unavailable:true}]){
    assert.equal(matchesOcrBlob(path,hash,gitFixture(path,hash,options).run),false,JSON.stringify(options));
  }
  const fixture=gitFixture(path,hash);
  assert.equal(matchesOcrBlob('server/Domain.cs',hash,fixture.run),false);
  assert.equal(matchesOcrBlob(path,'main',fixture.run),false);
  assert.equal(fixture.calls.length,0);
});

test('a configured pin is checked even when omitted from a historical diff',()=>{
  const blobs=validateOcrScope(scope);
  assert.deepEqual(unexpectedScopePaths([],ui,blobs,()=>false),[path]);
  assert.deepEqual(unexpectedScopePaths([],ui,blobs,()=>true),[]);
});
