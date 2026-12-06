// pr (housekeeping, warn): code changed but no doc or changelog did.
import { ctx, emit, finding, CODE_EXT, DOC_EXT, type Finding } from '../_lib/lib.ts';

const c = ctx();
const code = c.paths.filter((p) => CODE_EXT.test(p) && !/(^|\/)(tests?|__tests__)\//.test(p));
const docs = c.paths.filter((p) => DOC_EXT.test(p));
const out: Finding[] = [];
if (code.length && !docs.length) out.push(finding('pr/docs-touched', 'no-docs', `${code.length} code file(s) changed and no README, doc or CHANGELOG did: is there nothing for a reader to learn?`, 'warn'));
emit(out);
