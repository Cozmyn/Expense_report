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
export function ensureReference(referenceCommit=policy.referenceCommit) {
  // The default active stage reference is unchanged. An additional draft
  // comparison may specify its own immutable exact SHA, never mutable HEAD.
  if(!validSha(referenceCommit))throw Error('Full immutable reference required');
  try { git(['cat-file','-e',referenceCommit+'^{commit}'],{stdio:'ignore'}); }
  catch { git(['fetch','--no-tags','--depth=1','origin',referenceCommit],{stdio:'inherit'}); }
  const actual=git(['rev-parse','--verify',referenceCommit+'^{commit}'],{encoding:'utf8'}).trim();
  if(actual!==referenceCommit)throw Error('Incorrect visual reference: '+actual);
  return actual;
}
export function archiveReference(destination,referenceCommit=policy.referenceCommit) {
  const sha=ensureReference(referenceCommit);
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
    // This gate protects the UI refresh scope. Backend OCR and its tests are
    // validated by their own exact-path CI gates; they must not be misreported
    // as UI scope violations in a cross-cutting PR.
    unexpected:changed.filter(path=>path.startsWith('ui/')&&(invariantFiles.has(path)||!allowed.has(path)))};
}

// Additional, independent scope check for the stacked hub candidate. It
// does not replace the active stage scope or any existing invariant gate.
export function candidateScope(referenceCommit,allowedChanges) {
  const sha=ensureReference(referenceCommit);
  if(!Array.isArray(allowedChanges)||new Set(allowedChanges).size!==allowedChanges.length||
    allowedChanges.some(path=>typeof path!=='string'||!path.startsWith('ui/')||path.includes('..')||/[?*\\]/.test(path)))
    throw Error('Exact candidate UI allowlist required');
  const changed=git(['diff','--no-ext-diff','--no-renames','--name-only','-z',sha,'--'],{encoding:'utf8'})
    .split('\0').filter(Boolean).sort();
  const allowed=new Set(allowedChanges);
  return {referenceCommit:sha,changed,unexpected:changed.filter(path=>path.startsWith('ui/')&&(invariantFiles.has(path)||!allowed.has(path)))};
}
