import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import YAML from 'yaml';
import { prBody } from '../tools/hero-factory/pr.ts';
import { validate } from '../tools/hero-factory/schemas.ts';
import { parseArgs, now } from '../tools/hero-factory/util.ts';
import { materialize } from '../tools/hero-factory/git.ts';
import { KIT, world, hf, git, sh } from './helpers.ts';

test('validate: the filled examples from the formats pass; mistakes are named', () => {
  assert.deepEqual(validate({ schema: 'hero/1', id: 'launch-docs', mission: 'm', done_when: null, status: 'active', started: '2026-12-08T10:02-07:00', repos: ['owner/app'] }), []);
  assert.deepEqual(validate({ schema: 'review/1', verdict: 'changes', findings: [{ class: 'unclear-step', quote: 'q', why: 'w', test: 't' }] }), []);
  assert.deepEqual(validate({ schema: 'review/1', verdict: 'approve', model: 'fable', hero_model: 'opus', findings: [] }), []);
  assert.deepEqual(validate({ schema: 'hero/1' }).slice(0, 2), ['id is required', 'mission is required']);
  assert.match(validate({ schema: 'review/1', verdict: 'ok', findings: [] })[0], /verdict must be one of approve \| changes/);
  assert.match(validate({ schema: 'spec/1', goal: 'g', outputs: [], references: [], instructions: '', acceptance: ['a'], checks: [], extra: 1 }).join(), /outputs needs at least 1.*extra is not a field/);
  assert.deepEqual(validate({ nope: 1 }), ['the first key must be `schema: <name>/<n>`']);
});

test('parseArgs: repeats collect, booleans take no value, -- ends flags', () => {
  const a = parseArgs(['x', '--did', 'a', '--did=b', '--dry-run', '--', '--not-a-flag'], ['dry-run']);
  assert.deepEqual(a._, ['x', '--not-a-flag']);
  assert.deepEqual(a.flags.did, ['a', 'b']);
  assert.deepEqual(a.flags['dry-run'], ['true']);
  assert.throws(() => parseArgs(['--asked']), /--asked needs a value/);
});

test('parseArgs: --name=value works like --name value; a boolean takes only true or false', () => {
  const a = parseArgs(['--title=a=b', '--force=false', '--dry-run=true'], ['force', 'dry-run']);
  assert.equal(a.flags.title[0], 'a=b');
  assert.deepEqual([a.flags.force[0], a.flags['dry-run'][0]], ['false', 'true']);
  assert.throws(() => parseArgs(['--force=yes'], ['force']), /--force takes no value/);
});

test('unknown flags: refused with the command\'s usage before anything is written; --name=value is accepted', () => {
  const { clones } = world(1);
  const c = clones[0];
  const bad = hf(c, ['new', 'demo', 'mission', '--done-when', 'x', '--done_when', 'y']);
  assert.equal(bad.status, 1);
  assert.match(bad.err, /new: unknown flag --done_when\nusage: new <id>/);
  assert.equal(existsSync(join(c, 'missions', 'demo')), false, 'nothing was created');
  assert.equal(hf(c, ['new', 'demo', 'mission', '--done-when=x']).status, 0);
  assert.ok(existsSync(join(c, 'missions', 'demo')));
  assert.match(hf(c, ['boot', 'demo', '--request', 'x', '--take-over=maybe']).err, /--take-over takes no value/);
  assert.match(hf(c, ['check', 'spec', '--stagd']).err, /unknown flag --stagd/);
  assert.match(hf(c, ['help', '--json=x']).err, /--json takes no value/);
  assert.equal(hf(c, ['help', '--json=true']).status, 0);
  // everything after -- is data, and a flag's value may look like a flag
  assert.equal(hf(c, ['check', 'spec', '--task', '--weird']).err.includes('unknown flag'), false);
});

test('now: ISO 8601 with the local offset', () => {
  assert.match(now(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
});

test('the npm build runs: bin/hero-factory.js prints the version', () => {
  const b = spawnSync(process.execPath, [join(KIT, 'scripts/build.ts')], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const r = spawnSync(process.execPath, [join(KIT, 'bin/hero-factory.js'), 'version'], { encoding: 'utf8' });
  assert.match(r.stdout, /^hero-factory \d+\.\d+\.\d+/);
});

test('prBody: reviewer model line, same-model note by family, and the Opened/Prepared footer', () => {
  const root = mkdtempSync(join(tmpdir(), 'hf-prbody-'));
  const wd = join(root, 'missions/h/work/t');
  mkdirSync(wd, { recursive: true });
  writeFileSync(join(wd, 'spec.yaml'), YAML.stringify({ schema: 'spec/1', goal: 'g', outputs: ['a'], references: [], instructions: 'i', acceptance: ['a1'], checks: [] }));
  const body = (review: Record<string, unknown>, dryRun?: boolean) => {
    writeFileSync(join(wd, 'review.yaml'), YAML.stringify({ schema: 'review/1', verdict: 'approve', findings: [], ...review }));
    return prBody(root, wd, { what: 'w', why: 'y', dryRun });
  };
  const diff = body({ model: 'fable', hero_model: 'opus' });
  assert.match(diff, /Reviewed by `fable`/);
  assert.doesNotMatch(diff, /same-model/);
  assert.match(body({ model: 'opus', hero_model: 'claude-opus-4-7' }), /same-model/);
  assert.match(body({ model: 'Opus', hero_model: 'Opus 4.7' }), /same-model/);
  assert.match(body({ model: 'custom-x', hero_model: ' Custom-X ' }), /same-model/);
  assert.match(body({}), /The reviewer model was not recorded\./);
  assert.doesNotMatch(body({}), /same-model/);
  assert.match(body({ model: 'fable' }, false), /_Opened by `hero-factory pr`/);
  assert.match(body({ model: 'fable' }, true), /_Prepared by `hero-factory pr`/);
});

test('materialize writes aside and swaps: a blob that cannot be read leaves the old folder as it was', () => {
  const { clones } = world(1);
  const c = clones[0];
  assert.equal(hf(c, ['new', 'h', 'mission', '--done-when', 'done']).status, 0);
  const good = git(c, 'rev-parse', 'heroes');
  const before = readFileSync(join(c, 'missions/h/hero.yaml'), 'utf8');
  writeFileSync(join(c, 'missions/h/stale.txt'), 'only here\n');
  // a commit whose tree names a blob that is not in the repo
  const bogus = '1'.repeat(good.length);
  const sub = sh(c, 'git', ['mktree', '--missing'], {}, `100644 blob ${bogus}\tfoo.txt\n`).out.trim();
  const mid = sh(c, 'git', ['mktree'], {}, `040000 tree ${sub}\th\n`).out.trim();
  const top = sh(c, 'git', ['mktree'], {}, `040000 tree ${mid}\tmissions\n`).out.trim();
  const bad = git(c, 'commit-tree', top, '-m', 'broken');
  assert.throws(() => materialize(c, bad, 'h'), /could not read missions\/h\/foo\.txt/);
  assert.equal(readFileSync(join(c, 'missions/h/hero.yaml'), 'utf8'), before);
  assert.ok(existsSync(join(c, 'missions/h/stale.txt')));
  assert.deepEqual(readdirSync(join(c, 'missions')), ['h'], 'no temp folder is left behind');
  // a good commit replaces the folder, and nothing is left beside it
  materialize(c, good, 'h');
  assert.ok(!existsSync(join(c, 'missions/h/stale.txt')));
  assert.equal(readFileSync(join(c, 'missions/h/hero.yaml'), 'utf8'), before);
  assert.deepEqual(readdirSync(join(c, 'missions')), ['h']);
  // hidden and conflict folders are never heroes
  for (const d of ['.h.restore-1', '.h.old-1', 'h.conflict-20260101000000']) {
    mkdirSync(join(c, 'missions', d));
    writeFileSync(join(c, 'missions', d, 'hero.yaml'), before);
  }
  assert.equal(hf(c, ['list']).out.trim().split('\n').length, 1);
});
