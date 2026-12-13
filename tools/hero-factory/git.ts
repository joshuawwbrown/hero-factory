// Git plumbing. A hero's folder lives in the working tree under missions/<id>/ (ignored on every
// code branch) and is mirrored to the `heroes` branch by building commits with a private index,
// so recording a turn never touches the branch or index the session is working on.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { redact } from './secrets.ts';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run, sha256, UserError } from './util.ts';

export const HEROES = () => process.env.HERO_FACTORY_HEROES_BRANCH || 'heroes';
export const offline = () => process.env.HERO_FACTORY_OFFLINE === '1';

export function git(root: string, args: string[], env?: NodeJS.ProcessEnv, input?: string, timeout?: number) {
  return run('git', args, { cwd: root, env: env ? { ...process.env, ...env } : process.env, input, timeout });
}

/** How long the hero's own fetch and push may take: the Stop and SessionEnd hooks give 30 s in all.
 *  HERO_FACTORY_NET_TIMEOUT_MS is for tests. */
export const netTimeout = () => Number(process.env.HERO_FACTORY_NET_TIMEOUT_MS ?? 10_000);

/** A network git call. A timeout (status 124) is reported like being offline, so the turn is kept
 *  locally and pushed by the next turn or boot. */
export function gitNet(root: string, args: string[], timeout = netTimeout()) {
  return git(root, args, undefined, undefined, timeout);
}

/** "timed out after N s", for a network call that hit netTimeout. */
export const timedOutAfter = (timeout = netTimeout()) => `timed out after ${Math.round(timeout / 1000)} s`;

/** A push of a change's branch runs the repo's own pre-push hook, outside any Claude hook: allow it longer. */
export const pushTimeout = () => 6 * netTimeout();
const timedOut = (what: string) => `offline: git ${what} ${timedOutAfter()}`;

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
  const r = gitNet(root, ['fetch', '-q', 'origin', `+refs/heads/${HEROES()}:refs/remotes/origin/${HEROES()}`]);
  if (r.status === 0) return null;
  if (r.status === 124) return timedOut('fetch');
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

/** Replace the working-tree folder missions/<id> with its content on `commit`. The files are written
 *  to a sibling folder first and swapped in only when all are there: a failure leaves the old folder. */
export function materialize(root: string, commit: string, id: string): void {
  const dir = join(root, 'missions', id);
  const tmp = join(root, 'missions', `.${id}.restore-${process.pid}`);
  const old = join(root, 'missions', `.${id}.old-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
  try {
    const ls = gitOk(root, ['ls-tree', '-r', '-z', commit, '--', `missions/${id}`]);
    let n = 0;
    for (const entry of ls.split('\0').filter(Boolean)) {
      const [meta, path] = entry.split('\t');
      const [, type, sha] = meta.split(' ');
      if (type !== 'blob') continue;
      const blob = spawnSync('git', ['cat-file', 'blob', sha], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
      if (blob.status !== 0) throw new UserError(`could not read ${path} from ${HEROES()}`);
      const to = join(tmp, path.slice(`missions/${id}`.length));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, blob.stdout as Buffer);
      n++;
    }
    if (existsSync(dir)) renameSync(dir, old);
    if (n) renameSync(tmp, dir);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    if (!existsSync(dir) && existsSync(old)) renameSync(old, dir); // the swap failed half way: put the old one back
    throw e;
  }
  rmSync(old, { recursive: true, force: true });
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
    const p = gitNet(root, ['push', '-q', 'origin', `${commit}:refs/heads/${HEROES()}`]);
    if (p.status === 0) {
      gitOk(root, ['update-ref', `refs/remotes/origin/${HEROES()}`, commit]);
      return { committed, pushed: true, problem: null, tree: sub };
    }
    if (p.status === 124) return { committed, pushed: false, problem: timedOut('push'), tree: sub };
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

/** stdout of a git command that must work: a failure is an error, never an empty answer. */
function gitStdout(root: string, args: string[]): string {
  const r = git(root, args);
  if (r.status !== 0) throw new UserError(`git ${args.join(' ')} failed: ${r.stderr.trim().split('\n')[0]}`);
  return r.stdout;
}

const untrackedFiles = (root: string) => gitStdout(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean).sort();

/** Files that differ from the base: committed on this branch, staged, unstaged and untracked. */
export function changedFiles(root: string, base: string): string[] {
  const tracked = gitStdout(root, ['diff', '--name-only', '-z', base]).split('\0');
  const untracked = untrackedFiles(root);
  return [...new Set([...tracked, ...untracked].filter(Boolean))].sort();
}

export function stagedFiles(root: string): string[] {
  return git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']).stdout.split('\0').filter(Boolean).sort();
}

/** The change as bytes: the diff against base plus every untracked file, so the hash covers both.
 *  It fails when git does, so a broken diff never hashes as an empty change. */
export function diffBytes(root: string, base: string): Buffer {
  const parts: Buffer[] = [Buffer.from(gitStdout(root, ['diff', '--no-color', '--no-ext-diff', '--full-index', base]))];
  for (const f of untrackedFiles(root)) {
    let body = Buffer.alloc(0);
    try {
      body = readFileSync(join(root, f));
    } catch {
      /* unreadable: name only */
    }
    parts.push(Buffer.from(`\n+++ untracked ${f}\n`), body, Buffer.from('\n'));
  }
  return Buffer.concat(parts);
}

export function diffSha(root: string, base: string): string {
  return sha256(diffBytes(root, base));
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
  if (current) return { on: false, message: `core.hooksPath is ${current}, not .githooks: the kit's hooks in .githooks/ are not running here. Call .githooks/pre-commit and .githooks/pre-push from your own hooks.` };
  if (!o.evenWithoutDir && !existsSync(join(root, '.githooks'))) return { on: false, message: null };
  // each hook in .githooks/ runs the clone's own hook of that name first; any hook the kit doesn't ship stops running: say so
  const gitHooks = join(gitOk(root, ['rev-parse', '--git-common-dir']).trim(), 'hooks');
  const dir = existsSync(gitHooks) ? gitHooks : join(root, gitHooks);
  const shipped = existsSync(join(root, '.githooks')) ? readdirSync(join(root, '.githooks')) : [];
  const lost = existsSync(dir) ? readdirSync(dir).filter((f) => !f.endsWith('.sample') && !shipped.includes(f)) : [];
  git(root, ['config', 'core.hooksPath', '.githooks']);
  return { on: true, message: `Turned on the git hooks for this clone (core.hooksPath = .githooks). The kit's hooks act only while a hero runs here, on Claude Code's commits and pushes. Your own hooks in .git/hooks keep running.${lost.length ? ` Hooks the kit does not pass through (${lost.join(', ')}) no longer run: call them from .githooks/ if you need them.` : ''}` };
}

/** Scrub secrets and personal contact data from every text file in a hero's folder before they are committed. */
export function scrubFolder(dir: string): string[] {
  const found: string[] = [];
  if (!existsSync(dir)) return found;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    const raw = readFileSync(p);
    if (raw.includes(0)) continue; // not text (an image, an archive): nothing to scrub, and never a reason to refuse
    const before = raw.toString('utf8');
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
