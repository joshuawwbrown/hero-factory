// pr (housekeeping, warn): new code arrives with a test. Warns once when the change adds code
// files and touches no test file at all.
import { basename } from 'node:path';
import { ctx, emit, finding, git, CODE_EXT, type Finding } from '../_lib/lib.ts';

const c = ctx();
const isTest = (p: string) => /(^|\/)(tests?|__tests__|spec)\//.test(p) || /[._-](test|spec)\.[^.]+$/.test(p) || /^test_/.test(basename(p));
const added = git(c.root, ['diff', '--name-only', '--diff-filter=A', c.base]).split('\n').filter(Boolean);
const untracked = git(c.root, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean);
const newCode = [...new Set([...added, ...untracked])].filter((p) => c.paths.includes(p) && CODE_EXT.test(p) && !isTest(p) && !/(^|\/)(scripts|bin|checks|\.github)\//.test(p));
const out: Finding[] = [];
if (newCode.length && !c.paths.some(isTest)) out.push(finding('pr/test-beside', 'no-test', `new code (${newCode.slice(0, 5).join(', ')}${newCode.length > 5 ? ', ...' : ''}) and no test file in the change`, 'warn'));
emit(out);
