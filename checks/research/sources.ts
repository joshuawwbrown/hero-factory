// research: every note has a Sources section with at least one link or path, and stays short.
// Uncited paragraphs only warn: whether a citation supports the claim is not mechanical.
import { ctx, emit, finding, readText, words, type Finding } from '../_lib/lib.ts';

const MAX_WORDS = 1500;
const ID = 'research/sources';
const c = ctx();
const out: Finding[] = [];
if (!c.paths.length) out.push(finding(ID, 'no-research', 'check research ran but the task has no research/*.md notes', 'fail'));
for (const p of c.paths) {
  const t = readText(c.root, p);
  if (t === null) continue;
  const n = words(t);
  if (n > MAX_WORDS) out.push(finding(ID, 'research-too-long', `${n} words; the limit is ${MAX_WORDS}. Summarise, and link the rest.`, 'fail', p));
  const m = t.match(/^#{1,6}\s+Sources\s*$/im);
  if (!m) {
    out.push(finding(ID, 'no-sources', 'no "Sources" heading', 'fail', p));
    continue;
  }
  const sources = t.slice(m.index! + m[0].length);
  // a link, a markdown link, or a path: anything with a slash and a file-like tail, in backticks or bare
  if (!/(https?:\/\/\S+|\]\([^)]+\)|(^|[\s`(])\.{0,2}\/?[\w.-]+\/[\w./-]*[\w-](:\d+)?)/m.test(sources)) out.push(finding(ID, 'no-sources', 'the Sources section has no link or path', 'fail', p));
  const body = t.slice(0, m.index);
  let line = 1;
  for (const para of body.split(/\n\s*\n/)) {
    const startLine = line;
    line += para.split('\n').length + 1;
    const s = para.trim();
    if (!s || /^(#|```|\||[-*] |>)/.test(s) || words(s) < 25) continue;
    if (!/(https?:\/\/|\[\d+\]|\]\(|`[^`]*[/.][^`]*`|\b[\w.-]+\/[\w./-]+|\b[\w-]+\.(json|js|ts|md|py|yaml|yml):\d+)/.test(s)) out.push(finding(ID, 'uncited-paragraph', 'a long paragraph with no link, [n] reference or path', 'warn', p, startLine));
  }
}
emit(out);
