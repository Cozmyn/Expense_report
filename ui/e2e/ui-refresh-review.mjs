// Offline review of an extracted browser-results artifact. Read only the
// artifact; never update the stage policy or auto-approve changed pixels.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, relative, dirname, join, sep } from 'node:path';

const root=resolve(process.argv[2]||'test-results');
const screens=['login','dashboard','reports','detail','receipt','finance','admin','auditor-audit','receipt-ocr',
  'notifications','approval-modal','reports-empty','reports-error','finance-preview','login-focus','login-pointer'];
const batches=[
  ['Shell, login and focus',['login','login-focus','login-pointer']],
  ['Dashboard and report list',['dashboard','reports','reports-empty','reports-error','notifications']],
  ['Report details and approvals',['detail','approval-modal']],
  ['Receipt and original evidence',['receipt','receipt-ocr','finance-preview']],
  ['Finance, Admin and Auditor',['finance','admin','auditor-audit']],
];
const expected=new Set(screens.flatMap(screen=>[1920,1440,1024,390].flatMap(width=>
  ['light','dark'].flatMap(theme=>['ro','en'].map(lang=>[screen,width,theme,lang].join('-'))))));
const reports=[];
function walk(folder){
  for(const entry of readdirSync(folder,{withFileTypes:true})){
    const path=join(folder,entry.name);
    if(entry.isDirectory())walk(path);
    else if(entry.name==='visual-results.json')reports.push(path);
  }
}
walk(root);
const records=new Map(),errors=[],reference=new Set(),candidate=new Set();
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
for(const file of reports){
  const report=JSON.parse(readFileSync(file,'utf8'));
  if(report.stage!==2){errors.push('Wrong stage: '+relative(root,file));continue;}
  reference.add(report.referenceCommit);candidate.add(report.candidateCommit);
  for(const entry of report.results){
    if(!expected.has(entry.key)||records.has(entry.key)){errors.push('Unexpected or duplicate case: '+entry.key);continue;}
    const before=join(dirname(file),entry.key+'-before.png'),after=join(dirname(file),entry.key+'-after.png');
    if(!existsSync(before)||!existsSync(after)){errors.push('Missing PNG: '+entry.key);continue;}
    if(digest(before)!==entry.beforeSha256||digest(after)!==entry.afterSha256){errors.push('SHA256 mismatch: '+entry.key);continue;}
    records.set(entry.key,{...entry,beforePath:relative(root,before).split(sep).join('/'),afterPath:relative(root,after).split(sep).join('/')});
  }
}
const missing=[...expected].filter(key=>!records.has(key));
if(reference.size!==1||candidate.size!==1||![...reference,...candidate].every(x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x)))
  errors.push('Artifact mixes reference/candidate commits or lacks full SHA');
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const size=x=>Array.isArray(x)?x.join(' × '):'unknown';
const percent=x=>Number.isFinite(x)?(x*100).toFixed(4)+'%':'unknown';
const pair=r=>'<article><h3>'+esc(r.key)+'</h3><p>'+esc(size(r.before))+' → '+esc(size(r.after))+' · '+esc(percent(r.ratio))+' · '+esc(r.changed)+' changed pixels</p>'+
  '<div class="pair">'+[['Reference',r.beforePath],['Candidate',r.afterPath]].map(([label,path])=>'<figure><figcaption>'+label+'</figcaption><a href="'+esc(path)+'"><img loading="lazy" src="'+esc(path)+'" alt="'+esc(label+' '+r.key)+'"></a></figure>').join('')+'</div></article>';
const groups=batches.map(([title,items],i)=>'<details id="batch-'+(i+1)+'"><summary>'+esc(title)+' ('+items.length*16+' cases)</summary>'+
  items.map(screen=>'<section><h2>'+esc(screen)+'</h2>'+[...records.values()].filter(r=>r.key.startsWith(screen+'-')&&/^\d/.test(r.key.slice(screen.length+1))).map(pair).join('')+'</section>').join('')+'</details>').join('');
const complete=!missing.length&&!errors.length;
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Decont stage 2 visual review</title>'+
  '<style>body{font:16px/1.5 system-ui,sans-serif;margin:24px;color:CanvasText;background:Canvas}main{max-width:1440px;margin:auto}summary{cursor:pointer;padding:12px;border:1px solid GrayText;margin-top:8px}article{padding:16px 0;border-bottom:1px solid GrayText}figure{min-width:0;margin:0}img{max-width:100%;height:auto;border:1px solid GrayText}h3{overflow-wrap:anywhere}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}@media(max-width:700px){.pair{grid-template-columns:1fr}}</style>'+
  '<main><h1>Decont — stage 2 visual review</h1><p>'+records.size+' / '+expected.size+' verified pairs. '+(complete?'Complete evidence; NOT approved.':'INCOMPLETE — do not approve.')+'</p>'+
  '<p>Reference: '+esc([...reference].join(', '))+'<br>Candidate checkout: '+esc([...candidate].join(', '))+'</p>'+
  '<p>Open each batch and click either image for the original PNG. Review every theme, language and viewport; record reasons and exact dimensions for changed cases only. This report does not write approvals.</p>'+
  (missing.length||errors.length?'<h2>Missing or invalid evidence</h2><pre>'+esc([...missing,...errors].join('\n'))+'</pre>':'')+groups+'</main></html>';
writeFileSync(join(root,'ui-refresh-review.html'),html);
const manifest={complete,referenceCommit:[...reference][0],candidateCommit:[...candidate][0],expected:expected.size,verified:records.size,missing,errors,
  batches:batches.map(([title,items])=>({title,cases:[...records.values()].filter(r=>items.some(screen=>r.key.startsWith(screen+'-')&&/^\d/.test(r.key.slice(screen.length+1)))).map(r=>({key:r.key,changed:r.changed,ratio:r.ratio,before:r.before,after:r.after,beforeSha256:r.beforeSha256,afterSha256:r.afterSha256,approved:false,reason:''}))}))};
writeFileSync(join(root,'ui-refresh-review-manifest.json'),JSON.stringify(manifest,null,2));
console.log('Verified '+records.size+'/'+expected.size+' pairs. Review: '+join(root,'ui-refresh-review.html'));
if(!complete)process.exitCode=1;
