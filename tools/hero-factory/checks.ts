// The check runner. A check is any executable in checks/<stage>/ or checks/local/<stage>/; it prints
// a YAML (or JSON) list of findings. Broken checks count as failures, never as passes.
import { readSettings, STYLE_CHECKS } from './settings.ts';
import { existsSync, readdirSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { basename, extname, join, resolve, relative } from 'node:path';
import { parseYaml, readRecord, tryRead, writeRecord, type Rec } from './records.ts';
import { FINDING_SPEC, STAGES, validateWith, type Stage } from './schemas.ts';
import { now, run, UserError, isDir } from './util.ts';
import { changedFiles, git, mergeBase, stagedFiles } from './git.ts';
import { stageShas } from './receipts.ts';
import { readLocal } from './hero.ts';

export interface Finding {
  check: string;
  file: string | null;
  line: number | null;
  class: string;
  message: string;
  severity: 'fail' | 'warn' | 'waived';
}

export interface CheckRun {
  id: string;
  findings: Finding[];
}

const STAGE_DIRS: Record<Stage, string[]> = {
  research: ['research'],
  spec: ['spec'],
  execute: ['execute'],
  review: ['review'],
  fix: ['execute', 'fix'],
  pr: ['pr'],
};

export function listChecks(root: string, stage: Stage): { id: string; path: string }[] {
  const off = new Set(readSettings(root).checks_off.filter((x) => STYLE_CHECKS.includes(x)));
  const out: { id: string; path: string }[] = [];
  for (const d of STAGE_DIRS[stage]) {
    for (const [prefix, dir] of [
      ['', join(root, 'checks', d)],
      ['local/', join(root, 'checks', 'local', d)],
    ] as const) {
      if (!isDir(dir)) continue;
      for (const f of readdirSync(dir).sort()) {
        const p = join(dir, f);
        if (f.startsWith('.') || f.startsWith('_') || /\.(md|txt|ya?ml|json)$/i.test(f) || !statSync(p).isFile()) continue;
        const id = `${prefix}${d}/${f.replace(/\.(ts|mjs|js|sh|py)$/, '')}`;
        if (!off.has(id)) out.push({ id, path: p });
      }
    }
  }
  return out;
}

function commandFor(path: string): [string, string[]] {
  switch (extname(path)) {
    case '.ts':
    case '.mjs':
    case '.js':
      return [process.execPath, [path]];
    case '.sh':
      return ['sh', [path]];
    case '.py':
      return ['python3', [path]];
    default:
      return [path, []];
  }
}

export function runCheck(root: string, c: { id: string; path: string }, stage: Stage, task: string | null, base: string, paths: string[]): CheckRun {
  const [cmd, pre] = commandFor(c.path);
  const args = [...pre, '--stage', stage, '--task', task ?? '', '--base', base, '--', ...paths];
  const timeout = Number(process.env.HERO_FACTORY_CHECK_TIMEOUT_MS ?? 60_000);
  const r = run(cmd, args, { cwd: root, timeout, env: { ...process.env, HERO_FACTORY_ROOT: root } });
  const broken = (message: string): CheckRun => ({ id: c.id, findings: [{ check: c.id, file: null, line: null, class: 'broken-check', message, severity: 'fail' }] });
  if (r.status === 124) return broken(`timed out after ${timeout / 1000} s`);
  if (r.status !== 0) return broken(`exited ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ') || 'no output'}`);
  const text = r.stdout.trim();
  if (!text) return { id: c.id, findings: [] };
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (e) {
    return broken(`printed something that is not YAML: ${(e as Error).message.split('\n')[0]}`);
  }
  if (parsed === null) return { id: c.id, findings: [] };
  if (!Array.isArray(parsed)) return broken('printed YAML that is not a list of findings');
  const findings: Finding[] = [];
  for (const f of parsed) {
    const errs = validateWith(f, FINDING_SPEC, 'finding');
    if (errs.length) return broken(`printed a malformed finding: ${errs.slice(0, 2).join('; ')}`);
    findings.push({ ...(f as Finding) });
  }
  return { id: c.id, findings };
}

export function stagePaths(root: string, stage: Stage, wd: string | null, base: string, staged: boolean): string[] {
  const relWd = wd ? relative(root, wd) : null;
  switch (stage) {
    case 'research': {
      const d = join(wd!, 'research');
      return isDir(d) ? readdirSync(d).filter((f) => f.endsWith('.md')).sort().map((f) => `${relWd}/research/${f}`) : [];
    }
    case 'spec':
      return [`${relWd}/spec.yaml`];
    case 'review':
      return [`${relWd}/review.yaml`];
    case 'pr':
      return staged ? stagedFiles(root) : changedFiles(root, base);
    default:
      return changedFiles(root, base);
  }
}

export function resolveTask(root: string, task: string | undefined): string | null {
  if (!task) return null;
  let wd = resolve(root, task);
  if (!existsSync(wd)) {
    // allow "<hero>/<task>" or a bare task name for the open hero
    const l = readLocal(root);
    const guess = task.includes('/') ? join(root, 'missions', task.split('/')[0], 'work', task.split('/')[1]) : l.session ? join(root, 'missions', l.session.hero, 'work', task) : '';
    if (guess && existsSync(guess)) wd = guess;
    else throw new UserError(`no task folder ${task} (expected missions/<id>/work/<task>/)`);
  }
  const parts = relative(root, wd).split(/[\\/]/);
  if (parts[0] !== 'missions' || parts[2] !== 'work' || parts.length !== 4) throw new UserError(`--task must be a folder missions/<id>/work/<task>/ (got ${relative(root, wd)})`);
  return wd;
}

export interface CheckResult {
  ok: boolean;
  report: string;
  runs: CheckRun[];
}

/**
 * The repo's checks import the repo's copy of the CLI (checks/_lib), which needs yaml beside it.
 * node tools/hero-factory.ts installs it on first run; run any other way (npx, CI), do it here.
 */
function ensureRepoDeps(root: string): void {
  const dir = join(root, 'tools', 'hero-factory');
  if (!existsSync(join(dir, 'package.json')) || existsSync(join(dir, 'node_modules', 'yaml', 'package.json'))) return;
  const win = process.platform === 'win32';
  const r = run(win ? 'npm.cmd' : 'npm', ['install', '--prefix', dir, '--no-audit', '--no-fund', '--silent']);
  if (r.status !== 0) throw new UserError(`the checks need yaml in ${relative(root, dir)}/node_modules and npm could not install it: run npm install --prefix ${relative(root, dir)}`);
}

export function cmdCheck(root: string, stage: string, o: { task?: string; base?: string; paths?: string[]; staged?: boolean; noReceipt?: boolean }): CheckResult {
  if (!(STAGES as readonly string[]).includes(stage)) throw new UserError(`stage must be one of ${STAGES.join(', ')}`);
  const st = stage as Stage;
  const wd = resolveTask(root, o.task);
  if (!wd && st !== 'pr') throw new UserError(`check ${st} needs --task missions/<id>/work/<task>`);
  if (wd && ['spec', 'review'].includes(st)) {
    const need = st === 'spec' ? 'spec.yaml' : 'review.yaml';
    if (!existsSync(join(wd, need))) throw new UserError(`no ${need} in ${relative(root, wd)} yet; write it with node tools/hero-factory.ts put`);
  }
  const partial = !!(o.paths?.length || (o.staged && st === 'pr')); // --staged narrows paths only for pr
  if (o.base) {
    // a mistyped base is a plain error, before anything that could clear a receipt
    const v = git(root, ['rev-parse', '--verify', '-q', `${o.base}^{commit}`]);
    if (v.status !== 0) throw new UserError(`--base ${o.base} is not a commit in this repo`);
  }
  const track = !!wd && !o.noReceipt && !partial; // only then does a run write or clear a receipt
  try {
    return runStage(root, st, wd, o, partial, track);
  } catch (e) {
    // an attempt that died after the stage was valid vouches for nothing: clear a receipt for this same change
    if (track) dropReceipt(root, wd!, st, o.base);
    throw e;
  }
}

/** Remove the stage's receipt when it is for the change as it is now (or when that cannot be told). */
function dropReceipt(root: string, wd: string, st: Stage, given?: string): void {
  const rp = join(wd, 'receipts', `${st}.yaml`);
  try {
    const prev = tryRead(rp, 'receipt/1');
    if (!prev) return;
    const shas = stageShas(root, wd, st, given ?? mergeBase(root));
    if (prev.input_sha !== shas.input || prev.output_sha !== shas.output) return; // a receipt for other work stays
  } catch {
    /* could not hash: do not leave a receipt we cannot vouch for */
  }
  rmSync(rp, { force: true });
}

function runStage(root: string, st: Stage, wd: string | null, o: { task?: string; base?: string; paths?: string[]; staged?: boolean; noReceipt?: boolean }, partial: boolean, track: boolean): CheckResult {
  const base = o.base ?? mergeBase(root);
  const paths = o.paths?.length ? o.paths : stagePaths(root, st, wd, base, !!o.staged && st === 'pr');
  const checks = listChecks(root, st);
  // no checks would pass vacuously, and a receipt would vouch for nothing
  if (!checks.length) throw new UserError(`no checks found for ${st} (looked in ${STAGE_DIRS[st].map((d) => `checks/${d}/ and checks/local/${d}/`).join(', ')}): the kit's checks are missing or all turned off`);
  ensureRepoDeps(root);
  const waivers = wd ? (tryRead(join(wd, 'waivers.yaml'), 'waivers/1')?.items ?? []) : [];
  const runs = checks.map((c) => runCheck(root, c, st, wd ? relative(root, wd) : null, base, paths));
  const usedWaivers: Rec[] = [];
  for (const r of runs) {
    const w = waivers.find((x: Rec) => x.check === r.id);
    if (!w) continue;
    let used = false;
    for (const f of r.findings) if (f.severity === 'fail' && f.class !== 'broken-check') ((f.severity = 'waived'), (used = true));
    if (used) usedWaivers.push({ check: w.check, words: w.words, at: w.at });
  }
  const all = runs.flatMap((r) => r.findings);
  const fails = all.filter((f) => f.severity === 'fail');
  const warns = all.filter((f) => f.severity === 'warn');
  const lines: string[] = [`check ${st}${wd ? ` --task ${relative(root, wd)}` : ''}: ${checks.length} check(s), ${paths.length} path(s)`];
  for (const f of all) lines.push(`  ${f.severity.toUpperCase().padEnd(6)} ${f.check}${f.file ? ` ${f.file}${f.line ? ':' + f.line : ''}` : ''} [${f.class}] ${f.message}`);
  const ok = fails.length === 0;
  lines.push(ok ? `PASS (${warns.length} warning(s)${usedWaivers.length ? `, ${usedWaivers.length} waived` : ''})` : `FAIL: ${fails.length} failure(s), ${warns.length} warning(s)`);
  if (ok && track && wd) {
    const shas = stageShas(root, wd, st, base);
    mkdirSync(join(wd, 'receipts'), { recursive: true });
    writeRecord(join(wd, 'receipts', `${st}.yaml`), {
      schema: 'receipt/1',
      stage: st,
      input_sha: shas.input,
      output_sha: shas.output,
      ...(o.base ? { base: o.base } : {}),
      checks: runs.map((r) => ({ check: r.id, result: r.findings.some((f) => f.severity === 'waived') ? 'waived' : r.findings.some((f) => f.severity === 'warn') ? 'warn' : 'pass' })),
      waived: usedWaivers,
      at: now(),
    });
    lines.push(`Receipt: ${relative(root, join(wd, 'receipts', `${st}.yaml`))}`);
    if (st === 'review') lines.push(recordFindings(root, wd));
  }
  if (!ok && track) dropReceipt(root, wd!, st, o.base ?? base); // a pass recorded for this same change is no longer true
  if (partial) lines.push(`No receipt: this run checked ${o.paths?.length ? 'explicit paths' : 'staged files'} only, not the whole stage.`);
  if (!ok) lines.push(wd ? `Fix what failed and run the check again. If a check is wrong in this case, ask the human, then: node tools/hero-factory.ts waive ${relative(root, wd)} <check> --words "<their words>"` : 'Fix what failed and try again.');
  return { ok, report: lines.join('\n'), runs };
}

/** Copy the review's findings into the hero's findings.yaml, so repeat classes show up. */
function recordFindings(root: string, wd: string): string {
  const heroDir = resolve(wd, '..', '..');
  const review = readRecord(join(wd, 'review.yaml'), 'review/1');
  const fp = join(heroDir, 'findings.yaml');
  const cur = tryRead(fp, 'findings/1') ?? { schema: 'findings/1', items: [] };
  const task = basename(wd);
  let added = 0;
  for (const f of review.findings) {
    if (cur.items.some((x: Rec) => x.task === task && x.quote === f.quote && x.class === f.class)) continue;
    cur.items.push({ task, class: f.class, quote: f.quote, why: f.why, at: now() });
    added++;
  }
  writeRecord(fp, cur);
  return `Findings: ${added} added to ${relative(root, fp)}`;
}

export function cmdWaive(root: string, task: string, check: string, words: string): string {
  const wd = resolveTask(root, task)!;
  if (!words?.trim()) throw new UserError('--words is required: the human\'s words allowing it, verbatim');
  const known = STAGES.flatMap((s) => listChecks(root, s).map((c) => c.id));
  if (!known.includes(check)) throw new UserError(`no check ${check}. Known: ${[...new Set(known)].join(', ')}`);
  const p = join(wd, 'waivers.yaml');
  const cur = tryRead(p, 'waivers/1') ?? { schema: 'waivers/1', items: [] };
  const sess = readLocal(root).session?.id ?? null;
  cur.items = cur.items.filter((x: Rec) => x.check !== check);
  cur.items.push({ check, words, at: now(), session: sess });
  writeRecord(p, cur);
  return `Waived ${check} for ${relative(root, wd)}. Receipts will name the waiver and the human's words.`;
}
