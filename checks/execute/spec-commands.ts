// execute (and fix): run the spec's own commands (spec.checks). Each must exit 0.
import { spawnSync } from 'node:child_process';
import { ctx, emit, finding, readRecord, taskFile, type Finding } from '../_lib/lib.ts';

const ID = 'execute/spec-commands';
const c = ctx();
const spec = readRecord(taskFile(c, 'spec.yaml'), 'spec/1');
const out: Finding[] = [];
const budget = Number(process.env.HERO_FACTORY_CHECK_TIMEOUT_MS ?? 60_000) - 5_000;
const started = Date.now();
for (const cmd of (spec.checks ?? []) as string[]) {
  const left = budget - (Date.now() - started);
  if (left <= 0) {
    out.push(finding(ID, 'spec-command-timeout', `no time left to run "${cmd}" (raise HERO_FACTORY_CHECK_TIMEOUT_MS)`, 'fail'));
    continue;
  }
  const r = spawnSync(cmd, { cwd: c.root, shell: true, encoding: 'utf8', timeout: left, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) {
    const tail = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-4).join(' | ');
    out.push(finding(ID, 'spec-command-failed', `"${cmd}" ${r.error ? 'timed out' : `exited ${r.status}`}: ${tail}`, 'fail'));
  }
}
emit(out);
