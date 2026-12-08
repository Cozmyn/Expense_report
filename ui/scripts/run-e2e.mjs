import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
const ui = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
// Same Playwright CLI, configuration, projects, arguments and exit status.
const run = spawnSync(process.execPath, [cli, 'test', ...args], { cwd: ui, stdio: 'inherit' });
if (run.error) console.error(run.error);
let code = run.status ?? 1;
// Discovery and help never touch prior evidence; local runs keep raw files.
const inspection = args.some(arg => ['--list', '--help', '-h', '--version', '-V'].includes(arg));
if (process.env.GITHUB_ACTIONS === 'true' && !inspection) {
  // After all tests AND reporters have finished, compact success/failure evidence.
  const pack = spawnSync('python3', [
    join(ui, 'scripts', 'compact-browser-evidence.py'), 'pack', join(ui, 'test-results'),
    // Passing suites may run close to the job deadline. Retain all original
    // PNG bytes via fast SHA-256 deduplication; failed suites need the smaller
    // lossless WebP review archive. Neither path changes test results.
    ...(code === 0 ? ['--png-only'] : []),
  ], { cwd: ui, stdio: 'inherit' });
  if (pack.error || pack.status !== 0) {
    console.error('Browser evidence packaging failed; original evidence retained.', pack.error ?? '');
    code = code || 1;
  }
}
process.exitCode = code;
