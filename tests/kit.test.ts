import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { world, hf, git, sh, KIT } from './helpers.ts';

function booted(opts = { checks: false }) {
  const { clones, origin, top } = world(1, opts);
  const c = clones[0];
  assert.equal(hf(c, ['new', 'h1', 'mission', '--done-when', 'done']).status, 0);
  assert.equal(hf(c, ['boot', 'h1', '--request', 'x']).status, 0);
  return { c, origin, top };
}

/** Boot counts as the prompt it answers; forget that, for tests that start from "no prompt yet". */
function noPromptYet(c: string) {
  const f = join(c, '.hero-factory/local.json');
  const l = JSON.parse(readFileSync(f, 'utf8'));
  delete l.last_prompt;
  writeFileSync(f, JSON.stringify(l));
}

const hook = (c: string, ev: string, input: object, env = {}) => hf(c, ['hook', ev], env, JSON.stringify(input));

test('Stop hook: blocks once when the human\'s message has no turn, then lets go', () => {
  const { c } = booted();
  noPromptYet(c);
  assert.equal(hook(c, 'stop', {}).out, '', 'no prompt yet: nothing to record');
  hook(c, 'prompt', { prompt: 'carry on' });
  const r = hook(c, 'stop', { stop_hook_active: false });
  assert.equal(JSON.parse(r.out).decision, 'block');
  assert.match(JSON.parse(r.out).reason, /no turn recorded/);
  assert.equal(hook(c, 'stop', { stop_hook_active: true }).out, '', 'never blocks twice in a row');
  hf(c, ['turn', 'h1', '--asked', 'carry on', '--did', 'x', '--next', 'y']);
  assert.equal(hook(c, 'stop', {}).out, '');
});

test('Stop hook: nudges a flush once when the context has grown 30% of the window since the session started', () => {
  const { c, top } = booted();
  noPromptYet(c);
  const t = join(top, 'transcript.jsonl');
  const usage = (n: number) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: n, cache_creation_input_tokens: 500, output_tokens: 200 } } });
  writeFileSync(t, [JSON.stringify({ type: 'user', message: { content: 'hi' } }), usage(87_000)].join('\n') + '\n');
  assert.equal(hook(c, 'stop', { transcript_path: t }).out, '', 'a large start is not growth');
  writeFileSync(t, [usage(87_000), usage(120_000), usage(148_000)].join('\n') + '\n');
  const r = hook(c, 'stop', { transcript_path: t });
  assert.match(JSON.parse(r.out).reason, /grown by about 61k tokens since this session started, past the flush point \(60k/);
  assert.equal(hook(c, 'stop', { transcript_path: t }).out, '', 'only once per session');
  const small = hook(c, 'stop', { transcript_path: t }, { HERO_FACTORY_CONTEXT_TOKENS: '1000000' });
  assert.equal(small.out, '');
});

test('Stop hook: saves the hero\'s reply on the turn, and the next boot shows it', () => {
  const { c, origin, top } = booted();
  hook(c, 'prompt', { prompt: 'plan it' });
  hf(c, ['turn', 'h1', '--asked', 'plan it', '--did', 'wrote the plan', '--next', 'human approves']);
  const t = join(top, 'transcript.jsonl');
  writeFileSync(t, [
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'from a subagent' }] }, isSidechain: true }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Plan written.\nOne catch: /export drops note ids.' }] } }),
  ].join('\n') + '\n');
  assert.equal(hook(c, 'stop', { transcript_path: t }).out, '');
  assert.match(git(origin, 'show', 'heroes:missions/h1/journal/S-0001.yaml'), /replied: \|-?\s+Plan written\.\s+One catch: \/export drops note ids\./);
  hf(c, ['flush', 'h1']);
  const b = hf(c, ['boot', 'h1', '--request', 'next day']);
  assert.match(b.out, /Its last reply to the human \(turn 1\):\s+> Plan written\.\s+> One catch/);
  // the input field, when Claude Code sends it, wins over the transcript
  hook(c, 'prompt', { prompt: 'go' });
  hf(c, ['turn', 'h1', '--asked', 'go', '--did', 'x', '--next', 'y']);
  hook(c, 'stop', { last_assistant_message: 'Done: piece 1 is ready.', transcript_path: t });
  assert.match(readFileSync(join(c, 'missions/h1/journal/S-0002.yaml'), 'utf8'), /replied: "Done: piece 1 is ready\."/);
});

test('Stop hook does nothing when no hero session is open', () => {
  const { clones } = world(1);
  assert.equal(hook(clones[0], 'stop', {}).out, '');
});

test('PreToolUse on Agent: writer needs a spec receipt, reviewer an execute receipt', () => {
  const { c } = booted({ checks: true });
  const T = 'missions/h1/work/t';
  mkdirSync(join(c, T), { recursive: true });
  const deny = (r: { out: string }) => JSON.parse(r.out).hookSpecificOutput;
  assert.equal(hook(c, 'pre-agent', { tool_name: 'Agent', tool_input: { subagent_type: 'Explore', prompt: 'look' } }).out, '');
  assert.match(deny(hook(c, 'pre-agent', { tool_input: { subagent_type: 'writer', model: 'sonnet', prompt: 'do the thing' } })).permissionDecisionReason, /name its folder in the prompt/);
  const w = deny(hook(c, 'pre-agent', { tool_input: { subagent_type: 'writer', model: 'sonnet', prompt: `Make ${T}/spec.yaml` } }));
  assert.equal(w.permissionDecision, 'deny');
  assert.match(w.permissionDecisionReason, /No current spec receipt/);
  hf(c, ['put', `${T}/spec.yaml`, JSON.stringify({ schema: 'spec/1', goal: 'Say hello in the docs.', outputs: ['docs/hi.md'], references: [], instructions: 'x', acceptance: ['The page says hello.'], checks: [] })]);
  assert.equal(hf(c, ['check', 'spec', '--task', T]).status, 0);
  assert.equal(hook(c, 'pre-agent', { tool_input: { subagent_type: 'writer', model: 'sonnet', prompt: `Make ${T}/spec.yaml` } }).out, '');
  assert.match(deny(hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'fable', prompt: `Review ${T}/spec.yaml` } })).permissionDecisionReason, /No current execute receipt/);
  mkdirSync(join(c, 'docs'));
  writeFileSync(join(c, 'docs/hi.md'), 'hello\n');
  assert.equal(hf(c, ['check', 'execute', '--task', T]).status, 0);
  assert.equal(hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'fable', prompt: `Review ${T}/spec.yaml` } }).out, '');
  writeFileSync(join(c, 'docs/hi.md'), 'changed after the check\n');
  assert.match(deny(hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'fable', prompt: `Review ${T}/spec.yaml` } })).permissionDecisionReason, /differs from what check execute passed/);
});

test('PreToolUse on Agent: each role runs on its model from hero-factory.yaml, and the human can change it', () => {
  const { c } = booted({ checks: true });
  const reason = (r: { out: string }) => JSON.parse(r.out).hookSpecificOutput.permissionDecisionReason;
  assert.match(reason(hook(c, 'pre-agent', { tool_input: { subagent_type: 'researcher', prompt: 'find out' } })), /Pass the researcher's model on the call: model: "sonnet"/);
  assert.equal(hook(c, 'pre-agent', { tool_input: { subagent_type: 'researcher', model: 'sonnet', prompt: 'find out' } }).out, '');
  assert.match(reason(hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'opus', prompt: 'review missions/h1/work/t/spec.yaml' } })), /A reviewer runs on "fable" here, not "opus"/);
  writeFileSync(join(c, 'hero-factory.yaml'), 'schema: settings/1\nmodels:\n  researcher: haiku\n');
  assert.equal(hook(c, 'pre-agent', { tool_input: { subagent_type: 'researcher', model: 'claude-haiku-5-5', prompt: 'find out' } }).out, '');
});

test('PreToolUse on Agent: a receipt checked with --base (a stacked branch) is judged against that base', () => {
  const { c } = booted({ checks: true });
  const T = 'missions/h1/work/t2';
  mkdirSync(join(c, T), { recursive: true });
  hf(c, ['put', `${T}/spec.yaml`, JSON.stringify({ schema: 'spec/1', goal: 'Piece 2 of the docs.', outputs: ['docs/two.md'], references: [], instructions: 'x', acceptance: ['Page two exists.'], checks: [] })]);
  assert.equal(hf(c, ['check', 'spec', '--task', T]).status, 0);
  git(c, 'switch', '-q', '-c', 'piece-1');
  mkdirSync(join(c, 'docs'), { recursive: true });
  writeFileSync(join(c, 'docs/one.md'), 'one\n');
  git(c, 'add', 'docs/one.md');
  git(c, 'commit', '-q', '-m', 'piece 1');
  git(c, 'switch', '-q', '-c', 'piece-2');
  writeFileSync(join(c, 'docs/two.md'), 'two\n');
  assert.equal(hf(c, ['check', 'execute', '--task', T, '--base', 'piece-1']).status, 0);
  assert.match(readFileSync(join(c, T, 'receipts/execute.yaml'), 'utf8'), /base: piece-1/);
  assert.equal(hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'fable', prompt: `Review ${T}/spec.yaml` } }).out, '');
});

test('PreToolUse on Agent: when git cannot compute the change, the hook denies with the reason', () => {
  const { c } = booted({ checks: true });
  const T = 'missions/h1/work/t3';
  mkdirSync(join(c, T), { recursive: true });
  hf(c, ['put', `${T}/spec.yaml`, JSON.stringify({ schema: 'spec/1', goal: 'Say hello in the docs.', outputs: ['docs/hi.md'], references: [], instructions: 'x', acceptance: ['The page says hello.'], checks: [] })]);
  assert.equal(hf(c, ['check', 'spec', '--task', T]).status, 0);
  mkdirSync(join(c, 'docs'));
  writeFileSync(join(c, 'docs/hi.md'), 'hello\n');
  assert.equal(hf(c, ['check', 'execute', '--task', T]).status, 0);
  writeFileSync(join(c, '.git/index'), 'not an index');
  const r = hook(c, 'pre-agent', { tool_input: { subagent_type: 'reviewer', model: 'fable', prompt: `Review ${T}/spec.yaml` } });
  assert.equal(r.status, 0, r.err);
  const d = JSON.parse(r.out).hookSpecificOutput;
  assert.equal(d.permissionDecision, 'deny');
  assert.match(d.permissionDecisionReason, /Cannot check the execute receipt.*git diff.*failed/);
});

test('SessionEnd flushes the open session; with none open it is silent', () => {
  const { c, origin } = booted();
  assert.equal(hook(c, 'session-end', { reason: 'other' }).status, 0);
  assert.match(git(origin, 'show', 'heroes:missions/h1/journal/S-0001.yaml'), /closed_as: flushed/);
  assert.equal(hook(c, 'session-end', {}).status, 0);
});

test('init: creates the heroes branch, turns on the git hooks', () => {
  const { clones, origin } = world(1);
  const c = clones[0];
  const r = hf(c, ['init']);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /Created and pushed the heroes branch/);
  assert.match(git(origin, 'show', 'heroes:missions/README.md'), /hero records only/);
  assert.equal(git(c, 'config', 'core.hooksPath'), '.githooks');
  assert.match(hf(c, ['init']).out, /The heroes branch exists/);
});

function appRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'hf-app-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'T');
  git(dir, 'config', 'user.email', 't@example.invalid');
  writeFileSync(join(dir, 'AGENTS.md'), '# Our agents file\n');
  mkdirSync(join(dir, '.claude'));
  writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(make test)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo ours' }] }] } }));
  mkdirSync(join(dir, 'checks/local/pr'), { recursive: true });
  writeFileSync(join(dir, 'checks/local/pr/mine.sh'), 'exit 0\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'app');
  return dir;
}

test('install: copies the kit, merges settings, keeps the repo\'s AGENTS.md and checks/local; twice is the same', () => {
  const app = appRepo();
  const r = hf(app, ['install', app]);
  assert.equal(r.status, 0, r.err);
  for (const p of ['tools/hero-factory.ts', 'tools/hero-factory/cli.ts', 'checks/pr/secrets.ts', '.claude/skills/hero/SKILL.md', '.claude/agents/reviewer.md', 'playbooks/change.md', '.githooks/pre-push', '.github/workflows/hero-factory.yml', 'kit.yaml', 'HERO-FACTORY.md']) assert.ok(existsSync(join(app, p)), p);
  assert.match(readFileSync(join(app, 'hero-factory.yaml'), 'utf8'), /reviewer: fable/, 'the settings file is written once, with the role models');
  assert.ok(!existsSync(join(app, 'tools/hero-factory/node_modules')));
  assert.ok(!existsSync(join(app, 'tests')) && !existsSync(join(app, 'missions')));
  assert.match(readFileSync(join(app, 'AGENTS.md'), 'utf8'), /^# Our agents file\n[\s\S]*follow HERO-FACTORY\.md/);
  assert.equal(readFileSync(join(app, 'CLAUDE.md'), 'utf8'), '@HERO-FACTORY.md\n');
  assert.equal(readFileSync(join(app, 'checks/local/pr/mine.sh'), 'utf8'), 'exit 0\n');
  const s = JSON.parse(readFileSync(join(app, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(s.permissions.allow, ['Bash(make test)', 'Bash(node tools/hero-factory.ts *)', 'Bash(npx hero-factory *)']);
  assert.equal(s.hooks.Stop.length, 2);
  assert.equal(s.permissions.deny, undefined, 'the hero-only denies are a hook now, not settings for every session');
  assert.ok(s.hooks.PreToolUse.some((g: any) => g.matcher === 'Bash' && /hook pre-bash/.test(g.hooks[0].command)));
  assert.match(readFileSync(join(app, '.gitignore'), 'utf8'), /^\/missions\/$/m);
  assert.doesNotMatch(readFileSync(join(app, '.gitignore'), 'utf8'), /!\/missions/);
  hf(app, ['install', app]);
  const s2 = JSON.parse(readFileSync(join(app, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(s2, s);
  assert.equal(readFileSync(join(app, 'CLAUDE.md'), 'utf8'), '@HERO-FACTORY.md\n');
  assert.equal((readFileSync(join(app, '.gitignore'), 'utf8').match(/\/missions\//g) ?? []).length, 1);
});

test('update: kit files from upstream on a branch; checks/local and merged settings kept', () => {
  // an "upstream" kit at version 0.2.0 with one changed check
  const up = mkdtempSync(join(tmpdir(), 'hf-up-'));
  cpSync(KIT, up, { recursive: true, filter: (s) => !/node_modules|[\\/]\.git([\\/]|$)|[\\/]dist([\\/]|$)/.test(s) });
  writeFileSync(join(up, 'kit.yaml'), readFileSync(join(up, 'kit.yaml'), 'utf8').replace(/^version: .*$/m, 'version: 0.2.0'));
  writeFileSync(join(up, 'checks/pr/file-size.ts'), readFileSync(join(up, 'checks/pr/file-size.ts'), 'utf8') + '// v0.2.0\n');
  // the upstream is SHA-256 (as this repo is) and the app SHA-1 (as most are): a fetch between them fails
  git(up, 'init', '-q', '--object-format=sha256', '-b', 'main');
  git(up, 'add', '-A');
  git(up, '-c', 'user.name=u', '-c', 'user.email=u@example.invalid', 'commit', '-q', '-m', 'kit 0.2.0');
  const app = appRepo();
  assert.equal(git(app, 'rev-parse', '--show-object-format'), 'sha1');
  hf(app, ['install', app]);
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'install kit');
  const r = hf(app, ['update', '--dry-run'], { HERO_FACTORY_UPSTREAM: up, HERO_FACTORY_BASE: 'main' });
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /Prepared hero-factory\/update-0\.2\.0-/);
  const branch = git(app, 'branch', '--list', 'hero-factory/update-*').replace('*', '').trim();
  const changed = git(app, 'diff', '--name-only', `main...${branch}`).split('\n');
  assert.ok(changed.includes('checks/pr/file-size.ts'));
  assert.ok(changed.includes('kit.yaml'));
  assert.ok(!changed.some((f) => f.startsWith('checks/local/')));
  assert.equal(git(app, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'back where it started');
  const again = hf(app, ['update', '--dry-run'], { HERO_FACTORY_UPSTREAM: up, HERO_FACTORY_BASE: branch });
  assert.match(again.out, /Already up to date/);
});

test('install --skill: a repo with its own hero skill keeps it; the kit\'s skill gets another name, and update keeps both', () => {
  const app = appRepo();
  mkdirSync(join(app, '.claude/skills/hero'), { recursive: true });
  writeFileSync(join(app, '.claude/skills/hero/SKILL.md'), '---\nname: hero\ndescription: our own hero skill\n---\n');
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'own skill');
  const refused = hf(app, ['install', app]);
  assert.equal(refused.status, 1);
  assert.match(refused.err, /--skill hero-factory/);
  const r = hf(app, ['install', app, '--skill', 'hero-factory']);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /hero-factory new <id>/);
  assert.equal(readFileSync(join(app, '.claude/skills/hero/SKILL.md'), 'utf8'), '---\nname: hero\ndescription: our own hero skill\n---\n');
  const sk = readFileSync(join(app, '.claude/skills/hero-factory/SKILL.md'), 'utf8');
  assert.match(sk, /^name: hero-factory$/m);
  assert.match(sk, /`hero-factory new <id>: <mission>`/);
  assert.doesNotMatch(sk, /`hero /);
  const ky = readFileSync(join(app, 'kit.yaml'), 'utf8');
  assert.match(ky, /^skill: hero-factory$/m);
  assert.match(ky, /^  - \.claude\/skills\/hero-factory\/$/m);
  assert.doesNotMatch(ky, /^  - \.claude\/skills\/hero\/$/m);
  // the next install remembers the name without the flag
  assert.equal(hf(app, ['install', app]).status, 0);
  assert.ok(existsSync(join(app, '.claude/skills/hero-factory/SKILL.md')));
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'install kit');
  // the page check reads phrases from the renamed skill
  // (a chat line starting with the skill's name is not read as a CLI command; npx lines still are)
  writeFileSync(join(app, 'README.md'), '# app\n\n```\nhero-factory new docs: fix the guide\nhero-factory docs\nnpx hero-factory install\nnpx hero-factory frobnicate\n```\n');
  const page = hf(app, ['check', 'pr', '--', 'README.md']);
  assert.match(page.out, /README\.md:7 \[unknown-command\] "frobnicate"/);
  assert.equal((page.out.match(/pr\/page/g) ?? []).length, 1, page.out);
  git(app, 'checkout', '-q', '--', '.');
  // update from an upstream kit
  const up = mkdtempSync(join(tmpdir(), 'hf-up-'));
  cpSync(KIT, up, { recursive: true, filter: (s) => !/node_modules|[\\/]\.git([\\/]|$)|[\\/]dist([\\/]|$)/.test(s) });
  writeFileSync(join(up, 'kit.yaml'), readFileSync(join(up, 'kit.yaml'), 'utf8').replace(/^version: .*$/m, 'version: 0.2.0'));
  writeFileSync(join(up, '.claude/skills/hero/SKILL.md'), readFileSync(join(up, '.claude/skills/hero/SKILL.md'), 'utf8') + '\nNew in 0.2.0.\n');
  git(up, 'init', '-q', '-b', 'main');
  git(up, 'add', '-A');
  git(up, '-c', 'user.name=u', '-c', 'user.email=u@example.invalid', 'commit', '-q', '-m', 'kit 0.2.0');
  rmSync(join(app, 'README.md'), { force: true });
  const u = hf(app, ['update', '--dry-run'], { HERO_FACTORY_UPSTREAM: up, HERO_FACTORY_BASE: 'main' });
  assert.equal(u.status, 0, u.err);
  const branch = git(app, 'branch', '--list', 'hero-factory/update-*').replace('*', '').trim();
  const changed = git(app, 'diff', '--name-only', `main...${branch}`).split('\n');
  assert.ok(changed.includes('.claude/skills/hero-factory/SKILL.md'), changed.join(' '));
  assert.ok(!changed.some((f) => f.startsWith('.claude/skills/hero/')), 'the repo\'s own skill is untouched');
  assert.match(git(app, 'show', `${branch}:.claude/skills/hero-factory/SKILL.md`), /^name: hero-factory$[\s\S]*New in 0\.2\.0/m);
  assert.match(git(app, 'show', `${branch}:kit.yaml`), /^skill: hero-factory$/m);
});

test('install works from a kit that itself sits under node_modules (as it does from npm)', () => {
  assert.equal(sh_(KIT, [join(KIT, 'scripts/build.ts')]).status, 0);
  const top = mkdtempSync(join(tmpdir(), 'hf-npm-'));
  const pkg = join(top, 'node_modules', 'hero-factory');
  cpSync(KIT, pkg, { recursive: true, filter: (s) => !/[\\/]\.git([\\/]|$)/.test(s.slice(KIT.length)) });
  const app = appRepo();
  const r = sh_(app, [join(pkg, 'bin/hero-factory.js'), 'install', app]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(app, 'tools/hero-factory/cli.ts')));
  assert.ok(existsSync(join(app, 'checks/local/README.md')));
  assert.ok(!existsSync(join(app, 'tools/hero-factory/node_modules')));
  const v = sh_(app, [join(app, 'tools/hero-factory.ts'), 'version']);
  assert.match(v.stdout, /^hero-factory \d+\.\d+\.\d+/);
});

function sh_(cwd: string, args: string[]) {
  const cp = process.getBuiltinModule('node:child_process') as typeof import('node:child_process');
  return cp.spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
}

test("Two clones: after a take-over, the old session's Stop hook cannot rebuild its folder over the new session's writes", () => {
  const { clones, origin } = world(2);
  const [a, b] = clones;
  assert.equal(hf(a, ['new', 'h1', 'mission', '--done-when', 'done']).status, 0);
  assert.equal(hf(a, ['boot', 'h1', '--request', 'first']).status, 0);
  hook(a, 'prompt', { prompt: 'first' });
  assert.equal(hf(a, ['turn', 'h1', '--asked', 'first', '--did', 'x', '--next', 'y']).status, 0);
  // B takes over and records a turn
  assert.equal(hf(b, ['boot', 'h1', '--request', 'second', '--take-over']).status, 0);
  assert.equal(hf(b, ['turn', 'h1', '--asked', 'second', '--did', 'x', '--next', 'y']).status, 0);
  // A's stale session ends its turn: the reply must not be pushed over B's records
  hook(a, 'stop', { last_assistant_message: 'A stale reply.' });
  const files = git(origin, 'ls-tree', '--name-only', 'heroes:missions/h1/journal/');
  assert.match(files, /S-0002\.yaml/, "B's journal is still on the branch");
  assert.match(git(origin, 'show', 'heroes:missions/h1/lease.yaml'), /session: S-0002/, 'the lease is still B\'s');
  // a stale turn is refused too, and B can go on
  assert.notEqual(hf(a, ['turn', 'h1', '--asked', 'more', '--did', 'x', '--next', 'y']).status, 0);
  assert.equal(hf(b, ['turn', 'h1', '--asked', 'third', '--did', 'x', '--next', 'y']).status, 0);
});

test('Hero records are scrubbed of secrets and personal contact data before they are pushed', () => {
  const { c, origin } = booted();
  hook(c, 'prompt', { prompt: 'go' });
  hf(c, ['turn', 'h1', '--asked', 'use key ghp_' + 'a'.repeat(36) + ' and mail me at someone@gmail.com', '--did', 'x', '--next', 'y']); // hero-factory: allow
  hook(c, 'stop', { last_assistant_message: 'Set AWS key AKIA' + 'B'.repeat(16) + ' and done.' }); // hero-factory: allow
  const j = git(origin, 'show', 'heroes:missions/h1/journal/S-0001.yaml');
  assert.doesNotMatch(j, /ghp_a{36}|someone@gmail|AKIAB{16}/);
  assert.match(j, /<removed-github-token>[\s\S]*<removed-personal-email>[\s\S]*<removed-aws-access-key>/);
});

test('Booting a second hero in one checkout flushes the first, so its lease is not orphaned', () => {
  const { c, origin } = booted();
  assert.equal(hf(c, ['new', 'h2', 'other', '--done-when', 'done']).status, 0);
  const b = hf(c, ['boot', 'h2', '--request', 'switch']);
  assert.match(b.out, /Flushed h1's session S-0001 first/);
  assert.match(git(origin, 'show', 'heroes:missions/h1/journal/S-0001.yaml'), /closed_as: flushed/);
  assert.match(hf(c, ['list']).out, /h2 \(.*S-0001 holds the lease until/);
});

test('A request can be answered as declined', () => {
  const { c } = booted();
  hf(c, ['ask', 'h1', '--kind', 'request', '--title', 'Merge PR 3', '--context', 'ready']);
  const r = hf(c, ['answer', 'h1', 'R-001', '--answer', 'declined', '--words', 'no, not yet']);
  assert.match(r.out, /R-001 marked declined/);
  assert.match(readFileSync(join(c, 'missions/h1/inbox/R-001.yaml'), 'utf8'), /answer: declined/);
});

test('pre-bash hook: no hold on ordinary sessions; while a hero runs, the human\'s acts are refused', () => {
  const { clones } = world(1);
  const c = clones[0];
  const bash = (command: string) => hook(c, 'pre-bash', { tool_input: { command } }).out;
  assert.equal(bash('git push --force origin main'), '', 'no hero here: nothing is gated');
  assert.equal(hf(c, ['new', 'h1', 'mission', '--done-when', 'done']).status, 0);
  assert.equal(hf(c, ['boot', 'h1', '--request', 'x']).status, 0);
  for (const cmd of ['git push --force origin x', 'git push -f origin x', 'git push origin +x', 'git push origin main', 'git push -u origin HEAD:main',
    'git push origin --delete x', 'git branch -D x', 'git reset --hard HEAD~1', 'cd sub && gh pr create --title t', 'gh pr merge 3',
    'gh api -X PUT repos/o/r/pulls/3/merge', 'FOO=1 npm publish', 'gh repo delete o/r']) {
    const r = bash(cmd);
    assert.ok(r, cmd);
    assert.equal(JSON.parse(r).hookSpecificOutput.permissionDecision, 'deny', cmd);
    assert.match(JSON.parse(r).hookSpecificOutput.permissionDecisionReason, /Hero h1 is running in this clone/);
  }
  for (const cmd of ['git push -u origin docs/x', 'git push origin maintenance', 'git status', 'git branch -d merged', 'gh pr view 3', 'npm test'])
    assert.equal(bash(cmd), '', cmd);
  assert.equal(hf(c, ['flush', 'h1']).status, 0);
  assert.equal(bash('git push --force origin x'), '', 'flushed: the clone is ordinary again');
});

test('git hooks: only Claude Code commits and pushes while a hero runs; the clone\'s own hooks still run', () => {
  const { clones } = world(1, { checks: true });
  const c = clones[0];
  cpSync(join(KIT, '.githooks'), join(c, '.githooks'), { recursive: true });
  const commit = (name: string, env: NodeJS.ProcessEnv) => {
    writeFileSync(join(c, name), 'a\n<<<<<<< HEAD\nb\n');
    git(c, 'add', name);
    return sh(c, 'git', ['commit', '-q', '-m', name], env);
  };
  const push = (env: NodeJS.ProcessEnv) => sh(c, 'git', ['push', '-q', 'origin', 'HEAD:main'], env);
  assert.equal(hf(c, ['new', 'h1', 'mission', '--done-when', 'done']).status, 0);
  assert.equal(hf(c, ['boot', 'h1', '--request', 'x']).status, 0);
  assert.equal(git(c, 'config', 'core.hooksPath'), '.githooks');
  assert.equal(commit('a.txt', { CLAUDECODE: '' }).status, 0, 'the human\'s own commit is not checked');
  assert.equal(push({ CLAUDECODE: '' }).status, 0, 'the human may push to main');
  const r = commit('b.txt', { CLAUDECODE: '1' });
  assert.notEqual(r.status, 0, 'a commit from Claude Code while the hero runs is checked');
  assert.match(r.out + r.err, /merge/);
  git(c, 'reset', '-q', 'HEAD');
  rmSync(join(c, 'b.txt'));
  writeFileSync(join(c, 'ok.txt'), 'ok\n');
  git(c, 'add', 'ok.txt');
  assert.equal(sh(c, 'git', ['commit', '-q', '-m', 'ok'], { CLAUDECODE: '' }).status, 0);
  const p = push({ CLAUDECODE: '1' });
  assert.notEqual(p.status, 0);
  assert.match(p.err, /hero h1 is running here, so no push to main/);
  assert.equal(hf(c, ['flush', 'h1']).status, 0);
  assert.equal(commit('c.txt', { CLAUDECODE: '1' }).status, 0, 'no hero: Claude Code\'s commits are ordinary too');
  // the clone's own hook in .git/hooks still runs first
  const own = join(c, '.git', 'hooks', 'pre-commit');
  writeFileSync(own, '#!/bin/sh\necho own hook ran >&2\nexit 1\n');
  chmodSync(own, 0o755);
  const o = commit('d.txt', { CLAUDECODE: '' });
  assert.notEqual(o.status, 0);
  assert.match(o.err, /own hook ran/);
});

const RETIRED = [
  'Bash(git push --force *)', 'Bash(git push -f *)', 'Bash(git push --force-with-lease *)',
  'Bash(git push origin main)', 'Bash(git push origin main *)', 'Bash(git push origin HEAD:main)',
  'Bash(git push origin HEAD:main *)', 'Bash(git push origin main:main)', 'Bash(git push origin main:main *)',
  'Bash(git push -u origin main)', 'Bash(git push -u origin main *)', 'Bash(git push origin HEAD:refs/heads/main)',
  'Bash(git push origin --delete *)', 'Bash(git push --delete *)', 'Bash(git branch -D *)', 'Bash(git reset --hard *)',
  'Bash(gh pr create *)', 'Bash(gh pr merge *)', 'Bash(gh repo delete *)', 'Bash(npm publish *)',
];

test('install over an older kit takes out the old deny block only when all of it is there', () => {
  const app = appRepo();
  const p = join(app, '.claude/settings.json');
  const deny = (rules: string[]) => {
    const cur = JSON.parse(readFileSync(p, 'utf8'));
    cur.permissions.deny = rules;
    writeFileSync(p, JSON.stringify(cur));
    assert.equal(hf(app, ['install', app]).status, 0);
    return JSON.parse(readFileSync(p, 'utf8')).permissions.deny;
  };
  assert.equal(RETIRED.length, 20);
  // the whole old block and one rule of the repo's own: only the repo's own stays
  assert.deepEqual(deny(['Bash(rm -rf *)', ...RETIRED]), ['Bash(rm -rf *)']);
  // a part of it: the repo chose those, so every one stays
  const part = ['Bash(rm -rf *)', 'Bash(gh pr create *)', 'Bash(git reset --hard *)'];
  assert.deepEqual(deny(part), part);
  assert.deepEqual(deny(RETIRED.slice(1)), RETIRED.slice(1), 'one missing: nothing is removed');
});

test('PreToolUse on Agent: no hold on ordinary sessions', () => {
  const { clones } = world(1);
  const r = hook(clones[0], 'pre-agent', { tool_input: { subagent_type: 'writer', prompt: 'tidy the README' } });
  assert.equal(r.out, '', 'no hero here: the writer is just an agent');
});

const OWN_HOOKS = ['prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-merge-commit', 'post-rewrite'];

test('git hooks: each hook the kit passes through runs the clone\'s own, with its arguments, stdin and exit status', () => {
  const { c } = booted();
  cpSync(join(KIT, '.githooks'), join(c, '.githooks'), { recursive: true });
  for (const name of OWN_HOOKS) {
    const out = join(c, `${name}.out`);
    const own = join(c, '.git', 'hooks', name);
    writeFileSync(own, `#!/bin/sh\necho "$@ $(cat)" > "${out}"\nexit 7\n`);
    chmodSync(own, 0o755);
    const r = sh(c, join(c, '.githooks', name), ['a', 'b'], {}, 'piped');
    assert.equal(r.status, 7, `${name} exits with the clone's hook status`);
    assert.equal(readFileSync(out, 'utf8').trim(), 'a b piped', name);
    rmSync(own);
    assert.equal(sh(c, join(c, '.githooks', name), ['a']).status, 0, `${name} is silent without a clone hook`);
  }
  // and through git itself: a commit-msg hook of the clone's own refuses a commit
  const own = join(c, '.git', 'hooks', 'commit-msg');
  writeFileSync(own, '#!/bin/sh\necho own commit-msg ran >&2\nexit 1\n');
  chmodSync(own, 0o755);
  writeFileSync(join(c, 'x.txt'), 'x');
  git(c, 'add', 'x.txt');
  const r = sh(c, 'git', ['commit', '-q', '-m', 'x'], { CLAUDECODE: '' });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /own commit-msg ran/);
});

test('git hooks: turning them on says the clone\'s hooks keep running and names only the ones not passed through', () => {
  const { clones } = world(1);
  const c = clones[0];
  cpSync(join(KIT, '.githooks'), join(c, '.githooks'), { recursive: true });
  writeFileSync(join(c, '.git', 'hooks', 'post-commit'), '#!/bin/sh\n');
  writeFileSync(join(c, '.git', 'hooks', 'reference-transaction'), '#!/bin/sh\n');
  for (const f of ['push-to-checkout', 'pre-applypatch', 'sendemail-validate']) writeFileSync(join(c, '.git', 'hooks', f), '#!/bin/sh\n');
  const n = hf(c, ['new', 'h1', 'mission', '--done-when', 'done']);
  const r = hf(c, ['boot', 'h1', '--request', 'x']);
  const text = n.out + n.err + r.out + r.err;
  assert.match(text, /Your own hooks in \.git\/hooks keep running/);
  assert.match(text, /\((reference-transaction|push-to-checkout|pre-applypatch|sendemail-validate)(, (reference-transaction|push-to-checkout|pre-applypatch|sendemail-validate)){3}\) no longer run/);
  assert.doesNotMatch(text, /post-commit[,)]/);
  assert.match(readFileSync(join(KIT, 'kit.yaml'), 'utf8'), /^  - \.githooks\/$/m, 'the hooks are kit files');
});

test('install: stops before overwriting files the kit did not write, and --force overwrites them', () => {
  const app = appRepo();
  const mine: Record<string, string> = { '.claude/agents/reviewer.md': 'OUR reviewer\n', 'playbooks/change.md': 'OUR playbook\n', '.githooks/commit-msg': 'OUR hook\n', '.githooks/pre-receive': 'OUR other hook\n', 'kit.yaml': 'name: our-own-kit-file\n' };
  for (const [f, v] of Object.entries(mine)) {
    mkdirSync(join(app, f, '..'), { recursive: true });
    writeFileSync(join(app, f), v);
  }
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'own files');
  const r = hf(app, ['install', app]);
  assert.equal(r.status, 1);
  for (const f of ['.claude/agents/reviewer.md', 'playbooks/change.md', '.githooks/commit-msg', 'kit.yaml']) assert.match(r.err, new RegExp(`^  ${f.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(r.err, /--force/);
  assert.doesNotMatch(r.err, /pre-receive/, 'a file the kit does not ship is not a clash');
  assert.equal(git(app, 'status', '--porcelain'), '', 'nothing was written');
  assert.equal(readFileSync(join(app, 'kit.yaml'), 'utf8'), mine['kit.yaml']);
  const f = hf(app, ['install', app, '--force']);
  assert.equal(f.status, 0, f.err);
  assert.notEqual(readFileSync(join(app, 'playbooks/change.md'), 'utf8'), mine['playbooks/change.md']);
  assert.equal(readFileSync(join(app, '.githooks/commit-msg'), 'utf8'), '#!/bin/sh\n# hero-factory: core.hooksPath points here, so git skips .git/hooks. Run this clone\'s own commit-msg hook from there.\nown="$(git rev-parse --git-common-dir)/hooks/commit-msg"\nif [ -x "$own" ]; then exec "$own" "$@"; fi\n');
  // an earlier install of the kit: edited kit files are replaced as before, no flag needed
  writeFileSync(join(app, 'playbooks/change.md'), 'edited\n');
  assert.equal(hf(app, ['install', app]).status, 0);
  assert.notEqual(readFileSync(join(app, 'playbooks/change.md'), 'utf8'), 'edited\n');
});

test('update keeps the repo\'s own files in checks/ and .githooks/, and checks/local', () => {
  const up = mkdtempSync(join(tmpdir(), 'hf-up-'));
  cpSync(KIT, up, { recursive: true, filter: (s) => !/node_modules|[\\/]\.git([\\/]|$)|[\\/]dist([\\/]|$)/.test(s) });
  writeFileSync(join(up, 'kit.yaml'), readFileSync(join(up, 'kit.yaml'), 'utf8').replace(/^version: .*$/m, 'version: 0.2.0'));
  writeFileSync(join(up, 'checks/pr/file-size.ts'), readFileSync(join(up, 'checks/pr/file-size.ts'), 'utf8') + '// v0.2.0\n');
  git(up, 'init', '-q', '-b', 'main');
  git(up, 'add', '-A');
  git(up, '-c', 'user.name=u', '-c', 'user.email=u@example.invalid', 'commit', '-q', '-m', 'kit 0.2.0');
  const app = appRepo();
  hf(app, ['install', app]);
  writeFileSync(join(app, 'checks/smoke.sh'), 'OUR smoke test\n');
  writeFileSync(join(app, 'checks/pr/ours.sh'), 'OUR pr check\n');
  writeFileSync(join(app, '.githooks/pre-receive'), 'OUR hook\n');
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'install kit');
  const r = hf(app, ['update', '--dry-run'], { HERO_FACTORY_UPSTREAM: up, HERO_FACTORY_BASE: 'main' });
  assert.equal(r.status, 0, r.err);
  const branch = git(app, 'branch', '--list', 'hero-factory/update-*').replace('*', '').trim();
  assert.equal(git(app, 'diff', '--name-status', '--diff-filter=D', `main...${branch}`), '', 'nothing of the repo\'s is deleted');
  assert.ok(git(app, 'diff', '--name-only', `main...${branch}`).split('\n').includes('checks/pr/file-size.ts'), 'the kit\'s own file is replaced');
  for (const f of ['checks/smoke.sh', 'checks/pr/ours.sh', '.githooks/pre-receive', 'checks/local/pr/mine.sh']) assert.equal(sh(app, 'git', ['cat-file', '-e', `${branch}:${f}`]).status, 0, f);
});

test('update removes the files kit.yaml lists as retired, and only those', () => {
  const up = mkdtempSync(join(tmpdir(), 'hf-up-'));
  cpSync(KIT, up, { recursive: true, filter: (s) => !/node_modules|[\\/]\.git([\\/]|$)|[\\/]dist([\\/]|$)/.test(s) });
  writeFileSync(join(up, 'kit.yaml'), readFileSync(join(up, 'kit.yaml'), 'utf8').replace(/^version: .*$/m, 'version: 0.2.0').replace(/^retired: .*$/m, 'retired: [checks/pr/old.ts, checks/local/pr/mine.sh, ../outside]'));
  git(up, 'init', '-q', '-b', 'main');
  git(up, 'add', '-A');
  git(up, '-c', 'user.name=u', '-c', 'user.email=u@example.invalid', 'commit', '-q', '-m', 'kit 0.2.0');
  const app = appRepo();
  hf(app, ['install', app]);
  writeFileSync(join(app, 'checks/pr/old.ts'), '// shipped by an earlier kit\n');
  writeFileSync(join(app, 'checks/pr/ours.sh'), 'OUR pr check\n');
  git(app, 'add', '-A');
  git(app, 'commit', '-q', '-m', 'install kit');
  const r = hf(app, ['update', '--dry-run'], { HERO_FACTORY_UPSTREAM: up, HERO_FACTORY_BASE: 'main' });
  assert.equal(r.status, 0, r.err);
  const branch = git(app, 'branch', '--list', 'hero-factory/update-*').replace('*', '').trim();
  assert.equal(git(app, 'diff', '--name-status', '--diff-filter=D', `main...${branch}`), 'D\tchecks/pr/old.ts');
  for (const f of ['checks/pr/ours.sh', 'checks/local/pr/mine.sh']) assert.equal(sh(app, 'git', ['cat-file', '-e', `${branch}:${f}`]).status, 0, f);
});

test('hooks act only for the Claude session that runs the hero: another session in the folder is ignored', () => {
  const { c, origin } = booted();
  noPromptYet(c);
  const local = () => JSON.parse(readFileSync(join(c, '.hero-factory/local.json'), 'utf8'));
  assert.equal(local().session.claude, null);
  // an old-style call without a session id leaves it unbound
  assert.equal(hook(c, 'stop', {}).out, '');
  assert.equal(local().session.claude, null);
  // the first Stop binds it
  assert.equal(hook(c, 'stop', { session_id: 'A' }).out, '');
  assert.equal(local().session.claude, 'A');
  hook(c, 'prompt', { session_id: 'A', prompt: 'go' }, { HERO_FACTORY_NOW: '2030-01-01T10:00:00Z' });
  const promptAt = local().last_prompt;
  // another Claude session: its prompt, stop and end change nothing
  hook(c, 'prompt', { session_id: 'B', prompt: 'hello' }, { HERO_FACTORY_NOW: '2030-01-01T11:00:00Z' });
  assert.equal(local().last_prompt, promptAt);
  assert.equal(hook(c, 'stop', { session_id: 'B' }).out, '', 'B is not told to record a turn');
  assert.equal(local().session.claude, 'A');
  hook(c, 'session-end', { session_id: 'B' });
  assert.match(git(origin, 'show', 'heroes:missions/h1/lease.yaml'), /released: null/);
  assert.ok(local().session);
  // the bound session still works
  assert.equal(JSON.parse(hook(c, 'stop', { session_id: 'A' }).out).decision, 'block');
  hook(c, 'session-end', { session_id: 'A' });
  assert.match(git(origin, 'show', 'heroes:missions/h1/journal/S-0001.yaml'), /closed_as: flushed/);
  // a fresh boot binds nothing until its own Stop
  assert.equal(hf(c, ['boot', 'h1', '--request', 'again']).status, 0);
  assert.equal(local().session.claude, null);
});

test('init warns when the repo is public, and only then; a failing gh or offline says nothing', () => {
  const gh = (top: string, name: string, body: string) => {
    const p = join(top, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return p;
  };
  const run = (body: string, more = {}) => {
    const { clones, top } = world(1);
    return hf(clones[0], ['init'], { HERO_FACTORY_GH: gh(top, 'gh', body), HERO_FACTORY_REPO: 'o/r', ...more });
  };
  const pub = run('echo false');
  assert.equal(pub.status, 0, pub.err);
  assert.match(pub.out, /! This repo is public, so the heroes branch is public too: .*Use a private repo if that matters\./);
  assert.doesNotMatch(run('echo true').out, /This repo is public/);
  assert.doesNotMatch(run('exit 1').out, /This repo is public/);
  assert.doesNotMatch(run('echo false', { HERO_FACTORY_OFFLINE: '1' }).out, /This repo is public/);
});

test('boot binds the hero to the Claude session from CLAUDE_CODE_SESSION_ID; another session\'s stop is ignored, the bound one is enforced', () => {
  const { c } = booted();
  const local = () => JSON.parse(readFileSync(join(c, '.hero-factory/local.json'), 'utf8'));
  assert.equal(hf(c, ['boot', 'h1', '--request', 'again'], { CLAUDE_CODE_SESSION_ID: 'A' }).status, 0);
  assert.equal(local().session.claude, 'A');
  assert.ok(local().last_prompt, 'boot counts as the prompt it answers');
  // a stop from another session neither binds nor blocks
  assert.equal(hook(c, 'stop', { session_id: 'B' }).out, '');
  assert.equal(local().session.claude, 'A');
  // the bound one has no turn since boot: blocked
  assert.equal(JSON.parse(hook(c, 'stop', { session_id: 'A' }).out).decision, 'block');
});

test('resume in a new Claude session: boot rebinds it and its stop is enforced', () => {
  const { c } = booted();
  const local = () => JSON.parse(readFileSync(join(c, '.hero-factory/local.json'), 'utf8'));
  const l = local();
  l.session.claude = 'dead';
  delete l.last_prompt;
  writeFileSync(join(c, '.hero-factory/local.json'), JSON.stringify(l));
  assert.match(hf(c, ['boot', 'h1', '--request', 'resume'], { CLAUDE_CODE_SESSION_ID: 'new' }).out, /Resumed S-0001/);
  assert.equal(local().session.claude, 'new');
  assert.ok(local().last_prompt);
  assert.equal(hook(c, 'stop', { session_id: 'dead' }).out, '');
  assert.equal(JSON.parse(hook(c, 'stop', { session_id: 'new' }).out).decision, 'block');
});
