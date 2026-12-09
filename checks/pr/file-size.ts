// pr (housekeeping): no committed file over 100 KB.
import { statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ctx, emit, finding, type Finding } from '../_lib/lib.ts';

const MAX = 100 * 1024;
const c = ctx();
const out: Finding[] = [];
for (const p of c.paths) {
  const f = join(c.root, p);
  if (!existsSync(f)) continue;
  const n = statSync(f).size;
  if (n > MAX && !/(^|\/)package-lock\.json$/.test(p)) out.push(finding('pr/file-size', 'file-too-large', `${Math.round(n / 1024)} KB; the limit is ${MAX / 1024} KB. Split it, or keep generated and binary files out of git.`, 'fail', p));
}
emit(out);
