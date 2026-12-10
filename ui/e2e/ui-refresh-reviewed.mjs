import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Each row binds exactly four individual PNG pairs. The fingerprint includes
// the keys, both PNG SHA256 hashes, exact dimensions and changed-pixel counts.
// A review is an immutable expectation, never a tolerance inferred from the
// current screenshot. The per-case dimensions/counts are also readable here.
const variants=['light-ro','light-en','dark-ro','dark-en'];
const hex64=/^[a-f0-9]{64}$/;
const hex40=/^[a-f0-9]{40}$/;
export function parseReviewedVisualRows(source, expectedGroups, reasons) {
  const groups=new Map(), cases=new Map();
  for(const raw of source.split(/\r?\n/)){
    const line=raw.trim();
    if(!line||line.startsWith('#'))continue;
    const [screen,widthText,sha,...cells]=line.split(/\s+/);
    const width=Number(widthText),groupKey=screen+'-'+width;
    if(!/^[a-z][a-z-]*$/.test(screen)||!Number.isSafeInteger(width)||width<=0||
       !hex64.test(sha)||cells.length!==4||groups.has(groupKey)||
       typeof reasons?.[screen]!=='string'||!reasons[screen].trim())
      throw Error('Invalid or duplicate visual review group: '+line);
    const keys=[];
    for(let i=0;i<variants.length;i++){
      const values=cells[i].split(',').map(Number);
      const [beforeHeight,afterHeight,changed]=values;
      const union=width*Math.max(beforeHeight,afterHeight);
      if(values.length!==3||values.some(n=>!Number.isSafeInteger(n))||
         beforeHeight<=0||afterHeight<=0||changed<0||changed>=union)
        throw Error('Invalid exact visual geometry/pixel count: '+groupKey);
      const key=groupKey+'-'+variants[i];
      keys.push(key);
      cases.set(key,{reason:reasons[screen],expectedDimensions:{before:[width,beforeHeight],after:[width,afterHeight]},
        changed,maxChangedRatio:changed/union});
    }
    groups.set(groupKey,{sha,keys});
  }
  if(groups.size!==expectedGroups.length||new Set(expectedGroups).size!==expectedGroups.length||
     expectedGroups.some(key=>!groups.has(key)))
    throw Error('Incomplete or unexpected exact visual review coverage');
  return {groups,cases};
}
export function loadReviewedVisual(review,referenceCommit,expectedGroups) {
  if(review===undefined)return null; // No approval: existing strict zero gate.
  if(!review||!hex40.test(review.referenceCommit)||review.referenceCommit!==referenceCommit||
     !hex40.test(review.candidateCommit)||!Number.isSafeInteger(review.runId)||review.runId<=0||
     !Number.isSafeInteger(review.artifactId)||review.artifactId<=0||
     !/^ui-refresh-reviewed-[a-z0-9-]+\.txt$/.test(review.file))
    throw Error('Exact reviewed evidence requires pinned source commits and CI artifact');
  return parseReviewedVisualRows(readFileSync(new URL(review.file,import.meta.url),'utf8'),expectedGroups,review.reasons);
}
export function reviewedFingerprint(results) {
  return createHash('sha256').update(JSON.stringify(results.map(r=>
    [r.key,r.beforeSha256,r.afterSha256,r.before,r.after,r.changed]))).digest('hex');
}
