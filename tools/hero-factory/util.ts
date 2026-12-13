// Small helpers shared by every command: running programs, time, hashing, arguments.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export class UserError extends Error {
  code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

export function run(cmd: string, args: string[], opts: { cwd?: string; input?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}): RunResult {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    input: opts.input,
    env: opts.env ?? process.env,
    encoding: 'utf8',
    timeout: opts.timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    return { status: 124, stdout: r.stdout ?? '', stderr: `timed out after ${opts.timeout} ms` };
  }
  if (r.error) return { status: 127, stdout: '', stderr: String(r.error.message) };
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/** Local time as ISO 8601 with the local offset, to the second: 2026-12-08T10:33:05-07:00. */
/** The chat phrase's first word: the hero skill's name, `hero` unless install renamed it (kit.yaml skill:). */
export function skillName(root: string): string {
  try {
    const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs');
    const m = fs.readFileSync(`${root}/kit.yaml`, 'utf8').match(/^skill:\s*([\w-]+)/m);
    return m ? m[1] : 'hero';
  } catch {
    return 'hero';
  }
}

export function now(d: Date = clock()): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`
  );
}

/** Tests set HERO_FACTORY_NOW to freeze or move the clock. */
export function clock(): Date {
  const fixed = process.env.HERO_FACTORY_NOW;
  return fixed ? new Date(fixed) : new Date();
}

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export function fileSha(path: string): string | null {
  return existsSync(path) && statSync(path).isFile() ? sha256(readFileSync(path)) : null;
}

export function words(text: string): number {
  return (text.match(/\S+/g) ?? []).length;
}

export function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

export function isDir(p: string): boolean {
  return existsSync(p) && statSync(p).isDirectory();
}

export function repoRoot(cwd = process.cwd()): string {
  const r = run('git', ['rev-parse', '--show-toplevel'], { cwd });
  if (r.status !== 0) throw new UserError('Not inside a git repository. Run hero-factory from your repo.');
  return r.stdout.trim();
}

export function kebab(s: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
}

// ---------- arguments ----------

export interface Args {
  _: string[];
  flags: Record<string, string[]>;
}

/** --name value, --name=value, repeated flags collect; booleans are listed in `bools`. `--` ends flags. */
export function parseArgs(argv: string[], bools: string[] = []): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      let name = a.slice(2);
      let value: string;
      const eq = name.indexOf('=');
      if (eq >= 0) {
        value = name.slice(eq + 1);
        name = name.slice(0, eq);
        if (bools.includes(name) && value !== 'true' && value !== 'false') throw new UserError(`--${name} takes no value (or =true / =false), got "${value}"`);
      } else if (bools.includes(name)) {
        value = 'true';
      } else {
        if (i + 1 >= argv.length) throw new UserError(`--${name} needs a value`);
        value = argv[++i];
      }
      (out.flags[name] ??= []).push(value);
    } else {
      out._.push(a);
    }
  }
  return out;
}

export function flag(a: Args, name: string): string | undefined {
  const v = a.flags[name];
  return v ? v[v.length - 1] : undefined;
}

export function need(a: Args, name: string): string {
  const v = flag(a, name);
  if (v === undefined || v === '') throw new UserError(`--${name} is required`);
  return v;
}

export function bool(a: Args, name: string): boolean {
  return flag(a, name) === 'true';
}

export function all(a: Args, name: string): string[] {
  return a.flags[name] ?? [];
}

export function rel(root: string, p: string): string {
  return p.startsWith(root + '/') ? p.slice(root.length + 1) : p;
}

export function j(...p: string[]): string {
  return join(...p);
}
