// fix: fix.yaml answers every review finding (fixed, or declined with a reason). A "fixed"
// finding whose quoted text is still being added only warns: a fix may keep the words.
import { existsSync } from 'node:fs';
import { ctx, emit, finding, readRecord, taskFile, validate, addedLines, type Finding } from '../_lib/lib.ts';

const ID = 'fix/fix-response';
const c = ctx();
const out: Finding[] = [];
const file = `${c.task}/fix.yaml`;
if (!existsSync(taskFile(c, 'review.yaml'))) {
  emit([finding(ID, 'no-review', 'check fix runs after a review: there is no review.yaml', 'fail')]);
  process.exit(0);
}
const review = readRecord(taskFile(c, 'review.yaml'), 'review/1');
if (!existsSync(taskFile(c, 'fix.yaml'))) {
  emit([finding(ID, 'no-fix-record', 'write fix.yaml (schema fix/1) with one response per review finding', 'fail', file)]);
  process.exit(0);
}
const fix = readRecord(taskFile(c, 'fix.yaml'), 'fix/1');
for (const e of validate(fix)) out.push(finding(ID, 'fix-schema', e, 'fail', file));
const responses: any[] = Array.isArray(fix.responses) ? fix.responses : [];
const added = [...addedLines(c).values()].flat().map((a) => a.text).join('\n');
review.findings.forEach((f: any, i: number) => {
  const r = responses.find((x) => x.finding === i + 1);
  if (!r) return void out.push(finding(ID, 'finding-unanswered', `review finding ${i + 1} (${f.class}) has no response`, 'fail', file));
  if (r.action === 'declined' && !(r.note ?? '').trim()) out.push(finding(ID, 'decline-without-reason', `finding ${i + 1} is declined without a note saying why`, 'fail', file));
  if (r.action === 'fixed' && f.quote && added.includes(f.quote)) out.push(finding(ID, 'quote-still-present', `finding ${i + 1} is marked fixed but "${f.quote.slice(0, 60)}" is still in the change`, 'warn', file));
});
for (const r of responses) if (r.finding < 1 || r.finding > review.findings.length) out.push(finding(ID, 'unknown-finding', `response to finding ${r.finding}, which the review does not have`, 'fail', file));
emit(out);
