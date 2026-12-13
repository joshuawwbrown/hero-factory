// Test helpers: throwaway repos with a bare "origin", and a way to run the CLI in them.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CLI = join(KIT, 'tools', 'hero-factory.ts');

export function sh(cwd: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERO_FACTORY_'))), ...env }, input });
  return { status: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

export function git(cwd: string, ...args: string[]) {
  const r = sh(cwd, 'git', args);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.err}`);
  return r.out.trim();
}

export function hf(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string) {
  return sh(cwd, process.execPath, [CLI, ...args], { HERO_FACTORY_GH: '/nonexistent-gh', CLAUDE_PROJECT_DIR: '', CLAUDE_CODE_SESSION_ID: '', ...env }, input);
}

/** A bare origin with one commit on main, and `n` clones of it. */
export function world(n = 1, opts: { checks?: boolean } = {}) {
  const top = mkdtempSync(join(tmpdir(), 'hf-test-'));
  const origin = join(top, 'origin.git');
  git(top, 'init', '-q', '--bare', '-b', 'main', origin);
  const seed = join(top, 'seed');
  git(top, 'clone', '-q', origin, seed);
  setUser(seed);
  writeFileSync(join(seed, '.gitignore'), 'node_modules/\n.hero-factory/\n/missions/*\n!/missions/demo/\n');
  writeFileSync(join(seed, 'README.md'), '# app\n');
  if (opts.checks) {
    cpSync(join(KIT, 'checks'), join(seed, 'checks'), { recursive: true });
    cpSync(join(KIT, 'tools'), join(seed, 'tools'), { recursive: true, filter: (s) => !s.includes('node_modules') });
  }
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'seed');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  const clones: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = join(top, `clone${i}`);
    git(top, 'clone', '-q', origin, c);
    setUser(c);
    if (opts.checks) {
      // the CLI's dependency, as `npm install` would have put it
      cpSync(join(KIT, 'tools', 'hero-factory', 'node_modules'), join(c, 'tools', 'hero-factory', 'node_modules'), { recursive: true });
    }
    clones.push(c);
  }
  return { top, origin, clones };
}

function setUser(dir: string) {
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
}

export function addCheck(repo: string, stage: string, name: string, body: string) {
  const d = join(repo, 'checks', stage);
  mkdirSync(d, { recursive: true });
  const p = join(d, name);
  writeFileSync(p, body);
  chmodSync(p, 0o755);
}
