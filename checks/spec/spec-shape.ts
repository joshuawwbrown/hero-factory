// spec: the spec is a valid spec/1 record within the limits, and what it names exists.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ctx, emit, finding, readRecord, taskFile, validate, words, type Finding } from '../_lib/lib.ts';

const MAX_INSTRUCTION_WORDS = 300;
const MAX_OUTPUTS = 10;
const ID = 'spec/spec-shape';
const c = ctx();
const out: Finding[] = [];
const file = `${c.task}/spec.yaml`;
let spec: Record<string, any>;
try {
  spec = readRecord(taskFile(c, 'spec.yaml'), 'spec/1');
} catch (e) {
  emit([finding(ID, 'spec-unreadable', (e as Error).message, 'fail', file)]);
  process.exit(0);
}
for (const e of validate(spec)) out.push(finding(ID, 'spec-schema', e, 'fail', file));
if (Array.isArray(spec.outputs)) {
  if (spec.outputs.length > MAX_OUTPUTS) out.push(finding(ID, 'spec-too-wide', `${spec.outputs.length} outputs; the limit is ${MAX_OUTPUTS}. Split the task.`, 'fail', file));
  for (const o of spec.outputs) {
    if (typeof o !== 'string') continue;
    if (o.startsWith('/') || o.includes('..')) out.push(finding(ID, 'spec-output-path', `output "${o}" must be a path inside the repo`, 'fail', file));
    if (o.startsWith('missions/')) out.push(finding(ID, 'spec-output-path', `output "${o}" is inside missions/: the writer changes the product, not hero records`, 'fail', file));
  }
}
if (typeof spec.instructions === 'string') {
  const n = words(spec.instructions);
  if (n > MAX_INSTRUCTION_WORDS) out.push(finding(ID, 'spec-too-long', `instructions are ${n} words; the limit is ${MAX_INSTRUCTION_WORDS}. Move detail into a reference file.`, 'fail', file));
}
for (const r of Array.isArray(spec.references) ? spec.references : []) {
  if (typeof r !== 'string' || /^https?:\/\//.test(r)) continue;
  const p = existsSync(join(c.root, r)) ? r : existsSync(join(c.root, c.task!, r)) ? `${c.task}/${r}` : null;
  if (!p) out.push(finding(ID, 'spec-missing-reference', `reference "${r}" does not exist (paths are from the repo root or the task folder)`, 'fail', file));
}
for (const a of Array.isArray(spec.acceptance) ? spec.acceptance : []) {
  if (typeof a === 'string' && words(a) < 3) out.push(finding(ID, 'spec-vague-acceptance', `acceptance "${a}" is too short to test`, 'warn', file));
}
emit(out);
