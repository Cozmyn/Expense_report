import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ui = fileURLToPath(new URL('../',import.meta.url));
const root = dirname(ui.replace(/[\\/]$/, ''));
export const policy = JSON.parse(readFileSync(join(ui,'e2e','ui-refresh-policy.json'),'utf8'));
const git = (args, options={}) => execFileSync('git',args,{cwd:root,timeout:120_000,maxBuffer:16*1024*1024,...options});
const validSha = value => typeof value==='string' && /^[a-f0-9]{40}$/.test(value);

// Owner-authorized OCR integration scope: exact paths and immutable blobs only.
// These are draft versions allowed to enter CI, not production acceptance.
const ocrPaths = new Set([
  "ui/e2e/live-status.spec.ts",
  // Exact, owner-requested legacy user search reconciliation; no visual exception.
  "ui/src/AdminPages.tsx",
  "ui/e2e/ui-v2-role-workspaces.spec.ts",
  "server/Admin.cs",
  "server/Storage.cs",
  "server/OcrRegionRecognition.cs",
  "server/FinanceReceiptOcr.cs",
  "ui/src/BackgroundJobs.tsx",
  "server/OcrRuntimeSettings.cs",
  "tests/OcrRuntimeSettingsTests.cs",
  "docs/ocr-runtime-mode.md",
  "tests/ReceiptNumberLabelTests.cs",
  "tests/ExemptReceiptTotalTests.cs",
  "tests/ExemptVatRowTests.cs",
  "tests/SupplierPaymentColumnTests.cs",
  "docs/ocr-cross-checks.md",
  "tests/OcrCrossChecksTests.cs",
  "docs/ocr-invoice-only-supplier-learning.md",
  "tests/InvoiceOnlySupplierLearningTests.cs",
  "server/OcrTextLearning.cs",
  "docs/ocr-document-type-classifier.md",
  "tests/DocumentTypeClassifierTests.cs",
  "docs/ocr-cui-coverage.md",
  "docs/ocr-orientation-retry-v2.md",
  "docs/ocr-timing-v2.md",
  "ocr/paddle_service.py",
  "ocr/test_ocr_timing.py",
  "ocr/test_paddle_service.py",
  "deploy/production_preflight.py",
  "deploy/test_production_preflight.py",
  ".github/workflows/paddle-live-smoke.yml",
  "docs/DEPLOYMENT.md",
  "server/DocumentExtraction.cs",
  "server/DocumentOrientation.cs",
  "server/PaddleOcrClient.cs",
  "server/SupplierOcrLearning.cs",
  "tests/CuiCoverageTests.cs",
  "tests/DocumentOrientationV2Tests.cs",
  "tests/OcrTimingTests.cs",
  "server/OcrAccess.cs",
  "server/OcrFieldSelection.cs",
  "tests/OcrSafetyTests.cs",
  "server/OcrReviews.cs",
  "server/ReceiptCountReview.cs",
  "server/Decont.Api.csproj",
  "tests/Decont.Tests.csproj",
  "tests/OcrReviewTests.cs"
]);
const ocrBaseline = '6be517e031e9ba11ebe13c2f930db7513cce444d';

export function validateOcrScope(scope) {
  if(scope===undefined)return new Map();
  if(!scope||typeof scope!=='object'||Array.isArray(scope)||
    scope.schemaVersion!==1||scope.baselineCommit!==ocrBaseline||
    !scope.blobs||typeof scope.blobs!=='object'||Array.isArray(scope.blobs)||
    Object.keys(scope).some(key=>!['schemaVersion','baselineCommit','blobs'].includes(key)))
    throw Error('Exact versioned OCR integration scope required');
  const entries=Object.entries(scope.blobs);
  if(entries.some(([path,sha])=>!ocrPaths.has(path)||!validSha(sha)))
    throw Error('Unapproved OCR path or invalid immutable blob');
  return new Map(entries);
}

const ocrBlobs=validateOcrScope(policy.ocrScope);

function validatePolicy() {
  if(!Number.isInteger(policy.stage)||policy.stage<1||policy.stage>5||!validSha(policy.referenceCommit))
    throw Error('A stage and an immutable full reference commit are required');
  if(!Array.isArray(policy.allowedChanges)||new Set(policy.allowedChanges).size!==policy.allowedChanges.length||
    policy.allowedChanges.some(p=>typeof p!=='string'||!p.startsWith('ui/')||p.includes('..')||/[?*\\]/.test(p)))
    throw Error('The stage allowlist must contain exact unique UI paths');
  if(!policy.approvedVisualChanges||typeof policy.approvedVisualChanges!=='object'||Array.isArray(policy.approvedVisualChanges))
    throw Error('Explicit visual change policy required');
  if(policy.stage===1&&(Object.keys(policy.approvedVisualChanges).length||ocrBlobs.size))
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
// Check the committed file mode and blob, and reject dirty index/worktree
// content. Deletions, unexpected file modes and different revisions fail closed.
// Inject the command runner only for hermetic unit tests. The default always uses real Git.
export function matchesOcrBlob(path,sha,runGit=git) {
  if(!ocrPaths.has(path)||!validSha(sha))return false;
  try {
    const entry=runGit(['ls-tree','HEAD','--',path],{encoding:'utf8'}).trimEnd();
    if(entry!==`100644 blob ${sha}\t${path}`)return false;
    runGit(['diff','--quiet','--no-ext-diff','HEAD','--',path],{stdio:'ignore'});
    return true;
  } catch { return false; }
}

export function unexpectedScopePaths(changed,allowed,blobs=ocrBlobs,verify=matchesOcrBlob) {
  // Verify every configured pin on the real checkout, not just paths present
  // in this particular historical diff. Docker's UI-only unit test layer has
  // no .git or OCR files; the browser scope gates enforce real Git identity.
  const rejectedPins=new Set([...blobs].filter(([path,sha])=>
    !ocrPaths.has(path)||!validSha(sha)||!verify(path,sha)).map(([path])=>path));
  return [...new Set([...changed.filter(path=>{
    if(invariantFiles.has(path))return true;
    if(path.startsWith('ui/'))return !allowed.has(path);
    return !ocrPaths.has(path)||!blobs.has(path)||rejectedPins.has(path);
  }),...rejectedPins])];
}

export function stageScope() {
  const sha=ensureReference();
  const changed=git(['diff','--no-ext-diff','--no-renames','--name-only','-z',sha,'--'],{encoding:'utf8'})
    .split('\0').filter(Boolean).sort();
  const allowed=new Set(policy.allowedChanges);
  return {stage:policy.stage,referenceCommit:sha,changed,
    unexpected:unexpectedScopePaths(changed,allowed)};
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
  return {referenceCommit:sha,changed,unexpected:unexpectedScopePaths(changed,allowed)};
}
