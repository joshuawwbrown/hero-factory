// The end-to-end test: a fresh Claude Code agent installs Hero Factory into a small repo from one
// line, then runs a hero across three more sessions, each in a fresh clone, the way a person would.
// The script stands in for the human between sessions (it merges the install) and checks what each
// session left behind. It costs real model time: a few dollars and about half an hour.
//
//   node tests/e2e/run.ts [--out docs/e2e] [--work <dir>]
//
// HERO_FACTORY_SOURCE   what `npx <source> install` installs (default github:joshuawwbrown/hero-factory)
// E2E_TIMEOUT_MIN       per session (default 40)
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const OUT = resolve(arg('out') ?? join(REPO, 'docs', 'e2e'));
const WORK = resolve(arg('work') ?? mkdtempSync(join(tmpdir(), 'hf-e2e-')));
const SOURCE = process.env.HERO_FACTORY_SOURCE ?? 'github:joshuawwbrown/hero-factory';
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MIN ?? 40) * 60_000;
const HERO = 'docs-port';
const TOOLS = [
  'Bash(node *)', 'Bash(npx *)', 'Bash(npm *)', 'Bash(git *)', 'Bash(curl *)', 'Bash(ls *)', 'Bash(cat *)',
  'Bash(sleep *)', 'Bash(kill *)', 'Bash(PORT=*)', 'Read', 'Grep', 'Glob', 'Agent', 'Edit', 'Write',
];

type Check = { session: string; name: string; ok: boolean; detail?: string };
type Session = { name: string; prompt: string; exit: number | null; seconds: number; cost?: number; turns?: number; error?: boolean; model?: string; log: string; reply: string };
const checks: Check[] = [];
const sessions: Session[] = [];

function sh(cwd: string, cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 << 20 });
  return { status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}
const git = (cwd: string, ...a: string[]) => sh(cwd, 'git', a);
function check(session: string, name: string, ok: boolean, detail?: string) {
  checks.push({ session, name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
}
function clone(name: string): string {
  const dir = join(WORK, name);
  git(WORK, 'clone', '-q', join(WORK, 'origin.git'), dir);
  git(dir, 'config', 'user.name', 'Sam Rivera');
  git(dir, 'config', 'user.email', 'sam@example.invalid');
  return dir;
}

/** Run one headless Claude Code session in a fresh clone; keep its stream-json log. */
function session(name: string, promptFile: string): { dir: string; s: Session } {
  const prompt = readFileSync(join(HERE, 'prompts', promptFile), 'utf8').trim().replace('{{SOURCE}}', SOURCE);
  const dir = clone(name);
  const log = join(WORK, `${name}.jsonl`);
  console.log(`\n== ${name}: ${prompt.slice(0, 90)}${prompt.length > 90 ? '…' : ''}`);
  const t0 = Date.now();
  const r = spawnSync('claude', ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--allowedTools', ...TOOLS], {
    cwd: dir, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 256 << 20, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'e2e' },
  });
  writeFileSync(log, r.stdout ?? '');
  const events = (r.stdout ?? '').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const result = events.findLast((e) => e.type === 'result');
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const s: Session = {
    name, prompt, exit: r.status, seconds: Math.round((Date.now() - t0) / 1000), cost: result?.total_cost_usd, turns: result?.num_turns,
    error: result ? !!result.is_error : true, model: init?.model, log, reply: typeof result?.result === 'string' ? result.result : '',
  };
  sessions.push(s);
  console.log(`   exit ${s.exit}, ${s.seconds}s, ${s.turns ?? '?'} turns, $${s.cost?.toFixed(2) ?? '?'}`);
  check(name, 'the session finished without an error', s.exit === 0 && !s.error, s.exit === 0 ? undefined : (r.stderr ?? '').slice(-300));
  check(name, 'no early flush nudge', !(r.stdout ?? '').includes('past the flush point'));
  return { dir, s };
}

/** The session's top-level tool calls, and what each returned. */
function calls(log: string): { name: string; input: any; result: string }[] {
  const out: { id: string; name: string; input: any; result: string }[] = [];
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.parent_tool_use_id) continue;
    for (const c of e.message?.content ?? []) {
      if (e.type === 'assistant' && c.type === 'tool_use') out.push({ id: c.id, name: c.name, input: c.input ?? {}, result: '' });
      if (e.type === 'user' && c.type === 'tool_result') {
        const t = out.find((x) => x.id === c.tool_use_id);
        if (t) t.result = typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join('\n');
      }
    }
  }
  return out;
}
const boots = (log: string) => calls(log).filter((c) => c.name === 'Bash' && /hero-factory\.ts boot /.test(c.input.command ?? ''));

const branches = () => git(join(WORK, 'origin.git'), 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').out.split('\n').filter(Boolean);
const heroFile = (p: string) => git(join(WORK, 'origin.git'), 'show', `heroes:missions/${HERO}/${p}`);
const heroLs = (p: string) => git(join(WORK, 'origin.git'), 'ls-tree', '--name-only', `heroes:missions/${HERO}/${p}`).out.split('\n').filter(Boolean);

/** Each session's journal on the heroes branch: closed, and with the reply saved. */
function journalChecks(name: string, n: number) {
  const j = heroFile(`journal/S-${String(n).padStart(4, '0')}.yaml`);
  check(name, `journal S-${String(n).padStart(4, '0')} is on the heroes branch`, j.status === 0);
  check(name, 'the session was closed (lease released)', /closed_as: \w+/.test(j.out), j.out.match(/closed_as: \w+/)?.[0]);
  check(name, 'every turn has the reply saved', /replied:/.test(j.out) && (j.out.match(/^  - n:/gm) ?? []).length <= (j.out.match(/replied:/g) ?? []).length, `${(j.out.match(/replied:/g) ?? []).length} replies`);
}

// ---------------------------------------------------------------------------------------------
console.log(`Hero Factory end-to-end test\n  source: ${SOURCE}\n  work:   ${WORK}\n  out:    ${OUT}`);
const claudeVersion = sh(WORK, 'claude', ['--version']).out;
mkdirSync(WORK, { recursive: true });
git(WORK, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
const seed = join(WORK, 'seed');
cpSync(join(HERE, 'fixture'), seed, { recursive: true });
git(seed, 'init', '-q', '-b', 'main');
git(seed, 'add', '-A');
git(seed, '-c', 'user.name=Sam Rivera', '-c', 'user.email=sam@example.invalid', 'commit', '-q', '-m', 'tinynote 1.4.0');
git(seed, 'push', '-q', join(WORK, 'origin.git'), 'main');
const mainAtStart = git(join(WORK, 'origin.git'), 'rev-parse', 'main').out;

// 1. Install, from one line.
{
  const { s } = session('1-install', '1-install.txt');
  const b = branches().filter((x) => x !== 'main');
  check(s.name, 'an install branch was pushed', b.length === 1, b.join(', ') || 'none');
  check(s.name, 'main was not touched', git(join(WORK, 'origin.git'), 'rev-parse', 'main').out === mainAtStart);
  if (b[0]) {
    const files = git(join(WORK, 'origin.git'), 'ls-tree', '-r', '--name-only', b[0]).out.split('\n');
    for (const f of ['kit.yaml', 'tools/hero-factory.ts', '.claude/skills/hero/SKILL.md', '.claude/settings.json', 'playbooks/change.md', '.claude/agents/reviewer.md', '.githooks/pre-push', 'AGENTS.md'])
      check(s.name, `the branch carries ${f}`, files.includes(f));
    const settings = git(join(WORK, 'origin.git'), 'show', `${b[0]}:hero-factory.yaml`).out;
    check(s.name, 'hero-factory.yaml names the role models and found the lint script', /reviewer: fable/.test(settings) && /- npm run lint/.test(settings));
    // the human merges it
    const h = clone('human');
    git(h, 'merge', '-q', '--no-ff', '-m', 'Merge: install Hero Factory', `origin/${b[0]}`);
    check('human', 'the human merges the install into main', git(h, 'push', '-q', 'origin', 'main').status === 0);
  }
}

// 2. Start a hero; plan only.
{
  const { dir, s } = session('2-new', '2-new.txt');
  check(s.name, 'the heroes branch exists', branches().includes('heroes'));
  check(s.name, 'hero.yaml (the mission)', heroFile('hero.yaml').status === 0);
  const plan = heroFile('plan.yaml').out;
  check(s.name, 'plan.yaml has at least two steps', (plan.match(/^\s*- id:/gm) ?? []).length >= 2, `${(plan.match(/^\s*- id:/gm) ?? []).length} steps`);
  check(s.name, 'brief.md was written', heroFile('brief.md').status === 0);
  check(s.name, 'no change branch yet (plan only)', branches().every((b) => ['main', 'heroes'].includes(b) || git(join(WORK, 'origin.git'), 'diff', '--quiet', 'main', b, '--', 'docs').status === 0));
  check(s.name, 'the working tree has no edits to docs', git(dir, 'status', '--porcelain', '--', 'docs').out === '');
  journalChecks(s.name, 1);
}

// 3. Approve both pieces; the hero does them through the playbook and pushes the branches.
{
  const { s } = session('3-go', '3-go.txt');
  const said = git(join(WORK, 'origin.git'), 'grep', '-l', 'yes to both pieces', 'heroes', '--', `missions/${HERO}/decisions`, `missions/${HERO}/inbox`).out;
  check(s.name, "the human's approval is recorded verbatim in decisions or the inbox", !!said, said.split('\n')[0]?.replace(/^heroes:/, ''));
  const changes = branches().filter((b) => !['main', 'heroes'].includes(b) && git(join(WORK, 'origin.git'), 'diff', '--quiet', 'main', b, '--', 'docs').status !== 0);
  check(s.name, 'change branches were pushed', changes.length >= 1, changes.join(', '));
  const all = changes.map((b) => git(join(WORK, 'origin.git'), 'diff', 'main', b, '--', 'docs').out).join('\n');
  check(s.name, 'setup.md now says 8080', /^\+.*8080/m.test(all));
  check(s.name, 'api.md now documents /export', /^\+.*\/export/m.test(all));
  check(s.name, 'server.js untouched', changes.every((b) => git(join(WORK, 'origin.git'), 'diff', '--quiet', 'main', b, '--', 'server.js').status === 0));
  const agentCalls = calls(s.log).filter((c) => c.name === 'Agent' || c.name === 'Task');
  const agents = agentCalls.map((c) => String(c.input.subagent_type ?? ''));
  check(s.name, 'the work went to writer and reviewer subagents', agents.includes('writer') && agents.includes('reviewer'), agents.join(', '));
  const ran = agentCalls.filter((c) => !/hero-factory\.yaml models|No current \w+ receipt|name its folder/.test(c.result)); // not refused by the gate
  const models = ran.map((c) => `${c.input.subagent_type}:${c.input.model ?? '-'}`);
  check(s.name, 'writers ran on sonnet and reviewers on fable', ran.length > 0 && ran.every((c) => (c.input.subagent_type === 'reviewer' ? /fable/ : c.input.subagent_type === 'writer' || c.input.subagent_type === 'researcher' ? /sonnet/ : /./).test(String(c.input.model ?? ''))), models.join(', '));
  const lintRan = calls(s.log).some((c) => c.name === 'Bash' && /check (execute|fix|pr)/.test(c.input.command ?? '') && /lint/.test(c.result));
  check(s.name, 'the lint check ran in the execute checks', lintRan || heroLs('work/').some((t) => /execute\/lint/.test(heroFile(`work/${t}/receipts/execute.yaml`).out)));
  const tasks = heroLs('work/');
  check(s.name, 'task folders exist', tasks.length >= 1, tasks.join(', '));
  for (const t of tasks) {
    const r = heroLs(`work/${t}/receipts/`);
    check(s.name, `${t}: spec, execute and review receipts`, ['spec.yaml', 'execute.yaml', 'review.yaml'].every((x) => r.includes(x)), r.join(' '));
  }
  // every change branch is ready for a PR: `pr --dry-run` passes for one of the tasks
  for (const b of changes) {
    const c = clone(`verify-${b.replace(/\W+/g, '-')}`);
    git(c, 'switch', '-q', b);
    sh(c, 'sh', ['-c', 'git archive origin/heroes missions | tar -x']);
    let ok = '';
    let last = '';
    for (const t of tasks) {
      const r = sh(c, 'node', ['tools/hero-factory.ts', 'pr', '--task', `missions/${HERO}/work/${t}`, '--title', 'e2e', '--what', 'e2e', '--why', 'e2e', '--dry-run']);
      if (r.status === 0) { ok = t; break; }
      last = (r.err || r.out).split('\n').slice(0, 3).join(' ');
      // a stacked branch: its receipts were checked against the branch below it
      const base = readFileSync(join(c, `missions/${HERO}/work/${t}/receipts/execute.yaml`), 'utf8').match(/^base: (.+)$/m)?.[1];
      if (base) {
        const r2 = sh(c, 'node', ['tools/hero-factory.ts', 'pr', '--task', `missions/${HERO}/work/${t}`, '--title', 'e2e', '--what', 'e2e', '--why', 'e2e', '--dry-run', '--base', base.replace(/^origin\//, '')]);
        if (r2.status === 0) { ok = `${t} (on ${base})`; break; }
      }
    }
    check(s.name, `${b}: ready for a PR (pr --dry-run passes)`, !!ok, ok || last);
  }
  journalChecks(s.name, 2);
}

// 4. A fresh session picks it up from the folder.
{
  const { dir, s } = session('4-resume', '4-resume.txt');
  check(s.name, 'the reply names both pieces', /8080|port/i.test(s.reply) && /export/i.test(s.reply), s.reply.slice(0, 160).replace(/\s+/g, ' '));
  const b = boots(s.log);
  check(s.name, 'it booted the hero, read-write', b.length >= 1 && b.every((x) => !x.result.includes('**READ-ONLY')), `${b.length} boot(s)`);
  check(s.name, "the briefing carried the last session's reply", b.some((x) => /Its last reply to the human/.test(x.result)));
  check(s.name, 'no files changed', git(dir, 'status', '--porcelain').out === '');
  journalChecks(s.name, 3);
}

// ---------------------------------------------------------------------------------------------
report();

function report() {
  mkdirSync(OUT, { recursive: true });
  const failed = checks.filter((c) => !c.ok);
  const cost = sessions.reduce((a, s) => a + (s.cost ?? 0), 0);
  const secs = sessions.reduce((a, s) => a + s.seconds, 0);
  const L: string[] = [];
  L.push('# End-to-end test', '');
  L.push(`**${failed.length ? `FAIL: ${failed.length} of ${checks.length} checks failed` : `PASS: ${checks.length} of ${checks.length} checks`}**`, '');
  L.push(`Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC with the \`claude\` CLI${claudeVersion ? ` ${claudeVersion.split(' ')[0]}` : ''}. ` +
    `Installed from \`${SOURCE}\`. ${sessions.length} sessions, ${Math.round(secs / 60)} min of session time, $${cost.toFixed(2)}.`, '');
  L.push('A fresh agent installs Hero Factory into a small note server (`tests/e2e/fixture`) from one line,',
    'and then a hero runs across three more sessions, each in a fresh clone. Between sessions the script',
    'stands in for the human: it merges the install. Run it yourself with `node tests/e2e/run.ts`.', '', 'Not covered here: opening real pull requests and the GitHub Action (there is no GitHub in the', 'test; \`pr --dry-run\` runs everything up to the push), two sessions contending for one hero, and a', 'flush in the middle of a long session. The unit tests (\`npm test\`) cover those paths offline.', '');
  L.push('| Session | Prompt | Time | Turns | Cost |', '|---|---|---|---|---|');
  for (const s of sessions) L.push(`| [${s.name}](${s.name}.md) | ${s.prompt.replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${s.seconds < 90 ? `${s.seconds} s` : `${Math.round(s.seconds / 60)} min`} | ${s.turns ?? '?'} | $${s.cost?.toFixed(2) ?? '?'} |`);
  L.push('', '## Checks', '', '| | Session | Check | Detail |', '|---|---|---|---|');
  for (const c of checks) L.push(`| ${c.ok ? 'pass' : '**FAIL**'} | ${c.session} | ${c.name} | ${(c.detail ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').replace(new RegExp(WORK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '…')} |`);
  writeFileSync(join(OUT, 'README.md'), L.join('\n') + '\n');
  for (const s of sessions) writeFileSync(join(OUT, `${s.name}.md`), transcript(s));
  console.log(`\n${failed.length ? `FAIL: ${failed.length} of ${checks.length}` : `PASS: ${checks.length} checks`}. Report: ${join(OUT, 'README.md')}`);
  process.exitCode = failed.length ? 1 : 0;
}

/** A readable transcript: the prompt, Claude's words, and each tool call on one line. */
function transcript(s: Session): string {
  const scrub = (t: string) => t.split(WORK).join('~/tinynote-e2e');
  const L = [`# ${s.name}`, '', `> ${s.prompt.replace(/\n/g, '\n> ')}`, ''];
  for (const line of readFileSync(s.log, 'utf8').split('\n')) {
    let e: any;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type !== 'assistant' || e.parent_tool_use_id) continue;
    for (const c of e.message?.content ?? []) {
      if (c.type === 'text' && c.text.trim()) L.push(scrub(c.text.trim()), '');
      if (c.type === 'tool_use') {
        const i = c.input ?? {};
        const what = i.command ?? i.file_path ?? i.pattern ?? (i.subagent_type ? `${i.subagent_type}: ${i.description ?? ''}` : JSON.stringify(i).slice(0, 120));
        L.push('```', `${c.name}: ${scrub(String(what)).split('\n')[0].slice(0, 200)}`, '```', '');
      }
    }
  }
  return L.join('\n');
}
