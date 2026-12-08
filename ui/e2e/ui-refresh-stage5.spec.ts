import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildVisualPair, captureVisual, comparePixels } from './ui-refresh-visual.mjs';
import { candidateScope, policy } from './ui-refresh-git.mjs';
import { visualScreens } from './ui-refresh-demo.mjs';
import { loadReviewedVisual, reviewedFingerprint } from './ui-refresh-reviewed.mjs';

// Independent Step 5 baseline: the accepted, merged Step 4 tree.
// Keep the original stage 1–4 suites, manifests and assertions intact.
const pinned='2f5d71b61b32fb68c723004ed20d645f5ce582df';
const gate=policy.stage5Candidate;
const integrationPinned='6be517e031e9ba11ebe13c2f930db7513cce444d';
if(gate?.integrationReferenceCommit!==integrationPinned||!gate?.reviewedVisual||!Array.isArray(gate?.integrationAllowedChanges))
  throw Error('Integrated 5B requires the accepted 5A tree, exact palette evidence and explicit integration scope');
if(!gate||gate.referenceCommit!==pinned||gate.maxBundleGrowthPercent!==10||
    !gate.approvedVisualChanges||Object.keys(gate.approvedVisualChanges).length!==0)
  throw Error('Step 5 requires an immutable reference and no loose visual thresholds');
// Without an explicitly reviewed, complete, immutable palette manifest, the
// existing zero-pixel gate remains active. An approved palette is checked
// with exact counts AND fingerprints, not a numeric tolerance.
const rasterArgs=['--disable-gpu','--disable-partial-raster'];
test.use({launchOptions:{args:rasterArgs},trace:'off'});
let builds:Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async()=>{builds=await buildVisualPair(pinned);});
test.afterAll(()=>builds?.cleanup());
const digest=(buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex');
function bundle(root:string){
  const files:{path:string,bytes:number,gzipBytes:number}[]=[];
  function walk(dir:string){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,entry.name);
      if(entry.isDirectory())walk(path);
      else if(entry.isFile()&&/\.(?:js|css)$/.test(entry.name)){
        const bytes=readFileSync(path);
        files.push({path:relative(root,path),bytes:bytes.length,gzipBytes:gzipSync(bytes).length});
      }
    }
  }
  walk(root);files.sort((a,b)=>a.path.localeCompare(b.path));
  return {files,bytes:files.reduce((n,f)=>n+f.bytes,0),gzipBytes:files.reduce((n,f)=>n+f.gzipBytes,0)};
}
test('stage 5 exact source scope and JS/CSS budget',async({},info)=>{
  const scope=candidateScope(pinned,gate.allowedChanges);
  const integrationScope=candidateScope(integrationPinned,gate.integrationAllowedChanges);
  expect(integrationScope.unexpected,'5B scope relative to accepted 5A main').toEqual([]);
  const reference=bundle(builds.before),candidate=bundle(builds.after);
  writeFileSync(info.outputPath('stage5-scope-bundle.json'),JSON.stringify({scope,integrationScope,reference,candidate,limitPercent:10},null,2));
  expect(scope.unexpected).toEqual([]);
  expect(reference.bytes).toBeGreaterThan(0);
  expect(candidate.bytes).toBeGreaterThan(0);
  expect(candidate.bytes*100,'raw JS + CSS <= accepted baseline + 10%').toBeLessThanOrEqual(reference.bytes*110);
  expect(candidate.gzipBytes*100,'gzip JS + CSS <= accepted baseline + 10%').toBeLessThanOrEqual(reference.gzipBytes*110);
});
const menu=(user:any)=>({...visualScreens.dashboard,user,action:'menu'});
const adminUser=visualScreens.admin.user,financeUser=visualScreens.finance.user;
const auditorUser=visualScreens['auditor-audit'].user;
// Include every existing cumulative screen and historical navigation scenario.
const navigation=[
  {id:'employee-menu',scenario:menu(visualScreens.dashboard.user)},
  {id:'manager-menu',scenario:menu(visualScreens['approval-modal'].user)},
  {id:'finance-menu',scenario:menu(financeUser)},
  {id:'admin-menu',scenario:menu(adminUser)},
  {id:'auditor-menu',scenario:menu(auditorUser)},
  {id:'combined-menu',scenario:menu({...adminUser,roles:['Finance','Admin']})},
  {id:'admin-search',scenario:{...menu(adminUser),action:'menu-search'}},
  {id:'finance-hub',scenario:visualScreens.finance},
  {id:'administration-hub',scenario:{...visualScreens.admin,path:'/administration',selector:'.lm-admin-directory'}},
  {id:'auditor-hub',scenario:visualScreens['auditor-audit']},
];
const cases=[
  ...Object.entries(visualScreens).map(([id,scenario])=>({id,scenario,navigation:false})),
  ...navigation.map(item=>({...item,navigation:true})),
];
const widthsFor=(navigation:boolean)=>navigation?[1920,390]:[1920,1440,1024,390];
const reviewed=loadReviewedVisual(gate.reviewedVisual,pinned,
  cases.flatMap(item=>widthsFor(item.navigation).map(width=>item.id+'-'+width)));
if(reviewed){
  for(const [key,approval] of reviewed.cases){
    if(approval.expectedDimensions.before[0]!==approval.expectedDimensions.after[0]||
       approval.expectedDimensions.before[1]!==approval.expectedDimensions.after[1])
      throw Error('Palette-only approval must preserve exact dimensions: '+key);
  }
}
for(const item of cases){
  test('stage 5 zero pixels: '+item.id,async({browser},info)=>{
    const widths=info.project.name==='mobile'?[390]:item.navigation?[1920]:[1920,1440,1024];
    const results=[];
    const candidateCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    for(const width of widths)for(const theme of ['light','dark'])for(const language of ['ro','en']){
      const key=[item.id,width,theme,language].join('-');
      const beforePath=info.outputPath(key+'-before.png'),afterPath=info.outputPath(key+'-after.png');
      const options={reportPackPointer:width===390&&['receipt-ocr','receipt'].includes(item.id)};
      const a=await captureVisual(browser,builds.before,item.id,width,theme,language,beforePath,item.scenario,options);
      const b=await captureVisual(browser,builds.after,item.id,width,theme,language,afterPath,item.scenario,options);
      const diff=await comparePixels(browser,a.buffer,b.buffer);
      // Independent A/A and B/B for the previously unstable mobile preview
      // and the manual-receipt reference that intermittently lost its hover.
      // Keep the original comparison; repeats never replace a failed PNG.
      if(width===390&&(item.id==='finance-preview'||(item.id==='receipt'&&theme==='dark'&&language==='en'))){
        for(const [side,dist,first] of [
          ['reference',builds.before,a],['candidate',builds.after,b],
        ] as const){
          const again=await captureVisual(browser,dist,item.id,width,theme,language,info.outputPath(key+'-'+side+'-control.png'),item.scenario,options);
          const repeat=await comparePixels(browser,first.buffer,again.buffer);
          expect(again.path,key+' '+side+' repeat route').toBe(first.path);
          expect(again.calls,key+' '+side+' repeat API calls').toEqual(first.calls);
          expect.soft(repeat.before,key+' '+side+' repeat dimensions').toEqual(repeat.after);
          expect.soft(repeat.changed,key+' '+side+' independently rendered zero pixels').toBe(0);
        }
      }
      const beforeSha256=digest(a.buffer),afterSha256=digest(b.buffer);
      // Independently render both. Only if the actual PNG bytes are identical
      // retain one shared PNG to avoid duplicating exact evidence in CI.
      // Every mismatch retains BOTH original PNGs; nothing is masked or retried.
      const identicalPng=a.buffer.equals(b.buffer);
      const sharedPng=identicalPng&&diff.changed===0;
      if(sharedPng)unlinkSync(afterPath);
      results.push({key,...diff,beforeSha256,afterSha256,sharedPng,
        beforePng:key+'-before.png',afterPng:sharedPng?key+'-before.png':key+'-after.png',
        beforeState:a.state,afterState:b.state});
      writeFileSync(info.outputPath('stage5-visual-results.json'),JSON.stringify({
        referenceCommit:builds.referenceCommit,candidateCommit,rasterArgs,results},null,2));
      expect(b.path,key+' exact route').toBe(a.path);
      expect(b.calls,key+' exact API method URL body and multiplicity').toEqual(a.calls);
      expect.soft(diff.before,key+' identical dimensions').toEqual(diff.after);
      const approval=reviewed?.cases.get(key);
      if(reviewed&&!approval)throw Error('Missing reviewed Step 5 palette case: '+key);
      if(approval){
        expect.soft(diff.before,key+' exact reviewed reference dimensions').toEqual(approval.expectedDimensions.before);
        expect.soft(diff.after,key+' exact reviewed candidate dimensions').toEqual(approval.expectedDimensions.after);
        expect.soft(diff.changed,key+' exact reviewed changed RGBA pixels').toBe(approval.changed);
        expect.soft(diff.ratio,key+' exact reviewed ratio').toBe(approval.maxChangedRatio);
      }else{
        expect.soft(diff.changed,key+' zero changed RGBA pixels').toBe(0);
        expect.soft(diff.ratio,key+' exact zero ratio').toBe(0);
      }
    }
    expect(results).toHaveLength(widths.length*4);
    if(reviewed){
      for(const width of widths){
        const groupKey=item.id+'-'+width;
        const group=reviewed.groups.get(groupKey)!;
        const captured=results.filter(result=>group.keys.includes(result.key));
        expect.soft(captured.map(result=>result.key),groupKey+' exact palette review coverage').toEqual(group.keys);
        expect.soft(reviewedFingerprint(captured),groupKey+' exact reviewed PNG pair fingerprint').toBe(group.sha);
      }
    }
  });
}
