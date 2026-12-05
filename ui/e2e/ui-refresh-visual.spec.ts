import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { buildVisualPair, captureVisual, comparePixels } from './ui-refresh-visual.mjs';
import { visualScreens } from './ui-refresh-demo.mjs';

let builds: Awaited<ReturnType<typeof buildVisualPair>>;
test.beforeAll(async () => { builds=await buildVisualPair(); });
test.afterAll(() => builds?.cleanup());

for(const screen of Object.keys(visualScreens)){
  test('ui-refresh foundation visual regression: '+screen,async({browser},info)=>{
    const widths=info.project.name==='mobile'?[390]:[1440,1024];
    const results=[];
    for(const width of widths) for(const theme of ['light','dark']) for(const language of ['ro','en']){
      const key=[screen,width,theme,language].join('-');
      const a=await captureVisual(browser,builds.before,screen,width,theme,language,info.outputPath(key+'-before.png'));
      const b=await captureVisual(browser,builds.after,screen,width,theme,language,info.outputPath(key+'-after.png'));
      expect(b.path,key+' route').toBe(a.path);
      expect(b.calls,key+' API method, URL, body and multiplicity').toEqual(a.calls);
      const diff=await comparePixels(browser,a.buffer,b.buffer);
      results.push({key,...diff});
      writeFileSync(info.outputPath('visual-results.json'),JSON.stringify(results,null,2));
      expect(diff.ratio,key+' exact changed pixel ratio (<1%)').toBeLessThan(0.01);
    }
  });
}
