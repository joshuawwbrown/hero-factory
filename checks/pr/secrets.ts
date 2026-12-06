// pr (housekeeping): no keys, tokens or private keys, and no personal contact details, in added lines.
// To document a shape on purpose, put "hero-factory: allow" on that line and use an obviously fake value.
import { ctx, emit, finding, addedLines, type Finding } from '../_lib/lib.ts';

const ID = 'pr/secrets';
const SECRETS: [string, RegExp][] = [ // hero-factory: allow
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['github-token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['api-key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['private-key', /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/],
  ['password-literal', /\b(password|passwd|secret|api_?key|access_?token)\b\s*[:=]\s*['"][^'"\s]{8,}['"]/i],
];
const PERSONAL: [string, RegExp][] = [ // hero-factory: allow
  ['personal-email', /\b[A-Za-z0-9._%+-]+@(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail|gmx)\.[a-z.]{2,6}\b/i],
  ['phone-number', /(?<![\d.])(\+\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\d.])/],
];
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
