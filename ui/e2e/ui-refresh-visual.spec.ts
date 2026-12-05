import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { buildVisualPair, captureVisual, comparePixels } from './ui-refresh-visual.mjs';
import { visualScreens } from './ui-refresh-demo.mjs';
import { policy, visualLimit, dimensionPolicy } from './ui-refresh-git.mjs';

// Use the same software raster path for both independently built UIs.
// Scope this to the new visual suite; existing functional projects and
// production CSS/JS are unchanged. Keep exact RGBA comparison.
const rasterArgs=['--disable-gpu','--disable-partial-raster'];
test.use({launchOptions:{args:rasterArgs}});
const independentControls=new Set(['receipt-ocr-1440-light-en','login-focus-390-light-en']);

let builds: Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async () => { builds=await buildVisualPair(); });
test.afterAll(() => builds?.cleanup());

for(const screen of Object.keys(visualScreens)){
  test('ui-refresh visual regression: '+screen,async({browser},info)=>{
    const widths=info.project.name==='mobile'?[390]:[1440,1024];
    const results=[];
    for(const width of widths) for(const theme of ['light','dark']) for(const language of ['ro','en']){
      const key=[screen,width,theme,language].join('-');
      const a=await captureVisual(browser,builds.before,screen,width,theme,language,info.outputPath(key+'-before.png'));
      const b=await captureVisual(browser,builds.after,screen,width,theme,language,info.outputPath(key+'-after.png'));
      const diff=await comparePixels(browser,a.buffer,b.buffer);
      const limit=visualLimit(key);
      // Run fixed A/A and B/B controls for the previously unstable cases,
      // independently of the A/B result. Never pick a replacement capture
      // or retry a mismatch. A control mismatch is also a test failure.
      let controls: Record<string,unknown>[]=[];
      if(policy.stage===1&&independentControls.has(key)){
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
      results.push({key,limit,...diff,controls});
      writeFileSync(info.outputPath('visual-results.json'),JSON.stringify({stage:policy.stage,referenceCommit:builds.referenceCommit,rasterArgs,results},null,2));
      expect(b.path,key+' route').toBe(a.path);
      expect(b.calls,key+' API method, URL, body and multiplicity').toEqual(a.calls);
      const approvedSize=dimensionPolicy(key);
      if(policy.stage===1){
        // Soft assertions still fail this test; they retain evidence for all
        // remaining theme/language/viewport cases instead of truncating it.
        // Route and API assertions above remain hard gates.
        expect.soft(diff.before,key+' reference dimensions').toEqual(diff.after);
        expect.soft(diff.changed,key+' zero changed RGBA pixels').toBe(0);
        expect.soft(diff.ratio,key+' exact zero ratio').toBe(0);
      }else{
        if(approvedSize){
          expect(diff.before,key+' reviewed reference dimensions').toEqual(approvedSize.before);
          expect(diff.after,key+' reviewed candidate dimensions').toEqual(approvedSize.after);
        }else expect(diff.before,key+' dimensions unchanged unless explicitly approved').toEqual(diff.after);
        expect(diff.ratio,key+' reviewed per-case pixel threshold').toBeLessThanOrEqual(limit);
      }
    }
  });
}
