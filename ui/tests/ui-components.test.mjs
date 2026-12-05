import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ui = name => read('src/components/ui/' + name + '.tsx');

test('local shadcn component source uses the real Radix primitives and locked packages', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const primitives = {
    button: 'slot', card: 'slot', label: 'label', select: 'select',
    checkbox: 'checkbox', dialog: 'dialog', 'dropdown-menu': 'dropdown-menu',
    tooltip: 'tooltip', separator: 'separator', tabs: 'tabs', toast: 'toast',
  };
  for (const [component, primitive] of Object.entries(primitives)) {
    const name = '@radix-ui/react-' + primitive;
    assert.ok(ui(component).includes(name), component);
    const entry = lock.packages['node_modules/' + name];
    assert.equal(entry.version, pkg.dependencies[name]);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-/);
  }
  for (const component of [...Object.keys(primitives), 'input', 'textarea', 'badge', 'alert', 'table', 'skeleton']) {
    assert.ok(ui(component).includes('tw:'), component + ' must use the official prefixed Tailwind utilities');
    assert.ok(ui(component).includes('@/lib/cn'), component);
  }
});

test('native form adapters keep the original browser events, refs and validation', () => {
  assert.match(ui('input'), /forwardRef<HTMLInputElement,/);
  assert.match(ui('textarea'), /forwardRef<HTMLTextAreaElement,/);
  assert.match(ui('select'), /forwardRef<HTMLSelectElement,/);
  assert.match(ui('select'), /<select ref=\{ref\}/);
  assert.match(ui('checkbox'), /<input ref=\{ref\} type="checkbox"/);
  assert.match(ui('button'), /asChild \? Slot : 'button'/);
  assert.match(read('src/Fields.tsx'), /React\.useId\(\)/);
  assert.match(read('src/Fields.tsx'), /<Label htmlFor=\{id\}>/);
  assert.match(read('src/Fields.tsx'), /React\.cloneElement/);
});

test('report state classes and persistent error/success semantics are preserved', () => {
  const reports = read('src/ReportList.tsx');
  const app = read('src/main.tsx');
  assert.match(reports, /<NativeSelect\s+aria-label/);
  assert.match(reports, /className=\{'badge ' \+ r\.state\.toLowerCase\(\)\}/);
  assert.match(reports, /<DataTable containerClassName="report-list-table" density=\{density\}/);
  assert.match(ui('DataTable'), /'table-wrap lm-data-table'/);
  assert.match(ui('DataTable'), /role: 'region', 'aria-label': regionLabel, tabIndex: 0/);
  assert.match(ui('table'), /<table data-slot="table"/);
  assert.match(app, /<Alert variant="destructive" className="error" role="alert">/);
  assert.match(app, /<Alert variant="success" className="success" role="status">/);
  assert.match(app, /onClick=\{\(\) => E\(''\)\}/);
  assert.match(app, /onClick=\{\(\) => N\(''\)\}/);
  assert.doesNotMatch(app, /ToastProvider|ToastViewport/);
});
