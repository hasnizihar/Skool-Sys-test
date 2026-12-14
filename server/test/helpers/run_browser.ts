import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const testDir = path.resolve(import.meta.dirname, '..');
const rootDir = path.resolve(testDir, '../..');
const browserFiles = fs
  .readdirSync(testDir)
  .filter((f) => f.endsWith('_browser_real.test.ts'))
  .sort()
  .map((f) => path.join('test', f));

console.log('='.repeat(80));
console.log('SkoolSys 2.0: Sequential Playwright Browser E2E Runner');
console.log(`Working Dir: ${rootDir}`);
console.log(`Discovered Browser Test Suites (${browserFiles.length}):`);
browserFiles.forEach((f, idx) => {
  console.log(`  [${String(idx + 1).padStart(2, '0')}] ${f}`);
});
console.log('='.repeat(80));

const tsxCli = path.resolve(testDir, '../node_modules/tsx/dist/cli.mjs');

for (const file of browserFiles) {
  console.log(`\n>>> Running Browser Suite: ${file}`);
  const res = spawnSync(process.execPath, [tsxCli, '--test', '--test-reporter=spec', file], {
    stdio: 'inherit',
    cwd: path.resolve(testDir, '..')
  });
  if ((res.status ?? 1) !== 0) {
    console.error(`\n❌ Browser suite failed: ${file}`);
    process.exit(res.status ?? 1);
  }
}

console.log('\n✅ All Playwright Browser E2E Suites Passed!');
