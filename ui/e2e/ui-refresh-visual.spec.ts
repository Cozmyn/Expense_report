import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildVisualPair, captureVisual, comparePixels } from './ui-refresh-visual.mjs';
import { visualScreens } from './ui-refresh-demo.mjs';
import { policy, visualLimit, dimensionPolicy } from './ui-refresh-git.mjs';
import { loadReviewedVisual, reviewedFingerprint } from './ui-refresh-reviewed.mjs';

const reviewed=loadReviewedVisual(policy.reviewedVisual,policy.referenceCommit,
  Object.keys(visualScreens).flatMap(screen=>[1920,1440,1024,390].map(width=>screen+'-'+width)));

// Use the same software raster path for both independently built UIs.
// Scope this to the new visual suite; existing functional projects and
// production CSS/JS are unchanged. Keep exact RGBA comparison.
const rasterArgs=['--disable-gpu','--disable-partial-raster'];
// Full PNGs and per-case transcripts are retained. The visual-only trace
// duplicates base64 images in both test-results and the HTML reporter.
// Keep functional suite tracing untouched and avoid oversized review archives.
test.use({launchOptions:{args:rasterArgs},trace:'off'});
const independentControls=new Set(['receipt-ocr-1440-light-en','login-focus-390-light-en']);

let builds: Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async () => { builds=await buildVisualPair(); });
test.afterAll(() => builds?.cleanup());

for(const screen of Object.keys(visualScreens)){
  test('ui-refresh visual regression: '+screen,async({browser},info)=>{
    const widths=info.project.name==='mobile'?[390]:policy.stage===2?[1920,1440,1024]:[1440,1024];
    const candidateCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const results=[];
    for(const width of widths) for(const theme of ['light','dark']) for(const language of ['ro','en']){
      const key=[screen,width,theme,language].join('-');
      const a=await captureVisual(browser,builds.before,screen,width,theme,language,info.outputPath(key+'-before.png'));
      const b=await captureVisual(browser,builds.after,screen,width,theme,language,info.outputPath(key+'-after.png'));
      const diff=await comparePixels(browser,a.buffer,b.buffer);
      const reviewedCase=reviewed?.cases.get(key);
      if(reviewed&&!reviewedCase)throw Error('Missing reviewed visual case: '+key);
      const limit=reviewedCase?.maxChangedRatio??visualLimit(key);
      // Run fixed A/A and B/B controls for the previously unstable cases,
      // independently of the A/B result. Never pick a replacement capture
      // or retry a mismatch. A control mismatch is also a test failure.
      let controls: Record<string,unknown>[]=[];
      if((policy.stage===1&&independentControls.has(key))||key==='approval-modal-390-dark-en'){
        for(const [side,dist,first] of [
          ['reference',builds.before,a],['candidate',builds.after,b],
        ] as const){
          const second=await captureVisual(browser,dist,screen,width,theme,language,
            info.outputPath(key+'-'+side+'-control.png'));
          const control=await comparePixels(browser,first.buffer,second.buffer);
          controls.push({side,...control});
          expect(second.path,key+' '+side+' control route').toBe(first.path);
          expect(second.calls,key+' '+side+' control API calls').toEqual(first.calls);
          expect.soft(control.before,key+' '+side+' control dimensions').toEqual(control.after);
          expect.soft(control.changed,key+' '+side+' independent render exact equality').toBe(0);
        }
      }
      const sha256=(buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex');
      results.push({key,limit,...diff,controls,beforeSha256:sha256(a.buffer),afterSha256:sha256(b.buffer),
        beforeLayout:a.state,afterLayout:b.state,reviewedCase});
      writeFileSync(info.outputPath('visual-results.json'),JSON.stringify({stage:policy.stage,referenceCommit:builds.referenceCommit,candidateCommit,rasterArgs,results},null,2));
      expect(b.path,key+' route').toBe(a.path);
      expect(b.calls,key+' API method, URL, body and multiplicity').toEqual(a.calls);
      if(policy.stage===2&&width===1920&&b.state.mainWidth!==null){
        const editor=['receipt','receipt-ocr'].includes(screen);
        if(editor){
          expect(b.state.mainMaxWidth,key+' editor must not be capped').toBe('none');
          expect(Math.abs(b.state.mainWidth-b.state.workspaceWidth),key+' editor uses available workspace').toBeLessThanOrEqual(2);
          expect(b.state.mainWidth,key+' wide editor uses more than 1440px').toBeGreaterThan(1440);
        }else{
          expect(b.state.mainWidth,key+' reading workspace max width').toBeLessThanOrEqual(1440.5);
          expect(b.state.centerError,key+' centered workspace').toBeLessThanOrEqual(2);
        }
      }
      const approvedSize=reviewedCase?.expectedDimensions??dimensionPolicy(key);
      if(policy.stage===1){
        // Soft assertions still fail this test; they retain evidence for all
        // remaining theme/language/viewport cases instead of truncating it.
        // Route and API assertions above remain hard gates.
        expect.soft(diff.before,key+' reference dimensions').toEqual(diff.after);
        expect.soft(diff.changed,key+' zero changed RGBA pixels').toBe(0);
        expect.soft(diff.ratio,key+' exact zero ratio').toBe(0);
      }else{
        // A visual redesign still fails the gate for every unapproved case.
        // Soft assertions allow the full matrix/evidence to be collected rather
        // than stopping at the first changed screenshot; no threshold is relaxed.
        if(approvedSize){
          expect.soft(diff.before,key+' reviewed reference dimensions').toEqual(approvedSize.before);
          expect.soft(diff.after,key+' reviewed candidate dimensions').toEqual(approvedSize.after);
        }else expect.soft(diff.before,key+' dimensions unchanged unless explicitly approved').toEqual(diff.after);
        expect.soft(diff.ratio,key+' reviewed per-case pixel threshold').toBeLessThanOrEqual(limit);
        if(reviewedCase)expect.soft(diff.changed,key+' exact reviewed changed pixel count').toBe(reviewedCase.changed);
      }
    }
    if(reviewed){
      for(const width of widths){
        const groupKey=screen+'-'+width,group=reviewed.groups.get(groupKey)!;
        const captured=results.filter(r=>group.keys.includes(r.key));
        expect.soft(captured.map(r=>r.key),groupKey+' exact review case coverage').toEqual(group.keys);
        expect.soft(reviewedFingerprint(captured),groupKey+' exact reviewed PNG pair fingerprint').toBe(group.sha);
      }
    }
  });
}
