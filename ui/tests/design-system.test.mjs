import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('official Tailwind v4 plugin and matching npm lock are configured', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.devDependencies.tailwindcss, '4.3.5');
  assert.equal(pkg.devDependencies['@tailwindcss/vite'], '4.3.5');
  for (const name of ['tailwindcss', '@tailwindcss/vite']) {
    const entry = lock.packages['node_modules/' + name];
    assert.equal(entry.version, pkg.devDependencies[name]);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(entry.integrity, /^sha512-/);
  }
  assert.match(read('vite.config.ts'), /import tailwindcss from '@tailwindcss\/vite'/);
  assert.match(read('vite.config.ts'), /plugins:\s*\[tailwindcss\(\)\]/);
  const css = read('src/styles/tailwind.css');
  assert.match(css, /@import "tailwindcss\/utilities.css"/);
  assert.doesNotMatch(css, /@import "tailwindcss\/preflight.css"/);
  assert.match(css, /prefix\(tw\)/);
  assert.match(css, /@theme inline/);
  assert.match(read('src/main.tsx'), /import '\.\/styles\/tailwind.css'/);
});

test('theme bridge preserves the established typography scale and reduced motion', () => {
  const tokens = read('src/styles/tokens.css');
  assert.match(tokens, /--lm-green-primary:\s*#1E6E37/);
  assert.match(tokens, /:root\[data-theme="dark"\]/);
  const styles = read('src/style.css');
  assert.match(styles, /--font-secondary:\s*1rem/);
  assert.match(styles, /--font-ui:\s*1\.0625rem/);
  assert.match(styles, /--font-body:\s*1\.125rem/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
});
