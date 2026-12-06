// review: the reviewer's output is a valid review/1 record, and every quote it makes appears
// verbatim in the change, so a finding points at something real.
import { ctx, emit, finding, readRecord, taskFile, validate, changeText, type Finding } from '../_lib/lib.ts';

const MAX_FINDINGS = 12;
const ID = 'review/review-shape';
const c = ctx();
const file = `${c.task}/review.yaml`;
const out: Finding[] = [];
let review: Record<string, any>;
try {
  review = readRecord(taskFile(c, 'review.yaml'), 'review/1');
} catch (e) {
  emit([finding(ID, 'review-unreadable', (e as Error).message, 'fail', file)]);
  process.exit(0);
}
for (const e of validate(review)) out.push(finding(ID, 'review-schema', e, 'fail', file));
const findings: any[] = Array.isArray(review.findings) ? review.findings : [];
if (findings.length > MAX_FINDINGS) out.push(finding(ID, 'review-too-many', `${findings.length} findings; more than ${MAX_FINDINGS} usually means the spec was too wide`, 'warn', file));
if (review.verdict === 'changes' && !findings.length) out.push(finding(ID, 'review-empty-changes', 'verdict is "changes" but there are no findings', 'fail', file));
const text = changeText(c);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const flat = norm(text.split('\n').map((l) => l.replace(/^[+\- ]/, '')).join('\n'));
findings.forEach((f, i) => {
  if (typeof f?.quote !== 'string' || !f.quote.trim()) return;
  if (!text.includes(f.quote) && !flat.includes(norm(f.quote))) out.push(finding(ID, 'quote-not-in-diff', `finding ${i + 1} quotes "${f.quote.slice(0, 80)}", which is not in the change`, 'fail', file));
});
emit(out);
