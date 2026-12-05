import { test, expect } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { stageScope } from './ui-refresh-git.mjs';

test('ui-refresh stage-specific source scope is independent of visual snapshots',async({},info)=>{
  const report=stageScope();
  const path=info.outputPath('source-scope.json');
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,JSON.stringify(report,null,2));
  expect(report.unexpected,'Unapproved source paths / immutable logic').toEqual([]);
});
