import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

const css = read('src/styles/tokens.css');
function declarations(block) {
  return Object.fromEntries([...block.matchAll(/(--lm-[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value.trim()]));
}
const light = declarations(css.match(/:root\s*\{([\s\S]*?)\}/)[1]);
const dark = { ...light, ...declarations(css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)[1]) };
function resolve(name, tokens, seen = new Set()) {
  assert.ok(!seen.has(name), 'Cyclic token ' + name);
  seen.add(name);
  const value = tokens[name];
  assert.ok(value, 'Missing token ' + name);
  const alias = value.match(/^var\((--lm-[\w-]+)\)$/);
  return alias ? resolve(alias[1], tokens, seen) : value;
}
function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const values = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const textPairs = [
  ['text', 'canvas'], ['text', 'surface'], ['text', 'surface-subtle'],
  ['muted', 'canvas'], ['muted', 'surface'], ['muted', 'surface-subtle'],
  ['primary-foreground', 'primary'], ['primary-foreground', 'primary-hover'],
  ['brand-ink', 'surface'], ['brand-ink', 'accent-surface'],
  ['success', 'success-surface'], ['warning', 'warning-surface'],
  ['info', 'info-surface'], ['review', 'review-surface'], ['danger', 'danger-surface'],
];
const controlPairs = [
  ['control-border', 'surface'], ['control-border', 'surface-subtle'], ['control-border', 'canvas'],
  ['focus', 'surface'], ['focus', 'canvas'], ['focus', 'accent-surface'],
];
for (const [mode, tokens] of Object.entries({ light, dark })) {
  test(mode + ' palette text and control pairs meet targeted WCAG AA contrast thresholds', () => {
    const pairs = [
      ...textPairs.map(pair => [...pair, 4.5]),
      ...controlPairs.map(pair => [...pair, 3]),
      ...(mode === 'dark' ? [['primary-outline', 'surface', 3], ['primary-outline', 'canvas', 3]] : []),
    ];
    for (const [fg, bg, minimum] of pairs) {
      const ratio = contrast(resolve('--lm-' + fg, tokens), resolve('--lm-' + bg, tokens));
      assert.ok(ratio >= minimum, mode + ' ' + fg + ' / ' + bg + ': ' + ratio.toFixed(2) + ' < ' + minimum);
    }
  });
}

test('final polish preserves focus, reduced-motion and original document rendering', () => {
  const polish = read('src/styles/polish.css');
  assert.match(read('src/main.tsx'), /import '\.\/styles\/polish.css'/);
  assert.match(polish, /\.lm-skip-link:focus\s*\{/);
  assert.match(polish, /outline:\s*3px solid var\(--lm-focus\)/);
  assert.match(polish, /prefers-reduced-motion:\s*reduce/);
  assert.match(polish, /forced-colors:\s*active/);
  assert.doesNotMatch(polish, /\b(?:filter|object-fit)\s*:/);
  assert.doesNotMatch(polish, /\.document-image-(?:stage|scroll)\s*\{/);
  assert.doesNotMatch(polish, /\bfont-size\s*:\s*(?:[0-9]|1[0-5])px\b/);
  assert.match(read('src/components/ui/button.tsx'), /data-variant=\{variant \?\? 'default'\}/);
  assert.match(read('src/ReportList.tsx'), /<TableHead aria-label=\{t\('Acțiuni', 'Actions'\)\} \/>/);
});
