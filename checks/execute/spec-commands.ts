// execute (and fix): run the spec's own commands (spec.checks). Each must exit 0. A command runs
// only if it matches a pattern in hero-factory.yaml `commands`, and never through a shell: a spec is
// written by the hero, so this check must not become a way to run anything without a prompt.
import { spawnSync } from 'node:child_process';
import { ctx, emit, finding, readRecord, taskFile, type Finding } from '../_lib/lib.ts';
import { allowedCommand, parseSpecCommand, readSettings } from '../../tools/hero-factory/settings.ts';

const ID = 'execute/spec-commands';
const c = ctx();
const spec = readRecord(taskFile(c, 'spec.yaml'), 'spec/1');
const { commands } = readSettings(c.root);
const out: Finding[] = [];
const budget = Number(process.env.HERO_FACTORY_CHECK_TIMEOUT_MS ?? 60_000) - 5_000;
const started = Date.now();
for (const cmd of (spec.checks ?? []) as string[]) {
  const parsed = parseSpecCommand(cmd);
  if (!parsed) {
    out.push(finding(ID, 'spec-command-shell', `"${cmd}" uses shell syntax; a spec command is one plain command`, 'fail'));
    continue;
  }
  const { args, negate, text } = parsed;
  if (args.some((a) => /^--output(=|$)/.test(a))) {
    out.push(finding(ID, 'spec-command-writes', `"${cmd}" writes a file (--output); a spec command only reads`, 'fail'));
    continue;
  }
  if (!allowedCommand(text, commands)) {
    out.push(finding(ID, 'spec-command-not-allowed', `"${cmd}" matches no pattern in hero-factory.yaml commands; ask the human to add it there, or use one that does`, 'fail'));
    continue;
  }
  const left = budget - (Date.now() - started);
  if (left <= 0) {
    out.push(finding(ID, 'spec-command-timeout', `no time left to run "${cmd}" (raise HERO_FACTORY_CHECK_TIMEOUT_MS)`, 'fail'));
    continue;
  }
  const win = process.platform === 'win32' && /^(npm|npx)$/.test(args[0]);
  const r = spawnSync(win ? `${args[0]}.cmd` : args[0], args.slice(1), { cwd: c.root, encoding: 'utf8', timeout: left, maxBuffer: 16 * 1024 * 1024 });
  if (r.error && (r.error as any).code === 'ENOENT') {
    out.push(finding(ID, 'spec-command-failed', `"${cmd}": ${args[0]} is not installed`, 'fail'));
  } else if (negate ? r.status === 0 : r.status !== 0) {
    if (negate) {
      out.push(finding(ID, 'spec-command-failed', `"${cmd}": expected ${text} to fail, and it passed`, 'fail'));
      continue;
    }
    const tail = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error && !r.stdout ? r.error.message : ''}`.trim().split('\n').slice(-4).join(' | ');
    out.push(finding(ID, 'spec-command-failed', `"${cmd}" ${r.error && (r.error as any).code === 'ETIMEDOUT' ? 'timed out' : `exited ${r.status}`}: ${tail}`, 'fail'));
  }
}
emit(out);
