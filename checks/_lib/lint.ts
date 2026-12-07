// Shared by the lint checks at execute, fix and pr: run each command in hero-factory.yaml `lint`.
// The human writes that list, so the commands are trusted, but still run without a shell.
import { spawnSync } from 'node:child_process';
import { ctx, emit, finding, type Finding } from './lib.ts';
import { argv, readSettings } from '../../tools/hero-factory/settings.ts';

export function runLint(id: string): void {
  const c = ctx();
  const out: Finding[] = [];
  const budget = Number(process.env.HERO_FACTORY_CHECK_TIMEOUT_MS ?? 60_000) - 5_000;
  const started = Date.now();
  for (const cmd of readSettings(c.root).lint) {
    const args = argv(cmd);
    if (!args) {
      out.push(finding(id, 'lint-shell', `"${cmd}" in hero-factory.yaml lint uses shell syntax; put it in a package script and list that`, 'fail'));
      continue;
    }
    const left = budget - (Date.now() - started);
    if (left <= 0) {
      out.push(finding(id, 'lint-timeout', `no time left to run "${cmd}" (raise HERO_FACTORY_CHECK_TIMEOUT_MS)`, 'fail'));
      continue;
    }
    const win = process.platform === 'win32' && /^(npm|npx)$/.test(args[0]);
    const r = spawnSync(win ? `${args[0]}.cmd` : args[0], args.slice(1), { cwd: c.root, encoding: 'utf8', timeout: left, maxBuffer: 16 * 1024 * 1024 });
    if (r.status !== 0) {
      const tail = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error && !r.stdout ? r.error.message : ''}`.trim().split('\n').slice(-6).join(' | ');
      out.push(finding(id, 'lint-failed', `"${cmd}" ${r.error && (r.error as any).code === 'ETIMEDOUT' ? 'timed out' : `exited ${r.status}`}: ${tail}`, 'fail'));
    }
  }
  emit(out);
}
