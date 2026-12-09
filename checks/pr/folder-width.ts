// pr (housekeeping, warn): a folder the change touches has more than 30 entries.
import { readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ctx, emit, finding, type Finding } from '../_lib/lib.ts';

const MAX = 30;
const c = ctx();
const out: Finding[] = [];
const dirs = new Set(c.paths.map((p) => dirname(p)));
for (const d of dirs) {
  const abs = join(c.root, d);
  if (!existsSync(abs) || /(^|\/)(node_modules|\.git)(\/|$)/.test(d)) continue;
  const n = readdirSync(abs).length;
  if (n > MAX) out.push(finding('pr/folder-width', 'folder-too-wide', `${n} entries in ${d === '.' ? 'the repo root' : d}/; past ${MAX}, group them into subfolders`, 'warn', d));
}
emit(out);
