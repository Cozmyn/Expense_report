import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('layout slots are presentational and retain the original app-owned navigation', () => {
  const app = read('src/main.tsx');
  const layout = read('src/components/layout/AppLayout.tsx');
  for (const component of ['AppLayout', 'Sidebar', 'Topbar', 'Breadcrumbs', 'PageHeader', 'AuthLayout']) {
    const source = read('src/components/layout/' + component + '.tsx');
    assert.doesNotMatch(source, /\b(?:useState|useEffect|fetch|localStorage|history|api)\s*\(/, component);
    assert.ok(app.includes(component), component);
  }
  assert.match(layout, /<main id="lm-main-content" tabIndex=\{\-1\} className="lm-main tw:min-w-0">\{children\}<\/main>/);
  assert.match(layout, /href="#lm-main-content"/);
  assert.match(layout, /document\.getElementById\('lm-main-content'\)\?\.focus\(\)/);
  assert.match(app, /flushSync\(\(\) => Mobile\(true\)\)/);
  assert.match(app, /event\.key !== 'Tab'/);
  assert.match(app, /nav\.filter\(\(\[id\]: any\) => group\.ids\.includes\(id\)\)/);
  assert.match(app, /canVisit\(route, me\.roles\)/);
  assert.match(app, /id="primary-navigation"/);
  assert.match(app, /aria-controls="primary-navigation"/);
  assert.match(app, /ref=\{mobileMenuClose\}/);
  assert.match(app, /ref=\{mobileMenuOpen\}/);
  assert.match(app, /mobileMenuRestoreFocus\.current = mobileMenuOpen\.current/);
  assert.match(app, /flushSync\(\(\) => Mobile\(true\)\);\s*mobileMenuClose\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(app, /useLayoutEffect\(\(\) => \{\s*if \(!mobile\)/);
  assert.doesNotMatch(app, /window\.requestAnimationFrame\(\(\) => \{\s*mobileMenuClose\.current\?\.focus/,
    'Opening focus must not be reapplied after keyboard navigation begins');
  assert.match(app, /window\.cancelAnimationFrame\(frame\)/);
  assert.match(app, /previousFocus\.focus\(\{ preventScroll: true \}\)/);
  assert.match(app, /window\.history\.scrollRestoration = 'manual'/);
  assert.match(app, /window\.history\.scrollRestoration = previousRestoration/);
  assert.match(app, /const top = pendingTabScroll\.current \?\? 0;/);
  assert.match(app, /pendingTabScroll\.current = null;\s*window\.scrollTo\(\{ top, left: 0, behavior: 'instant' \}\);\s*\}, \[navigationPath\]\)/);
  assert.match(app, /reportTabScroll\.current\.set\(previousPath, window\.scrollY\)/);
  assert.match(app, /reportTabScroll\.current\.clear\(\)/);
});

test('Iconify uses local Tabler icon objects and retains the Lucide fallback', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(pkg.dependencies['@iconify/react'], '6.0.2');
  const entry = lock.packages['node_modules/@iconify/react'];
  assert.equal(entry.version, pkg.dependencies['@iconify/react']);
  assert.match(entry.integrity, /^sha512-/);
  const icons = read('src/components/ui/Icon.tsx');
  assert.match(icons, /from '@iconify\/react'/);
  assert.match(icons, /<Iconify icon=\{icon\}/);
  assert.match(icons, /<Fallback size=\{size\}/);
  assert.doesNotMatch(icons, /<Iconify icon=["']/);
  const data = JSON.parse(icons.match(/const localIcons = (\{[\s\S]*?\}) satisfies Record/)[1]);
  assert.equal(Object.keys(data).length, 15);
  for (const icon of Object.values(data)) {
    assert.equal(icon.width, 24);
    assert.equal(icon.height, 24);
    assert.match(icon.body, /stroke="currentColor"/);
    assert.doesNotMatch(icon.body, /<(?:script|image|use|foreignObject)\b|\b(?:href|src)\s*=/i);
  }
});

test('new layout keeps the established viewport breakpoint and readable typography', () => {
  const css = read('src/styles/layout.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /--sidebar-width:\s*270px/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /font-size:\s*var\(--font-body\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  const tiny = [...css.matchAll(/\bfont-size\s*:\s*(\d+(?:\.\d+)?)px\b/g)].filter(m => Number(m[1]) < 16);
  assert.deepEqual(tiny.map(m => m[0]), []);
  const auth = read('src/components/layout/AuthLayout.tsx');
  assert.match(auth, /className="internal-login tw:bg-background lm-auth"/);
  assert.match(auth, /className="lm-auth-story" aria-hidden="true"/);
});
