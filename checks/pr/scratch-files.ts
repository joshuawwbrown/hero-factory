// pr (housekeeping): no scratch, backup, editor or debug files left behind mid-task.
import { basename } from 'node:path';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ctx, emit, finding, type Finding } from '../_lib/lib.ts';

const PATTERNS: [RegExp, string][] = [
  [/\.(tmp|temp|bak|orig|rej|swp|swo)$/i, 'a temporary or backup file'],
  [/~$/, 'an editor backup file'],
  [/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/, 'an operating-system file'],
  [/^(scratch|tmp|temp|debug|test-output|untitled|foo|out)\d*(\.[a-z0-9]+)?$/i, 'a scratch file'],
  [/\.log$/i, 'a log file'],
  [/^core(\.\d+)?$/, 'a core dump'],
];
const c = ctx();
const out: Finding[] = [];
for (const p of c.paths) {
  if (!existsSync(join(c.root, p))) continue; // deleting one is fine
  const b = basename(p);
  const hit = PATTERNS.find(([re]) => re.test(b));
  if (hit) out.push(finding('pr/scratch-files', 'scratch-file', `${hit[1]}: delete it, or add it to .gitignore`, 'fail', p));
}
emit(out);
