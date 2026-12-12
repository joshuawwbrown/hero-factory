// Git plumbing. A hero's folder lives in the working tree under missions/<id>/ (ignored on every
// code branch) and is mirrored to the `heroes` branch by building commits with a private index,
// so recording a turn never touches the branch or index the session is working on.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { redact } from './secrets.ts';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run, sha256, UserError } from './util.ts';

export const HEROES = () => process.env.HERO_FACTORY_HEROES_BRANCH || 'heroes';
export const offline = () => process.env.HERO_FACTORY_OFFLINE === '1';

export function git(root: string, args: string[], env?: NodeJS.ProcessEnv, input?: string) {
  return run('git', args, { cwd: root, env: env ? { ...process.env, ...env } : process.env, input });
}

export function gitOk(root: string, args: string[], env?: NodeJS.ProcessEnv): string {
  const r = git(root, args, env);
  if (r.status !== 0) throw new UserError(`git ${args.join(' ')} failed:\n${r.stderr.trim()}`);
  return r.stdout;
}

export function hasOrigin(root: string): boolean {
  return git(root, ['remote', 'get-url', 'origin']).status === 0;
}

function refSha(root: string, ref: string): string | null {
  const r = git(root, ['rev-parse', '--verify', '-q', ref]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Fetch the heroes branch. Returns null on success or a reason it could not be reached. */
export function fetchHeroes(root: string): string | null {
  if (offline() || !hasOrigin(root)) return offline() ? 'offline' : 'no origin remote';
  const r = git(root, ['fetch', '-q', 'origin', `+refs/heads/${HEROES()}:refs/remotes/origin/${HEROES()}`]);
  if (r.status === 0) return null;
  if (/couldn't find remote ref|not found/i.test(r.stderr)) return null; // branch not created yet
  return r.stderr.trim().split('\n').pop() || 'fetch failed';
}

/** The newest known heroes commit: the remote one if we have it and it is not behind local. */
export function heroesTip(root: string): string | null {
  const remote = refSha(root, `refs/remotes/origin/${HEROES()}`);
  const local = refSha(root, `refs/heads/${HEROES()}`);
  if (remote && local && remote !== local) {
    // local ahead of remote (an offline commit): prefer local
    if (git(root, ['merge-base', '--is-ancestor', remote, local]).status === 0) return local;
    return remote;
  }
  return remote ?? local;
}

function withIndex<T>(fn: (env: NodeJS.ProcessEnv) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'hf-index-'));
  try {
    return fn({ GIT_INDEX_FILE: join(dir, 'index') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Tree id of missions/<id> as it is in the working tree (null if the folder is empty or missing). */
export function worktreeTree(root: string, id: string): string | null {
  if (!existsSync(join(root, 'missions', id))) return null;
  return withIndex((env) => {
    gitOk(root, ['read-tree', '--empty'], env);
    gitOk(root, ['add', '-f', '-A', '--', `missions/${id}`], env);
    const tree = gitOk(root, ['write-tree'], env).trim();
    const sub = git(root, ['rev-parse', '-q', '--verify', `${tree}:missions/${id}`]);
    return sub.status === 0 ? sub.stdout.trim() : null;
  });
}

/** Tree id of missions/<id> on a commit, or null. */
export function commitTree(root: string, commit: string | null, id: string): string | null {
  if (!commit) return null;
  const r = git(root, ['rev-parse', '-q', '--verify', `${commit}:missions/${id}`]);
  return r.status === 0 ? r.stdout.trim() : null;
}

export function listHeroesOn(root: string, commit: string | null): string[] {
  if (!commit) return [];
  // folders only (-d): missions/README.md is not a hero
  const r = git(root, ['ls-tree', '-d', '--name-only', commit, 'missions/']);
  return r.status === 0 ? r.stdout.split('\n').filter(Boolean).map((p) => p.replace(/^missions\//, '')) : [];
}

/** Replace the working-tree folder missions/<id> with its content on `commit`. */
export function materialize(root: string, commit: string, id: string): void {
  const dir = join(root, 'missions', id);
  rmSync(dir, { recursive: true, force: true });
  const ls = gitOk(root, ['ls-tree', '-r', '-z', commit, '--', `missions/${id}`]);
  for (const entry of ls.split('\0').filter(Boolean)) {
    const [meta, path] = entry.split('\t');
    const [, type, sha] = meta.split(' ');
    if (type !== 'blob') continue;
    const blob = spawnSync('git', ['cat-file', 'blob', sha], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
    if (blob.status !== 0) throw new UserError(`could not read ${path} from ${HEROES()}`);
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), blob.stdout as Buffer);
  }
}

export interface CommitResult {
  committed: boolean;
  pushed: boolean;
  problem: string | null;
  tree: string | null;
}

/**
 * Commit the working-tree folder missions/<id> onto the heroes branch (other heroes' folders are kept
 * as they are on the branch) and push it. A rejected push is retried on top of the new tip.
 * `guard` sees each tip before anything is built on it, and throws to refuse (a session that no
 * longer holds the lease must not rebuild its stale folder over another session's writes).
 */
export function commitHero(root: string, id: string, message: string, guard?: (tip: string) => void): CommitResult {
  let problem: string | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const fetchProblem = attempt === 0 ? null : fetchHeroes(root);
    if (fetchProblem && fetchProblem !== 'offline') problem = fetchProblem;
    const parent = heroesTip(root);
    if (parent && guard) guard(parent);
    if (attempt === 0) scrubFolder(join(root, 'missions', id));
    const { tree, sub } = withIndex((env) => {
      if (parent) gitOk(root, ['read-tree', parent], env);
      else gitOk(root, ['read-tree', '--empty'], env);
      gitOk(root, ['rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', `missions/${id}`], env);
      if (existsSync(join(root, 'missions', id))) gitOk(root, ['add', '-f', '-A', '--', `missions/${id}`], env);
      const t = gitOk(root, ['write-tree'], env).trim();
      const s = git(root, ['rev-parse', '-q', '--verify', `${t}:missions/${id}`]);
      return { tree: t, sub: s.status === 0 ? s.stdout.trim() : null };
    });
    const parentTree = parent ? gitOk(root, ['rev-parse', `${parent}^{tree}`]).trim() : null;
    let commit = parent;
    let committed = false;
    if (tree !== parentTree) {
      const args = ['commit-tree', tree, '-m', message];
      if (parent) args.splice(2, 0, '-p', parent);
      commit = gitOk(root, args, authorEnv(root)).trim();
      committed = true;
    }
    if (commit) gitOk(root, ['update-ref', `refs/heads/${HEROES()}`, commit]);
    if (offline() || !hasOrigin(root) || !commit) {
      return { committed, pushed: false, problem: offline() ? 'offline' : hasOrigin(root) ? null : 'no origin remote', tree: sub };
    }
    const remote = refSha(root, `refs/remotes/origin/${HEROES()}`);
    if (remote === commit) return { committed, pushed: true, problem: null, tree: sub };
    const p = git(root, ['push', '-q', 'origin', `${commit}:refs/heads/${HEROES()}`]);
    if (p.status === 0) {
      gitOk(root, ['update-ref', `refs/remotes/origin/${HEROES()}`, commit]);
      return { committed, pushed: true, problem: null, tree: sub };
    }
    problem = p.stderr.trim().split('\n').slice(-2).join(' ');
    if (!/rejected|non-fast-forward|fetch first/i.test(p.stderr)) break; // not a race: give up now
  }
  return { committed: true, pushed: false, problem, tree: worktreeTree(root, id) };
}

function authorEnv(root: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  if (git(root, ['config', 'user.name']).status !== 0) {
    env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = 'hero-factory';
  }
  if (git(root, ['config', 'user.email']).status !== 0) {
    env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = 'hero-factory@users.noreply.github.com';
  }
  return env;
}

// ---------- the change under work ----------

export function baseBranch(root: string): string {
  if (process.env.HERO_FACTORY_BASE) return process.env.HERO_FACTORY_BASE;
  const head = git(root, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD']);
  if (head.status === 0 && head.stdout.trim()) return head.stdout.trim();
  for (const c of ['origin/main', 'main', 'origin/master', 'master']) if (refSha(root, c)) return c;
  return 'HEAD';
}

export function mergeBase(root: string, base = baseBranch(root)): string {
  const r = git(root, ['merge-base', 'HEAD', base]);
  return r.status === 0 ? r.stdout.trim() : refSha(root, base) ?? 'HEAD';
}

/** Files that differ from the base: committed on this branch, staged, unstaged and untracked. */
export function changedFiles(root: string, base: string): string[] {
  const tracked = git(root, ['diff', '--name-only', '-z', base]).stdout.split('\0');
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0');
  return [...new Set([...tracked, ...untracked].filter(Boolean))].sort();
}

export function stagedFiles(root: string): string[] {
  return git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']).stdout.split('\0').filter(Boolean).sort();
}

/** The change as text: the diff against base plus every untracked file, so the hash covers both. */
export function diffText(root: string, base: string): string {
  let out = git(root, ['diff', '--no-color', '--no-ext-diff', base]).stdout;
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean).sort();
  for (const f of untracked) {
    let body = '';
    try {
      body = readFileSync(join(root, f), 'utf8');
    } catch {
      /* unreadable: name only */
    }
    out += `\n+++ untracked ${f}\n${body
      .split('\n')
      .map((l) => '+' + l)
      .join('\n')}\n`;
  }
  return out;
}

export function diffSha(root: string, base: string): string {
  return sha256(diffText(root, base));
}

export function currentBranch(root: string): string | null {
  const r = git(root, ['symbolic-ref', '-q', '--short', 'HEAD']);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** owner/repo from the origin URL (works with GitHub URLs and the cloud git proxy's /git/owner/repo). */
export function originSlug(root: string): string | null {
  if (process.env.HERO_FACTORY_REPO) return process.env.HERO_FACTORY_REPO;
  const r = git(root, ['remote', 'get-url', 'origin']);
  if (r.status !== 0) return null;
  const m = r.stdout.trim().replace(/\.git$/, '').match(/[:/]([^/:]+)\/([^/]+)$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Turn on the kit's git hooks (core.hooksPath = .githooks) in this clone, unless something else
 *  already set a hooks path. Boot and new call this, so a fresh clone is guarded without init. */
export function ensureHooks(root: string, o: { evenWithoutDir?: boolean } = {}): { on: boolean; message: string | null } {
  const current = git(root, ['config', '--get', 'core.hooksPath']).stdout.trim();
  if (current === '.githooks') return { on: true, message: null };
  if (current) return { on: false, message: `core.hooksPath is ${current}, not .githooks: the kit's pre-commit and pre-push hooks are not running here. Call .githooks/pre-commit and .githooks/pre-push from your own hooks.` };
  if (!o.evenWithoutDir && !existsSync(join(root, '.githooks'))) return { on: false, message: null };
  // .githooks/pre-commit and pre-push call the clone's own hooks in .git/hooks first; any others stop running: say so
  const gitHooks = join(gitOk(root, ['rev-parse', '--git-common-dir']).trim(), 'hooks');
  const own = existsSync(join(root, gitHooks)) || existsSync(gitHooks) ? readdirSync(existsSync(gitHooks) ? gitHooks : join(root, gitHooks)).filter((f) => !f.endsWith('.sample')) : [];
  const lost = own.filter((f) => f !== 'pre-commit' && f !== 'pre-push');
  git(root, ['config', 'core.hooksPath', '.githooks']);
  return { on: true, message: `Turned on the git hooks for this clone (core.hooksPath = .githooks). They act only while a hero runs here, on Claude Code's commits and pushes.${lost.length ? ` Your hooks in .git/hooks other than pre-commit and pre-push (${lost.join(', ')}) no longer run: call them from .githooks/ if you need them.` : ''}` };
}

/** Scrub secrets and personal contact data from a hero's records before they are committed. */
export function scrubFolder(dir: string): string[] {
  const found: string[] = [];
  if (!existsSync(dir)) return found;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !/\.(ya?ml|md|txt|json)$/.test(e.name)) continue;
    const p = join(e.parentPath, e.name);
    const before = readFileSync(p, 'utf8');
    // lines marked "hero-factory: allow" are kept as they are
    const parts = before.split(/(\n)/);
    let changed = false;
    const out = parts.map((l) => {
      if (l === '\n' || l.includes('hero-factory: allow')) return l;
      const r = redact(l);
      if (r.found.length) ((changed = true), found.push(...r.found));
      return r.text;
    });
    // a private key spans lines: catch it on the whole text too
    let text = out.join('');
    const whole = redact(text);
    if (whole.found.length) ((changed = true), found.push(...whole.found), (text = whole.text));
    if (changed) writeFileSync(p, text);
  }
  return found;
}
