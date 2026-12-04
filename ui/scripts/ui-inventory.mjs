import ts from 'typescript';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canVisit, readRoute } from '../src/routes.mjs';

const uiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = join(uiRoot, 'src');
const tags = {
  action: ['button', 'Button', 'a', 'summary', 'DropdownMenuItem', 'DropdownMenuCheckboxItem', 'DropdownMenuRadioItem', 'DropdownMenuTrigger', 'TabsTrigger', 'DialogTrigger', 'DialogClose', 'ThemeModeButton'],
  field: ['input', 'Input', 'select', 'NativeSelect', 'Select', 'SelectTrigger', 'SelectItem', 'textarea', 'Textarea', 'Checkbox', 'NativeCheckbox', 'Field', 'label', 'Label'],
  form: ['form'],
  table: ['table', 'Table', 'DataTable'],
  'table-header': ['th', 'TableHead'],
  visualization: ['ChartCard', 'DashboardCharts', 'FinanceLiveOverview', 'KpiCard', 'Stat', 'svg', 'progress', 'OcrProcessingProgress', 'ImportProgress'],
  feedback: ['Alert', 'AlertTitle', 'AlertDescription', 'Skeleton', 'StatePanel', 'Toast', 'ToastTitle', 'ToastDescription'],
  dialog: ['dialog', 'Dialog', 'DialogContent'],
};
const tagKinds = new Map(Object.entries(tags).flatMap(([kind, names]) => names.map(name => [name, kind])));
const attrsToRecord = new Set(['id', 'className', 'data-testid', 'data-slot', 'role', 'type', 'title', 'label',
  'aria-label', 'aria-labelledby', 'aria-describedby', 'aria-disabled', 'aria-expanded', 'aria-pressed', 'aria-current',
  'disabled', 'required', 'readOnly', 'href', 'name', 'value', 'variant', 'size', 'tone', 'kind', 'description',
  'points', 'data', 'icon', 'placeholder', 'asChild', 'scope', 'colSpan']);

function source(text, filename, kind) {
  const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, kind);
  if (file.parseDiagnostics.length) throw Error(filename + ': ' + file.parseDiagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '));
  return file;
}
function context(node, file) {
  const conditions = [];
  let component = null;
  for (let child = node, parent = child.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isConditionalExpression(parent) && child !== parent.condition)
      conditions.push({ expression: parent.condition.getText(file), branch: child === parent.whenTrue ? 'true' : 'false' });
    if (ts.isBinaryExpression(parent) && child === parent.right &&
        [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(parent.operatorToken.kind))
      conditions.push({ expression: parent.left.getText(file), operator: parent.operatorToken.getText(file) });
    if (!component && ts.isFunctionDeclaration(parent) && parent.name) component = parent.name.getText(file);
    if (!component && ts.isVariableDeclaration(parent) && parent.initializer &&
        (ts.isArrowFunction(parent.initializer) || ts.isFunctionExpression(parent.initializer))) component = parent.name.getText(file);
  }
  return { component, conditions: conditions.reverse() };
}
function childLabels(node, file) {
  if (!ts.isJsxOpeningElement(node) || !ts.isJsxElement(node.parent)) return [];
  return node.parent.children.flatMap(child => {
    if (ts.isJsxText(child)) {
      const value = child.getText(file).replace(/\s+/g, ' ').trim();
      return value ? [value] : [];
    }
    if (ts.isJsxExpression(child) && child.expression) return [child.expression.getText(file)];
    if (ts.isJsxElement(child)) return ['[' + child.openingElement.tagName.getText(file) + ']'];
    if (ts.isJsxSelfClosingElement(child)) return ['[' + child.tagName.getText(file) + ']'];
    return [];
  });
}
export function scanUiSource(text, filename) {
  const file = source(text, filename, ts.ScriptKind.TSX);
  const entries = [];
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(file);
      const kind = tagKinds.get(tag);
      if (kind) {
        const attrs = {}, handlers = {}, spreads = [];
        for (const prop of node.attributes.properties) {
          if (ts.isJsxSpreadAttribute(prop)) {
            spreads.push(prop.expression.getText(file));
            continue;
          }
          if (!ts.isJsxAttribute(prop)) continue;
          const name = prop.name.getText(file);
          const value = prop.initializer ? prop.initializer.getText(file) : 'true';
          if (/^on[A-Z]/.test(name)) handlers[name] = value;
          else if (attrsToRecord.has(name)) attrs[name] = value;
        }
        const p = file.getLineAndCharacterOfPosition(node.getStart(file));
        entries.push({ file: filename, line: p.line + 1, column: p.character + 1, tag, kind,
          ...context(node, file), attrs, handlers, spreads,
          labels: ['action', 'field', 'table-header', 'feedback'].includes(kind) ? childLabels(node, file) : [] });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return entries;
}
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    .flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) :
      entry.isFile() && entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : []);
}
export function routeInventory() {
  const path = join(srcRoot, 'routes.mjs');
  const file = source(readFileSync(path, 'utf8'), path, ts.ScriptKind.JS);
  let routes;
  for (const stmt of file.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (decl.name.getText(file) === 'rules' && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
        routes = decl.initializer.properties.map(p => {
          if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)))
            throw Error('Route rule changed: review inventory extractor');
          return p.name.text;
        });
      }
    }
  }
  if (!routes?.length) throw Error('Route rule object not found');
  const roles = ['Employee', 'Manager', 'Finance', 'Admin', 'Auditor', 'OcrTrainer', 'FinanceReopen'];
  const id = '12345678-1234-1234-1234-123456789abc';
  const paths = routes.map(route => '/' + route);
  paths.push('/reports/' + id, ...['financials', 'history', 'erp'].map(tab => '/reports/' + id + '/' + tab));
  for (const edit of ['', '/edit']) {
    paths.push('/finance/reports/' + id + edit,
      ...['financials', 'history', 'erp', 'approvals'].map(tab => '/finance/reports/' + id + edit + '/' + tab));
  }
  return paths.map(path => {
    const route = readRoute(path);
    if (route.page === 'not-found') throw Error('Route inventory mismatch: ' + path);
    return { path, page: route.page, ...(route.tab ? { tab: route.tab } : {}),
      allowedRoles: roles.filter(role => canVisit(route, [role])), routeUnrestricted: canVisit(route, []) };
  });
}
export function buildInventory() {
  const files = walk(srcRoot);
  const entries = files.flatMap(path => scanUiSource(readFileSync(path, 'utf8'), relative(uiRoot, path).split(sep).join('/')));
  const byKind = Object.fromEntries(Object.keys(tags).map(kind => [kind, entries.filter(e => e.kind === kind).length]));
  const byFile = Object.fromEntries(files.map(path => {
    const name = relative(uiRoot, path).split(sep).join('/');
    return [name, entries.filter(e => e.file === name).length];
  }));
  return {
    schema: 1,
    scope: 'Static TSX declaration candidates, not runtime counts or authorization. Dynamic labels, props, conditions and handlers are source expressions. SVGs include decorative candidates.',
    summary: { filesScanned: files.length, candidates: entries.length, byKind, byFile },
    routes: routeInventory(),
    entries,
  };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const inventory = buildInventory();
  console.log(JSON.stringify(process.argv.includes('--summary') ? { summary: inventory.summary, routes: inventory.routes } : inventory, null, 2));
}
