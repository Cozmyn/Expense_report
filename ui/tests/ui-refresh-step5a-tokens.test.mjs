import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(ui, path), 'utf8');
const inventory = JSON.parse(read('design-token-inventory.json'));
const mapping = JSON.parse(read('design-token-map-step5a.json'));
const sourceFiles = root => readdirSync(root, { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? sourceFiles(join(root, entry.name)) :
    entry.isFile() && /\.(?:css|[cm]?[jt]sx?|[cm]ts|html|svg|json|webmanifest|xml)$/i.test(entry.name)
      ? [join(root, entry.name)] : []);
const runtime = [...sourceFiles(join(ui, 'src')), ...sourceFiles(join(ui, 'public')), join(ui, 'index.html')]
  .map(path => ({ path: relative(ui, path), text: readFileSync(path, 'utf8') }));
const css = read('src/styles/tokens.css');
const definitions = new Map([...css.matchAll(/^\s*(--lm-compat-color-[0-9a-f]+):\s*(#[0-9a-f]+);\s*$/gmi)]
  .map(([,name,value]) => [name, value.toLowerCase()]));
const retired = new Set(mapping.compatibilityTokens.filter(token => ['retired-in-lot-3','retired-in-5a-candidate'].includes(token.declarationStatus)).map(token => token.token));

test('Step 5A preserves the full historical inventory and every retired token mapping', () => {
  const historical = Object.values(inventory.colors).filter(entry => entry.token.startsWith('--lm-compat-color-'));
  assert.equal(historical.length, 261);
  assert.equal(mapping.compatibilityTokens.length, historical.length);
  assert.equal(new Set(mapping.compatibilityTokens.map(token => token.token)).size, historical.length);
  assert.equal(Object.keys(mapping.legacyAliases).length, Object.keys(inventory.legacyAliases).length);
  for (const entry of historical) {
    const mapped = mapping.compatibilityTokens.find(token => token.token === entry.token);
    assert.ok(mapped, entry.token);
    assert.equal(mapped.value.toLowerCase(), entry.value.toLowerCase(), entry.token);
  }
  assert.equal(retired.size, mapping.summary.retiredCompatibilityDeclarations);
  assert.ok(retired.size >= 22);
  for (const token of mapping.compatibilityTokens) {
    if (retired.has(token.token)) assert.equal(definitions.has(token.token), false, token.token);
    else assert.equal(definitions.get(token.token), token.value.toLowerCase(), token.token);
  }
  assert.equal(definitions.size, mapping.summary.compatibilityDeclarationsRemaining);
});

test('Step 5A retired compatibility properties have no runtime consumers', () => {
  let compatReferences = 0, legacyReferences = 0;
  for (const file of runtime) {
    // All remaining compatibility names must be statically defined; a
    // computed name or a retired name is not allowed in runtime sources.
    for (const name of file.text.matchAll(/--lm-compat-color-[0-9a-f]*/g)) {
      assert.match(name[0], /^--lm-compat-color-[0-9a-f]+$/, file.path + ' dynamic compatibility name');
      assert.ok(!retired.has(name[0]), file.path + ' retired ' + name[0]);
      assert.ok(definitions.has(name[0]), file.path + ' undefined ' + name[0]);
    }
    compatReferences += [...file.text.matchAll(/var\(\s*--lm-compat-color-[0-9a-f]+/g)].length;
    legacyReferences += [...file.text.matchAll(/var\(\s*--lm-legacy-[\w-]+/g)].length;
  }
  assert.equal(compatReferences, mapping.summary.remainingCompatReferences);
  assert.equal(legacyReferences, mapping.summary.remainingLegacyReferences);
});

test('Step 5A complete candidate has no compatibility or legacy declarations or consumers in runtime', () => {
  assert.equal(retired.size, 261);
  assert.equal(definitions.size, 0);
  assert.equal(mapping.summary.remainingCompatReferences, 0);
  assert.equal(mapping.summary.remainingLegacyReferences, 0);
  for (const file of runtime) assert.doesNotMatch(file.text, /--lm-(?:compat-color|legacy)-/, file.path);
  assert.equal(mapping.lot4.replacements.length, 281);
  assert.equal(mapping.lot4.retiredCompatibilityDeclarations.length, 239);
  assert.equal(mapping.lot4.retiredLegacyDeclarations.length, 17);
  for (const replacement of mapping.lot4.replacements) {
    assert.ok(replacement.reason.trim(), replacement.selector);
    assert.ok(replacement.role.startsWith('--lm-'), replacement.selector);
    assert.doesNotMatch(replacement.role, /compat-color|legacy/);
    assert.match(replacement.newLight, /^#[0-9a-f]{6}$/i);
    assert.match(replacement.newDark, /^#[0-9a-f]{6}$/i);
  }
});
test('Step 5A semantic token contrast meets the explicitly enumerated pairs in light and dark', () => {
  const declarations = block => Object.fromEntries([...block.matchAll(/(--lm-[\w-]+):\s*([^;]+);/g)].map(([,name,value]) => [name,value.trim()]));
  const light = declarations(css.match(/:root\s*\{([\s\S]*?)\}/)[1]);
  const dark = {...light,...declarations(css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)[1])};
  function value(name,theme,seen=new Set()) {
    assert.ok(!seen.has(name), 'Cyclic token '+name);seen.add(name);
    const raw=theme[name];assert.ok(raw,'Missing token '+name);
    const alias=raw.match(/^var\((--lm-[\w-]+)\)$/);
    return alias?value(alias[1],theme,seen):raw;
  }
  function luminance(hex) {
    assert.match(hex,/^#[0-9a-f]{6}$/i);
    return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
      .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
  }
  const pairs=[["--lm-text","--lm-canvas",4.5],["--lm-text","--lm-surface",4.5],["--lm-text","--lm-surface-subtle",4.5],["--lm-text","--lm-accent-surface",4.5],["--lm-text","--lm-success-surface",4.5],["--lm-text","--lm-warning-surface",4.5],["--lm-text","--lm-danger-surface",4.5],["--lm-text","--lm-info-surface",4.5],["--lm-text","--lm-review-surface",4.5],["--lm-muted","--lm-canvas",4.5],["--lm-muted","--lm-surface",4.5],["--lm-muted","--lm-surface-subtle",4.5],["--lm-muted","--lm-accent-surface",4.5],["--lm-muted","--lm-success-surface",4.5],["--lm-muted","--lm-warning-surface",4.5],["--lm-muted","--lm-danger-surface",4.5],["--lm-muted","--lm-info-surface",4.5],["--lm-muted","--lm-review-surface",4.5],["--lm-brand-ink","--lm-canvas",4.5],["--lm-brand-ink","--lm-surface",4.5],["--lm-brand-ink","--lm-surface-subtle",4.5],["--lm-brand-ink","--lm-accent-surface",4.5],["--lm-brand-ink","--lm-success-surface",4.5],["--lm-brand-ink","--lm-warning-surface",4.5],["--lm-brand-ink","--lm-danger-surface",4.5],["--lm-brand-ink","--lm-info-surface",4.5],["--lm-brand-ink","--lm-review-surface",4.5],["--lm-success","--lm-success-surface",4.5],["--lm-warning","--lm-warning-surface",4.5],["--lm-danger","--lm-danger-surface",4.5],["--lm-info","--lm-info-surface",4.5],["--lm-review","--lm-review-surface",4.5],["--lm-control-border","--lm-canvas",3],["--lm-control-border","--lm-surface",3],["--lm-control-border","--lm-surface-subtle",3],["--lm-control-border","--lm-accent-surface",3],["--lm-focus","--lm-canvas",3],["--lm-focus","--lm-surface",3],["--lm-focus","--lm-surface-subtle",3],["--lm-focus","--lm-accent-surface",3],["--lm-primary-foreground","--lm-primary",4.5],["--lm-primary-foreground","--lm-primary-hover",4.5],["--lm-auth-story-text","--lm-auth-story-surface",4.5],["--lm-auth-story-muted","--lm-auth-story-surface",4.5],["--lm-auth-mark-ink","--lm-auth-mark-surface",4.5],["--lm-print-text","--lm-white",4.5]];
  for(const [mode,theme] of Object.entries({light,dark}))for(const [fg,bg,min] of pairs){
    const a=luminance(value(fg,theme)),b=luminance(value(bg,theme));
    const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    assert.ok(ratio>=min,mode+' '+fg+' / '+bg+': '+ratio.toFixed(3)+' < '+min);
  }
});


test('5A informational icons, status text and selection affordances use theme-aware semantic ink', () => {
  const workspace = read('src/workspace.css');
  assert.match(workspace, /\.workflow-icon\{[^}]*background:var\(--lm-info-surface\);color:var\(--lm-info\)\}/);
  assert.match(workspace, /\.finance-payment-status\[data-state="Exported"\],\.finance-payment-status\[data-state="Submitted"\]\{background:var\(--lm-info-surface\);color:var\(--lm-info\)\}/);
  assert.match(workspace, /\.finance-focus-tab\.is-current\{outline-color:var\(--lm-brand-ink,currentColor\)\}/);
  assert.match(workspace, /\.import-progress li\[data-progress="current"\]\{border-color:var\(--lm-brand-ink\);font-weight:700\}/);
  assert.match(workspace, /\.user-account-row\.is-selected\{outline:2px solid var\(--lm-brand-ink\)/);
  assert.match(workspace, /\.statement-candidates \.is-current\{outline:2px solid var\(--lm-brand-ink\)/);
});
