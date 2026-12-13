import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { world, hf, git, addCheck } from './helpers.ts';

const TASK = 'missions/launch-docs/work/setup-guide';

function booted() {
  const { clones, top } = world(1);
  const c = clones[0];
  assert.equal(hf(c, ['new', 'launch-docs', 'Rewrite the guide', '--done-when', 'it installs']).status, 0);
  assert.equal(hf(c, ['boot', 'launch-docs', '--request', 'x']).status, 0);
  mkdirSync(join(c, TASK), { recursive: true });
  return { c, top };
}

const spec = {
  schema: 'spec/1',
  goal: 'Replace steps 3-5 with one command.',
  outputs: ['docs/setup.md'],
  references: ['README.md'],
  instructions: 'Keep the tone.',
  acceptance: ['One install command.'],
  checks: [],
};

test('the runner: a crashing check, a non-YAML check and a malformed finding all fail', () => {
  const { c } = booted();
  addCheck(c, 'pr', 'crash.sh', 'echo boom >&2; exit 3\n');
  addCheck(c, 'pr', 'prose.sh', 'echo "all good: no problems"\n');
  addCheck(c, 'pr', 'malformed.sh', 'echo "- check: x"\n');
  addCheck(c, 'pr', 'quiet.sh', 'exit 0\n');
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 1);
  assert.match(r.out, /FAIL\s+pr\/crash \[broken-check\] exited 3: boom/);
  assert.match(r.out, /FAIL\s+pr\/prose \[broken-check\] printed YAML that is not a list/);
  assert.match(r.out, /FAIL\s+pr\/malformed \[broken-check\] printed a malformed finding/);
  assert.doesNotMatch(r.out, /pr\/quiet/);
  assert.match(r.out, /FAIL: 3 failure\(s\)/);
});

test('the runner passes arguments by the contract and accepts JSON output', () => {
  const { c } = booted();
  addCheck(c, 'pr', 'args.mjs', `const a = process.argv.slice(2); const i = a.indexOf('--');
console.log(JSON.stringify([{check:'args', file: a.slice(i+1).join(','), line: null, class:'echo', message: a[1]+' '+a[5].length, severity:'warn'}]));\n`);
  writeFileSync(join(c, 'new.txt'), 'hi\n');
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 0, r.out + r.err);
  assert.match(r.out, /WARN\s+args checks\/pr\/args\.mjs,new\.txt \[echo\] pr 40/);
  assert.match(r.out, /PASS \(1 warning/);
});

test('a waiver with the human\'s words lets a failing check pass, and the receipt names it', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'strict.sh', `echo '[{check: strict, file: null, line: null, class: too-strict, message: "always fails", severity: fail}]'\n`);
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 1);
  const w = hf(c, ['waive', TASK, 'spec/strict', '--words', 'skip strict for this one']);
  assert.equal(w.status, 0, w.err);
  const r = hf(c, ['check', 'spec', '--task', TASK]);
  assert.equal(r.status, 0, r.out);
  const receipt = YAML.parse(readFileSync(join(c, TASK, 'receipts/spec.yaml'), 'utf8'));
  assert.deepEqual(receipt.waived.map((x: { words: string }) => x.words), ['skip strict for this one']);
  assert.equal(receipt.checks[0].result, 'waived');
  assert.match(hf(c, ['waive', TASK, 'spec/nope', '--words', 'x']).err, /no check spec\/nope/);
});

test('receipts gate the PR: spec, execute, review, fix, then pr --dry-run builds the body', () => {
  const { c } = booted();
  git(c, 'switch', '-q', '-c', 'docs/setup');
  // a stage with no checks fails, so give each stage one that passes
  for (const stage of ['spec', 'execute', 'review', 'pr']) addCheck(c, stage, 'ok.sh', 'exit 0\n');
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  // no receipts at all
  mkdirSync(join(c, 'docs'));
  writeFileSync(join(c, 'docs/setup.md'), 'then configure it as usual\n');
  git(c, 'add', '-A');
  git(c, 'commit', '-q', '-m', 'draft');
  let pr = hf(c, ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y', '--dry-run']);
  assert.notEqual(pr.status, 0);
  assert.match(pr.err, /spec: no spec receipt/);
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  assert.equal(hf(c, ['check', 'execute', '--task', TASK]).status, 0);
  hf(c, ['put', `${TASK}/review.yaml`, JSON.stringify({ schema: 'review/1', verdict: 'changes', model: 'Opus', hero_model: 'opus', findings: [{ class: 'unclear-step', quote: 'configure it as usual', why: 'usual is unknown', test: 'names the file' }] })]);
  const rv = hf(c, ['check', 'review', '--task', TASK]);
  assert.equal(rv.status, 0, rv.out);
  assert.match(rv.out, /Findings: 1 added/);
  pr = hf(c, ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y', '--dry-run']);
  assert.match(pr.err, /fix: the review asked for changes/);
  writeFileSync(join(c, 'docs/setup.md'), 'then set port in config.yaml\n');
  git(c, 'commit', '-q', '-am', 'fix');
  hf(c, ['put', `${TASK}/fix.yaml`, JSON.stringify({ schema: 'fix/1', responses: [{ finding: 1, action: 'fixed', note: 'named the file' }] })]);
  assert.equal(hf(c, ['check', 'fix', '--task', TASK]).status, 0);
  pr = hf(c, ['pr', '--task', TASK, '--title', 'Setup guide', '--what', 'One command', '--why', 'Users got lost', '--dry-run']);
  assert.equal(pr.status, 0, pr.err);
  assert.match(pr.out, /## How it was checked/);
  assert.match(pr.out, /\| fix \|/);
  assert.match(pr.out, /1\. \[unclear-step\] usual is unknown → fixed: named the file/);
  assert.match(pr.out, /- \[ \] One install command\./);
  assert.match(pr.out, /Reviewed by `Opus`/);
  assert.match(pr.out, /same-model/);
  assert.match(pr.out, /_Prepared by `hero-factory pr`/);
  assert.doesNotMatch(pr.out, /Opened by/);
  assert.ok(existsSync(join(c, TASK, 'receipts/pr.yaml')));
  // opening it for real: when GitHub's copy can't be read back, the output says so instead of "read back OK"
  const gh = join(c, '..', 'fake-gh.mjs');
  writeFileSync(gh, `import { readFileSync } from 'node:fs';
const a = process.argv.slice(2);
if (!a.includes('POST')) { console.error('gh: HTTP 502'); process.exit(1); }
const sent = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify({ number: 7, html_url: 'https://example.invalid/pull/7', body: sent.body }));
`);
  writeFileSync(join(c, '..', 'fake-gh'), `#!/bin/sh\nexec "${process.execPath}" "${gh}" "$@"\n`, { mode: 0o755 });
  const opened = hf(c, ['pr', '--task', TASK, '--title', 'Setup guide', '--what', 'One command', '--why', 'Users got lost'], { HERO_FACTORY_GH: join(c, '..', 'fake-gh'), HERO_FACTORY_REPO: 'o/r' });
  assert.equal(opened.status, 0, opened.err);
  assert.match(opened.out, /Opened PR #7: https:\/\/example\.invalid\/pull\/7 \(NOT verified: reading the PR back from GitHub failed/);
  assert.doesNotMatch(opened.out, /read back OK/);
  // a later change without a check makes the receipts stale again
  writeFileSync(join(c, 'docs/setup.md'), 'something else\n');
  git(c, 'commit', '-q', '-am', 'sneaky');
  pr = hf(c, ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y', '--dry-run']);
  assert.match(pr.err, /fix: the review asked for changes and there is no current fix receipt/);
});

test('pr refuses on main and with uncommitted work', () => {
  const { c } = booted();
  assert.match(hf(c, ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y']).err, /you are on main/);
  git(c, 'switch', '-q', '-c', 'topic');
  writeFileSync(join(c, 'loose.txt'), 'x');
  assert.match(hf(c, ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y']).err, /commit the change first/);
});

test('check needs a task folder for every stage but pr', () => {
  const { c } = booted();
  assert.match(hf(c, ['check', 'execute']).err, /needs --task/);
  assert.match(hf(c, ['check', 'spec', '--task', TASK]).err, /no spec\.yaml/);
  assert.match(hf(c, ['check', 'nope']).err, /stage must be one of/);
  assert.match(hf(c, ['check', 'spec', '--task', 'README.md']).err, /must be a folder missions/);
});

test('a stage with no checks fails and writes no receipt', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  const r = hf(c, ['check', 'spec', '--task', TASK]);
  assert.equal(r.status, 1);
  assert.match(r.err, /no checks found for spec/);
  assert.ok(!existsSync(join(c, TASK, 'receipts/spec.yaml')));
});

test('a failed check removes the old receipt for the same change, and keeps one for other work', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'flaky.sh', `[ -f fail ] && echo '[{check: flaky, file: null, line: null, class: x, message: no, severity: fail}]'; exit 0\n`);
  const receipt = join(c, TASK, 'receipts/spec.yaml');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  assert.ok(existsSync(receipt));
  // the same input fails now: the old pass is withdrawn
  writeFileSync(join(c, 'fail'), '');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 1);
  assert.ok(!existsSync(receipt), 'receipt for the same change must go');
  // a pass for other work stays when a later change fails
  rmSync(join(c, 'fail'));
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  const before = readFileSync(receipt, 'utf8');
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify({ ...spec, goal: 'A different goal.' })]);
  writeFileSync(join(c, 'fail'), '');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 1);
  assert.equal(readFileSync(receipt, 'utf8'), before);
});

test('a run on explicit paths or staged files writes no receipt and removes none', () => {
  const { c } = booted();
  addCheck(c, 'pr', 'bad.sh', `case "$*" in *bad.txt*) echo '[{check: bad, file: bad.txt, line: null, class: x, message: no, severity: fail}]';; esac; exit 0\n`);
  const receipt = join(c, TASK, 'receipts/pr.yaml');
  assert.equal(hf(c, ['check', 'pr', '--task', TASK]).status, 0);
  const before = readFileSync(receipt, 'utf8');
  rmSync(receipt);
  writeFileSync(join(c, 'new.txt'), 'hi\n');
  const part = hf(c, ['check', 'pr', '--task', TASK, '--', 'new.txt']);
  assert.equal(part.status, 0, part.out);
  assert.match(part.out, /No receipt: this run checked explicit paths only, not the whole stage\./);
  assert.ok(!existsSync(receipt));
  writeFileSync(receipt, before);
  // a failing partial run does not withdraw the receipt either
  writeFileSync(join(c, 'bad.txt'), 'x\n');
  assert.equal(hf(c, ['check', 'pr', '--task', TASK, '--', 'bad.txt']).status, 1);
  assert.equal(readFileSync(receipt, 'utf8'), before);
  // staged files: the pre-commit hook's run (no task) still works, and with a task writes nothing
  git(c, 'add', 'new.txt');
  const hook = hf(c, ['check', 'pr', '--staged']);
  assert.equal(hook.status, 0, hook.out);
  assert.match(hook.out, /No receipt: this run checked staged files only/);
  rmSync(receipt);
  assert.equal(hf(c, ['check', 'pr', '--staged', '--task', TASK]).status, 0);
  assert.ok(!existsSync(receipt));
});

test('a broken check cannot be waived', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'crash.sh', 'echo boom >&2; exit 3\n');
  assert.equal(hf(c, ['waive', TASK, 'spec/crash', '--words', 'skip it']).status, 0);
  const r = hf(c, ['check', 'spec', '--task', TASK]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL\s+spec\/crash \[broken-check\] exited 3/);
  assert.ok(!existsSync(join(c, TASK, 'receipts/spec.yaml')));
});

test('an attempt that errors after the stage is valid clears the receipt for the same change, not for other work', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'ok.sh', 'exit 0\n');
  const receipt = join(c, TASK, 'receipts/spec.yaml');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  assert.ok(existsSync(receipt));
  // every check of the stage is gone: the run errors, and the earlier pass is withdrawn
  rmSync(join(c, 'checks/spec/ok.sh'));
  const r = hf(c, ['check', 'spec', '--task', TASK]);
  assert.match(r.err, /no checks found for spec/);
  assert.ok(!existsSync(receipt), 'receipt for the same change must go');
  // a receipt for other work stays when a later change errors
  addCheck(c, 'spec', 'ok.sh', 'exit 0\n');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  const before = readFileSync(receipt, 'utf8');
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify({ ...spec, goal: 'A different goal.' })]);
  rmSync(join(c, 'checks/spec/ok.sh'));
  assert.match(hf(c, ['check', 'spec', '--task', TASK]).err, /no checks found/);
  assert.equal(readFileSync(receipt, 'utf8'), before);
});

/** A task with current spec and execute receipts on a topic branch, ready for `pr`. */
function readyForPr(prCheck?: [string, string]) {
  const { c } = booted();
  git(c, 'switch', '-q', '-c', 'docs/setup');
  for (const stage of ['spec', 'execute', 'review', 'pr']) addCheck(c, stage, 'ok.sh', 'exit 0\n');
  if (prCheck) addCheck(c, 'pr', ...prCheck);
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  mkdirSync(join(c, 'docs'));
  writeFileSync(join(c, 'docs/setup.md'), 'set port in config.yaml\n');
  git(c, 'add', '-A');
  git(c, 'commit', '-q', '-m', 'draft');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  assert.equal(hf(c, ['check', 'execute', '--task', TASK]).status, 0);
  hf(c, ['put', `${TASK}/review.yaml`, JSON.stringify({ schema: 'review/1', verdict: 'approve', model: 'Opus', hero_model: 'fable', findings: [] })]);
  assert.equal(hf(c, ['check', 'review', '--task', TASK]).status, 0);
  return c;
}
const PR = ['pr', '--task', TASK, '--title', 't', '--what', 'w', '--why', 'y'];

test('pr stops when the checks changed the working tree, and says what', () => {
  const c = readyForPr(['writes.sh', 'echo made > stray.txt; exit 0\n']);
  const r = hf(c, [...PR, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.err, /the checks changed the working tree \(or HEAD\); commit or discard that, then run pr again:\n\?\? stray\.txt/);
});

test('pr: a push that hangs times out with the reason', () => {
  const c = readyForPr();
  git(c, 'config', 'remote.origin.receivepack', 'sleep 30 #');
  const t0 = Date.now();
  const r = hf(c, PR, { HERO_FACTORY_NET_TIMEOUT_MS: '1500', HERO_FACTORY_REPO: 'o/r' });
  assert.notEqual(r.status, 0);
  assert.match(r.err, /could not push docs\/setup: timed out after 9 s/); // pushes get 6 x the net timeout: a pre-push hook may be slow
  assert.ok(Date.now() - t0 < 25_000);
});

test('a mistyped --base is a plain error and leaves a valid receipt alone', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'ok.sh', 'exit 0\n');
  const receipt = join(c, TASK, 'receipts/spec.yaml');
  assert.equal(hf(c, ['check', 'spec', '--task', TASK]).status, 0);
  const before = readFileSync(receipt, 'utf8');
  const r = hf(c, ['check', 'spec', '--task', TASK, '--base', 'no-such-ref']);
  assert.notEqual(r.status, 0);
  assert.match(r.err, /--base no-such-ref is not a commit in this repo/);
  assert.equal(readFileSync(receipt, 'utf8'), before);
});

test('--staged on a stage other than pr is a normal run: it writes its receipt', () => {
  const { c } = booted();
  hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  addCheck(c, 'spec', 'ok.sh', 'exit 0\n');
  const r = hf(c, ['check', 'spec', '--task', TASK, '--staged']);
  assert.equal(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /No receipt/);
  assert.ok(existsSync(join(c, TASK, 'receipts/spec.yaml')));
});

test('pr stops when a check moved HEAD', () => {
  const c = readyForPr(['commits.sh', 'git commit -q --allow-empty -m moved; exit 0\n']);
  const r = hf(c, [...PR, '--dry-run']);
  assert.notEqual(r.status, 0);
  assert.match(r.err, /the checks changed the working tree \(or HEAD\)/);
});
