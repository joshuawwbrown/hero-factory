// The kit itself: init (first run in a repo), install (put the kit into another repo) and
// update (bring a copy up to date with upstream, as a pull request).
import { detectLint, SETTINGS_FILE, settingsTemplate } from './settings.ts';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml, readRecord, type Rec } from './records.ts';
import { run, UserError, now, skillName } from './util.ts';
import * as g from './git.ts';
import { createPr, publicWarning } from './github.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** Where the kit's own files are: the repo this CLI runs from, or the npm package. */
export function kitSource(): string {
  for (const c of [join(here, '..', '..'), join(here, '..')]) if (existsSync(join(c, 'kit.yaml'))) return c;
  throw new UserError('cannot find the kit files (kit.yaml) next to this CLI');
}

// Hero records live on the heroes branch, never on code branches.
export const GITIGNORE = ['node_modules/', '.hero-factory/', '/missions/'];
export const RULES_IN_INSTALLED_REPO = 'HERO-FACTORY.md';

// ---------- settings.json merge ----------

type Settings = Record<string, any>;

/** The deny rules earlier kits put in settings.json. They held every session in the repo to the
 *  hero's rules; the pre-bash hook now applies them to hero sessions only, so update takes them out. */
export const RETIRED_DENY = [
  'Bash(git push --force *)', 'Bash(git push -f *)', 'Bash(git push --force-with-lease *)',
  'Bash(git push origin main)', 'Bash(git push origin main *)', 'Bash(git push origin HEAD:main)',
  'Bash(git push origin HEAD:main *)', 'Bash(git push origin main:main)', 'Bash(git push origin main:main *)',
  'Bash(git push -u origin main)', 'Bash(git push -u origin main *)', 'Bash(git push origin HEAD:refs/heads/main)',
  'Bash(git push origin --delete *)', 'Bash(git push --delete *)', 'Bash(git branch -D *)', 'Bash(git reset --hard *)',
  'Bash(gh pr create *)', 'Bash(gh pr merge *)', 'Bash(gh repo delete *)', 'Bash(npm publish *)',
];

/** Add the kit's permissions and hooks to a settings object. Removes nothing but RETIRED_DENY,
 *  and that only when the whole block is there: a repo that kept a few of those rules on purpose keeps them. */
export function mergeSettings(cur: Settings, kit: Settings): Settings {
  const out: Settings = structuredClone(cur);
  out.permissions ??= {};
  if (Array.isArray(out.permissions.deny) && RETIRED_DENY.every((r) => out.permissions.deny.includes(r))) {
    out.permissions.deny = out.permissions.deny.filter((r: string) => !RETIRED_DENY.includes(r));
    if (!out.permissions.deny.length) delete out.permissions.deny;
  }
  for (const k of ['allow', 'deny', 'ask'] as const) {
    const add: string[] = kit.permissions?.[k] ?? [];
    if (!add.length) continue;
    const have: string[] = out.permissions[k] ?? [];
    out.permissions[k] = [...have, ...add.filter((r) => !have.includes(r))];
  }
  out.hooks ??= {};
  for (const [event, groups] of Object.entries<any[]>(kit.hooks ?? {})) {
    const have: any[] = out.hooks[event] ?? [];
    for (const grp of groups) {
      const cmds = grp.hooks.map((h: any) => h.command);
      const present = have.some((h) => (h.hooks ?? []).some((x: any) => cmds.includes(x.command)));
      if (!present) have.push(grp);
    }
    out.hooks[event] = have;
  }
  return out;
}

function mergeSettingsFile(target: string, kitFile: string) {
  const kit = JSON.parse(readFileSync(kitFile, 'utf8'));
  const p = join(target, '.claude', 'settings.json');
  let cur: Settings = {};
  if (existsSync(p)) {
    try {
      cur = JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      throw new UserError(`${p} is not valid JSON; fix it, then install again`);
    }
  }
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(mergeSettings(cur, kit), null, 2) + '\n');
}

function ensureLines(file: string, lines: string[], header?: string): boolean {
  const cur = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const have = new Set(cur.split('\n').map((l) => l.trim()));
  const add = lines.filter((l) => !have.has(l));
  if (!add.length) return false;
  const sep = cur && !cur.endsWith('\n') ? '\n' : '';
  writeFileSync(file, cur + sep + (header ? `${header}\n` : '') + add.join('\n') + '\n');
  return true;
}

// ---------- the skill's name ----------

const SKILL = '.claude/skills/hero/';

/** Is the SKILL.md at this path ours (a hero-factory skill), not a hero skill of the repo's own? */
function isOurSkill(file: string): boolean {
  return existsSync(file) && readFileSync(file, 'utf8').includes('missions/<id>/');
}

/**
 * Put the kit's skill (from `fromDir`) in the repo under `name`. For `hero` that is a plain copy.
 * Under another name (a repo that already has a `hero` skill of its own), the skill and its chat
 * phrases are renamed and kit.yaml records it (skill:, and the path in kit_paths), so update keeps
 * the name. The repo's own .claude/skills/hero/ is never touched then.
 */
export function placeSkill(root: string, name: string, fromDir: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new UserError(`--skill ${name}: use lowercase letters, digits and hyphens`);
  const to = join(root, '.claude', 'skills', name);
  if (existsSync(to) && !isOurSkill(join(to, 'SKILL.md'))) throw new UserError(`.claude/skills/${name}/ already exists and is not a hero-factory skill; pick another --skill`);
  rmSync(to, { recursive: true, force: true });
  cpSync(fromDir, to, { recursive: true });
  if (name === 'hero') return;
  const f = join(to, 'SKILL.md');
  const t = readFileSync(f, 'utf8')
    .replace(/^name: hero$/m, `name: ${name}`)
    .replace(/^# hero$/m, `# ${name}`)
    .replace(/`hero(?=[\s`])/g, '`' + name)
    .replace(/"hero \.\.\."/g, `"${name} ..."`)
    .replace(/\bhero (new|<id>|list|flush|init)\b/g, `${name} $1`);
  writeFileSync(f, t);
  const k = join(root, 'kit.yaml');
  let y = readFileSync(k, 'utf8').replace(`  - ${SKILL}\n`, `  - .claude/skills/${name}/\n`);
  y = /^skill:/m.test(y) ? y.replace(/^skill:.*$/m, `skill: ${name}`) : y.replace(/^(version: .*)$/m, `$1\nskill: ${name}`);
  writeFileSync(k, y);
}

// ---------- install ----------

/** Folders the repo shares with the kit: update replaces the files the kit ships and leaves the rest. */
const SHARED_DIRS = ['checks/', '.githooks/'];

const skipped = (rel: string) => /(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(rel) || /^[\\/]checks[\\/]local[\\/]/.test(rel);

/** Does this repo already carry a Hero Factory kit.yaml (an earlier install), not a file of its own by that name? */
function hasKitInstall(root: string): boolean {
  try {
    const y = parseYaml(readFileSync(join(root, 'kit.yaml'), 'utf8')) as Rec;
    return y?.schema === 'kit/1' && Array.isArray(y.kit_paths) && typeof y.upstream === 'string';
  } catch {
    return false;
  }
}

/** Kit files (under kit_paths) that exist in the repo with other content. */
function clashes(src: string, root: string, paths: string[]): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const from = join(src, rel);
    if (skipped(`/${rel}`)) return;
    if (statSync(from).isDirectory()) return readdirSync(from).sort().forEach((f) => walk(join(rel, f)));
    const to = join(root, rel);
    if (existsSync(to) && statSync(to).isFile() && !readFileSync(from).equals(readFileSync(to))) out.push(rel.split('\\').join('/'));
  };
  for (const p of paths) if (p !== SKILL && existsSync(join(src, p))) walk(p.replace(/\/$/, ''));
  return out;
}

export function cmdInstall(targetArg: string | undefined, o: { skill?: string; force?: boolean } = {}): string {
  const src = kitSource();
  const target = resolve(targetArg ?? process.cwd());
  const top = run('git', ['rev-parse', '--show-toplevel'], { cwd: target });
  if (top.status !== 0) throw new UserError(`${target} is not a git repository`);
  const root = top.stdout.trim();
  if (resolve(root) === resolve(src)) throw new UserError('this is the kit itself; run install from inside the repo you want heroes in, or pass its path');
  const kit = readRecord(join(src, 'kit.yaml'), 'kit/1');
  // the skill's name: --skill, else what an earlier install chose, else hero
  const skill = o.skill ?? (existsSync(join(root, 'kit.yaml')) ? skillName(root) : 'hero');
  if (skill === 'hero' && existsSync(join(root, SKILL, 'SKILL.md')) && !isOurSkill(join(root, SKILL, 'SKILL.md'))) {
    throw new UserError('this repo already has its own .claude/skills/hero/. Install the kit under another name: install --skill hero-factory (then you say "hero-factory <id>" in chat)');
  }
  // a first install must not replace files the repo already has under the kit's names
  if (!o.force && !hasKitInstall(root)) {
    const clash = clashes(src, root, kit.kit_paths as string[]);
    if (clash.length) throw new UserError(`install would overwrite ${clash.length} file(s) in this repo that the kit did not write:\n${clash.map((f) => `  ${f}`).join('\n')}\nNothing was changed. Move or rename them, or run install --force to overwrite them.`);
  }
  const done: string[] = [];
  for (const p of kit.kit_paths as string[]) {
    if (p === SKILL) continue; // placed below, under its name
    const from = join(src, p);
    if (!existsSync(from)) continue;
    const to = join(root, p);
    // filter on the path inside the kit: from npm, the kit itself sits under node_modules/
    cpSync(from, to, { recursive: true, filter: (s) => !/(^|[\\/])node_modules([\\/]|$)/.test(s.slice(src.length)) && !/^[\\/]checks[\\/]local[\\/]/.test(s.slice(src.length)) });
    done.push(p);
  }
  placeSkill(root, skill, join(src, SKILL));
  done.splice(2, 0, skill === 'hero' ? SKILL : `.claude/skills/${skill}/ (the hero skill, renamed)`);
  // checks/local is the user's: create it, never overwrite it
  mkdirSync(join(root, 'checks', 'local'), { recursive: true });
  if (!existsSync(join(root, 'checks', 'local', 'README.md'))) cpSync(join(src, 'checks', 'local', 'README.md'), join(root, 'checks', 'local', 'README.md'));
  // the rules: AGENTS.md if the repo has none, else HERO-FACTORY.md, imported from CLAUDE.md
  const rules = readFileSync(join(src, 'AGENTS.md'), 'utf8');
  let rulesFile = 'AGENTS.md';
  if (existsSync(join(root, 'AGENTS.md')) && !readFileSync(join(root, 'AGENTS.md'), 'utf8').includes('rules for heroes')) {
    rulesFile = RULES_IN_INSTALLED_REPO;
    ensureLines(join(root, 'AGENTS.md'), [`Heroes (long-running Claude Code sessions) follow ${RULES_IN_INSTALLED_REPO}.`], '');
  }
  writeFileSync(join(root, rulesFile), rules);
  ensureLines(join(root, 'CLAUDE.md'), [`@${rulesFile}`]);
  mergeSettingsFile(root, join(src, '.claude', 'settings.json'));
  ensureLines(join(root, '.gitignore'), GITIGNORE, '# hero-factory');
  done.push(rulesFile, 'CLAUDE.md', '.claude/settings.json (merged)', '.gitignore');
  // the repo's own settings: written once, never by update
  if (!existsSync(join(root, SETTINGS_FILE))) {
    const lint = detectLint(root);
    writeFileSync(join(root, SETTINGS_FILE), settingsTemplate(lint));
    done.push(`${SETTINGS_FILE} (yours: models per role, lint${lint.length ? `: ${lint.join(', ')}` : ': none found, add yours'}, checks to turn off)`);
  }
  const lines = [`Installed hero-factory ${kit.version} into ${root}:`, ...done.map((d) => `  ${d}`)];
  lines.push(
    '',
    'Next:',
    '  1. Commit these files on a branch and open a pull request. The human merges it.',
    `  2. After the merge, in a new Claude Code session on this repo, start a hero: ${skill} new <id>: <mission>`,
    '     Its first boot turns on the git hooks and creates the heroes branch.',
    '',
    'Only the human can do (once):',
    '  - Protect main: require a pull request and the "hero-factory check" status (GitHub: Settings, Rules).',
    '  - On Claude Code on the web, open this repo on its own (one repository per session), so its hooks and permissions load.',
  );
  return lines.join('\n');
}

// ---------- init ----------

export function cmdInit(root: string): string {
  const out: string[] = [];
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 18)) out.push(`! Node ${process.versions.node}: hero-factory needs 22.18 or later (TypeScript runs as is from 22.18).`);
  const hooks = g.ensureHooks(root, { evenWithoutDir: true });
  if (hooks.on) out.push('Git hooks on (core.hooksPath = .githooks). They act only on Claude Code commits and pushes while a hero runs here: pre-commit runs check pr on staged files, pre-push refuses main. Your own commits are not checked, and your hooks in .git/hooks keep running.');
  else if (hooks.message) out.push(`! ${hooks.message}`);
  // the heroes branch: created on first use, but make it now so it is visible
  const fp = g.fetchHeroes(root);
  if (g.heroesTip(root)) {
    out.push(`The ${g.HEROES()} branch exists.`);
  } else {
    const tmp = mkdtempSync(join(tmpdir(), 'hf-init-'));
    try {
      const env = { GIT_INDEX_FILE: join(tmp, 'index') };
      g.gitOk(root, ['read-tree', '--empty'], env);
      const blob = g.git(root, ['hash-object', '-w', '--stdin'], undefined, HEROES_README).stdout.trim();
      g.gitOk(root, ['update-index', '--add', '--cacheinfo', `100644,${blob},missions/README.md`], env);
      const tree = g.gitOk(root, ['write-tree'], env).trim();
      const commit = g.gitOk(root, ['commit-tree', tree, '-m', 'heroes: start'], authorFallback(root)).trim();
      g.gitOk(root, ['update-ref', `refs/heads/${g.HEROES()}`, commit]);
      if (!g.offline() && g.hasOrigin(root)) {
        const p = g.gitNet(root, ['push', '-q', 'origin', `${commit}:refs/heads/${g.HEROES()}`]);
        out.push(p.status === 0 ? `Created and pushed the ${g.HEROES()} branch (hero records only; it never merges into main).` : `! Created ${g.HEROES()} locally; push failed: ${p.stderr.trim()}`);
      } else out.push(`Created ${g.HEROES()} locally${fp ? ` (${fp})` : ''}.`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  // a settings link only for a remote that is plainly GitHub's
  const slug = /github\.com[:/]/.test(g.git(root, ['remote', 'get-url', 'origin']).stdout) ? g.originSlug(root) : null;
  const pub = publicWarning(root);
  if (pub) out.push('', pub);
  out.push('', 'Only you can do these (once):');
  out.push(`  - Protect main${slug ? `: https://github.com/${slug}/settings/branches` : ''}. Require a pull request and the "hero-factory check" status. (GitHub offers this on public repos, and on private repos with a paid plan. Without it, the hero's own gates are the only guard.)`);
  out.push('  - In Claude Code on the web, open this repo on its own (one repository per session), so its hooks and permissions load.');
  out.push('', `Then: ${skillName(root)} new <id>: <mission>`);
  return out.join('\n');
}

function authorFallback(root: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (g.git(root, ['config', 'user.name']).status !== 0) env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = 'hero-factory';
  if (g.git(root, ['config', 'user.email']).status !== 0) env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = 'hero-factory@users.noreply.github.com';
  return env;
}

const HEROES_README = `# heroes

This branch holds hero records only: one folder per hero under missions/. The hero-factory CLI
writes it (every turn is a commit); nothing here is merged into main.
`;

// ---------- update ----------

/** Files the kit used to ship in a shared folder and no longer does (kit.yaml `retired:`). Only a path
 *  inside a kit path, never checks/local/, is removed; anything else listed is ignored. */
function removeRetired(root: string, retired: unknown, kitPaths: string[]): void {
  if (!Array.isArray(retired)) return;
  for (const p of retired as string[]) {
    const rel = String(p).replace(/\/$/, '');
    if (!rel || isAbsolute(rel) || rel.split(/[\\/]/).includes('..') || /^checks\/local(\/|$)/.test(rel)) continue;
    if (!kitPaths.some((k) => rel === k.replace(/\/$/, '') || rel.startsWith(k.endsWith('/') ? k : `${k}/`))) continue;
    g.git(root, ['rm', '-r', '-q', '--ignore-unmatch', '--', rel]);
    rmSync(join(root, rel), { recursive: true, force: true });
  }
}

export function cmdUpdate(root: string, o: { dryRun?: boolean } = {}): string {
  const kitFile = join(root, 'kit.yaml');
  if (!existsSync(kitFile)) throw new UserError('no kit.yaml here: install the kit first (npx hero-factory install)');
  const kit = readRecord(kitFile, 'kit/1');
  const skill = skillName(root);
  const upstream = process.env.HERO_FACTORY_UPSTREAM || kit.upstream;
  if (g.originSlug(root)?.toLowerCase() === String(kit.upstream).split('/').slice(-2).join('/').toLowerCase()) throw new UserError('this is the upstream kit itself; nothing to update from');
  if (g.git(root, ['status', '--porcelain']).stdout.trim()) throw new UserError('commit or stash your changes first');
  // a fresh clone, not a fetch: a fetch fails when the two repos use different object formats
  // (SHA-1 and SHA-256), and a clone doesn't care
  const src = mkdtempSync(join(tmpdir(), 'hf-upstream-'));
  const cl = run('git', ['clone', '-q', '--depth', '1', '--branch', 'main', /^[a-z]+:\/\//.test(upstream) || /^git@/.test(upstream) ? upstream : `file://${resolve(upstream)}`, src], { timeout: 60_000 });
  if (cl.status !== 0) throw new UserError(`could not clone ${upstream}: ${cl.stderr.trim()}`);
  const up = g.gitOk(src, ['rev-parse', 'HEAD']).trim();
  const upKit = parseYaml(readFileSync(join(src, 'kit.yaml'), 'utf8')) as Rec;
  const back = g.currentBranch(root);
  const base = g.baseBranch(root);
  const stem = `hero-factory/update-${upKit.version}-${now().slice(0, 10)}`;
  let branch = stem;
  for (let i = 2; g.git(root, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]).status === 0; i++) branch = `${stem}-${i}`;
  g.gitOk(root, ['switch', '-q', '-c', branch, base]);
  try {
    for (const p of upKit.kit_paths as string[]) {
      if (p === SKILL && skill !== 'hero') continue; // the repo's own hero skill stays; ours is placed below
      const rel = p.replace(/\/$/, '');
      // in a shared folder only the files the kit ships are replaced; the repo's own stay
      if (!SHARED_DIRS.includes(p)) {
        g.git(root, ['rm', '-r', '-q', '--ignore-unmatch', '--', rel]);
        rmSync(join(root, rel), { recursive: true, force: true });
      }
      if (existsSync(join(src, rel))) cpSync(join(src, rel), join(root, rel), { recursive: true, filter: (s) => !skipped(s.slice(src.length)) });
    }
    removeRetired(root, upKit.retired, upKit.kit_paths as string[]);
    if (skill !== 'hero') placeSkill(root, skill, join(src, SKILL));
    // keep the user's own checks exactly as they were
    if (g.git(root, ['cat-file', '-e', `${base}:checks/local`]).status === 0) {
      g.git(root, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'checks/local']);
      rmSync(join(root, 'checks', 'local'), { recursive: true, force: true });
      g.gitOk(root, ['checkout', base, '--', 'checks/local']);
    }
    const rulesFile = existsSync(join(root, RULES_IN_INSTALLED_REPO)) ? RULES_IN_INSTALLED_REPO : 'AGENTS.md';
    writeFileSync(join(root, rulesFile), readFileSync(join(src, 'AGENTS.md'), 'utf8'));
    mergeSettingsFile(root, join(src, '.claude', 'settings.json'));
    g.gitOk(root, ['add', '-A', '--', '.']);
    if (!g.git(root, ['diff', '--cached', '--name-only']).stdout.trim()) {
      g.gitOk(root, ['switch', '-q', back ?? '-']);
      g.git(root, ['branch', '-q', '-D', branch]);
      return `Already up to date with ${upstream} (kit ${upKit.version}).`;
    }
    g.gitOk(root, ['commit', '-q', '-m', `hero-factory: update the kit to ${upKit.version}`]);
    const files = g.gitOk(root, ['diff', '--name-only', `${base}...HEAD`]).trim().split('\n');
    if (o.dryRun || g.offline()) return `Prepared ${branch} (${files.length} file(s)); not pushed${o.dryRun ? ' (dry run)' : ' (offline)'}. Review it, then push it and open a PR into ${base.replace(/^origin\//, '')}.`;
    const p = g.gitNet(root, ['push', '-q', '-u', 'origin', `HEAD:refs/heads/${branch}`], g.pushTimeout());
    if (p.status !== 0) throw new UserError(`could not push ${branch}: ${p.status === 124 ? g.timedOutAfter(g.pushTimeout()) : p.stderr.trim()}`);
    const pr = createPr(root, {
      title: `Update hero-factory to ${upKit.version}`,
      head: branch,
      base: base.replace(/^origin\//, ''),
      body: `Kit-owned files from ${upstream} at ${up.slice(0, 12)} (kit ${kit.version} → ${upKit.version}). Your checks/local/ is unchanged; .claude/settings.json was merged, not replaced.\n\nFiles:\n${files.map((x) => `- ${x}`).join('\n')}\n\n_Opened by \`hero-factory update\`._`,
    });
    return `Opened PR #${pr.number}: ${pr.url}. Merging it is yours.`;
  } finally {
    if (back && g.currentBranch(root) !== back) g.git(root, ['switch', '-q', back]);
    rmSync(src, { recursive: true, force: true });
  }
}

