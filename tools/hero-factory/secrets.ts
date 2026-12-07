// What looks like a secret or personal contact data. The pr/secrets check fails a change that adds
// one; hero records (which are pushed on every turn, and are public on a public repo) are scrubbed
// before each commit instead, since a reply can echo what the human pasted.
export const SECRETS: [string, RegExp][] = [ // hero-factory: allow
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['github-token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['api-key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['private-key', /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----[\s\S]*?(-----END ([A-Z]+ )?PRIVATE KEY-----|$)/],
  ['password-literal', /\b(password|passwd|secret|api_?key|access_?token)\b\s*[:=]\s*['"][^'"\s]{8,}['"]/i],
];
/** In prose (a hero's records), an unquoted value counts too: "password: hunter2hunter2". */
const PROSE: [string, RegExp][] = [ // hero-factory: allow
  ['password-literal', /\b(password|passwd|secret|api_?key|access_?token)\b\s*[:=]\s*[^'"\s(){}]{8,}/i],
];
export const PERSONAL: [string, RegExp][] = [ // hero-factory: allow
  ['personal-email', /\b[A-Za-z0-9._%+-]+@(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail|gmx)\.[a-z.]{2,6}\b/i],
  ['phone-number', /(?<![\d.])(\+\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\d.])/],
];

/** Replace each match with a marker naming its kind. Returns the text and what was removed. */
export function redact(text: string): { text: string; found: string[] } {
  const found: string[] = [];
  let out = text;
  for (const [cls, re] of [...SECRETS, ...PROSE, ...PERSONAL]) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    out = out.replace(g, () => {
      found.push(cls);
      return `<removed-${cls}>`;
    });
  }
  return { text: out, found };
}
