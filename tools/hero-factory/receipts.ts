// Receipts: what each passing `check <stage>` leaves behind, and whether one is still current.
// A receipt is current while the hashes it recorded match the files (and the diff) as they are now.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tryRead, type Rec } from './records.ts';
import { fileSha, isDir, sha256, repoRoot } from './util.ts';
import { diffSha, mergeBase } from './git.ts';

export const EMPTY = sha256('');

export function readReceipts(workDir: string): Record<string, Rec> {
  const d = join(workDir, 'receipts');
  const out: Record<string, Rec> = {};
  if (!isDir(d)) return out;
  for (const f of readdirSync(d)) {
    const m = f.match(/^([a-z]+)\.yaml$/);
    if (m) out[m[1]] = tryRead(join(d, f), 'receipt/1')!;
  }
  return out;
}

export function researchSha(workDir: string): string {
  const d = join(workDir, 'research');
  if (!isDir(d)) return EMPTY;
  const parts = readdirSync(d)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => `${f}\n${readFileSync(join(d, f), 'utf8')}`);
  return parts.length ? sha256(parts.join('\n\0\n')) : EMPTY;
}

export const specSha = (wd: string) => fileSha(join(wd, 'spec.yaml')) ?? EMPTY;
export const reviewSha = (wd: string) => fileSha(join(wd, 'review.yaml')) ?? EMPTY;

/** The input and output hashes a stage's receipt records, computed from the current state. */
export function stageShas(root: string, wd: string, stage: string, base = mergeBase(root)): { input: string; output: string } {
  switch (stage) {
    case 'research':
      return { input: EMPTY, output: researchSha(wd) };
    case 'spec':
      return { input: researchSha(wd), output: specSha(wd) };
    case 'execute':
      return { input: specSha(wd), output: diffSha(root, base) };
    case 'review':
      return { input: diffSha(root, base), output: reviewSha(wd) };
    case 'fix':
      return { input: reviewSha(wd), output: diffSha(root, base) };
    case 'pr':
      return { input: diffSha(root, base), output: EMPTY };
  }
  throw new Error(`unknown stage ${stage}`);
}

export interface Status {
  current: boolean;
  why: string;
}

/** Is this stage's receipt current? (Used by the briefing and the Agent hook.) */
export function receiptStatus(root: string, wd: string, stage: string, baseArg?: string): Status {
  const r = readReceipts(wd)[stage];
  // a receipt checked with --base (a branch stacked on another) is compared against that base
  const base = baseArg ?? (r?.base ? mergeBase(root, r.base) : mergeBase(root));
  if (!r) return { current: false, why: `no ${stage} receipt: run node tools/hero-factory.ts check ${stage} --task ${rel(root, wd)}` };
  const spec = specSha(wd);
  switch (stage) {
    case 'spec':
      return r.output_sha === spec ? ok() : { current: false, why: 'spec.yaml changed since its check passed: run check spec again' };
    case 'execute': {
      if (r.input_sha !== spec) return { current: false, why: 'the spec changed after execute was checked' };
      return r.output_sha === diffSha(root, base) ? ok() : { current: false, why: 'the change differs from what check execute passed: run check execute again' };
    }
    case 'review': {
      const ex = readReceipts(wd).execute;
      if (r.output_sha !== reviewSha(wd)) return { current: false, why: 'review.yaml changed since check review passed' };
      if (!ex || r.input_sha !== ex.output_sha) return { current: false, why: 'the review was not of the change check execute passed' };
      return ok();
    }
    case 'fix':
      if (r.input_sha !== reviewSha(wd)) return { current: false, why: 'the fix answers a different review.yaml' };
      return r.output_sha === diffSha(root, base) ? ok() : { current: false, why: 'the change moved after check fix passed: run check fix again' };
    case 'research':
      return r.output_sha === researchSha(wd) ? ok() : { current: false, why: 'research notes changed since check research passed' };
    case 'pr':
      return r.input_sha === diffSha(root, base) ? ok() : { current: false, why: 'the change moved after check pr passed' };
  }
  return { current: false, why: `unknown stage ${stage}` };
}

/** Everything `hero-factory pr` needs before it opens a PR; returns the problems (empty = ready). */
export function prProblems(root: string, wd: string, base = mergeBase(root)): string[] {
  const p: string[] = [];
  const rs = readReceipts(wd);
  const spec = receiptStatus(root, wd, 'spec', base);
  if (!spec.current) p.push(`spec: ${spec.why}`);
  if (!rs.execute) p.push(`execute: no receipt: run node tools/hero-factory.ts check execute --task ${rel(root, wd)}`);
  else if (rs.execute.input_sha !== specSha(wd)) p.push('execute: the spec changed after execute was checked');
  const review = receiptStatus(root, wd, 'review', base);
  if (!review.current) p.push(`review: ${review.why}`);
  if (p.length) return p;
  const diff = diffSha(root, base);
  const reviewDoc = readFileSync(join(wd, 'review.yaml'), 'utf8');
  const changes = /^verdict:\s*changes/m.test(reviewDoc);
  const fix = rs.fix;
  const fixCurrent = !!fix && fix.input_sha === reviewSha(wd) && fix.output_sha === diff;
  if (changes && !fixCurrent) p.push('fix: the review asked for changes and there is no current fix receipt: run node tools/hero-factory.ts check fix --task ' + rel(root, wd));
  if (!changes && rs.review.input_sha !== diff && !fixCurrent) p.push('the change moved after the review approved it: record what changed in fix.yaml and run check fix');
  return p;
}

function ok(): Status {
  return { current: true, why: 'current' };
}

function rel(root: string, p: string) {
  return p.startsWith(root + '/') ? p.slice(root.length + 1) : p;
}

export function findTaskInText(root: string, text: string): string | null {
  const m = text.match(/missions\/([a-z0-9-]+)\/work\/([A-Za-z0-9._-]+)/);
  if (!m) return null;
  const wd = join(root, 'missions', m[1], 'work', m[2]);
  return existsSync(wd) ? wd : null;
}

export { repoRoot };
