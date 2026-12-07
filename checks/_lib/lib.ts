// Shared helpers for the checks that ship with the kit. Your own checks don't need this:
// any program that follows the contract in checks/README.md works.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
export { parseYaml, readRecord } from '../../tools/hero-factory/records.ts';
export { validate } from '../../tools/hero-factory/schemas.ts';
export { diffSha } from '../../tools/hero-factory/git.ts';
export { reviewSha } from '../../tools/hero-factory/receipts.ts';

export interface Finding {
  check: string;
  file: string | null;
  line: number | null;
  class: string;
  message: string;
  severity: 'fail' | 'warn';
}

export interface Ctx {
  stage: string;
  task: string | null; // missions/<id>/work/<task>, relative to root
  base: string;
  paths: string[];
  root: string;
}

/** Parse `--stage s --task t --base b -- paths...` (the check contract). */
export function ctx(): Ctx {
  const a = process.argv.slice(2);
  const get = (n: string) => {
    const i = a.indexOf(`--${n}`);
    return i >= 0 && i < a.indexOf('--') ? a[i + 1] : '';
  };
  const sep = a.indexOf('--');
  return { stage: get('stage'), task: get('task') || null, base: get('base') || 'HEAD', paths: sep >= 0 ? a.slice(sep + 1) : [], root: process.env.HERO_FACTORY_ROOT || process.cwd() };
}

/** Print the findings as YAML (JSON is YAML) and exit 0: the findings decide the result. */
export function emit(findings: Finding[]): void {
  process.stdout.write(JSON.stringify(findings, null, 1) + '\n');
}

export function finding(check: string, cls: string, message: string, severity: 'fail' | 'warn', file: string | null = null, line: number | null = null): Finding {
  return { check, file, line, class: cls, message, severity };
}

export function git(root: string, args: string[]): string {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
}

export function readText(root: string, p: string): string | null {
  const f = join(root, p);
  if (!existsSync(f) || !statSync(f).isFile()) return null;
  const buf = readFileSync(f);
  if (buf.subarray(0, 8000).includes(0)) return null; // binary
  return buf.toString('utf8');
}

export function isTracked(root: string, p: string): boolean {
  return spawnSync('git', ['ls-files', '--error-unmatch', '--', p], { cwd: root }).status === 0;
}

export interface Added {
  line: number;
  text: string;
}

/** Lines added relative to base, per path: from `git diff -U0`, or every line of an untracked file. */
export function addedLines(c: Ctx): Map<string, Added[]> {
  const out = new Map<string, Added[]>();
  for (const p of c.paths) {
    const atBase = spawnSync('git', ['cat-file', '-e', `${c.base}:${p}`], { cwd: c.root }).status === 0;
    if (!atBase) {
      const t = readText(c.root, p);
      if (t !== null) out.set(p, t.split('\n').map((text, i) => ({ line: i + 1, text })));
      continue;
    }
    const diff = git(c.root, ['diff', '-U0', '--no-color', c.base, '--', p]);
    const lines: Added[] = [];
    let n = 0;
    for (const l of diff.split('\n')) {
      const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (h) {
        n = Number(h[1]);
        continue;
      }
      if (l.startsWith('+++') || l.startsWith('---')) continue;
      if (l.startsWith('+')) lines.push({ line: n++, text: l.slice(1) });
    }
    out.set(p, lines);
  }
  return out;
}

/** The whole change as text (diff against base plus untracked files), for quote matching. */
export function changeText(c: Ctx): string {
  let t = git(c.root, ['diff', '--no-color', c.base]);
  const untracked = git(c.root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  for (const f of untracked) t += '\n' + (readText(c.root, f) ?? '');
  return t;
}

export function words(s: string): number {
  return (s.match(/\S+/g) ?? []).length;
}

export function taskFile(c: Ctx, name: string): string {
  if (!c.task) throw new Error('this check needs --task');
  return join(c.root, c.task, name);
}

export const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rb|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|php|scala|sh)$/;
export const DOC_EXT = /(\.(md|mdx|rst|txt|adoc)$|(^|\/)CHANGELOG)/i;
