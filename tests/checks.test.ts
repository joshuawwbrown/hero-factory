import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, hf, git } from './helpers.ts';
import { diffSha } from '../tools/hero-factory/git.ts';

const TASK = 'missions/demo-hero/work/t1';

function repo() {
  const { clones } = world(1, { checks: true });
  const c = clones[0];
  return c;
}

function file(c: string, p: string, body: string) {
  mkdirSync(join(c, p, '..'), { recursive: true });
  writeFileSync(join(c, p), body);
}

function heroWithTask(c: string, spec: object) {
  assert.equal(hf(c, ['new', 'demo-hero', 'm', '--done-when', 'd']).status, 0);
  assert.equal(hf(c, ['boot', 'demo-hero', '--request', 'x']).status, 0);
  mkdirSync(join(c, TASK), { recursive: true });
  const r = hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  assert.equal(r.status, 0, r.err);
}

const SPEC = { schema: 'spec/1', goal: 'Add a greeting to the docs.', outputs: ['docs/hello.md'], references: ['README.md'], instructions: 'Short.', acceptance: ['The page says hello to the reader.'], checks: [] };

test('housekeeping: a clean change passes', () => {
  const c = repo();
  file(c, 'docs/guide.md', '# Guide\n\nHello.\n');
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 0, r.out + r.err);
});

test('secrets and personal data fail; an allow-marked fake passes', () => {
  const c = repo();
  file(c, 'config.ts', ['const key = "AKIA' + 'ABCDEFGHIJKLMNOP";', 'const fake = "AKIA' + 'ABCDEFGHIJKLMNOP"; // hero-factory: allow', 'const mail = "someone' + '@gmail.com";', 'const pw = { password: "hunter2hunter2" };', ''].join('\n'));
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 1);
  assert.match(r.out, /pr\/secrets config\.ts:1 \[aws-access-key\]/);
  assert.doesNotMatch(r.out, /config\.ts:2 /);
  assert.match(r.out, /config\.ts:3 \[personal-email\]/);
  assert.match(r.out, /config\.ts:4 \[password-literal\]/);
});

test('scratch files, big files, ownerless TODOs and merge markers fail', () => {
  const c = repo();
  file(c, 'debug.log', 'x\n');
  file(c, 'notes.md.orig', 'x\n');
  file(c, 'big.txt', 'x'.repeat(101 * 1024));
  file(c, 'src/a.ts', '// TODO fix this\n// TODO(sam) fine\nconst t = 1; // FIXME: later\n'); // hero-factory: allow
  file(c, 'src/b.txt', 'a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> main\n');
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 1);
  assert.match(r.out, /pr\/scratch-files debug\.log/);
  assert.match(r.out, /pr\/scratch-files notes\.md\.orig/);
  assert.match(r.out, /pr\/file-size big\.txt \[file-too-large\] 101 KB/);
  assert.match(r.out, /src\/a\.ts:1 \[todo-without-owner\]/);
  assert.doesNotMatch(r.out, /src\/a\.ts:2 /);
  assert.match(r.out, /src\/a\.ts:3 \[todo-without-owner\] FIXME/);
  assert.match(r.out, /pr\/no-merge-markers src\/b\.txt:2 \[merge-marker\]/);
  assert.match(r.out, /src\/b\.txt:4 /);
  assert.match(r.out, /src\/b\.txt:6 /);
});

test('warnings: new code with no test, and code with no doc', () => {
  const c = repo();
  file(c, 'src/thing.ts', 'export const x = 1;\n');
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /WARN\s+pr\/test-beside \[no-test\]/);
  assert.match(r.out, /WARN\s+pr\/docs-touched \[no-docs\]/);
});

test('the page: unknown commands, missing alt text, broken links and claims fail', () => {
  const c = repo();
  file(c, 'README.md', ['# App', '', '```', 'node tools/hero-factory.ts frobnicate', 'node tools/hero-factory.ts boot x', '```', '', '![](pic.png)', '[gone](docs/missing.md) and [here](#app) and [nope](#nowhere)', 'A revolutionary tool.', ''].join('\n'));
  const r = hf(c, ['check', 'pr']);
  assert.equal(r.status, 1);
  assert.match(r.out, /README\.md:4 \[unknown-command\] "frobnicate"/);
  assert.doesNotMatch(r.out, /README\.md:5 /);
  assert.match(r.out, /README\.md:8 \[no-alt-text\]/);
  assert.match(r.out, /README\.md:8 \[broken-link\] pic\.png/);
  assert.match(r.out, /README\.md:9 \[broken-link\] docs\/missing\.md/);
  assert.match(r.out, /README\.md:9 \[broken-anchor\] #nowhere/);
  assert.match(r.out, /README\.md:10 \[claim-word\] "revolutionary"/);
});

test('kit-paths: the install itself passes (kit.yaml arrives in the same change)', () => {
  const c = repo();
  file(c, 'kit.yaml', 'schema: kit/1\nupstream: https://github.com/example/hero-factory\nversion: 0.1.0\nkit_paths: [checks/, tools/]\n');
  file(c, 'tools/hero-factory.ts', '// the CLI\n');
  const r = hf(c, ['check', 'pr']);
  assert.doesNotMatch(r.out, /kit-path-changed/);
});

test('kit-paths: a kit file changed in a user repo fails; checks/local does not', () => {
  const c = repo();
  file(c, 'kit.yaml', 'schema: kit/1\nupstream: https://github.com/example/hero-factory\nversion: 0.1.0\nkit_paths: [checks/, tools/]\n');
  git(c, 'add', 'kit.yaml');
  git(c, 'commit', '-q', '-m', 'kit');
  git(c, 'push', '-q', 'origin', 'HEAD:main'); // the kit was installed earlier
  file(c, 'checks/pr/file-size.ts', '// weakened\n');
  file(c, 'checks/local/pr/mine.sh', 'exit 0\n');
  const r = hf(c, ['check', 'pr']);
  assert.match(r.out, /FAIL\s+pr\/kit-paths checks\/pr\/file-size\.ts \[kit-path-changed\]/);
  assert.doesNotMatch(r.out, /kit-paths checks\/local/);
});

test('spec-shape: too wide, too long, missing reference', () => {
  const c = repo();
  heroWithTask(c, { ...SPEC, outputs: Array.from({ length: 11 }, (_, i) => `f${i}.md`), references: ['nope.md'], instructions: 'word '.repeat(301) });
  const r = hf(c, ['check', 'spec', '--task', TASK]);
  assert.equal(r.status, 1);
  assert.match(r.out, /\[spec-too-wide\] 11 outputs/);
  assert.match(r.out, /\[spec-too-long\] instructions are 301 words/);
  assert.match(r.out, /\[spec-missing-reference\] reference "nope\.md"/);
});

test('execute: outputs-only and the spec\'s own commands', () => {
  const c = repo();
  heroWithTask(c, { ...SPEC, checks: ['grep -q hello docs/hello.md'] });
  file(c, 'docs/hello.md', 'hi\n');
  file(c, 'docs/other.md', 'x\n');
  const r = hf(c, ['check', 'execute', '--task', TASK]);
  assert.equal(r.status, 1);
  assert.match(r.out, /execute\/outputs-only docs\/other\.md \[outside-outputs\]/);
  assert.match(r.out, /\[spec-command-failed\] "grep -q hello docs\/hello\.md" exited 1/);
  file(c, 'docs/hello.md', 'hello\n');
  git(c, 'clean', '-q', '-f', 'docs/other.md');
  const ok = hf(c, ['check', 'execute', '--task', TASK]);
  assert.equal(ok.status, 0, ok.out);
});

test('review: quotes must be in the diff; fix: every finding answered', () => {
  const c = repo();
  heroWithTask(c, SPEC);
  file(c, 'docs/hello.md', 'hello, configure it as usual\n');
  assert.equal(hf(c, ['check', 'execute', '--task', TASK]).status, 0);
  hf(c, ['put', `${TASK}/review.yaml`, JSON.stringify({ schema: 'review/1', verdict: 'changes', findings: [
    { class: 'unclear-step', quote: 'configure it as usual', why: 'unknown', test: 'names it' },
    { class: 'made-up', quote: 'text that is nowhere', why: 'x', test: 'y' },
  ] })]);
  const rv = hf(c, ['check', 'review', '--task', TASK]);
  assert.equal(rv.status, 1);
  assert.match(rv.out, /\[quote-not-in-diff\] finding 2/);
  assert.doesNotMatch(rv.out, /finding 1 quotes/);
  hf(c, ['put', `${TASK}/fix.yaml`, JSON.stringify({ schema: 'fix/1', responses: [{ finding: 1, action: 'fixed' }, { finding: 3, action: 'declined' }] })]);
  const fx0 = hf(c, ['check', 'fix', '--task', TASK]);
  assert.match(fx0.out, /\[finding-unanswered\] review finding 2/);
  hf(c, ['put', `${TASK}/fix.yaml`, JSON.stringify({ schema: 'fix/1', responses: [{ finding: 1, action: 'fixed' }, { finding: 2, action: 'declined' }, { finding: 3, action: 'fixed' }] })]);
  const fx = hf(c, ['check', 'fix', '--task', TASK]);
  assert.equal(fx.status, 1);
  assert.match(fx.out, /\[unknown-finding\] response to finding 3/);
  assert.match(fx.out, /WARN\s+fix\/fix-response .* \[quote-still-present\] finding 1/);
  assert.match(fx.out, /\[decline-without-reason\]/);
});

function reviewedMissingCase(c: string) {
  heroWithTask(c, SPEC);
  file(c, 'docs/hello.md', 'hello, open the page\n');
  assert.equal(hf(c, ['check', 'execute', '--task', TASK]).status, 0);
  hf(c, ['put', `${TASK}/review.yaml`, JSON.stringify({ schema: 'review/1', verdict: 'changes', findings: [{ class: 'missing-case', quote: 'open the page', why: 'no port case', test: 'names it' }] })]);
  const rv = hf(c, ['check', 'review', '--task', TASK]);
  assert.equal(rv.status, 0, rv.out + rv.err);
  hf(c, ['put', `${TASK}/fix.yaml`, JSON.stringify({ schema: 'fix/1', responses: [{ finding: 1, action: 'fixed' }] })]);
}

test('fix: a missing-case anchor that is kept after the change moved gives no warning', () => {
  const c = repo();
  reviewedMissingCase(c);
  file(c, 'docs/hello.md', 'hello, open the page (or the port you set)\n');
  const fx = hf(c, ['check', 'fix', '--task', TASK]);
  assert.equal(fx.status, 0, fx.out + fx.err);
  assert.doesNotMatch(fx.out, /quote-still-present|unchanged-since-review/);
});

test('fix: a missing-case finding marked fixed with the change unmoved warns', () => {
  const c = repo();
  reviewedMissingCase(c);
  const fx = hf(c, ['check', 'fix', '--task', TASK]);
  assert.match(fx.out, /WARN\s+fix\/fix-response .* \[unchanged-since-review\] finding 1/);
  assert.doesNotMatch(fx.out, /quote-still-present/);
});

test('fix: a missing-case finding with no review receipt falls back to the quote rule', () => {
  const c = repo();
  reviewedMissingCase(c);
  rmSync(join(c, TASK, 'receipts/review.yaml'));
  const fx = hf(c, ['check', 'fix', '--task', TASK]);
  assert.match(fx.out, /WARN\s+fix\/fix-response .* \[quote-still-present\] finding 1/);
  assert.doesNotMatch(fx.out, /unchanged-since-review/);
});

test('fix: a review receipt for an older review.yaml is treated as absent', () => {
  const c = repo();
  reviewedMissingCase(c);
  hf(c, ['put', `${TASK}/review.yaml`, JSON.stringify({ schema: 'review/1', verdict: 'changes', findings: [{ class: 'missing-case', quote: 'open the page', why: 'no port case, again', test: 'names it' }] })]);
  const fx = hf(c, ['check', 'fix', '--task', TASK]);
  assert.match(fx.out, /WARN\s+fix\/fix-response .* \[quote-still-present\] finding 1/);
  assert.doesNotMatch(fx.out, /unchanged-since-review/);
});

test('research: a note needs a Sources section with a link', () => {
  const c = repo();
  heroWithTask(c, SPEC);
  file(c, `${TASK}/research/a.md`, '# Notes\n\nSomething.\n');
  file(c, `${TASK}/research/b.md`, '# Notes\n\nSomething.\n\n## Sources\n\n- https://example.com/doc\n');
  file(c, `${TASK}/research/c.md`, '# Notes\n\nSomething.\n\n## Sources\n\n- src/server.js\n- package.json:7\n');
  file(c, `${TASK}/research/d.md`, '# Notes\n\nSomething.\n\n## Sources\n\n- general knowledge\n');
  const r = hf(c, ['check', 'research', '--task', TASK]);
  assert.equal(r.status, 1);
  assert.match(r.out, /research\/a\.md \[no-sources\]/);
  assert.doesNotMatch(r.out, /research\/b\.md/);
  assert.doesNotMatch(r.out, /research\/c\.md/, 'a bare path counts as a source');
  assert.match(r.out, /research\/d\.md \[no-sources\]/);
});

test('execute: a spec command runs only if hero-factory.yaml allows it, and never through a shell', () => {
  const c = repo();
  heroWithTask(c, { ...SPEC, checks: ['! grep -q goodbye docs/hello.md', 'grep -q hello docs/hello.md; touch pwned', 'node -e "1"', 'git diff --output=x HEAD'] });
  file(c, 'docs/hello.md', 'hello\n');
  const r = hf(c, ['check', 'execute', '--task', TASK]);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.out, /goodbye/, 'the negated grep passed');
  assert.match(r.out, /\[spec-command-shell\] "grep -q hello docs\/hello\.md; touch pwned"/);
  assert.match(r.out, /\[spec-command-not-allowed\] "node -e "1""/);
  assert.match(r.out, /\[spec-command-writes\]/);
  assert.equal(git(c, 'status', '--porcelain', '--', 'pwned'), '', 'nothing ran through a shell');
  // the human allows node -e in the settings file
  file(c, 'hero-factory.yaml', 'schema: settings/1\ncommands:\n  - node -e *\n');
  heroWithTaskSpec(c, { ...SPEC, checks: ['node -e "1"'] });
  assert.equal(hf(c, ['check', 'execute', '--task', TASK, '--', 'docs/hello.md']).status, 0);
});

function heroWithTaskSpec(c: string, spec: object) {
  const r = hf(c, ['put', `${TASK}/spec.yaml`, JSON.stringify(spec)]);
  assert.equal(r.status, 0, r.err);
}

test('lint: the commands in hero-factory.yaml run at execute, fix and pr', () => {
  const c = repo();
  heroWithTask(c, SPEC);
  file(c, 'docs/hello.md', 'hello\n');
  file(c, 'hero-factory.yaml', 'schema: settings/1\nlint:\n  - grep -q hello docs/hello.md\n');
  assert.equal(hf(c, ['check', 'execute', '--task', TASK, '--', 'docs/hello.md']).status, 0);
  file(c, 'docs/hello.md', 'bye\n');
  const r = hf(c, ['check', 'execute', '--task', TASK, '--', 'docs/hello.md']);
  assert.match(r.out, /execute\/lint \[lint-failed\] "grep -q hello docs\/hello\.md" exited 1/);
  assert.match(hf(c, ['check', 'pr', '--', 'docs/hello.md']).out, /pr\/lint \[lint-failed\]/);
});

test('checks_off turns off style checks only; safety checks keep running', () => {
  const c = repo();
  file(c, 'notes.tmp', 'scratch\n');
  file(c, 'src/a.ts', 'const k = "ghp_' + 'a'.repeat(36) + '";\n'); // hero-factory: allow
  const before = hf(c, ['check', 'pr', '--', 'notes.tmp', 'src/a.ts']).out;
  assert.match(before, /pr\/scratch-files/);
  file(c, 'hero-factory.yaml', 'schema: settings/1\nchecks_off: [pr/scratch-files, pr/secrets]\n');
  const after = hf(c, ['check', 'pr', '--', 'notes.tmp', 'src/a.ts']).out;
  assert.doesNotMatch(after, /pr\/scratch-files/);
  assert.match(after, /pr\/secrets src\/a\.ts:1 \[github-token\]/, 'a safety check cannot be turned off');
});

test('secrets: a password read from a call is code, not a literal', () => {
  const c = repo();
  file(c, 'src/db.ts', 'const password = getPassword();\nconst pw = { password: "hunter2hunter2" };\n'); // hero-factory: allow
  const r = hf(c, ['check', 'pr', '--', 'src/db.ts']);
  assert.doesNotMatch(r.out, /src\/db\.ts:1 /);
  assert.match(r.out, /src\/db\.ts:2 \[password-literal\]/);
});

test('the change fingerprint covers the bytes of untracked files, and a git error is an error', () => {
  const { clones } = world(1);
  const c = clones[0];
  // two different byte strings that both decode to the same replacement characters
  writeFileSync(join(c, 'blob.dat'), Buffer.from([0xff, 0xfe, 0x41]));
  const a = diffSha(c, 'HEAD');
  writeFileSync(join(c, 'blob.dat'), Buffer.from([0xfe, 0xff, 0x41]));
  assert.notEqual(diffSha(c, 'HEAD'), a);
  assert.throws(() => diffSha(c, 'nosuchref'), /git diff .*nosuchref.* failed/);
});

test('check pr fails, rather than passing on zero paths, when git cannot list the change', () => {
  const { clones } = world(1);
  const c = clones[0];
  for (const base of ['nosuchref', '']) {
    const r = hf(c, ['check', 'pr', '--base', base]);
    assert.equal(r.status, 1, `base "${base}": ${r.out}${r.err}`);
    assert.match(r.err, base ? /--base nosuchref is not a commit/ : /git diff .*failed/);
  }
});
