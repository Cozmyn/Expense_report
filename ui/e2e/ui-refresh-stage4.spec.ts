import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildVisualPair, captureVisual, comparePixels } from './ui-refresh-visual.mjs';
import { candidateScope, policy } from './ui-refresh-git.mjs';
import { loadReviewedVisual, reviewedFingerprint } from './ui-refresh-reviewed.mjs';

// This gate is independent of the cumulative Step 2/3 visual gates.
const gate=policy.stage4Candidate;
if(!gate)throw Error('An immutable Step 4 reference and explicit scope are required');
const widths=[1440,1024,390], screen='receipt-ocr';
const reviewed=loadReviewedVisual(gate.reviewedVisual,gate.referenceCommit,widths.map(w=>screen+'-'+w));
const rasterArgs=['--disable-gpu','--disable-partial-raster'];
test.use({launchOptions:{args:rasterArgs},trace:'off'});
let builds:Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async()=>{builds=await buildVisualPair(gate.referenceCommit);});
test.afterAll(()=>builds?.cleanup());
test('stage 4 exact source scope',async({},info)=>{
  const scope=candidateScope(gate.referenceCommit,gate.allowedChanges);
  writeFileSync(info.outputPath('stage4-source-scope.json'),JSON.stringify(scope,null,2));
  expect(scope.unexpected).toEqual([]);
});
for(const width of widths){
  test('stage 4 receipt reference and candidate '+width,async({browser},info)=>{
    // Existing projects both run the same case matrix; the viewport is
    // explicitly set by captureVisual, never inferred from screenshot width.
    const results=[];
    const candidateCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    for(const theme of ['light','dark'])for(const language of ['ro','en']){
      const key=[screen,width,theme,language].join('-');
      const options={reportPackPointer:width===390};
      const a=await captureVisual(browser,builds.before,screen,width,theme,language,info.outputPath(key+'-before.png'),undefined,options);
      const b=await captureVisual(browser,builds.after,screen,width,theme,language,info.outputPath(key+'-after.png'),undefined,options);
      const diff=await comparePixels(browser,a.buffer,b.buffer);
      // Independent A/A and B/B for the formerly unstable mobile reference.
      // Keep every original exact comparison and fingerprint; a repeat
      // mismatch fails independently, never selects a replacement PNG.
      if(width===390){
        for(const [side,dist,first] of [
          ['reference',builds.before,a],['candidate',builds.after,b],
        ] as const){
          const second=await captureVisual(browser,dist,screen,width,theme,language,info.outputPath(key+'-'+side+'-control.png'),undefined,options);
          const control=await comparePixels(browser,first.buffer,second.buffer);
          expect(second.path,key+' '+side+' control route').toBe(first.path);
          expect(second.calls,key+' '+side+' control API calls').toEqual(first.calls);
          expect.soft(control.before,key+' '+side+' control dimensions').toEqual(control.after);
          expect.soft(control.changed,key+' '+side+' independent render exact equality').toBe(0);
        }
      }
      const review=reviewed?.cases.get(key);
      if(reviewed&&!review)throw Error('Missing reviewed Step 4 visual case: '+key);
      const sha=(buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex');
      results.push({key,...diff,beforeSha256:sha(a.buffer),afterSha256:sha(b.buffer),beforeState:a.state,afterState:b.state});
      writeFileSync(info.outputPath('stage4-visual-results.json'),JSON.stringify({
        referenceCommit:builds.referenceCommit,candidateCommit,rasterArgs,results},null,2));
      expect(b.path,key+' exact route').toBe(a.path);
      expect(b.calls,key+' API method URL body and multiplicity').toEqual(a.calls);
      if(review){
        expect.soft(diff.before,key+' reviewed reference dimensions').toEqual(review.expectedDimensions.before);
        expect.soft(diff.after,key+' reviewed candidate dimensions').toEqual(review.expectedDimensions.after);
        expect.soft(diff.changed,key+' exact reviewed changed pixels').toBe(review.changed);
      }else{
        expect.soft(diff.before,key+' unchanged dimensions until reviewed').toEqual(diff.after);
        expect.soft(diff.changed,key+' no unreviewed visual change').toBe(0);
      }
    }
    if(reviewed){
      const group=reviewed.groups.get(screen+'-'+width)!;
      expect.soft(results.map(r=>r.key)).toEqual(group.keys);
      expect.soft(reviewedFingerprint(results)).toBe(group.sha);
    }
  });
}
