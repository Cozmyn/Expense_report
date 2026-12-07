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
const retired = new Set(mapping.compatibilityTokens.filter(token => token.declarationStatus === 'retired-in-lot-3').map(token => token.token));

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
