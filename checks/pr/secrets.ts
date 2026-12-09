// pr (housekeeping): no keys, tokens or private keys, and no personal contact details, in added lines.
// To document a shape on purpose, put "hero-factory: allow" on that line and use an obviously fake value.
import { ctx, emit, finding, addedLines, type Finding } from '../_lib/lib.ts';
import { PERSONAL, SECRETS } from '../../tools/hero-factory/secrets.ts';

const ID = 'pr/secrets';
const c = ctx();
const out: Finding[] = [];
for (const [file, lines] of addedLines(c)) {
  for (const { line, text } of lines) {
    if (text.includes('hero-factory: allow')) continue;
    for (const [cls, re] of SECRETS) if (re.test(text)) out.push(finding(ID, cls, 'looks like a secret: remove it, rotate it if it was real, and keep it in an environment secret', 'fail', file, line));
    for (const [cls, re] of PERSONAL) if (re.test(text)) out.push(finding(ID, cls, 'looks like personal contact data: remove it (or mark an obviously fake example with "hero-factory: allow")', 'fail', file, line));
  }
}
emit(out);
