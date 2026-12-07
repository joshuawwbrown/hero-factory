// hero-factory.yaml: the repo's own settings. Install writes it once; update never touches it.
// Anything missing falls back to the defaults below.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { UserError } from './util.ts';
import { validate } from './schemas.ts';

export const SETTINGS_FILE = 'hero-factory.yaml';

export const ROLES = ['hero', 'researcher', 'writer', 'fixer', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];

/** Checks about taste, not safety: a repo can turn these off. Everything else always runs. */
export const STYLE_CHECKS = ['pr/page', 'pr/todo-owner', 'pr/scratch-files', 'pr/test-beside', 'pr/docs-touched', 'pr/file-size', 'pr/folder-width'];

export interface Settings {
  models: Record<Role, string>;
  lint: string[];
  commands: string[];
  checks_off: string[];
  page_avoid: string[];
}

export const DEFAULTS: Settings = {
  models: { hero: 'opus', researcher: 'sonnet', writer: 'sonnet', fixer: 'sonnet', reviewer: 'fable' },
  lint: [],
  commands: ['grep *', 'git diff *', 'git grep *', 'git log *', 'git show *', 'test -f *', 'test -d *', 'npm test', 'npm run *', 'node --test*', 'npx tsc*', 'pytest*', 'python -m pytest*', 'go test*', 'go vet*', 'cargo test*', 'cargo clippy*', 'make test*', 'make lint*'],
  checks_off: [],
  page_avoid: [],
};

export function readSettings(root: string): Settings {
  const p = join(root, SETTINGS_FILE);
  if (!existsSync(p)) return structuredClone(DEFAULTS);
  let y: any;
  try {
    y = parseYaml(readFileSync(p, 'utf8')) ?? {};
  } catch (e) {
    throw new UserError(`${SETTINGS_FILE} is not valid YAML: ${(e as Error).message}`);
  }
  const problems = validate({ ...y, schema: 'settings/1' });
  if (problems.length) throw new UserError(`${SETTINGS_FILE}: ${problems.join('; ')}`);
  return {
    models: { ...DEFAULTS.models, ...(y.models ?? {}) },
    lint: y.lint ?? DEFAULTS.lint,
    commands: y.commands ?? DEFAULTS.commands,
    checks_off: y.checks_off ?? DEFAULTS.checks_off,
    page_avoid: y.page_avoid ?? DEFAULTS.page_avoid,
  };
}

/** The settings file install writes, with the lint command it could find. */
export function settingsTemplate(lint: string[]): string {
  const list = (xs: string[]) => (xs.length ? '\n' + xs.map((x) => `  - ${x}`).join('\n') : ' []');
  return `schema: settings/1
# This repo's settings for Hero Factory. Yours to edit; \`hero-factory update\` never touches it.

# The model each role runs on. The hero is the session you talk to: Claude Code picks its model
# (/model), and the briefing reminds it which one is set here. The others are passed on each
# subagent call, and the gate refuses a call on another model.
models:
  hero: ${DEFAULTS.models.hero}
  researcher: ${DEFAULTS.models.researcher}
  writer: ${DEFAULTS.models.writer}       # makes the change
  fixer: ${DEFAULTS.models.fixer}        # the writer again, answering the review
  reviewer: ${DEFAULTS.models.reviewer}     # fresh eyes; best a different model from the hero

# Linters and formatters in check mode. The writer runs them before it hands back, and the
# execute, fix and pr checks fail on any that exits non-zero. One command each, no shell syntax.
lint:${list(lint)}

# Commands a spec may list as its own checks (spec.checks), as patterns; * matches anything.
# A spec command that matches none fails the execute check instead of running.
commands:${list(DEFAULTS.commands)}

# Style checks this repo doesn't want: ${STYLE_CHECKS.join(', ')}.
# Safety checks (secrets, kit paths, merge markers, receipts) can't be turned off.
checks_off: []

# Names the pr/page check keeps off README.md, llms.txt and docs/ (other projects, unreleased products).
page_avoid: []
`;
}

/** The lint command a repo already has, if any (install puts it in the settings file). */
export function detectLint(root: string): string[] {
  const out: string[] = [];
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    if (pkg.scripts?.lint) out.push('npm run lint');
  } catch {
    /* no package.json */
  }
  if (existsSync(join(root, 'ruff.toml')) || /\[tool\.ruff/.test(safeRead(join(root, 'pyproject.toml')))) out.push('ruff check .');
  if (existsSync(join(root, 'go.mod'))) out.push('go vet ./...');
  if (existsSync(join(root, 'Cargo.toml'))) out.push('cargo clippy --quiet');
  return out;
}

const safeRead = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

/**
 * Split a command into argv: single and double quotes group words (no escapes inside), and the
 * text inside quotes is taken as is. Shell syntax outside quotes (; & | < > ` $ \\ or a newline)
 * is refused, and so is an unclosed quote.
 */
export function argv(cmd: string): string[] | null {
  const out: string[] = [];
  const re = /\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/y;
  let i = 0;
  while (i < cmd.length) {
    if (!cmd.slice(i).trim()) break;
    re.lastIndex = i;
    const m = re.exec(cmd);
    if (!m) return null;
    if (m[3] !== undefined && /[;&|<>`$\\]/.test(m[3])) return null;
    // a quoted part right after a bare one is the same word (--name="a b")
    const glued = i > 0 && !/\s/.test(cmd[i]) && out.length;
    const word = m[1] ?? m[2] ?? m[3];
    if (glued) out[out.length - 1] += word;
    else out.push(word);
    i = re.lastIndex;
  }
  return out.length ? out : null;
}

/** A spec command: "! cmd" means cmd must fail (exit non-zero). */
export function parseSpecCommand(cmd: string): { args: string[]; negate: boolean; text: string } | null {
  const negate = /^\s*!\s+/.test(cmd);
  const text = cmd.replace(/^\s*!\s+/, '').trim();
  const args = argv(text);
  return args ? { args, negate, text } : null;
}

/** Does a command match one of the settings' patterns? */
export function allowedCommand(cmd: string, patterns: string[]): boolean {
  const c = cmd.trim().replace(/\s+/g, ' ');
  return patterns.some((p) => new RegExp(`^${p.trim().replace(/\s+/g, ' ').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(c));
}
