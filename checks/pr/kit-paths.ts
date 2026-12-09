// pr (housekeeping): the kit's own files (kit.yaml's kit_paths) change only through
// `hero-factory install` or `update`, so a hero cannot quietly edit its own gates. An install or
// update is recognised by kit.yaml itself: new since the base, or at a different version or commit. Branch protection on
// main, with a human reviewing, is the real guard; this makes the attempt visible.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ctx, emit, finding, git, readRecord, type Finding } from '../_lib/lib.ts';

const ID = 'pr/kit-paths';
const c = ctx();
const out: Finding[] = [];
const kitFile = join(c.root, 'kit.yaml');
if (existsSync(kitFile)) {
  const kit = readRecord(kitFile, 'kit/1');
  const slug = (process.env.GITHUB_REPOSITORY || git(c.root, ['remote', 'get-url', 'origin']).trim().replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/')).toLowerCase();
  const upstream = String(kit.upstream).replace(/\.git$/, '').split('/').slice(-2).join('/').toLowerCase();
  const branch = process.env.GITHUB_HEAD_REF || git(c.root, ['symbolic-ref', '-q', '--short', 'HEAD']).trim();
  const isKitRepo = slug === upstream;
  const atBase = git(c.root, ['show', `${c.base}:kit.yaml`]);
  const stamp = (t: string) => (t.match(/^(version|commit):.*$/gm) ?? []).join('\n');
  const kitArrives = c.paths.includes('kit.yaml') && (!atBase || stamp(atBase) !== stamp(readFileSync(kitFile, 'utf8')));
  const isUpdate = branch.startsWith('hero-factory/update') || kitArrives;
  const under = (p: string, k: string) => (k.endsWith('/') ? p.startsWith(k) : p === k);
  for (const p of c.paths) {
    if ((kit.merged_paths ?? []).some((k: string) => under(p, k))) {
      if (!isKitRepo && !isUpdate) out.push(finding(ID, 'kit-settings-changed', p.endsWith('settings.json') ? 'the kit merges this file; check by hand that its hooks and deny rules are still there' : 'the kit merges this file; check by hand that its lines are still there', 'warn', p));
      continue;
    }
    if (!kit.kit_paths.some((k: string) => under(p, k)) || p.startsWith('checks/local/')) continue;
    if (!isKitRepo && !isUpdate) out.push(finding(ID, 'kit-path-changed', 'a kit-owned file changed outside `hero-factory update`: put your own checks in checks/local/, or send the change upstream', 'fail', p));
  }
}
emit(out);
