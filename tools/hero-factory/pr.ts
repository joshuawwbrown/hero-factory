// `hero-factory pr`: the only way a hero opens a pull request. It needs current receipts for the
// handoffs, re-runs the PR checks, and builds the body from what actually ran.
import { join, relative, basename } from 'node:path';
import { readRecord, tryRead, writeRecord, type Rec } from './records.ts';
import { now, UserError } from './util.ts';
import * as g from './git.ts';
import { prProblems, readReceipts } from './receipts.ts';
import { cmdCheck, resolveTask } from './checks.ts';
import { createPr } from './github.ts';

export function cmdPr(root: string, o: { task: string; title: string; what: string; why: string; base?: string; dryRun?: boolean }): string {
  const wd = resolveTask(root, o.task);
  if (!wd) throw new UserError('--task is required');
  const baseRef = o.base ?? g.baseBranch(root);
  const baseName = baseRef.replace(/^origin\//, '');
  const branch = g.currentBranch(root);
  if (!branch) throw new UserError('HEAD is detached: put the change on a branch first');
  if (branch === baseName || branch === 'main' || branch === 'master') throw new UserError(`refusing: you are on ${branch}. Put the change on its own branch (git switch -c <topic>) and commit it there.`);
  if (branch === g.HEROES()) throw new UserError(`refusing: ${g.HEROES()} holds hero records, not changes`);
  const dirty = g.git(root, ['status', '--porcelain']).stdout.trim();
  if (dirty) throw new UserError(`commit the change first; uncommitted:\n${dirty}`);
  const base = g.mergeBase(root, baseRef);
  const problems = prProblems(root, wd, base);
  if (problems.length) throw new UserError(`not ready for a PR:\n  - ${problems.join('\n  - ')}`);
  const head = g.gitOk(root, ['rev-parse', 'HEAD']).trim();
  const res = cmdCheck(root, 'pr', { task: relative(root, wd), base });
  if (!res.ok) throw new UserError(`check pr failed:\n${res.report}`);
  // a check may have written files or moved HEAD: what was checked must be what is pushed
  const after = g.git(root, ['status', '--porcelain']).stdout.trim();
  if (after || g.gitOk(root, ['rev-parse', 'HEAD']).trim() !== head) throw new UserError(`the checks changed the working tree (or HEAD); commit or discard that, then run pr again:\n${after}`);
  const body = prBody(root, wd, o);
  if (o.dryRun) return `${res.report}\n\n--- PR body (dry run, nothing opened) ---\n${body}`;
  if (g.offline()) throw new UserError('offline: cannot open a PR');
  const push = g.gitNet(root, ['push', '-q', '-u', 'origin', `HEAD:refs/heads/${branch}`], g.pushTimeout());
  if (push.status !== 0) throw new UserError(`could not push ${branch}: ${push.status === 124 ? g.timedOutAfter(g.pushTimeout()) : push.stderr.trim()}`);
  let pr;
  try {
    pr = createPr(root, { title: o.title, head: branch, base: baseName, body });
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  if (pr.readBack && !pr.body.includes('## How it was checked')) throw new UserError(`PR #${pr.number} opened (${pr.url}) but its body did not read back as sent; check it by hand`);
  writeRecord(join(wd, 'pr.yaml'), { schema: 'pr/1', number: pr.number, url: pr.url, title: o.title, head: branch, base: baseName, opened: now() });
  const verified = pr.readBack ? '(read back OK)' : '(NOT verified: reading the PR back from GitHub failed, so its body and title were not compared with what was sent; check the PR by hand)';
  return `${res.report}\nOpened PR #${pr.number}: ${pr.url} ${verified}. Record it with a turn; merging is the human's.`;
}

// Compare models by family when one is named (claude-opus-4-7 and opus are both opus), else by the trimmed text.
function modelKey(m: string): string {
  const s = m.trim().toLowerCase();
  return ['fable', 'opus', 'sonnet', 'haiku'].find((f) => s.includes(f)) ?? s;
}

export function prBody(root: string, wd: string, o: { what: string; why: string; dryRun?: boolean }): string {
  const rs = readReceipts(wd);
  const spec = readRecord(join(wd, 'spec.yaml'), 'spec/1');
  const review = tryRead(join(wd, 'review.yaml'), 'review/1');
  const fix = tryRead(join(wd, 'fix.yaml'), 'fix/1');
  const parts = relative(root, wd).split('/');
  const lines = ['## What', '', o.what.trim(), '', '## Why', '', o.why.trim(), '', '## How it was checked', ''];
  lines.push(`Goal from the spec: ${spec.goal}`, '');
  lines.push('| Stage | Checks | Result |', '|---|---|---|');
  for (const st of ['research', 'spec', 'execute', 'review', 'fix', 'pr']) {
    const r = rs[st];
    if (!r) continue;
    const checks = r.checks.map((c: Rec) => `${c.check}${c.result === 'pass' ? '' : ` (${c.result})`}`).join(', ') || '(none)';
    lines.push(`| ${st} | ${checks} | pass, ${r.at} |`);
  }
  const waived = Object.values(rs).flatMap((r) => r.waived ?? []);
  if (waived.length) {
    lines.push('', 'Waived, with the human\'s words:');
    for (const w of waived) lines.push(`- ${w.check}: "${w.words}" (${w.at})`);
  }
  if (review) {
    lines.push('', `Adversarial review: verdict **${review.verdict}**, ${review.findings.length} finding(s).`);
    const model = review.model?.trim();
    const heroModel = review.hero_model?.trim();
    if (!model) lines.push('The reviewer model was not recorded.');
    else if (heroModel && modelKey(heroModel) === modelKey(model)) lines.push(`Reviewed by \`${model}\`. This was a same-model review: the reviewer ran on the hero's own model.`);
    else lines.push(`Reviewed by \`${model}\`.`);
    review.findings.forEach((f: Rec, i: number) => {
      const resp = fix?.responses?.find((x: Rec) => x.finding === i + 1);
      lines.push(`${i + 1}. [${f.class}] ${f.why}${resp ? ` → ${resp.action}${resp.note ? `: ${resp.note}` : ''}` : ''}`);
    });
  }
  lines.push('', `Acceptance criteria (from the spec, for the human to confirm):`);
  for (const a of spec.acceptance) lines.push(`- [ ] ${a}`);
  lines.push('', `_${o.dryRun ? 'Prepared' : 'Opened'} by \`hero-factory pr\` for hero \`${parts[1]}\`, task \`${basename(wd)}\`. Records: \`missions/${parts[1]}/work/${basename(wd)}/\` on the \`${g.HEROES()}\` branch._`);
  return lines.join('\n');
}
