import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInventory, scanUiSource } from '../scripts/ui-inventory.mjs';
import { reportStatusAppearance } from '../src/components/ui/report-status.mjs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('inventory captures native/shared actions, source conditions, labels, fields and tables', () => {
  const entries = scanUiSource("function Demo(){return <>{allowed && <Button aria-label={t('Salveaza','Save')} disabled={busy} onClick={save}>Save</Button>}{edit ? <button type='submit'>OK</button> : null}<table><thead><tr><th>Amount</th></tr></thead></table><Input required {...props}/><ChartCard kind='donut' points={points}/></>}", 'fixture.tsx');
  const action = entries.find(e => e.tag === 'Button');
  assert.equal(action.kind, 'action');
  assert.equal(action.component, 'Demo');
  assert.equal(action.attrs.disabled, '{busy}');
  assert.equal(action.handlers.onClick, '{save}');
  assert.match(action.attrs['aria-label'], /Save/);
  assert.deepEqual(action.conditions, [{ expression: 'allowed', operator: '&&' }]);
  assert.deepEqual(entries.find(e => e.tag === 'button').conditions, [{ expression: 'edit', branch: 'true' }]);
  assert.deepEqual(entries.find(e => e.tag === 'th').labels, ['Amount']);
  assert.deepEqual(entries.find(e => e.tag === 'Input').spreads, ['props']);
  assert.equal(entries.find(e => e.tag === 'ChartCard').attrs.points, '{points}');
});
test('inventory scans current TSX tree and existing route rules without changing them', () => {
  const inventory = buildInventory();
  assert.ok(inventory.summary.filesScanned >= 45);
  assert.ok(inventory.summary.byKind.action > 100);
  assert.ok(inventory.summary.byKind.table > 10);
  assert.ok(inventory.summary.byKind.visualization > 5);
  for (const file of ['src/main.tsx', 'src/ReportList.tsx', 'src/ReceiptModal.tsx', 'src/OcrGroupBoard.tsx', 'src/FinanceWorklist.tsx', 'src/AdminPages.tsx', 'src/PlatformPages.tsx', 'src/LegalCenter.tsx']) {
    assert.ok(inventory.summary.byFile[file] > 0, file);
  }
  assert.deepEqual(inventory.routes.find(r => r.path === '/finance-overview').allowedRoles, ['Finance', 'Admin', 'Auditor']);
  assert.deepEqual(inventory.routes.find(r => r.path === '/users').allowedRoles, ['Admin']);
  assert.ok(inventory.routes.some(r => r.path.endsWith('/edit/approvals') && r.allowedRoles.join() === 'Finance'));
});
test('all existing report states have deliberate, badge-aligned visual semantics', () => {
  const states = [...read('src/ReportDisplay.ts').matchAll(/^  ([A-Z_]+):\s*\[/gm)].map(m => m[1]);
  const expected = { DRAFT: 'neutral', MANAGER_REVIEW: 'warning', REJECTED: 'danger',
    EMPLOYEE_CORRECTION: 'danger', FINANCE_REVIEW: 'info', FINANCE_CORRECTION: 'review',
    REAPPROVAL_REQUIRED: 'review', READY_FOR_ERP: 'success', ERP_EXPORTED: 'info',
    POSTED: 'success', CLOSED: 'success' };
  assert.deepEqual(states.sort(), Object.keys(expected).sort());
  for (const state of states) {
    assert.equal(reportStatusAppearance(state).tone, expected[state], state);
    assert.notEqual(reportStatusAppearance(state).icon, 'receipt', state);
  }
  for (const invalid of [undefined, null, 'UNKNOWN', 'constructor', '__proto__'])
    assert.deepEqual(reportStatusAppearance(invalid), { icon: 'receipt', tone: 'neutral' });
  assert.match(read('src/ReportList.tsx'), /reportStatusAppearance\(r\.state\)/);
});
test('new presentation layer preserves native behavior and local accessible feedback', () => {
  const css = read('src/styles/foundation-v2.css');
  assert.match(read('src/main.tsx'), /import '\.\/styles\/foundation-v2.css'/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /transition: none !important/);
  assert.match(css, /forced-colors:\s*active/);
  assert.doesNotMatch(css, /\b(?:transform|filter|object-fit|pointer-events|font-size)\s*:/);
  assert.match(css, /:not\(:disabled\):not\(\[aria-disabled="true"\]\):active/);
  assert.match(read('src/components/ui/StatePanel.tsx'), /aria-hidden="true"/);
  assert.match(read('src/ReportList.tsx'), /<StatePanel/);
});
