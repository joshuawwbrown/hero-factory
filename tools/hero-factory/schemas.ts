// The record schemas. Every YAML record starts with `schema: <name>/<n>`; the CLI validates
// against the matching entry here before it writes anything.

export type Spec =
  | { t: 'str'; req?: boolean; null?: boolean; enum?: string[]; re?: RegExp; nonempty?: boolean }
  | { t: 'int'; req?: boolean; null?: boolean }
  | { t: 'bool'; req?: boolean; null?: boolean }
  | { t: 'list'; req?: boolean; null?: boolean; of: Spec; max?: number; min?: number }
  | { t: 'obj'; req?: boolean; null?: boolean; f: Record<string, Spec>; open?: boolean }
  | { t: 'any'; req?: boolean; null?: boolean };

const str = (o: Partial<Extract<Spec, { t: 'str' }>> = {}): Spec => ({ t: 'str', ...o });
const rstr = (o: Partial<Extract<Spec, { t: 'str' }>> = {}): Spec => ({ t: 'str', req: true, nonempty: true, ...o });
const time = (req = true, nul = false): Spec => ({ t: 'str', req, null: nul, re: TIME });
const list = (of: Spec, o: Partial<Extract<Spec, { t: 'list' }>> = {}): Spec => ({ t: 'list', of, ...o });
const obj = (f: Record<string, Spec>, o: Partial<Extract<Spec, { t: 'obj' }>> = {}): Spec => ({ t: 'obj', f, ...o });

export const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/;
export const HERO_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SESSION_ID = /^S-\d{4}$/;
export const STAGES = ['research', 'spec', 'execute', 'review', 'fix', 'pr'] as const;
export type Stage = (typeof STAGES)[number];

const finding = obj({
  check: rstr(),
  file: str({ null: true }),
  line: { t: 'int', null: true },
  class: rstr({ re: /^[a-z0-9]+(-[a-z0-9]+)*$/ }),
  message: rstr(),
  severity: rstr({ enum: ['fail', 'warn'] }),
});

export const SCHEMAS: Record<string, Record<string, Spec>> = {
  'hero/1': {
    id: rstr({ re: HERO_ID }),
    mission: rstr(),
    done_when: str({ req: true, null: true }),
    status: rstr({ enum: ['active', 'paused', 'done'] }),
    started: time(),
    repos: list(rstr(), { req: true }),
  },
  'plan/1': {
    steps: list(
      obj({
        id: { t: 'int', req: true },
        title: rstr(),
        status: rstr({ enum: ['todo', 'doing', 'done', 'dropped'] }),
        check: rstr(),
        links: list(rstr()),
      }),
      { req: true },
    ),
  },
  'next/1': {
    items: list(obj({ text: rstr(), who: rstr({ enum: ['hero', 'human'] }) }), { req: true }),
  },
  'inbox/1': {
    id: rstr({ re: /^[QR]-\d{3}$/ }),
    kind: rstr({ enum: ['question', 'request'] }),
    title: rstr(),
    context: str({ req: true }),
    options: list(obj({ id: rstr(), text: rstr() })),
    recommended: str({ null: true }),
    state: rstr({ enum: ['open', 'answered', 'withdrawn'] }),
    opened: time(),
    answer: str({ req: true, null: true }),
    words: str({ req: true, null: true }),
    answered_in: str({ req: true, null: true }),
  },
  'decision/1': {
    id: rstr({ re: /^D-\d{3}$/ }),
    title: rstr(),
    words: rstr(),
    source: rstr(),
    from: str({ req: true, null: true }),
    at: time(),
  },
  'session/1': {
    id: rstr({ re: SESSION_ID }),
    hero: rstr({ re: HERO_ID }),
    started: time(),
    request: str({ req: true }),
    ended: time(true, true),
    closed_as: str({ req: true, null: true, enum: ['flushed', 'abandoned'] }),
    turns: list(
      obj({
        n: { t: 'int', req: true },
        at: time(),
        asked: str({ req: true }),
        did: list(rstr(), { req: true }),
        links: list(rstr()),
        next: str({ req: true }),
        replied: str(), // the hero's reply to the human, saved by the Stop hook
      }),
      { req: true },
    ),
  },
  'lease/1': {
    hero: rstr({ re: HERO_ID }),
    session: rstr({ re: SESSION_ID }),
    taken: time(),
    expires: time(),
    released: time(true, true),
  },
  'findings/1': {
    items: list(obj({ task: rstr(), class: rstr(), quote: str({ req: true }), why: rstr(), at: time() }), { req: true }),
  },
  'spec/1': {
    goal: rstr(),
    outputs: list(rstr(), { req: true, min: 1 }),
    references: list(rstr(), { req: true }),
    instructions: str({ req: true }),
    acceptance: list(rstr(), { req: true, min: 1 }),
    checks: list(rstr(), { req: true }),
  },
  'review/1': {
    verdict: rstr({ enum: ['approve', 'changes'] }),
    model: str(),
    hero_model: str(),
    findings: list(
      obj({
        class: rstr({ re: /^[a-z0-9]+(-[a-z0-9]+)*$/ }),
        quote: rstr(),
        why: rstr(),
        test: rstr(),
      }),
      { req: true },
    ),
  },
  'fix/1': {
    responses: list(
      obj({
        finding: { t: 'int', req: true },
        action: rstr({ enum: ['fixed', 'declined'] }),
        note: str(),
      }),
      { req: true },
    ),
  },
  'receipt/1': {
    stage: rstr({ enum: [...STAGES] }),
    input_sha: str({ req: true }),
    output_sha: str({ req: true }),
    base: str(),
    checks: list(obj({ check: rstr(), result: rstr({ enum: ['pass', 'warn', 'waived'] }) }), { req: true }),
    waived: list(obj({ check: rstr(), words: rstr(), at: time() }), { req: true }),
    at: time(),
  },
  'waivers/1': {
    items: list(obj({ check: rstr(), words: rstr(), at: time(), session: str({ null: true }) }), { req: true }),
  },
  'pr/1': {
    number: { t: 'int', req: true },
    url: rstr(),
    title: rstr(),
    head: rstr(),
    base: rstr(),
    opened: time(),
  },
  'kit/1': {
    upstream: rstr(),
    version: rstr(),
    skill: str(),
    kit_paths: list(rstr(), { req: true }),
    retired: list(rstr()),
    template_paths: list(rstr()),
    merged_paths: list(rstr()),
  },
  'settings/1': {
    models: obj({ hero: str(), researcher: str(), writer: str(), fixer: str(), reviewer: str() }),
    lint: list(rstr()),
    commands: list(rstr()),
    checks_off: list(rstr()),
    page_avoid: list(rstr()),
  },
  'checks-output/1': { findings: list(finding, { req: true }) },
};

export const FINDING_SPEC = finding;

/** Returns a list of problems; empty means valid. */
export function validate(rec: unknown): string[] {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return ['a record must be a mapping'];
  const schema = (rec as Record<string, unknown>).schema;
  if (typeof schema !== 'string') return ['the first key must be `schema: <name>/<n>`'];
  const fields = SCHEMAS[schema];
  if (!fields) return [`unknown schema ${schema} (known: ${Object.keys(SCHEMAS).join(', ')})`];
  const errs: string[] = [];
  checkObj(rec as Record<string, unknown>, { ...fields, schema: rstr() }, '', errs, false);
  return errs;
}

export function validateWith(value: unknown, spec: Spec, path = ''): string[] {
  const errs: string[] = [];
  checkValue(value, spec, path || '(value)', errs);
  return errs;
}

function checkObj(o: Record<string, unknown>, f: Record<string, Spec>, path: string, errs: string[], open: boolean) {
  for (const [k, s] of Object.entries(f)) {
    const p = path ? `${path}.${k}` : k;
    if (!(k in o) || o[k] === undefined) {
      if (s.req) errs.push(`${p} is required`);
      continue;
    }
    checkValue(o[k], s, p, errs);
  }
  if (!open) for (const k of Object.keys(o)) if (!(k in f)) errs.push(`${path ? path + '.' : ''}${k} is not a field of this schema`);
}

function checkValue(v: unknown, s: Spec, p: string, errs: string[]) {
  if (v === null) {
    if (!s.null) errs.push(`${p} may not be null`);
    return;
  }
  switch (s.t) {
    case 'any':
      return;
    case 'str':
      if (typeof v !== 'string') return void errs.push(`${p} must be text`);
      if (s.nonempty && v.trim() === '') errs.push(`${p} may not be empty`);
      if (s.enum && !s.enum.includes(v)) errs.push(`${p} must be one of ${s.enum.join(' | ')}`);
      if (s.re && !s.re.test(v)) errs.push(`${p} has the wrong shape (${s.re})`);
      return;
    case 'int':
      if (!Number.isInteger(v)) errs.push(`${p} must be a whole number`);
      return;
    case 'bool':
      if (typeof v !== 'boolean') errs.push(`${p} must be true or false`);
      return;
    case 'list':
      if (!Array.isArray(v)) return void errs.push(`${p} must be a list`);
      if (s.min !== undefined && v.length < s.min) errs.push(`${p} needs at least ${s.min} item(s)`);
      if (s.max !== undefined && v.length > s.max) errs.push(`${p} has more than ${s.max} items`);
      v.forEach((x, i) => checkValue(x, s.of, `${p}[${i}]`, errs));
      return;
    case 'obj':
      if (typeof v !== 'object' || Array.isArray(v)) return void errs.push(`${p} must be a mapping`);
      checkObj(v as Record<string, unknown>, s.f, p, errs, !!s.open);
      return;
  }
}
