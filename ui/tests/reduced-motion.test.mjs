import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('reduced motion disables transitions instead of starting transitions on every property', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{([^}]+)\}/);
  assert.ok(rule, 'Global reduced-motion rule must include pseudo-elements');
  assert.match(rule[1], /\btransition\s*:\s*none\s*!important\s*;/);
  assert.doesNotMatch(rule[1], /\btransition-duration\s*:/,
    'A nonzero duration activates the default all-property transition');
  assert.match(rule[1], /\bscroll-behavior\s*:\s*auto\s*!important\s*;/);
});
