// pr (housekeeping): the kit's own files (kit.yaml's kit_paths) change only through
// `hero-factory update`, so a hero cannot quietly edit its own gates. Branch protection on
// main, with a human reviewing, is the real guard; this makes the attempt visible.
import { existsSync } from 'node:fs';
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
  const isUpdate = branch.startsWith('hero-factory/update');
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
