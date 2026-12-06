// execute (and fix): the writer changed only the paths the spec names as outputs.
// An output ending in "/" allows anything under that folder.
import { ctx, emit, finding, readRecord, taskFile, type Finding } from '../_lib/lib.ts';

const ID = 'execute/outputs-only';
const c = ctx();
const spec = readRecord(taskFile(c, 'spec.yaml'), 'spec/1');
const outputs: string[] = spec.outputs ?? [];
const allowed = (p: string) => outputs.some((o) => (o.endsWith('/') ? p.startsWith(o) : p === o));
const out: Finding[] = [];
if (!c.paths.length) out.push(finding(ID, 'no-change', 'nothing changed relative to the base: the writer produced no change', 'fail'));
for (const p of c.paths) {
  if (!allowed(p)) out.push(finding(ID, 'outside-outputs', `changed, but not one of the spec's outputs (${outputs.join(', ')})`, 'fail', p));
}
emit(out);
