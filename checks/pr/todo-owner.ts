// pr (housekeeping): a new TODO/FIXME names its owner, like TODO(alex) or TODO @alex, so it is not orphaned.
import { ctx, emit, finding, addedLines, type Finding } from '../_lib/lib.ts';

// A marker counts when it opens a comment ("// TODO", "# FIXME", "<!-- TODO") or takes a colon ("TODO: ..."). // hero-factory: allow
const MARK = /(?:(?:\/\/|#|\/\*|<!--|--|^\s*\*)\s*(TODO|FIXME|XXX|HACK)\b|\b(TODO|FIXME|XXX|HACK):)(?!\s*(\([^)]+\)|@\w))/; // hero-factory: allow
const c = ctx();
const out: Finding[] = [];
for (const [file, lines] of addedLines(c)) {
  for (const { line, text } of lines) {
    if (text.includes('hero-factory: allow')) continue;
    const m = text.match(MARK);
    if (m) {
      const w = m[1] ?? m[2];
      out.push(finding('pr/todo-owner', 'todo-without-owner', `${w} without an owner: write ${w}(name), or do it now`, 'fail', file, line));
    }
  }
}
emit(out);
