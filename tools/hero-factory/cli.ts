// hero-factory: the command line every hero acts through.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { all, bool, flag, need, parseArgs, repoRoot, UserError } from './util.ts';
import * as hero from './hero.ts';
import { cmdCheck, cmdWaive } from './checks.ts';
import { cmdPr } from './pr.ts';
import { cmdInit, cmdInstall, cmdUpdate } from './kit.ts';
import { runHook } from './hooks.ts';

export interface Command {
  name: string;
  usage: string;
  does: string;
  bools?: string[];
  also?: string[]; // flags accepted but left out of the usage line
  run: (argv: string[]) => string | Promise<string> | { out: string; code: number };
}

const here = dirname(fileURLToPath(import.meta.url));

export function version(): string {
  for (const p of [join(here, '..', '..', 'package.json'), join(here, '..', 'package.json'), join(here, 'package.json')]) {
    try {
      const pkg = JSON.parse(readFileSync(p, 'utf8'));
      if (pkg.name === 'hero-factory') return pkg.version;
    } catch {
      /* next */
    }
  }
  // a repo the kit was installed into: kit.yaml carries the version
  for (const p of [join(here, '..', '..', 'kit.yaml'), join(here, '..', 'kit.yaml')]) {
    try {
      const m = readFileSync(p, 'utf8').match(/^version:\s*(\S+)/m);
      if (m) return m[1];
    } catch {
      /* next */
    }
  }
  return 'unknown';
}

export const COMMANDS: Command[] = [
  {
    name: 'new',
    usage: 'new <id> "<mission>" --done-when "<proposal>" [--repo owner/name]...',
    does: 'create missions/<id>/ and file Q-001 (confirm what done means)',
    run: (argv) => {
      const a = parseArgs(argv);
      return hero.cmdNew(repoRoot(), a._[0], a._.slice(1).join(' '), { doneWhen: flag(a, 'done-when'), repos: all(a, 'repo') });
    },
  },
  {
    name: 'boot',
    usage: 'boot <id> --request "<what the human said, verbatim>" [--take-over]',
    does: 'restore the hero folder, take the lease, open a session and print the briefing',
    bools: ['take-over'],
    run: (argv) => {
      const a = parseArgs(argv, ['take-over']);
      return hero.cmdBoot(repoRoot(), a._[0], flag(a, 'request') ?? '', { takeOver: bool(a, 'take-over') });
    },
  },
  {
    name: 'turn',
    usage: 'turn <id> --asked "<request>" --did "<thing>" [--did ...] --next "<next step>" [--link <path>]...',
    does: 'append this turn to the journal, renew the lease, commit and push the hero folder',
    run: (argv) => {
      const a = parseArgs(argv);
      return hero.cmdTurn(repoRoot(), a._[0], { asked: need(a, 'asked'), did: all(a, 'did'), next: need(a, 'next'), links: all(a, 'link') });
    },
  },
  {
    name: 'ask',
    usage: 'ask <id> --kind question|request --title "<title>" --context "<why>" [--option "a: <text>"]... [--recommended a]',
    does: 'file a question (options and a recommendation) or a request (an act only the human can do)',
    run: (argv) => {
      const a = parseArgs(argv);
      return hero.cmdAsk(repoRoot(), a._[0], { kind: need(a, 'kind'), title: need(a, 'title'), context: flag(a, 'context') ?? '', options: all(a, 'option'), recommended: flag(a, 'recommended') });
    },
  },
  {
    name: 'answer',
    usage: 'answer <id> <Q-nnn|R-nnn> [--answer <option> | --answer declined for a request] --words "<the human\'s words>" [--withdraw]',
    does: "close a question or request with the human's verbatim words; a question's answer records a decision",
    bools: ['withdraw'],
    also: ['source'],
    run: (argv) => {
      const a = parseArgs(argv, ['withdraw']);
      return hero.cmdAnswer(repoRoot(), a._[0], a._[1], { answer: flag(a, 'answer'), words: need(a, 'words'), withdraw: bool(a, 'withdraw'), source: flag(a, 'source') });
    },
  },
  {
    name: 'decide',
    usage: 'decide <id> --title "<decision>" --words "<the human\'s words>"',
    does: 'record a decision the human stated without a question',
    also: ['source'],
    run: (argv) => {
      const a = parseArgs(argv);
      return hero.cmdDecide(repoRoot(), a._[0], { title: need(a, 'title'), words: need(a, 'words'), source: flag(a, 'source') });
    },
  },
  {
    name: 'put',
    usage: "put <missions/<id>/...yaml> '<json record>'",
    does: 'write any other record (plan, next, spec, review, fix) after checking its schema',
    run: (argv) => {
      const a = parseArgs(argv);
      if (a._.length < 2) throw new UserError("usage: put <path> '<json>'");
      return hero.cmdPut(repoRoot(), a._[0], a._.slice(1).join(' '));
    },
  },
  {
    name: 'check',
    usage: 'check <research|spec|execute|review|fix|pr> [--task missions/<id>/work/<task>] [--base <ref>] [--staged] [-- <paths>]',
    does: 'run checks/<stage>/ and checks/local/<stage>/; exit 1 on any fail; a pass writes a receipt',
    bools: ['staged'],
    run: (argv) => {
      const a = parseArgs(argv, ['staged']);
      const r = cmdCheck(repoRoot(), a._[0], { task: flag(a, 'task'), base: flag(a, 'base'), paths: a._.slice(1), staged: bool(a, 'staged') });
      return { out: r.report, code: r.ok ? 0 : 1 };
    },
  },
  {
    name: 'waive',
    usage: 'waive <task> <check> --words "<the human\'s words>"',
    does: 'let one check fail for one task, on the record, with the human\'s words',
    run: (argv) => {
      const a = parseArgs(argv);
      return cmdWaive(repoRoot(), a._[0], a._[1], need(a, 'words'));
    },
  },
  {
    name: 'pr',
    usage: 'pr --task <task> --title "<title>" --what "<what changed>" --why "<why>" [--base <branch>] [--dry-run]',
    does: 'needs current receipts, re-runs check pr, opens the PR through the REST API and reads it back',
    bools: ['dry-run'],
    run: (argv) => {
      const a = parseArgs(argv, ['dry-run']);
      return cmdPr(repoRoot(), { task: need(a, 'task'), title: need(a, 'title'), what: need(a, 'what'), why: need(a, 'why'), base: flag(a, 'base'), dryRun: bool(a, 'dry-run') });
    },
  },
  {
    name: 'flush',
    usage: 'flush [<id>] [--if-open]',
    does: 'close the session, release the lease, commit and push; start fresh after',
    bools: ['if-open', 'quiet'],
    run: (argv) => {
      const a = parseArgs(argv, ['if-open', 'quiet']);
      return hero.cmdFlush(repoRoot(), a._[0], { ifOpen: bool(a, 'if-open') });
    },
  },
  {
    name: 'init',
    usage: 'init',
    does: 'first run in a repo: git hooks on, .gitignore lines, the heroes branch, and the steps only the human can do',
    run: () => cmdInit(repoRoot()),
  },
  {
    name: 'install',
    usage: 'install [<repo dir>] [--skill <name>] [--force]',
    does: 'put the kit into another repo (tools, checks, skill, agents, playbook, hooks, Action); merges settings, never overwrites checks/local; --skill renames the hero skill; stops before overwriting files the kit did not write unless --force',
    bools: ['force'],
    run: (argv) => {
      const a = parseArgs(argv, ['force']);
      return cmdInstall(a._[0], { skill: flag(a, 'skill'), force: bool(a, 'force') });
    },
  },
  {
    name: 'update',
    usage: 'update [--dry-run]',
    does: 'copy the kit-owned files from upstream onto a branch and open a PR into main',
    bools: ['dry-run'],
    run: (argv) => cmdUpdate(repoRoot(), { dryRun: bool(parseArgs(argv, ['dry-run']), 'dry-run') }),
  },
  {
    name: 'hook',
    usage: 'hook <prompt|stop|pre-agent|pre-bash|session-end|active>',
    does: 'Claude Code hook handlers (wired up in .claude/settings.json); read the hook input on stdin',
    run: (argv) => {
      let root: string;
      try {
        root = repoRoot(process.env.CLAUDE_PROJECT_DIR || process.cwd());
      } catch {
        return { out: '', code: argv[0] === 'active' ? 1 : 0 }; // outside a repo: no hero, nothing to gate
      }
      return runHook(root, argv[0] ?? '');
    },
  },
  {
    name: 'list',
    usage: 'list',
    does: 'list the heroes in this repo',
    run: () => hero.cmdList(repoRoot()),
  },
  {
    name: 'version',
    usage: 'version',
    does: 'print the version',
    run: () => `hero-factory ${version()}\nhttps://github.com/joshuawwbrown/hero-factory`,
  },
  {
    name: 'help',
    usage: 'help [--json]',
    does: 'list the commands',
    bools: ['json'],
    run: (argv) => (bool(parseArgs(argv, ['json']), 'json') ? JSON.stringify(COMMANDS.map((c) => ({ name: c.name, usage: c.usage, does: c.does })), null, 2) : help()),
  },
];

/** Refuse a flag the command does not take, before it does anything. Mirrors how parseArgs reads values. */
export function checkFlags(cmd: Command, argv: string[]): void {
  const known = new Set([...(cmd.usage.match(/--[a-z][a-z-]*/g) ?? []).map((f) => f.slice(2)), ...(cmd.also ?? []), ...(cmd.bools ?? [])]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') return;
    if (!a.startsWith('--')) continue;
    const name = a.slice(2).split('=')[0];
    if (!known.has(name)) throw new UserError(`unknown flag --${name}\nusage: ${cmd.usage}`);
    if (!a.includes('=') && !cmd.bools?.includes(name)) i++; // its value
  }
}

export function help(): string {
  const lines = [`hero-factory ${version()}: long-running Claude Code heroes, with their memory in files.`, '', 'Commands:'];
  for (const c of COMMANDS) lines.push(`  ${c.usage}`, `      ${c.does}`);
  lines.push('', 'In a repo, run it as: node tools/hero-factory.ts <command>');
  return lines.join('\n');
}

export function register(c: Command) {
  const i = COMMANDS.findIndex((x) => x.name === 'version');
  COMMANDS.splice(i, 0, c);
}

export async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  const cmd = COMMANDS.find((c) => c.name === (name ?? 'help')) ?? (name === '--version' || name === '-v' ? COMMANDS.find((c) => c.name === 'version') : name === '--help' || name === '-h' ? COMMANDS.find((c) => c.name === 'help') : undefined);
  if (!cmd) {
    process.stderr.write(`unknown command: ${name}\n\n${help()}\n`);
    return 2;
  }
  try {
    checkFlags(cmd, rest);
    const r = await cmd.run(rest);
    if (typeof r === 'string') {
      if (r) process.stdout.write(r + '\n');
      return 0;
    }
    if (r.out) process.stdout.write(r.out + '\n');
    return r.code;
  } catch (e) {
    if (e instanceof UserError) {
      process.stderr.write(`hero-factory ${cmd.name}: ${e.message}\n`);
      return e.code;
    }
    throw e;
  }
}
