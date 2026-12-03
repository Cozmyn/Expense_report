import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import ts from 'typescript';
import { vocabulary, uiLabel, eventTitle, displayDate, localeFor, importErrorMessage, requestErrorMessage } from '../src/i18n.mjs';
import { formatMoney } from '../src/decimal.mjs';
const ro=(a,b)=>a, en=(a,b)=>b;

test('shared labels contain a nonempty Romanian and English entry for every code',()=>{
  for(const [group,entries] of Object.entries(vocabulary)){
    for(const [key,pair] of Object.entries(entries)){
      assert.equal(pair.length,2,group+': '+key);
      assert.ok(pair.every(v=>typeof v==='string' && v.trim()),group+': '+key);
      assert.equal(uiLabel(group,key,ro),pair[0]);
      assert.equal(uiLabel(group,key,en),pair[1]);
    }
  }
  assert.equal(eventTitle('Posted',en),'Report posted in ERP');
  assert.equal(eventTitle('Reminder:MANAGER_REVIEW:2',en),'Processing reminder');
  assert.equal(eventTitle('LegalNoticeAcknowledged',en),'Legal notice acknowledged');
  assert.equal(uiLabel('field','costCenter',en),'Cost centre');
  assert.equal(uiLabel('field','cardId',en),'Company card');
  assert.equal(uiLabel('approvalMode','CostCenter',en),'Cost centre owner');
  assert.equal(uiLabel('job','OcrReport',en),'Report OCR extraction');
  assert.equal(uiLabel('status','ReviewRequired',en),'Needs review');
  assert.equal(uiLabel('status','MANAGER_REVIEW',en),'Manager review');
});

test('same canonical values render with the selected locale without changing financial precision or dates',()=>{
  const amount='1234567.89';
  assert.equal(formatMoney(amount,localeFor('ro')),'1.234.567,89');
  assert.equal(formatMoney(amount,localeFor('en')),'1,234,567.89');
  assert.equal(displayDate('2026-02-01',ro),'01.02.2026');
  assert.equal(displayDate('2026-02-01',en),'01/02/2026');
  assert.equal(displayDate(null,en),'—');
  assert.equal(amount,'1234567.89');
});

test('row-level import validation and API errors select the same language as the workspace',()=>{
  const error={row:2,code:'duplicate',message:'Utilizator duplicat.',ro:'Utilizator duplicat.',en:'Duplicate username.'};
  assert.equal(importErrorMessage(error,ro),'Utilizator duplicat.');
  assert.equal(importErrorMessage(error,en),'Duplicate username.');
  assert.match(importErrorMessage({message:'Old Romanian-only message',code:'old'},en),/^Invalid row/);
  assert.doesNotMatch(importErrorMessage({code:'internal_failure'},en),/internal_failure/);
  assert.doesNotMatch(requestErrorMessage({code:'internal_failure'},500,en),/internal_failure/);
  assert.equal(eventTitle('MasterBatchImported',en),'Master data import completed');
  assert.equal(requestErrorMessage(error,422,en),'Duplicate username.');
  assert.match(requestErrorMessage({},403,en),/permission/);
  assert.equal(requestErrorMessage({en:JSON.stringify([{en:'First issue'},{en:'Second issue'}])},422,en),'First issue\nSecond issue');
});

test('all literal t() strings provide both language arguments; legal document structure is identical',()=>{
  const root=fileURLToPath(new URL('../src/',import.meta.url));
  const failures=[];
  let pairs=0;
  function walk(dir){
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,entry.name);
      if(entry.isDirectory())walk(path);
      else if(/\.(tsx|ts)$/.test(path)&&!path.endsWith('.d.ts')){
        const source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,path.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
        const visit=node=>{
          if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='t'){
            const args=node.arguments;
            // Computed master labels and spread catalog pairs are permitted.
            if(args.length===2&&args.every(a=>ts.isStringLiteralLike(a))){
              pairs++;
              if(args[0].text.trim()===''&&args[1].text.trim()!==''||args[1].text.trim()===''&&args[0].text.trim()!=='')failures.push(path+':'+source.getLineAndCharacterOfPosition(node.getStart()).line);
            }
            if(args.length===1&&ts.isStringLiteralLike(args[0]))failures.push(path+':'+source.getLineAndCharacterOfPosition(node.getStart()).line);
          }
          ts.forEachChild(node,visit);
        };
        visit(source);
      }
    }
  }
  walk(root);
  assert.ok(pairs>500,'Expected a substantial bilingual UI inventory');
  assert.deepEqual(failures,[]);
  const legal=JSON.parse(readFileSync(new URL('../../server/Legal/legal-content.json',import.meta.url),'utf8'));
  assert.equal(legal.documents.length,8);
  for(const doc of legal.documents){
    for(const pair of [doc.title,...doc.sections.flatMap(s=>[s.title,s.body])]){
      assert.ok(pair.ro?.trim()&&pair.en?.trim(),doc.id);
    }
  }
});

test('general server failures and technical diagnostics stay readable in both languages',()=>{
  const technical={ro:'System.InvalidOperationException: internal',en:'Npgsql.PostgresException: SQLSTATE 40001'};
  for(const lang of [ro,en]){
    for(const status of [400,401,403,404,409,413,429,500,503]){
      const message=requestErrorMessage(technical,status,lang);
      assert.ok(message.trim());
      assert.doesNotMatch(message,/Exception|SQLSTATE|internal/);
    }
  }
  assert.match(requestErrorMessage(technical,503,ro),/Verifică starea/);
  assert.match(requestErrorMessage(technical,503,en),/Check the status/);
});
