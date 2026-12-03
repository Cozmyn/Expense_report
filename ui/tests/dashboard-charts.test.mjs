import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reportChartData } from '../src/components/dashboard/reportChartData.mjs';
import { resolveApexChartModule } from '../src/components/dashboard/resolveApexChartModule.mjs';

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

test('dashboard uses the locked official ApexCharts packages without export or new API calls', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  for (const [name, version] of [['apexcharts', '5.3.6'], ['react-apexcharts', '1.8.0']]) {
    assert.equal(pkg.dependencies[name], version);
    assert.equal(lock.packages['node_modules/' + name].version, version);
    assert.match(lock.packages['node_modules/' + name].integrity, /^sha512-/);
  }
  const chart = read('src/components/dashboard/ChartCard.tsx');
  const dashboard = read('src/components/dashboard/DashboardCharts.tsx');
  assert.match(chart, /lazy\(\(\) => import\('react-apexcharts'\)\.then\(resolveApexChartModule\)\)/);
  assert.match(chart, /toolbar: \{ show: false \}/);
  assert.match(chart, /zoom: \{ enabled: false \}/);
  assert.match(chart, /prefers-reduced-motion: reduce/);
  assert.match(chart, /<dl className="lm-chart-values">/);
  assert.doesNotMatch(chart + dashboard, /\b(?:api|fetch)\s*\(/);
  assert.match(read('src/main.tsx'), /<DashboardCharts reports=\{overviewReports\} t=\{t\} lang=\{lang\} \/>/);
  assert.match(read('src/main.tsx'), /money\(sum\(overviewReports\.map\(\(r\) => r\.total\)\)\)/);
  assert.match(read('src/PlatformPages.tsx'), /Object\.entries\(totals\)\.map/);
});

test('lazy chart import unwraps both native ESM and the production CommonJS default', () => {
  function OfficialComponent() {}
  assert.deepEqual(resolveApexChartModule({ default: OfficialComponent }), { default: OfficialComponent });
  assert.deepEqual(resolveApexChartModule({ default: { __esModule: true, default: OfficialComponent } }), { default: OfficialComponent });
  assert.throws(() => resolveApexChartModule({ default: {} }), /did not export a React component/);
  assert.throws(() => resolveApexChartModule(undefined), /did not export a React component/);
});
