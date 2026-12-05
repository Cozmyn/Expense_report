import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ui = fileURLToPath(new URL('../',import.meta.url));
const root = dirname(ui.replace(/[\\/]$/, ''));
export const policy = JSON.parse(readFileSync(join(ui,'e2e','ui-refresh-policy.json'),'utf8'));
const git = (args, options={}) => execFileSync('git',args,{cwd:root,timeout:120_000,maxBuffer:16*1024*1024,...options});
const validSha = value => typeof value==='string' && /^[a-f0-9]{40}$/.test(value);

function validatePolicy() {
  if(!Number.isInteger(policy.stage)||policy.stage<1||policy.stage>5||!validSha(policy.referenceCommit))
    throw Error('A stage and an immutable full reference commit are required');
  if(!Array.isArray(policy.allowedChanges)||new Set(policy.allowedChanges).size!==policy.allowedChanges.length||
    policy.allowedChanges.some(p=>typeof p!=='string'||!p.startsWith('ui/')||p.includes('..')||/[?*\\]/.test(p)))
    throw Error('The stage allowlist must contain exact unique UI paths');
  if(!policy.approvedVisualChanges||typeof policy.approvedVisualChanges!=='object'||Array.isArray(policy.approvedVisualChanges))
    throw Error('Explicit visual change policy required');
  if(policy.stage===1&&Object.keys(policy.approvedVisualChanges).length)
    throw Error('Stage 1 is a pure refactor: zero changed pixels, no exceptions');
  for(const [key,value] of Object.entries(policy.approvedVisualChanges)){
    if(!value||typeof value.reason!=='string'||!value.reason.trim()||
      !Number.isFinite(value.maxChangedRatio)||value.maxChangedRatio<=0||value.maxChangedRatio>=1)
      throw Error('A reviewed per-case threshold and rationale are required: '+key);
    if(value.expectedDimensions!==undefined){
      const size=s=>Array.isArray(s)&&s.length===2&&s.every(n=>Number.isSafeInteger(n)&&n>0);
      if(!size(value.expectedDimensions?.before)||!size(value.expectedDimensions?.after))
        throw Error('Explicit before/after dimensions required: '+key);
    }
  }
}
validatePolicy();
export function visualLimit(key) {
  return policy.approvedVisualChanges[key]?.maxChangedRatio ?? 0;
}
export function dimensionPolicy(key) {
  return policy.approvedVisualChanges[key]?.expectedDimensions;
}
export function ensureReference() {
  // actions/checkout defaults to shallow history. Fetch only the pinned
  // commit if absent; never replace the reference with HEAD or mutable main.
  try { git(['cat-file','-e',policy.referenceCommit+'^{commit}'],{stdio:'ignore'}); }
  catch { git(['fetch','--no-tags','--depth=1','origin',policy.referenceCommit],{stdio:'inherit'}); }
  const actual=git(['rev-parse','--verify',policy.referenceCommit+'^{commit}'],{encoding:'utf8'}).trim();
  if(actual!==policy.referenceCommit)throw Error('Incorrect visual reference: '+actual);
  return actual;
}
export function archiveReference(destination) {
  const sha=ensureReference();
  git(['archive','--format=tar','--output='+destination,sha,'ui']);
  return sha;
}

// Independent stage scope gate. It compares the Git diff, not immutable
// hashes of all React files. At a later stage, review the new accepted SHA
// and exact allowed paths in the stage policy; do not disable this test.
const invariantFiles=new Set([
  'ui/src/api.ts','ui/src/routes.mjs','ui/src/decimal.mjs','ui/src/documentGeometry.mjs',
  'ui/src/formValidation.mjs','ui/src/encryptedDraft.mjs','ui/src/ocrCorrection.mjs',
  'ui/src/receiptDraftTaxes.mjs','ui/src/receiptProvenance.mjs','ui/src/receiptCurrencies.mjs',
  'ui/src/numericText.mjs',
]);
export function stageScope() {
  const sha=ensureReference();
  const changed=git(['diff','--no-ext-diff','--no-renames','--name-only','-z',sha,'--'],{encoding:'utf8'})
    .split('\0').filter(Boolean).sort();
  const allowed=new Set(policy.allowedChanges);
  return {stage:policy.stage,referenceCommit:sha,changed,
    unexpected:changed.filter(path=>!path.startsWith('ui/')||invariantFiles.has(path)||!allowed.has(path))};
}
