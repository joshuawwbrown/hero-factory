import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { validate } from '../tools/hero-factory/schemas.ts';
import { parseArgs, now } from '../tools/hero-factory/util.ts';
import { KIT } from './helpers.ts';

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

test('now: ISO 8601 with the local offset', () => {
  assert.match(now(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
});

test('the npm build runs: bin/hero-factory.js prints the version', () => {
  const b = spawnSync(process.execPath, [join(KIT, 'scripts/build.ts')], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const r = spawnSync(process.execPath, [join(KIT, 'bin/hero-factory.js'), 'version'], { encoding: 'utf8' });
  assert.match(r.stdout, /^hero-factory \d+\.\d+\.\d+/);
});
