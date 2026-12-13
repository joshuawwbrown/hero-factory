import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { world, hf, git, sh, CLI } from './helpers.ts';

const y = (p: string) => YAML.parse(readFileSync(p, 'utf8'));

function newHero(c: string, id = 'launch-docs') {
  const r = hf(c, ['new', id, 'Rewrite the setup guide', '--done-when', 'A new user installs without help']);
  assert.equal(r.status, 0, r.err);
  return r;
}

test('new, boot, turn, flush: the record lands on the heroes branch, not the working branch', () => {
  const { clones, origin } = world(1);
  const c = clones[0];
  newHero(c);
  const boot = hf(c, ['boot', 'launch-docs', '--request', 'hero launch-docs']);
  assert.equal(boot.status, 0, boot.err);
  assert.match(boot.out, /# Hero launch-docs: WRITING as S-0001/);
  assert.match(boot.out, /Q-001 question: What does "done" look like/);
  assert.match(boot.out, /a\) A new user installs without help \(recommended\)/);
  const turn = hf(c, ['turn', 'launch-docs', '--asked', 'hero launch-docs', '--did', 'Read the briefing', '--did', 'Asked Q-001', '--next', 'Wait for Q-001']);
  assert.equal(turn.status, 0, turn.err);
  assert.match(turn.out, /S-0001 turn 1 recorded\. Recorded on heroes and pushed/);
  // the working branch is untouched
  assert.equal(git(c, 'status', '--porcelain'), '');
  assert.equal(git(c, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  // the origin has it
  const session = git(origin, 'show', 'heroes:missions/launch-docs/journal/S-0001.yaml');
  assert.match(session, /did:\n\s+- Read the briefing/);
  const flush = hf(c, ['flush']);
  assert.equal(flush.status, 0, flush.err);
  const lease = YAML.parse(git(origin, 'show', 'heroes:missions/launch-docs/lease.yaml'));
  assert.ok(lease.released);
  const s = YAML.parse(git(origin, 'show', 'heroes:missions/launch-docs/journal/S-0001.yaml'));
  assert.equal(s.closed_as, 'flushed');
});

test('a second checkout is READ-ONLY while the lease is live, and writes after a flush', () => {
  const { clones } = world(2);
  const [a, b] = clones;
  newHero(a);
  assert.equal(hf(a, ['boot', 'launch-docs', '--request', 'go']).status, 0);
  const rb = hf(b, ['boot', 'launch-docs', '--request', 'go too']);
  assert.equal(rb.status, 0, rb.err);
  assert.match(rb.out, /READ-ONLY/);
  const tb = hf(b, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z']);
  assert.notEqual(tb.status, 0);
  assert.match(tb.err, /does not hold launch-docs's lease/);
  assert.equal(hf(a, ['turn', 'launch-docs', '--asked', 'first', '--did', 'wrote the plan', '--next', 'draft']).status, 0);
  assert.equal(hf(a, ['flush', 'launch-docs']).status, 0);
  const rb2 = hf(b, ['boot', 'launch-docs', '--request', 'carry on']);
  assert.match(rb2.out, /WRITING as S-0002/);
  assert.match(rb2.out, /Last session: S-0001 \(flushed\)/);
  assert.match(rb2.out, /did wrote the plan; next: draft/);
});

test('an expired lease is taken and the old session is marked abandoned', () => {
  const { clones } = world(2);
  const [a, b] = clones;
  newHero(a);
  hf(a, ['boot', 'launch-docs', '--request', 'go']);
  const later = new Date(Date.now() + 45 * 60_000).toISOString();
  const rb = hf(b, ['boot', 'launch-docs', '--request', 'next day'], { HERO_FACTORY_NOW: later });
  assert.match(rb.out, /WRITING as S-0002/);
  assert.match(rb.out, /Marked S-0001 abandoned/);
  // a: its next turn is refused, because b now holds the hero on the branch
  const ta = hf(a, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z'], { HERO_FACTORY_NOW: later });
  assert.notEqual(ta.status, 0);
  assert.match(ta.err, /another session wrote launch-docs/);
});

test('two sessions booting at once: the one that loses the race boots read-only', () => {
  const { clones, origin, top } = world(2);
  const [a, b] = clones;
  newHero(a);
  hf(a, ['boot', 'launch-docs', '--request', 'first']);
  hf(a, ['flush', 'launch-docs']);
  // while b's boot pushes, a boots and pushes first (a pre-push hook in b stands in for the race)
  const hooks = join(top, 'bhooks');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-push'), `#!/bin/sh\n[ -f "${top}/raced" ] && exit 0\ntouch "${top}/raced"\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX\ncd "${a}" && HERO_FACTORY_GH=/nonexistent-gh CLAUDE_PROJECT_DIR= "${process.execPath}" "${CLI}" boot launch-docs --request "from a" > /dev/null 2>&1\nexit 0\n`);
  chmodSync(join(hooks, 'pre-push'), 0o755);
  git(b, 'config', 'core.hooksPath', hooks);
  const rb = hf(b, ['boot', 'launch-docs', '--request', 'from b']);
  assert.match(rb.out, /READ-ONLY: another session \(S-0002\) just took the lease/);
  assert.match(git(origin, 'show', 'heroes:missions/launch-docs/journal/S-0002.yaml'), /request: from a/);
  // b holds no session: its turn is refused, and a's turn lands
  assert.notEqual(hf(b, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z']).status, 0);
  assert.equal(hf(a, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z']).status, 0);
  assert.match(git(origin, 'show', 'heroes:missions/launch-docs/journal/S-0002.yaml'), /request: from a/);
});

test('a session that booted offline as the same number as another does not overwrite its turn', () => {
  const { clones, origin } = world(2);
  const [a, b] = clones;
  newHero(a);
  hf(a, ['boot', 'launch-docs', '--request', 'one']);
  hf(a, ['flush', 'launch-docs']);
  hf(b, ['boot', 'launch-docs', '--request', 'two']);
  hf(b, ['flush', 'launch-docs']);
  // b boots offline as S-0003; a boots online as S-0003, a minute later
  const rb = hf(b, ['boot', 'launch-docs', '--request', 'offline'], { HERO_FACTORY_OFFLINE: '1', HERO_FACTORY_NOW: '2030-01-01T10:00:00Z' });
  assert.match(rb.out, /WRITING as S-0003/);
  assert.match(hf(a, ['boot', 'launch-docs', '--request', 'online'], { HERO_FACTORY_NOW: '2030-01-01T10:01:00Z' }).out, /WRITING as S-0003/);
  const turn = hf(b, ['turn', 'launch-docs', '--asked', 'b asks', '--did', 'b did', '--next', 'z'], { HERO_FACTORY_NOW: '2030-01-01T10:02:00Z' });
  assert.notEqual(turn.status, 0);
  assert.match(turn.err, /another session wrote launch-docs/);
  assert.match(git(origin, 'show', 'heroes:missions/launch-docs/journal/S-0003.yaml'), /request: online/);
});

test('every text file in a hero folder is scrubbed; a file with NUL bytes is left alone', () => {
  const { clones, origin } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  const fake = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  mkdirSync(join(c, 'missions/launch-docs/work/t'), { recursive: true });
  writeFileSync(join(c, 'missions/launch-docs/run.log'), `token ${fake}\n`);
  writeFileSync(join(c, 'missions/launch-docs/work/t/data.csv'), `a,b\n${fake},2\n`);
  writeFileSync(join(c, 'missions/launch-docs/env'), `TOKEN=${fake}\n`);
  const bin = Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(`${fake}\n`)]);
  writeFileSync(join(c, 'missions/launch-docs/blob.bin'), bin);
  const t = hf(c, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z']);
  assert.equal(t.status, 0, t.err);
  for (const f of ['run.log', 'work/t/data.csv', 'env']) {
    const txt = git(origin, 'show', `heroes:missions/launch-docs/${f}`);
    assert.doesNotMatch(txt, /ghp_/, f);
  }
  assert.deepEqual(readFileSync(join(c, 'missions/launch-docs/blob.bin')), bin);
});

test('a stalled fetch or push times out and is treated as offline: the turn is kept locally', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  // a remote whose upload-pack and receive-pack never answer
  git(c, 'config', 'remote.origin.uploadpack', 'sleep 30 #');
  git(c, 'config', 'remote.origin.receivepack', 'sleep 30 #');
  const t0 = Date.now();
  const b = hf(c, ['boot', 'launch-docs', '--request', 'x'], { HERO_FACTORY_NET_TIMEOUT_MS: '1500' });
  assert.equal(b.status, 0, b.err);
  assert.match(b.out, /WRITING as S-0001/);
  assert.match(b.out, /git fetch heroes: offline: git fetch timed out/);
  const t = hf(c, ['turn', 'launch-docs', '--asked', 'x', '--did', 'y', '--next', 'z'], { HERO_FACTORY_NET_TIMEOUT_MS: '1500' });
  assert.equal(t.status, 0, t.err);
  assert.match(t.out, /NOT pushed \(offline: git push timed out/);
  assert.ok(Date.now() - t0 < 25_000);
  assert.match(git(c, 'show', 'heroes:missions/launch-docs/journal/S-0001.yaml'), /asked: x/);
});

test('a boot whose push times out says so, and the lease is not pretended pushed', () => {
  const { clones, origin } = world(1);
  const c = clones[0];
  newHero(c);
  git(c, 'config', 'remote.origin.receivepack', 'sleep 30 #'); // fetch works, push never answers
  const b = hf(c, ['boot', 'launch-docs', '--request', 'x'], { HERO_FACTORY_NET_TIMEOUT_MS: '1500' });
  assert.equal(b.status, 0, b.err);
  assert.match(b.out, /WRITING as S-0001/);
  assert.match(b.out, /git push heroes: offline: git push timed out/);
  assert.doesNotMatch(git(origin, 'ls-tree', '-r', '--name-only', 'heroes'), /S-0001/); // the boot was not pushed
});

test('boot is not read-only against its own commit when the retry cannot fetch', () => {
  const { clones, origin, top } = world(2);
  const [a, b] = clones;
  newHero(a);
  hf(a, ['boot', 'launch-docs', '--request', 'first']);
  hf(a, ['flush', 'launch-docs']);
  hf(b, ['list']);
  // while b's boot pushes, another hero lands on origin and the retry's fetch then fails
  hf(a, ['new', 'other', 'm', '--done-when', 'd']);
  const hooks = join(top, 'bhooks');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-push'), `#!/bin/sh\n[ -f "${top}/raced" ] && exit 0\ntouch "${top}/raced"\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX\ncd "${a}" && HERO_FACTORY_GH=/nonexistent-gh CLAUDE_PROJECT_DIR= "${process.execPath}" "${CLI}" boot other --request k > /dev/null 2>&1\ngit -C "${b}" config remote.origin.url "${top}/gone.git"\nexit 0\n`);
  chmodSync(join(hooks, 'pre-push'), 0o755);
  git(b, 'config', 'core.hooksPath', hooks);
  const rb = hf(b, ['boot', 'launch-docs', '--request', 'from b']);
  git(b, 'config', 'remote.origin.url', origin);
  assert.match(rb.out, /WRITING as S-0002/);
  assert.doesNotMatch(rb.out, /READ-ONLY/);
});

test('two heroes from two checkouts keep each other\'s folders', () => {
  const { clones, origin } = world(2);
  const [a, b] = clones;
  newHero(a, 'one');
  newHero(b, 'two');
  hf(a, ['boot', 'one', '--request', 'x']);
  hf(b, ['boot', 'two', '--request', 'y']);
  assert.equal(hf(a, ['turn', 'one', '--asked', 'q', '--did', 'd', '--next', 'n']).status, 0);
  assert.equal(hf(b, ['turn', 'two', '--asked', 'q', '--did', 'd', '--next', 'n']).status, 0);
  const ls = git(origin, 'ls-tree', '--name-only', 'heroes', 'missions/');
  assert.deepEqual(ls.split('\n').sort(), ['missions/one', 'missions/two']);
  const list = hf(a, ['list']);
  assert.match(list.out, /- one \(active; S-0001 holds the lease until [^)]+\)\n- two \(active; S-0001 holds the lease until [^)]+\)/);
});

test('list shows hero folders only, not files such as missions/README.md on heroes', () => {
  const { clones } = world(1);
  const [a] = clones;
  newHero(a, 'one');
  hf(a, ['boot', 'one', '--request', 'x']);
  hf(a, ['turn', 'one', '--asked', 'q', '--did', 'd', '--next', 'n']);
  // put a README beside the heroes on the heroes branch, as init does
  const r = sh(a, 'sh', ['-c', [
    'set -e; git fetch -q origin heroes; export GIT_INDEX_FILE=$(mktemp -u)',
    'git read-tree FETCH_HEAD',
    'b=$(echo about | git hash-object -w --stdin)',
    'git update-index --add --cacheinfo 100644,$b,missions/README.md',
    't=$(git write-tree); c=$(git commit-tree $t -p FETCH_HEAD -m readme)',
    'git push -q origin $c:refs/heads/heroes',
  ].join('\n')]);
  assert.equal(r.status, 0, r.err);
  const out = hf(a, ['list']).out;
  assert.doesNotMatch(out, /README/);
  assert.match(out, /- one \(active; S-0001 holds the lease/);
});

test('a fresh clone restores the hero folder from the heroes branch on boot', () => {
  const { clones } = world(2);
  const [a, b] = clones;
  newHero(a);
  hf(a, ['boot', 'launch-docs', '--request', 'x']);
  hf(a, ['flush']);
  assert.ok(!existsSync(join(b, 'missions/launch-docs')));
  const r = hf(b, ['boot', 'launch-docs', '--request', 'y']);
  assert.equal(r.status, 0, r.err);
  assert.ok(existsSync(join(b, 'missions/launch-docs/hero.yaml')));
});

test('boot repairs missing files and says so', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  hf(c, ['flush']);
  const fs = require_fs();
  fs.rmSync(join(c, 'missions/launch-docs/plan.yaml'));
  const r = hf(c, ['boot', 'launch-docs', '--request', 'y']);
  assert.match(r.out, /Repaired: plan\.yaml/);
});

function require_fs() {
  return process.getBuiltinModule('node:fs') as typeof import('node:fs');
}

test('Q-001: answering sets done_when and records a decision with the human\'s words', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  const r = hf(c, ['answer', 'launch-docs', 'Q-001', '--answer', 'b', '--words', 'b: a new user installs in under ten minutes on Windows too']);
  assert.equal(r.status, 0, r.err);
  const hero = y(join(c, 'missions/launch-docs/hero.yaml'));
  assert.equal(hero.done_when, 'b: a new user installs in under ten minutes on Windows too');
  const d = y(join(c, 'missions/launch-docs/decisions/D-001.yaml'));
  assert.equal(d.from, 'Q-001');
  assert.equal(d.source, 'S-0001 turn 1');
  const again = hf(c, ['answer', 'launch-docs', 'Q-001', '--answer', 'a', '--words', 'x']);
  assert.match(again.err, /already answered/);
});

test('ask: a question needs options and a recommendation; a request has neither', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  const bad = hf(c, ['ask', 'launch-docs', '--kind', 'question', '--title', 'Keep Windows?', '--option', 'a: keep', '--option', 'b: move']);
  assert.match(bad.err, /--recommended/);
  const q = hf(c, ['ask', 'launch-docs', '--kind', 'question', '--title', 'Keep Windows?', '--context', 'two steps differ', '--option', 'a: keep it inline', '--option', 'b: own page', '--recommended', 'b']);
  assert.match(q.out, /Filed Q-002/);
  const r = hf(c, ['ask', 'launch-docs', '--kind', 'request', '--title', 'Grant repo access', '--context', 'needs write to docs repo']);
  assert.match(r.out, /Filed R-001/);
  const done = hf(c, ['answer', 'launch-docs', 'R-001', '--words', 'done, added you']);
  assert.match(done.out, /R-001 marked done/);
  const dec = hf(c, ['decide', 'launch-docs', '--title', 'Use npm, not yarn', '--words', 'stick with npm']);
  assert.match(dec.out, /Recorded D-001/);
});

test('put validates the schema and protects CLI-owned records', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  const good = hf(c, ['put', 'missions/launch-docs/plan.yaml', JSON.stringify({ schema: 'plan/1', steps: [{ id: 1, title: 'Inventory', status: 'todo', check: 'human' }] })]);
  assert.equal(good.status, 0, good.err);
  const bad = hf(c, ['put', 'missions/launch-docs/plan.yaml', JSON.stringify({ schema: 'plan/1', steps: [{ id: 1, title: 'x', status: 'started', check: 'human' }] })]);
  assert.notEqual(bad.status, 0);
  assert.match(bad.err, /steps\[0\]\.status must be one of todo \| doing \| done \| dropped/);
  const lease = hf(c, ['put', 'missions/launch-docs/lease.yaml', JSON.stringify({ schema: 'lease/1' })]);
  assert.match(lease.err, /written by the CLI itself/);
  const outside = hf(c, ['put', 'docs/x.yaml', JSON.stringify({ schema: 'plan/1', steps: [] })]);
  assert.match(outside.err, /only inside missions/);
  const unknown = hf(c, ['put', 'missions/launch-docs/x.yaml', JSON.stringify({ schema: 'nope/1' })]);
  assert.match(unknown.err, /unknown schema nope\/1/);
});

test('new refuses a duplicate id, and needs a proposal for done-when', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  assert.match(hf(c, ['new', 'launch-docs', 'again', '--done-when', 'x']).err, /already exists/);
  assert.match(hf(c, ['new', 'other', 'mission']).err, /--done-when is required/);
  assert.match(hf(c, ['new', 'Bad_Id', 'mission', '--done-when', 'x']).err, /kebab-case/);
});

test('offline: commits locally and says it did not push', () => {
  const { clones, origin } = world(1);
  const c = clones[0];
  const r = hf(c, ['new', 'quiet', 'm', '--done-when', 'd'], { HERO_FACTORY_OFFLINE: '1' });
  assert.match(r.out, /NOT pushed \(offline\)/);
  assert.equal(sh_status(origin, ['rev-parse', '--verify', '-q', 'heroes']), 1);
  assert.ok(git(c, 'rev-parse', 'heroes'));
});

function sh_status(cwd: string, args: string[]) {
  const cp = process.getBuiltinModule('node:child_process') as typeof import('node:child_process');
  return cp.spawnSync('git', args, { cwd }).status;
}

test('help and help --json list every command', () => {
  const { clones } = world(1);
  const r = hf(clones[0], ['help', '--json']);
  const names = JSON.parse(r.out).map((c: { name: string }) => c.name);
  for (const n of ['new', 'boot', 'turn', 'ask', 'answer', 'decide', 'put', 'check', 'waive', 'pr', 'flush', 'list']) assert.ok(names.includes(n), n);
  writeFileSync(join(clones[0], 'x'), '');
});

test('two clones create the same hero: the loser keeps its folder aside, gets the winner\'s, and the origin keeps the first', () => {
  const { clones, origin, top } = world(2);
  const [a, b] = clones;
  // while b's first push is on its way, a creates the same hero and pushes it
  const hooks = join(top, 'bhooks');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-push'), `#!/bin/sh\n[ -f "${top}/raced" ] && exit 0\ntouch "${top}/raced"\nunset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX\ncd "${a}" && HERO_FACTORY_GH=/nonexistent-gh CLAUDE_PROJECT_DIR= "${process.execPath}" "${CLI}" new same 'first mission' --done-when d > /dev/null 2>&1\nexit 0\n`);
  chmodSync(join(hooks, 'pre-push'), 0o755);
  git(b, 'config', 'core.hooksPath', hooks);
  const r = hf(b, ['new', 'same', 'second mission', '--done-when', 'd']);
  assert.notEqual(r.status, 0);
  assert.match(r.err, /hero same was just created by another session; yours is kept in missions\/same\.conflict-\d{14}; boot same to see theirs/);
  assert.match(git(origin, 'show', 'heroes:missions/same/hero.yaml'), /mission: first mission/);
  assert.match(y(join(b, 'missions/same/hero.yaml')).mission, /first mission/);
  const kept = readdirSync(join(b, 'missions')).filter((d) => d.startsWith('same.conflict-'));
  assert.equal(kept.length, 1);
  assert.equal(y(join(b, 'missions', kept[0], 'hero.yaml')).mission, 'second mission');
  // the conflict folder is not a hero: list shows one, and boot works on the winner's
  assert.deepEqual(hf(b, ['list']).out.trim().split('\n').map((l) => l.replace(/ .*/, '')), ['-']);
  assert.match(hf(b, ['list']).out, /- same /);
  assert.match(hf(b, ['boot', 'same', '--request', 'x']).out, /Mission:\*\* first mission/);
  assert.match(hf(b, ['new', 'x.conflict-20260101000000', 'm', '--done-when', 'd']).err, /kebab-case/);
});

test('boot that is not pushed says "local only" at the top; one that is pushed does not', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  const off = hf(c, ['boot', 'launch-docs', '--request', 'x'], { HERO_FACTORY_OFFLINE: '1' });
  assert.match(off.out, /^# Hero launch-docs: WRITING as S-0001 \(local only: not pushed\)\n\nThis lease is only in this clone until a push succeeds: another clone cannot see it\. The next turn or boot pushes it\./);
  assert.doesNotMatch(off.out, /Not pushed \(/);
  const on = hf(c, ['boot', 'launch-docs', '--request', 'x']);
  assert.match(on.out, /^# Hero launch-docs: WRITING as S-0001\n/);
  assert.doesNotMatch(on.out, /local only/);
  // no origin at all is local only too
  const lone = world(1).clones[0];
  git(lone, 'remote', 'remove', 'origin');
  newHero(lone);
  assert.match(hf(lone, ['boot', 'launch-docs', '--request', 'x']).out, /\(local only: not pushed\)/);
});

test('boot binds the hero to no Claude session without CLAUDE_CODE_SESSION_ID, also when it resumes', () => {
  const { clones } = world(1);
  const c = clones[0];
  newHero(c);
  hf(c, ['boot', 'launch-docs', '--request', 'x']);
  assert.deepEqual(y0(join(c, '.hero-factory/local.json')).session, { hero: 'launch-docs', id: 'S-0001', claude: null });
  const l = y0(join(c, '.hero-factory/local.json'));
  l.session.claude = 'claude-A';
  writeFileSync(join(c, '.hero-factory/local.json'), JSON.stringify(l));
  assert.match(hf(c, ['boot', 'launch-docs', '--request', 'again']).out, /Resumed S-0001/);
  assert.equal(y0(join(c, '.hero-factory/local.json')).session.claude, null);
});

function y0(p: string) {
  return JSON.parse(readFileSync(p, 'utf8'));
}

test('new warns when the repo is public (and only then), never blocks, and does not ask offline', () => {
  const { clones, top } = world(1);
  const c = clones[0];
  const gh = (name: string, body: string) => {
    const p = join(top, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return p;
  };
  const env = (p: string, more = {}) => ({ HERO_FACTORY_GH: p, HERO_FACTORY_REPO: 'o/r', ...more });
  const warn = /! This repo is public, so the heroes branch is public too: the hero's records \(including the human's words, quoted as written\) can be read by anyone\. Secrets and contact details are scrubbed before each push\. Use a private repo if that matters\./;
  const pub = hf(c, ['new', 'one', 'm', '--done-when', 'd'], env(gh('pub', 'echo false')));
  assert.equal(pub.status, 0, pub.err);
  assert.match(pub.out, warn);
  assert.doesNotMatch(hf(c, ['new', 'two', 'm', '--done-when', 'd'], env(gh('priv', 'echo true'))).out, /This repo is public/);
  assert.doesNotMatch(hf(c, ['new', 'three', 'm', '--done-when', 'd'], env(gh('bad', 'echo "gh: HTTP 404" >&2; exit 1'))).out, /This repo is public/);
  assert.doesNotMatch(hf(c, ['new', 'four', 'm', '--done-when', 'd'], env(gh('pub', 'echo false'), { HERO_FACTORY_OFFLINE: '1' })).out, /This repo is public/);
});

test('an unpushed new is not overwritten by a boot that finds another clone\'s hero of the same id: the local folder is kept and the briefing says where', () => {
  const { clones } = world(2);
  const [a, b] = clones;
  assert.equal(hf(b, ['new', 'same', 'second mission', '--done-when', 'd'], { HERO_FACTORY_OFFLINE: '1' }).status, 0);
  assert.equal(hf(a, ['new', 'same', 'first mission', '--done-when', 'd']).status, 0);
  const r = hf(b, ['boot', 'same', '--request', 'x']);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /Mission:\*\* first mission/);
  const m = r.out.match(/the local copy is kept in (\.hero-factory\/conflicts\/same-\d+)/);
  assert.ok(m, r.out);
  assert.equal(y(join(b, m![1], 'hero.yaml')).mission, 'second mission');
});

test('the public check asks GitHub only for a GitHub origin (or HERO_FACTORY_REPO)', () => {
  const { clones, top } = world(1);
  const c = clones[0];
  const log = join(top, 'gh-called');
  const gh = join(top, 'gh');
  writeFileSync(gh, `#!/bin/sh\ntouch "${log}"\necho false\n`, { mode: 0o755 });
  const env = { HERO_FACTORY_GH: gh };
  // a local-path origin (the world's own)
  assert.equal(hf(c, ['new', 'one', 'm', '--done-when', 'd'], env).status, 0);
  assert.ok(!existsSync(log), 'local path origin');
  git(c, 'remote', 'set-url', 'origin', 'https://gitlab.com/o/r.git');
  const r = hf(c, ['new', 'two', 'm', '--done-when', 'd'], { ...env, HERO_FACTORY_NET_TIMEOUT_MS: '500' });
  assert.doesNotMatch(r.out, /This repo is public/);
  assert.ok(!existsSync(log), 'gitlab origin');
  const g = hf(c, ['new', 'three', 'm', '--done-when', 'd'], { ...env, HERO_FACTORY_REPO: 'o/r', HERO_FACTORY_NET_TIMEOUT_MS: '500' });
  assert.match(g.out, /This repo is public/);
  assert.ok(existsSync(log));
});
