import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReportSearchIndex, filterReportRows, reportPage } from '../src/reportView.mjs';
import { chartSelectionMatches, reportChartData, reportCreatedMonth } from '../src/components/dashboard/reportChartData.mjs';
import { reportingGroupTotals, reportingGroupRows } from '../src/reportingView.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const states = ['DRAFT','MANAGER_REVIEW','POSTED'];
const rows = [
  { id: 'a', number: 'RO-1', purpose: 'Deplasare Iași', employeeName: 'Ștefan', state: 'DRAFT',
    created: '2026-02-01T00:15:00+02:00', updated: '2026-01-30T00:00:00Z', total: '9007199254740993.01' },
  { id: 'b', number: 'RO-2', purpose: 'Transport', employeeName: 'Ștefan', state: 'POSTED',
    created: '2026-02-01T04:00:00Z', updated: '2026-02-01T04:00:00Z', total: '9007199254740993.02' },
  { id: 'c', number: 'RO-3', purpose: 'Altul', state: 'constructor', created: 'invalid', updated: 'invalid', total: '-2.00' },
].map(Object.freeze);
const index = buildReportSearchIndex(rows);
const ids = result => result.map(row => row.id);
test('search combines words, case and Romanian diacritics without mutating source rows', () => {
  assert.deepEqual(ids(filterReportRows(index, {query:'STEFAN iasi'}, states)), ['a']);
  assert.deepEqual(ids(filterReportRows(index, {query:'transport stefan'}, states)), ['b']);
  assert.deepEqual(ids(filterReportRows(index, {query:'   '}, states)), ['a','b','c']);
  assert.deepEqual(ids(filterReportRows(index, {query:'constructor'}, states)), []);
  assert.deepEqual(ids(filterReportRows(index, {query:'stefan', state:'DRAFT'}, states)), ['a']);
  assert.deepEqual(ids(rows), ['a','b','c']);
});
test('sort uses exact decimal arithmetic and stable dates, including unknown dates', () => {
  assert.deepEqual(ids(filterReportRows(index, {order:'amount-high'}, states)), ['b','a','c']);
  assert.deepEqual(ids(filterReportRows(index, {order:'amount-low'}, states)), ['c','a','b']);
  assert.deepEqual(ids(filterReportRows(index, {order:'newest'}, states)), ['b','a','c']);
  assert.deepEqual(ids(filterReportRows(index, {order:'oldest'}, states)), ['a','b','c']);
  const equal = buildReportSearchIndex([{id:'first',total:'1.00'},{id:'second',total:'1.0'}]);
  assert.deepEqual(ids(filterReportRows(equal, {order:'amount-high'}, states)), ['first','second']);
});
test('each chart point and corresponding drill-down count use identical UTC and status grouping', () => {
  const chart = reportChartData(rows, states);
  for (const point of chart.states) assert.equal(filterReportRows(index, {chartFilter:{kind:'status',key:point.key}}, states).length, point.count);
  for (const point of chart.months) assert.equal(filterReportRows(index, {chartFilter:{kind:'month',key:point.key}}, states).length, point.count);
  assert.deepEqual(ids(filterReportRows(index, {chartFilter:{kind:'month',key:'2026-01'}}, states)), ['a']);
  assert.deepEqual(ids(filterReportRows(index, {chartFilter:{kind:'status',key:'__other__'}}, states)), ['c']);
  assert.deepEqual(ids(filterReportRows(index, {state:'DRAFT',chartFilter:{kind:'status',key:'POSTED'}}, states)), []);
  assert.equal(reportCreatedMonth('2026-01-01T00:00:00+02:00'),'2025-12');
  for (const bad of [null, 123, '', 'not-a-date']) assert.equal(reportCreatedMonth(bad),null);
  assert.equal(chartSelectionMatches(rows[0],null,new Set(states)),true);
  assert.equal(chartSelectionMatches(rows[0],{kind:'invalid',key:'DRAFT'},new Set(states)),false);
});
test('10,003 row synthetic fixture preserves all matching rows across pages and clamps after live shrink', () => {
  const large = Array.from({length:10003}, (_,i)=>({id:String(i),number:'D-'+i,purpose:'Transport',state:i%2?'DRAFT':'POSTED',total:String(i)+'.00'}));
  const result = filterReportRows(buildReportSearchIndex(large),{state:'DRAFT',order:'amount-high'},states);
  assert.equal(result.length,5001);
  assert.equal(result[0].id,'10001');
  const pages = Array.from({length:reportPage(result,0,50).pageCount},(_,i)=>reportPage(result,i,50).visible).flat();
  assert.deepEqual(ids(pages),ids(result));
  assert.equal(new Set(ids(pages)).size,result.length);
  assert.equal(reportPage(result,1000,50).visible.length,1);
  assert.equal(reportPage(result.slice(0,3),1000,50).page,0);
  assert.equal(reportPage(result,1000,null).visible.length,5001);
  assert.deepEqual(reportPage([],99,10),{page:0,pageCount:1,start:0,visible:[]});
  assert.equal(reportPage(result,-1,50).page,0);
});
test('reporting grouping retains exact decimals and handles arbitrary names without prototype collisions', () => {
  const source = [{supplier:'__proto__',finalRon:'9007199254740993.01'}, {supplier:'__proto__',finalRon:'0.02'},
    {supplier:'constructor',finalRon:'-1.10'}, {supplier:'',finalRon:'5.00'}];
  const totals = reportingGroupTotals(source,'supplier','Unassigned');
  assert.equal(Object.getPrototypeOf(totals),null);
  assert.equal(totals['__proto__'],'9007199254740993.03');
  assert.equal(totals.constructor,'-1.10');
  assert.equal(totals.Unassigned,'5.00');
  assert.equal(reportingGroupRows(source,'supplier','__proto__','Unassigned').length,2);
  assert.equal(reportingGroupRows(source,'supplier',null,'Unassigned'),source);
  assert.equal(source.length,4);
});
test('presentation and drill-down do not change finance selection, export, or API contracts', () => {
  const app = read('src/main.tsx');
  const list = read('src/ReportList.tsx');
  const finance = read('src/FinanceWorklist.tsx');
  const reporting = read('src/PlatformPages.tsx');
  const css = read('src/styles/smart-data-v2.css');
  assert.match(app,/import '\.\/styles\/smart-data-v2.css'/);
  assert.match(list,/chartFilter.*onClearChartFilter/);
  assert.match(list,/reportPage\(shown, pageIndex/);
  assert.match(list,/aria-sort=\{order === 'newest'/);
  for (const [label, value] of [['View mode','view'],['Table density','density'],['Reports per page','pageSize']]) {
    assert.ok(list.includes("'" + label + "')} value={" + value + "}"), label);
  }
  assert.match(list,/shown.length > 0 && <DataTable/);
  assert.doesNotMatch(read('src/reportView.mjs')+read('src/reportingView.mjs'),/\b(?:fetch|api|localStorage|sessionStorage)\s*\(/);
  assert.match(finance,/const exportable=selected\.filter\(r=>r\.state==='READY_FOR_ERP'&&r\.canExport===true\)/);
  assert.match(finance,/const current=sorted\(financeFilter\(fresh,view,filters\)\)/);
  assert.match(finance,/items:chosen\.map\(r=>\(\{id:r\.id,version:r\.version\}\)\)/);
  assert.match(finance,/colSpan=\{5\}/);
  assert.match(reporting,/\[keys, \.\.\.scoped\.map/);
  assert.match(reporting,/reportingGroupRows\(scoped, group, selectedGroup, unassigned\)/);
  assert.match(css,/forced-colors: active/);
  assert.doesNotMatch(css,/\.document-image-(?:stage|scroll)|\b(?:filter|object-fit)\s*:/);
});
