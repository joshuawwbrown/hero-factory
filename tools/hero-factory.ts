#!/usr/bin/env node
// Entry point: node tools/hero-factory.ts <command>  (Node 22.18+ runs TypeScript as is).
// Installs the CLI's one dependency (yaml) next to it on first run, then hands over to cli.ts.
// Written without import/require so it loads the same whether the repo's package.json says
// "type": "module" or nothing at all.
const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs');
const path = process.getBuiltinModule('node:path') as typeof import('node:path');
const cp = process.getBuiltinModule('node:child_process') as typeof import('node:child_process');
const url = process.getBuiltinModule('node:url') as typeof import('node:url');

const dir = path.join(path.dirname(fs.realpathSync(process.argv[1])), 'hero-factory');
if (!fs.existsSync(path.join(dir, 'node_modules', 'yaml', 'package.json'))) {
  const win = process.platform === 'win32';
  const r = cp.spawnSync(win ? 'npm.cmd' : 'npm', ['install', '--prefix', dir, '--no-audit', '--no-fund', '--silent'], { stdio: ['ignore', 'ignore', 'inherit'], shell: win });
  if (r.status !== 0) {
    process.stderr.write(`hero-factory: could not install its dependency (yaml). Run: npm install --prefix ${dir}\n`);
    process.exit(1);
  }
}
import(url.pathToFileURL(path.join(dir, 'cli.ts')).href).then(
  async (m) => {
    process.exitCode = await m.main(process.argv.slice(2));
  },
  (e) => {
    process.stderr.write(`hero-factory: ${e?.stack ?? e}\n`);
    process.exitCode = 1;
  },
);
