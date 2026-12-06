import { test,expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildVisualPair,captureVisual,comparePixels } from './ui-refresh-visual.mjs';
import { candidateScope,policy } from './ui-refresh-git.mjs';
import { visualScreens } from './ui-refresh-demo.mjs';
import { expectedPages } from './navigation-contract-fixture.mjs';
import { loadReviewedVisual, reviewedFingerprint } from './ui-refresh-reviewed.mjs';

const pinned='82d3a9f31d53cf3c4e38032be389a727267ec2b1';
// Same validated software raster path as the foundation. The full PNGs,
// transcripts, hashes and measurements are retained instead of duplicate
// visual-only trace archives. Functional browser traces are unchanged.
const rasterArgs=['--disable-gpu','--disable-partial-raster'];
test.use({launchOptions:{args:rasterArgs},trace:'off'});
const gate=policy.stage3Candidate;
if(!gate||gate.referenceCommit!==pinned)throw Error('Stage 3 needs its exact pre-redesign reference');
const menu=(user:any)=>({...visualScreens.dashboard,user,action:'menu'});
const adminUser=visualScreens.admin.user,financeUser=visualScreens.finance.user;
const auditorUser=visualScreens['auditor-audit'].user;
const cases=[
  {id:'employee-menu',scenario:menu(visualScreens.dashboard.user),oldCount:4,newIds:['dashboard','reports','reporting','profile']},
  {id:'manager-menu',scenario:menu(visualScreens['approval-modal'].user),oldCount:5,newIds:['dashboard','reports','reporting','profile','approvals']},
  {id:'finance-menu',scenario:menu(financeUser),oldCount:10,newIds:['dashboard','reports','reporting','profile','finance']},
  {id:'admin-menu',scenario:menu(adminUser),oldCount:17,newIds:['dashboard','reports','reporting','profile','administration']},
  {id:'auditor-menu',scenario:menu(auditorUser),oldCount:6,newIds:['dashboard','reports','reporting','profile','finance-overview']},
  {id:'combined-menu',scenario:menu({...adminUser,roles:['Finance','Admin']}),oldCount:21,
    newIds:['dashboard','reports','reporting','profile','finance','administration']},
  {id:'admin-search',scenario:{...menu(adminUser),action:'menu-search'},oldCount:1,newIds:['assignments']},
  {id:'finance-hub',scenario:visualScreens.finance,oldCount:10,newIds:['dashboard','reports','reporting','profile','finance'],
    expectedHub:['finance','finance-suppliers','cards','card-exceptions','posting','finance-overview','audit'],groups:5},
  {id:'administration-hub',scenario:{...visualScreens.admin,path:'/administration',selector:'.lm-admin-directory'},
    oldCount:17,newIds:['dashboard','reports','reporting','profile','administration'],
    expectedHub:expectedPages(['Admin']).filter(id=>!['dashboard','reports','reporting','profile','administration'].includes(id))},
  {id:'auditor-hub',scenario:visualScreens['auditor-audit'],oldCount:6,newIds:['dashboard','reports','reporting','profile','finance-overview'],
    expectedHub:['finance-overview','audit'],groups:1},
];
const reviewed=loadReviewedVisual(gate.reviewedVisual,pinned,
  cases.flatMap(item=>[1920,390].map(width=>item.id+'-'+width)));
const keys=cases.flatMap(item=>[1920,390].flatMap(width=>['light','dark'].flatMap(theme=>
  ['ro','en'].map(lang=>[item.id,width,theme,lang].join('-')))));
for(const [key,value] of Object.entries(gate.approvedVisualChanges||{}) as [string,any][]){
  if(!keys.includes(key)||typeof value.reason!=='string'||!value.reason.trim()||
     !Number.isFinite(value.maxChangedRatio)||value.maxChangedRatio<=0||value.maxChangedRatio>=1)
    throw Error('Invalid reviewed stage 3 visual case: '+key);
  if(value.expectedDimensions!==undefined){
    const size=(x:any)=>Array.isArray(x)&&x.length===2&&x.every(n=>Number.isSafeInteger(n)&&n>0);
    if(!size(value.expectedDimensions?.before)||!size(value.expectedDimensions?.after))
      throw Error('Exact reviewed dimensions required: '+key);
  }
}
const sha256=(buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex');
let builds:Awaited<ReturnType<typeof buildVisualPair>>;
test.describe('stage 3 independent navigation evidence',()=>{
  test.beforeAll(async()=>{builds=await buildVisualPair(pinned);});
  test.afterAll(()=>builds?.cleanup());
  test('stage 3 exact source scope remains separate from the active stage 2 gate',async({},info)=>{
    const scope=candidateScope(pinned,gate.allowedChanges);
    writeFileSync(info.outputPath('stage3-source-scope.json'),JSON.stringify(scope,null,2));
    expect(scope.unexpected).toEqual([]);
    // These are inherited, verified corrections, not newly allowed mutable files.
    for(const [path,blob] of Object.entries(gate.inheritedCorrection?.blobs||{}))
      expect(execFileSync('git',['rev-parse','HEAD:'+path],{encoding:'utf8'}).trim(),path+' exact inherited parent blob').toBe(blob);
  });
  for(const item of cases){
    test('stage 3 before/after: '+item.id,async({browser},info)=>{
      const width=info.project.name==='mobile'?390:1920;
      const results=[];
      const candidateCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
      for(const theme of ['light','dark'])for(const language of ['ro','en']){
        const key=[item.id,width,theme,language].join('-');
        const a=await captureVisual(browser,builds.before,item.id,width,theme,language,info.outputPath(key+'-before.png'),item.scenario);
        const b=await captureVisual(browser,builds.after,item.id,width,theme,language,info.outputPath(key+'-after.png'),item.scenario);
        const diff=await comparePixels(browser,a.buffer,b.buffer);
        const reviewedCase=reviewed?.cases.get(key);
        if(reviewed&&!reviewedCase)throw Error('Missing reviewed navigation case: '+key);
        const approval=reviewedCase??gate.approvedVisualChanges[key];
        const limit=approval?.maxChangedRatio??0;
        const menuCase=item.id.endsWith('-menu')||item.id==='admin-search';
        const menuMeasurement=menuCase?{
          before:a.state.visiblePrimaryIds.length,after:b.state.visiblePrimaryIds.length,
          reduction:a.state.visiblePrimaryIds.length
            ?1-b.state.visiblePrimaryIds.length/a.state.visiblePrimaryIds.length:null,
        }:null;
        results.push({key,limit,...diff,beforeSha256:sha256(a.buffer),afterSha256:sha256(b.buffer),
          beforeState:a.state,afterState:b.state,menuMeasurement,reviewedCase});
        writeFileSync(info.outputPath('stage3-hubs-results.json'),JSON.stringify({stage:3,referenceCommit:builds.referenceCommit,candidateCommit,rasterArgs,results},null,2));
        expect(b.path,key+' exact route').toBe(a.path);
        expect(b.calls,key+' API method URL body and multiplicity').toEqual(a.calls);
        expect(a.state.primaryIds,key+' old visible menu contract').toHaveLength(item.oldCount);
        expect([...b.state.primaryIds].sort(),key+' actual rail destinations').toEqual([...item.newIds].sort());
        if(menuCase){
          expect([...a.state.visiblePrimaryIds].sort(),key+' no hidden reference rail entries').toEqual([...a.state.primaryIds].sort());
          expect([...b.state.visiblePrimaryIds].sort(),key+' no hidden candidate rail entries').toEqual([...b.state.primaryIds].sort());
          expect(menuMeasurement?.before,key+' displayed reference menu count').toBe(item.oldCount);
          expect(menuMeasurement?.after,key+' displayed candidate menu count').toBe(item.newIds.length);
          if(item.id==='combined-menu')
            expect(menuMeasurement?.reduction,key+' measured combined role reduction').toBeGreaterThanOrEqual(.4);
        }
        const allowed=expectedPages(item.scenario.user.roles);
        expect([...b.state.primaryIds,...b.state.hubIds].filter(id=>!allowed.includes(id))).toEqual([]);
        expect(b.state.breadcrumbCurrent,key+' semantic current-page breadcrumb').toBeTruthy();
        if(item.expectedHub)expect([...new Set(b.state.hubIds)].sort()).toEqual([...item.expectedHub].sort());
        if(item.groups!==undefined)expect(b.state.hubGroups).toHaveLength(item.groups);
        if(width===390)expect(b.state.visibleTargets.filter(target=>target.width<43.5||target.height<43.5),key+' 44px touch targets').toEqual([]);
        if(approval?.expectedDimensions){
          expect.soft(diff.before,key+' approved reference dimensions').toEqual(approval.expectedDimensions.before);
          expect.soft(diff.after,key+' approved candidate dimensions').toEqual(approval.expectedDimensions.after);
        }else expect.soft(diff.before,key+' dimensions unchanged until reviewed').toEqual(diff.after);
        expect.soft(diff.ratio,key+' unapproved visual change remains an error').toBeLessThanOrEqual(limit);
        if(reviewedCase)expect.soft(diff.changed,key+' exact reviewed changed pixel count').toBe(reviewedCase.changed);
      }
      if(reviewed){
        const groupKey=item.id+'-'+width,group=reviewed.groups.get(groupKey)!;
        expect.soft(results.map(r=>r.key),groupKey+' exact review case coverage').toEqual(group.keys);
        expect.soft(reviewedFingerprint(results),groupKey+' exact reviewed PNG pair fingerprint').toBe(group.sha);
      }
    });
  }
});
