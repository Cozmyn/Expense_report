import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportChartData } from '../src/components/dashboard/reportChartData.mjs';
import { donutSegments, donutArc, barScale } from '../src/components/dashboard/chartGeometry.mjs';

test('chart counters reflect only supplied records and never read monetary values', () => {
  const rows = [
    { state: 'DRAFT', created: '2026-01-10T00:00:00Z' },
    { state: 'MANAGER_REVIEW', created: '2026-02-01T00:15:00+02:00' },
    { state: 'MANAGER_REVIEW', created: '2026-02-14T00:00:00Z' },
    { state: 'POSTED', created: 'not-a-date' },
    { state: '__proto__', created: null },
  ].map(row => Object.defineProperty(row, 'total', {
    get() { throw new Error('Chart must not read money'); },
  }));
  assert.deepEqual(reportChartData(rows, ['DRAFT', 'MANAGER_REVIEW', 'POSTED']), {
    states: [{ key: 'DRAFT', count: 1 }, { key: 'MANAGER_REVIEW', count: 2 },
      { key: 'POSTED', count: 1 }, { key: '__other__', count: 1 }],
    months: [{ key: '2026-01', count: 2 }, { key: '2026-02', count: 1 }],
  });
  assert.deepEqual(reportChartData([], ['DRAFT']), { states: [], months: [] });
});

test('month display is ordered and only uses the most recent six represented months', () => {
  const rows = ['2025-01', '2025-05', '2025-12', '2026-01', '2026-03', '2026-05', '2026-07']
    .reverse().map(key => ({ state: 'POSTED', created: key + '-15T00:00:00Z' }));
  assert.deepEqual(reportChartData(rows, ['POSTED']).months.map(x => x.key),
    ['2025-05', '2025-12', '2026-01', '2026-03', '2026-05', '2026-07']);
});

test('dashboard uses original SVG charts without commercial chart dependencies or new API calls', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  for (const name of ['apexcharts','react-apexcharts']) {
    assert.equal(pkg.dependencies[name],undefined);
    assert.equal(lock.packages['node_modules/'+name],undefined);
  }
  const chart = read('src/components/dashboard/ChartCard.tsx');
  const dashboard = read('src/components/dashboard/DashboardCharts.tsx');
  assert.match(chart, /className="lm-native-chart lm-native-donut"/);
  assert.match(chart, /className="lm-native-chart lm-native-bars"/);
  assert.match(chart, /prefers-reduced-motion: reduce/);
  assert.match(chart, /<dl className="lm-chart-values">/);
  assert.doesNotMatch(chart+dashboard, /\b(?:api|fetch)\s*\(/);
  assert.match(read('src/main.tsx'), /<DashboardCharts reports=\{overviewReports\} t=\{t\} lang=\{lang\} onDrillDown=\{OverviewChartFilter\} \/>/);
  assert.match(chart, /disabled=\{!pinnedPoint\}/);
  assert.match(chart, /if \(pinnedPoint\) onOpenPoint\(pinnedPoint\)/);
  assert.match(read('src/main.tsx'), /money\(sum\(overviewReports\.map\(\(r\) => r\.total\)\)\)/);
  assert.match(read('src/PlatformPages.tsx'), /Object\.entries\(totals\)\.map/);
});

test('native donut geometry covers a complete ring including single-state and empty input',()=>{
  assert.deepEqual(donutSegments([1,2,1]),[{share:25,offset:0,visible:true},{share:50,offset:25,visible:true},{share:25,offset:75,visible:true}]);
  assert.deepEqual(donutSegments([4]),[{share:100,offset:0,visible:true}]);
  assert.deepEqual(donutSegments([0]),[{share:0,offset:0,visible:false}]);
  const fractions=donutSegments([1,1,1]);
  assert.ok(Math.abs(fractions.reduce((n,p)=>n+p.share,0)-100)<1e-10);
  assert.deepEqual(barScale([0,2]),{max:2,ticks:[0,1,2]});
  assert.deepEqual(barScale([27,100]),{max:100,ticks:[0,50,100]});
});

test('native arc geometry preserves full circles and tiny visible slices without invented counts',()=>{
  assert.equal(donutArc(donutSegments([0])[0],0),'');
  const full=donutArc(donutSegments([7])[0],1);
  assert.equal((full.match(/ A /g)||[]).length,2);
  const segments=donutSegments([9999,1]);
  assert.ok(donutArc(segments[0],2).includes(' 0 1 1 '));
  assert.ok(donutArc(segments[1],2).includes(' 0 0 1 '));
  assert.notEqual(donutArc(segments[0],2),donutArc(segments[1],2));
  assert.equal(segments[1].share,.01);
  assert.ok(!donutArc(segments[1],2).includes('NaN'));
});
