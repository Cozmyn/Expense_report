import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../src/'+name, import.meta.url),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
test('all UI stylesheets use a shared readable typography scale',()=>{
  const base=read('style.css');
  const workspace=read('workspace.css');
  assert.match(base,/--font-secondary:\s*1rem\b/);
  assert.match(base,/--font-ui:\s*1\.0625rem\b/);
  assert.match(base,/--font-body:\s*1\.125rem\b/);
  assert.match(workspace,/html\s*\{\s*font-size:\s*100%/);
  for(const [name,css] of [['style.css',base],['workspace.css',workspace]]){
    const smallRules=[...css.matchAll(/\bfont-size\s*:\s*(\d+(?:\.\d+)?)px\b/g)].filter(m=>Number(m[1])<16);
    const smallShorthand=[...css.matchAll(/\bfont\s*:\s*[^;{}]*?\b(\d+(?:\.\d+)?)px\b/g)].filter(m=>Number(m[1])<16);
    assert.deepEqual([...smallRules,...smallShorthand].map(m=>m[0]),[],name+' must not reintroduce tiny text');
  }
});
