// The hero's own commands: new, boot, turn, ask, answer, decide, put, flush, list.
import { readSettings } from './settings.ts';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, cpSync, renameSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { readRecord, tryRead, writeRecord, type Rec, parseYaml } from './records.ts';
import { HERO_ID } from './schemas.ts';
import { clock, isDir, now, pad, skillName, UserError } from './util.ts';
import * as g from './git.ts';
import { readReceipts, receiptStatus } from './receipts.ts';
import { prState, publicWarning } from './github.ts';

export const LEASE_MINUTES = 30;

// ---------- local, untracked state (.hero-factory/local.json) ----------

export interface Local {
  session?: { hero: string; id: string; claude?: string | null } | null; // claude: the Claude Code session that runs it, once a hook has seen it
  synced?: Record<string, string | null>;
  last_prompt?: string | null;
  nudged?: Record<string, string>;
}

export function localPath(root: string) {
  return join(root, '.hero-factory', 'local.json');
}

export function readLocal(root: string): Local {
  try {
    return JSON.parse(readFileSync(localPath(root), 'utf8'));
  } catch {
    return {};
  }
}

export function writeLocal(root: string, l: Local) {
  mkdirSync(join(root, '.hero-factory'), { recursive: true });
  writeFileSync(localPath(root), JSON.stringify(l, null, 2) + '\n');
}

// ---------- paths ----------

export const heroDir = (root: string, id: string) => join(root, 'missions', id);

function checkId(id: string | undefined): string {
  if (!id || !HERO_ID.test(id)) throw new UserError(`a hero id is lowercase kebab-case, like launch-docs (got ${id ?? 'nothing'})`);
  return id;
}

function sessionFiles(dir: string): string[] {
  const j = join(dir, 'journal');
  return isDir(j) ? readdirSync(j).filter((f) => /^S-\d{4}\.yaml$/.test(f)).sort() : [];
}

function nextId(dir: string, prefix: string, width: number): string {
  const nums = isDir(dir)
    ? readdirSync(dir)
        .map((f) => f.match(new RegExp(`^${prefix}-(\\d+)\\.yaml$`)))
        .filter(Boolean)
        .map((m) => Number(m![1]))
    : [];
  return `${prefix}-${pad((nums.length ? Math.max(...nums) : 0) + 1, width)}`;
}

function addMinutes(iso: string, m: number): string {
  return now(new Date(Date.parse(iso) + m * 60_000));
}

export function leaseLive(lease: Rec | null): boolean {
  return !!lease && !lease.released && Date.parse(lease.expires) > clock().getTime();
}

/** The session this checkout holds for a hero, or null. */
export function ourSession(root: string, id: string): string | null {
  const l = readLocal(root);
  if (l.session?.hero !== id) return null;
  const lease = tryRead(join(heroDir(root, id), 'lease.yaml'), 'lease/1');
  return lease && !lease.released && lease.session === l.session.id ? l.session.id : null;
}

export function requireWriter(root: string, id: string): string {
  const s = ourSession(root, id);
  if (!s) throw new UserError(`this session does not hold ${id}'s lease (READ-ONLY). Run: node tools/hero-factory.ts boot ${id} --request "<what the human said>"`);
  return s;
}

// ---------- repair ----------

function repair(root: string, id: string): string[] {
  const dir = heroDir(root, id);
  const fixed: string[] = [];
  for (const d of ['inbox', 'decisions', 'journal', 'work']) {
    if (!isDir(join(dir, d))) {
      mkdirSync(join(dir, d), { recursive: true });
      if (d !== 'work') fixed.push(`${d}/`);
    }
  }
  const files: [string, Rec | string][] = [
    ['plan.yaml', { schema: 'plan/1', steps: [] }],
    ['next.yaml', { schema: 'next/1', items: [] }],
    ['findings.yaml', { schema: 'findings/1', items: [] }],
    ['brief.md', `# ${id}\n\nWhere we are: (the hero rewrites this at each flush)\n`],
  ];
  for (const [f, v] of files) {
    const p = join(dir, f);
    if (existsSync(p)) continue;
    if (typeof v === 'string') writeFileSync(p, v);
    else writeRecord(p, v);
    fixed.push(f);
  }
  return fixed;
}

// ---------- new ----------

export function cmdNew(root: string, id: string, mission: string, opts: { doneWhen?: string; repos?: string[] }) {
  checkId(id);
  if (!mission?.trim()) throw new UserError('a mission is required: node tools/hero-factory.ts new <id> "<mission>" --done-when "<proposal>"');
  if (!opts.doneWhen?.trim()) throw new UserError('--done-when is required: propose what "done" means; the human confirms it as Q-001');
  const dir = heroDir(root, id);
  const unreachable = g.fetchHeroes(root);
  if (existsSync(join(dir, 'hero.yaml')) || g.commitTree(root, g.heroesTip(root), id)) throw new UserError(`hero ${id} already exists; use: node tools/hero-factory.ts boot ${id}`);
  const at = now();
  writeRecord(join(dir, 'hero.yaml'), { schema: 'hero/1', id, mission: mission.trim(), done_when: null, status: 'active', started: at, repos: opts.repos ?? [] });
  repair(root, id);
  writeRecord(join(dir, 'inbox', 'Q-001.yaml'), {
    schema: 'inbox/1',
    id: 'Q-001',
    kind: 'question',
    title: 'What does "done" look like for this mission?',
    context: `Mission: ${mission.trim()}`,
    options: [
      { id: 'a', text: opts.doneWhen.trim() },
      { id: 'b', text: 'Something else (say it in your own words)' },
    ],
    recommended: 'a',
    state: 'open',
    opened: at,
    answer: null,
    words: null,
    answered_in: null,
  });
  writeRecord(join(dir, 'next.yaml'), { schema: 'next/1', items: [{ text: 'Answer Q-001 (what does done look like?)', who: 'human' }] });
  let c: g.CommitResult;
  let seen = '';
  try {
    // a retry lands on a newer tip: if the hero is there now (and is not this call's own commit), another clone created it first
    c = g.commitHero(root, id, `hero ${id}: new`, (tip) => {
      seen = tip;
      const there = g.commitTree(root, tip, id);
      if (there && there !== g.worktreeTree(root, id)) throw new Raced();
    });
  } catch (e) {
    if (!(e instanceof Raced)) throw e;
    const stamp = `${id}.conflict-${now().slice(0, 19).replace(/\D/g, '')}`;
    let keep = join(root, 'missions', stamp);
    for (let i = 2; existsSync(keep); i++) keep = join(root, 'missions', `${stamp}-${i}`);
    renameSync(dir, keep);
    try {
      g.materialize(root, seen, id);
    } catch (err) {
      throw new UserError(`hero ${id} was just created by another session; yours is kept in ${relative(root, keep)}; theirs could not be fetched: ${(err as Error).message}`);
    }
    throw new UserError(`hero ${id} was just created by another session; yours is kept in ${relative(root, keep)}; boot ${id} to see theirs`);
  }
  const l = readLocal(root);
  if (c.pushed) (l.synced ??= {})[id] = c.tree;
  writeLocal(root, l);
  const lines = [`Created missions/${id}/ and filed Q-001 (done when). Next: node tools/hero-factory.ts boot ${id} --request "<what the human said>"`];
  lines.push(pushLine(c, unreachable));
  const pub = publicWarning(root);
  if (pub) lines.push(pub);
  return lines.join('\n');
}

function pushLine(c: g.CommitResult, unreachable: string | null): string {
  if (c.pushed) return `Recorded on ${g.HEROES()} and pushed.`;
  const why = c.problem ?? unreachable;
  return `Recorded on the local ${g.HEROES()} branch; NOT pushed${why ? ` (${why})` : ''}. The next turn retries.`;
}

// ---------- boot ----------

class Raced extends Error {}

export function cmdBoot(root: string, id: string, request: string, opts: { takeOver?: boolean } = {}): string {
  checkId(id);
  const unreachable: string[] = [];
  const fp = g.fetchHeroes(root);
  if (fp && fp !== 'offline') unreachable.push(`git fetch ${g.HEROES()}: ${fp}`);
  const notes: string[] = [];
  const hooks = g.ensureHooks(root);
  if (hooks.message) notes.push(hooks.message);
  const l = readLocal(root);
  const tip = g.heroesTip(root);
  const remoteTree = g.commitTree(root, tip, id);
  const localTree = g.worktreeTree(root, id);
  const synced = l.synced?.[id] ?? null;
  if (!remoteTree && !localTree) {
    const known = g.listHeroesOn(root, tip);
    throw new UserError(`no hero ${id}. ${known.length ? `Heroes on ${g.HEROES()}: ${known.join(', ')}. ` : ''}Create one with: node tools/hero-factory.ts new ${id} "<mission>" --done-when "<proposal>"`);
  }
  if (remoteTree && tip && remoteTree !== localTree) {
    if (!localTree || localTree === synced) {
      g.materialize(root, tip, id);
    } else if (remoteTree !== synced) {
      const keep = join(root, '.hero-factory', 'conflicts', `${id}-${Date.now()}`);
      cpSync(heroDir(root, id), keep, { recursive: true });
      g.materialize(root, tip, id);
      notes.push(`Local edits to missions/${id} that were never pushed conflicted with ${g.HEROES()}; ${g.HEROES()} won and the local copy is kept in ${relative(root, keep)}.`);
    } else {
      notes.push(`missions/${id} has local changes not yet pushed; they will go up with the next turn.`);
    }
  }
  const dir = heroDir(root, id);
  const lease = tryRead(join(dir, 'lease.yaml'), 'lease/1');
  const mine = l.session?.hero === id && lease?.session === l.session.id && !lease?.released;
  if (leaseLive(lease) && !mine && !opts.takeOver) {
    return briefing(root, id, { mode: 'READ-ONLY', reason: `${lease!.session} holds the lease until ${lease!.expires}. Do not write; tell the human, or wait for it to expire.`, unreachable, notes });
  }
  // one open session per checkout: booting another hero flushes the one this checkout holds
  if (l.session && l.session.hero !== id && ourSession(root, l.session.hero)) {
    const other = l.session;
    cmdFlush(root, other.hero);
    notes.push(`Flushed ${other.hero}'s session ${other.id} first: a checkout runs one hero at a time.`);
  }
  const fixed = repair(root, id);
  if (fixed.length) notes.push(`Repaired: ${fixed.join(', ')}`);
  const at = now();
  let sid: string;
  if (mine) {
    sid = l.session!.id;
    notes.push(`Resumed ${sid} (this checkout already held the lease).`);
  } else {
    sid = nextId(join(dir, 'journal'), 'S', 4);
    for (const f of sessionFiles(dir)) {
      const p = join(dir, 'journal', f);
      const s = readRecord(p, 'session/1');
      if (s.ended) continue;
      const last = s.turns.length ? s.turns[s.turns.length - 1].at : s.started;
      writeRecord(p, { ...s, ended: last, closed_as: 'abandoned' });
      notes.push(`Marked ${s.id} abandoned (never flushed; last activity ${last}).`);
    }
    writeRecord(join(dir, 'journal', `${sid}.yaml`), { schema: 'session/1', id: sid, hero: id, started: at, request, ended: null, closed_as: null, turns: [] });
    if (opts.takeOver && leaseLive(lease)) notes.push(`Took over the lease from ${lease!.session} (--take-over).`);
  }
  writeRecord(join(dir, 'lease.yaml'), { schema: 'lease/1', hero: id, session: sid, taken: mine ? lease!.taken : at, expires: addMinutes(at, LEASE_MINUTES), released: null });
  const before = g.heroesTip(root);
  let c: g.CommitResult;
  try {
    // a retry builds on a newer tip: if this hero's folder changed there, another session booted or wrote first
    c = g.commitHero(root, id, `hero ${id}: boot ${sid}`, (tip) => {
      // (the tip may also be this boot's own commit, left by a push that failed after landing locally)
      const there = g.commitTree(root, tip, id);
      if (tip !== before && there !== g.commitTree(root, before, id) && there !== g.worktreeTree(root, id)) throw new Raced();
    });
  } catch (e) {
    if (!(e instanceof Raced)) throw e;
    g.materialize(root, g.heroesTip(root)!, id);
    const theirs = tryRead(join(dir, 'lease.yaml'), 'lease/1');
    return briefing(root, id, { mode: 'READ-ONLY', reason: `another session${theirs?.session ? ` (${theirs.session})` : ''} just took the lease while this one booted. Do not write; run boot again to see the current state.`, unreachable, notes });
  }
  if (!c.pushed && c.problem && !/^(offline|no origin remote)$/.test(c.problem)) {
    // someone else may have taken it: re-read what is on the branch (not after a timeout: it would only wait again)
    const timedOut = c.problem.startsWith('offline:');
    if (!timedOut) g.fetchHeroes(root);
    const tipNow = g.heroesTip(root);
    if (!timedOut && tipNow && tipNow !== before) {
      g.materialize(root, tipNow, id);
      const theirs = tryRead(join(dir, 'lease.yaml'), 'lease/1');
      if (leaseLive(theirs) && theirs!.session !== sid) {
        return briefing(root, id, { mode: 'READ-ONLY', reason: `another session (${theirs!.session}) took the lease while this one booted.`, unreachable, notes });
      }
    }
    unreachable.push(`git push ${g.HEROES()}: ${c.problem}`);
  }
  writeLocal(root, { ...readLocal(root), session: { hero: id, id: sid, claude: process.env.CLAUDE_CODE_SESSION_ID || null }, last_prompt: now(), synced: { ...(readLocal(root).synced ?? {}), [id]: c.tree } });
  return briefing(root, id, { mode: 'WRITING', session: sid, unreachable, notes, request, localOnly: !c.pushed });
}

// ---------- the briefing ----------

function briefing(root: string, id: string, o: { mode: 'WRITING' | 'READ-ONLY'; reason?: string; session?: string; unreachable: string[]; notes: string[]; request?: string; localOnly?: boolean }): string {
  const dir = heroDir(root, id);
  const hero = readRecord(join(dir, 'hero.yaml'), 'hero/1');
  const plan = tryRead(join(dir, 'plan.yaml'), 'plan/1') ?? { steps: [] };
  const next = tryRead(join(dir, 'next.yaml'), 'next/1') ?? { items: [] };
  const out: string[] = [];
  out.push(`# Hero ${id}: ${o.mode}${o.session ? ` as ${o.session}` : ''}${o.localOnly ? ' (local only: not pushed)' : ''}`);
  if (o.localOnly) out.push('', 'This lease is only in this clone until a push succeeds: another clone cannot see it. The next turn or boot pushes it.');
  if (o.mode === 'READ-ONLY') out.push('', `**READ-ONLY: ${o.reason}**`);
  out.push('', `**Mission:** ${hero.mission}`, `**Done when:** ${hero.done_when ?? '(not agreed yet: see Q-001)'}`, `**Status:** ${hero.status}`);
  if (hero.repos?.length) out.push(`**Repos:** ${hero.repos.join(', ')}`);
  const m = readSettings(root).models;
  out.push(`**Models** (hero-factory.yaml): you, the hero, on ${m.hero}; pass model "${m.researcher}" to researcher, "${m.writer}" to writer, "${m.fixer}" to writer in the fix stage, "${m.reviewer}" to reviewer. If you aren't on ${m.hero}, tell the human.`);
  const brief = existsSync(join(dir, 'brief.md')) ? readFileSync(join(dir, 'brief.md'), 'utf8').trim() : '';
  if (brief) out.push('', '## Brief', '', brief.replace(/^# .*\n+/, ''));
  const steps = plan.steps as Rec[];
  const done = steps.filter((s) => s.status === 'done').length;
  out.push('', `## Plan (${done} of ${steps.length} done)`);
  if (!steps.length) out.push('', 'No plan yet. Write one with `node tools/hero-factory.ts put missions/' + id + '/plan.yaml`.');
  for (const s of steps) if (s.status !== 'done' && s.status !== 'dropped') out.push(`- [${s.status}] ${s.id}. ${s.title} (check: ${s.check})`);
  out.push('', '## Next');
  if (!next.items.length) out.push('', '(nothing recorded)');
  for (const it of next.items) out.push(`- ${it.who === 'human' ? 'HUMAN' : 'hero'}: ${it.text}`);
  const open = readInbox(dir).filter((q) => q.state === 'open');
  out.push('', `## Inbox (${open.length} open)`);
  for (const q of open) {
    out.push(`- ${q.id} ${q.kind}: ${q.title}`);
    if (q.kind === 'question') for (const op of q.options ?? []) out.push(`  - ${op.id}) ${op.text}${op.id === q.recommended ? ' (recommended)' : ''}`);
  }
  const decs = readDir(join(dir, 'decisions'), /^D-\d{3}\.yaml$/, 'decision/1').slice(-5);
  if (decs.length) {
    out.push('', '## Recent decisions');
    for (const d of decs) out.push(`- ${d.id} ${d.title}: "${d.words}" (${d.source})`);
  }
  const tasks = isDir(join(dir, 'work')) ? readdirSync(join(dir, 'work')).filter((t) => isDir(join(dir, 'work', t))) : [];
  if (tasks.length) {
    out.push('', '## Work');
    for (const t of tasks) {
      const wd = join(dir, 'work', t);
      const rs = readReceipts(wd);
      const stages = ['research', 'spec', 'execute', 'review', 'fix', 'pr'].filter((s) => rs[s]).map((s) => s);
      const pr = tryRead(join(wd, 'pr.yaml'), 'pr/1');
      let line = `- ${t}: receipts ${stages.length ? stages.join(', ') : 'none'}`;
      try {
        if (rs.spec) line += `; spec receipt ${receiptStatus(root, wd, 'spec').current ? 'current' : 'STALE'}`;
      } catch {
        /* ignore */
      }
      if (pr) {
        const st = prState(root, pr.number);
        if (st.error) o.unreachable.push(`PR #${pr.number}: ${st.error}`);
        line += `; PR #${pr.number} ${st.state ?? '(state unknown)'} ${pr.url}`;
      }
      out.push(line);
    }
  }
  const sess = sessionFiles(dir)
    .map((f) => readRecord(join(dir, 'journal', f), 'session/1'))
    .filter((s) => s.id !== o.session && s.turns.length);
  const last = sess[sess.length - 1];
  if (last) {
    out.push('', `## Last session: ${last.id} (${last.closed_as ?? 'open'}), its last turns`);
    for (const t of last.turns.slice(-3)) out.push(`- turn ${t.n} (${t.at}): asked "${t.asked}"; did ${t.did.join('; ')}; next: ${t.next}`);
    const said = [...last.turns].reverse().find((t: Rec) => t.replied);
    if (said) out.push('', `Its last reply to the human (turn ${said.n}):`, '', ...String(said.replied).split('\n').map((l: string) => `> ${l}`));
  }
  const findings = tryRead(join(dir, 'findings.yaml'), 'findings/1');
  if (findings?.items?.length) {
    const counts: Record<string, number> = {};
    for (const f of findings.items) counts[f.class] = (counts[f.class] ?? 0) + 1;
    const rep = Object.entries(counts).filter(([, n]) => n > 1);
    if (rep.length) out.push('', `## Repeat review findings (worth a check in checks/local/)`, ...rep.map(([c, n]) => `- ${c}: ${n} times`));
  }
  if (o.notes.length) out.push('', '## Notes', ...o.notes.map((n) => `- ${n}`));
  if (o.unreachable.length) out.push('', '## Unreachable', ...o.unreachable.map((n) => `- ${n}`));
  if (o.mode === 'WRITING') {
    out.push('', '---', `Before every reply: \`node tools/hero-factory.ts turn ${id} --asked "..." --did "..." --next "..."\`.`);
    if (o.request) out.push(`The human said: "${o.request}"`);
  }
  return out.join('\n');
}

function readDir(dir: string, re: RegExp, schema: string): Rec[] {
  return isDir(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => readRecord(join(dir, f), schema)) : [];
}

function readInbox(dir: string): Rec[] {
  return readDir(join(dir, 'inbox'), /^[QR]-\d{3}\.yaml$/, 'inbox/1');
}

// ---------- turn ----------

export function cmdTurn(root: string, id: string, t: { asked: string; did: string[]; next: string; links: string[] }): string {
  checkId(id);
  const sid = requireWriter(root, id);
  if (!t.did.length) throw new UserError('--did is required (repeat it for each thing done)');
  const dir = heroDir(root, id);
  const p = join(dir, 'journal', `${sid}.yaml`);
  const s = readRecord(p, 'session/1');
  const at = now();
  const n = s.turns.length + 1;
  s.turns.push({ n, at, asked: t.asked, did: t.did, links: t.links, next: t.next });
  writeRecord(p, s);
  const lease = readRecord(join(dir, 'lease.yaml'), 'lease/1');
  writeRecord(join(dir, 'lease.yaml'), { ...lease, expires: addMinutes(at, LEASE_MINUTES) });
  const res = commitTurn(root, id, `hero ${id}: ${sid} turn ${n}`);
  return `${sid} turn ${n} recorded. ${res}`;
}

/** Refuses (throws) when the lease on this tip of the heroes branch names another session. */
function leaseGuard(root: string, id: string, sid: string | undefined) {
  return (tip: string) => {
    if (!sid) return;
    const r = g.git(root, ['show', `${tip}:missions/${id}/lease.yaml`]);
    if (r.status !== 0) return; // a new hero: no lease on the branch yet
    // the session number alone is not enough: an offline boot and an online one can both be S-0002,
    // so the time this lease was taken must match the one this checkout holds as well
    const theirs = parseYaml(r.stdout) as Rec | null;
    const mine = tryRead(join(heroDir(root, id), 'lease.yaml'), 'lease/1');
    if (theirs?.session !== sid || (mine && theirs?.taken !== mine.taken)) {
      throw new UserError(`another session wrote ${id} on ${g.HEROES()} and holds its lease. This turn is saved in the working tree only. Stop writing; run node tools/hero-factory.ts boot ${id} to see the current state.`);
    }
  };
}

/** Commit and push the hero folder, refusing to overwrite another session's writes. */
function commitTurn(root: string, id: string, message: string): string {
  const fp = g.fetchHeroes(root);
  const l = readLocal(root);
  const c = g.commitHero(root, id, message, leaseGuard(root, id, l.session?.id));
  const l2 = readLocal(root);
  (l2.synced ??= {})[id] = c.tree;
  writeLocal(root, l2);
  return pushLine(c, fp && fp !== 'offline' ? fp : null);
}

// ---------- inbox and decisions ----------

export function cmdAsk(root: string, id: string, o: { kind: string; title: string; context: string; options: string[]; recommended?: string }): string {
  checkId(id);
  requireWriter(root, id);
  if (o.kind !== 'question' && o.kind !== 'request') throw new UserError('--kind is question or request');
  const dir = join(heroDir(root, id), 'inbox');
  const qid = nextId(dir, o.kind === 'question' ? 'Q' : 'R', 3);
  const rec: Rec = { schema: 'inbox/1', id: qid, kind: o.kind, title: o.title, context: o.context ?? '', state: 'open', opened: now(), answer: null, words: null, answered_in: null };
  if (o.kind === 'question') {
    const options = o.options.map((s) => {
      const m = s.match(/^([a-z0-9]+)\s*[:)=]\s*(.+)$/is);
      if (!m) throw new UserError(`--option "${s}" should look like "a: Keep it inline"`);
      return { id: m[1], text: m[2].trim() };
    });
    if (options.length < 2) throw new UserError('a question needs at least two --option values');
    if (!o.recommended || !options.some((x) => x.id === o.recommended)) throw new UserError('a question needs --recommended <option id>');
    rec.options = options;
    rec.recommended = o.recommended;
  } else if (o.options.length || o.recommended) {
    throw new UserError('a request has no options or recommendation: it is an act only the human can do');
  }
  writeRecord(join(dir, `${qid}.yaml`), rec);
  return `Filed ${qid}: ${o.title}. Ask the human in chat too; their reply is recorded with node tools/hero-factory.ts answer ${id} ${qid}.`;
}

function currentTurnRef(root: string, id: string, sid: string): string {
  const s = readRecord(join(heroDir(root, id), 'journal', `${sid}.yaml`), 'session/1');
  return `${sid} turn ${s.turns.length + 1}`;
}

export function cmdAnswer(root: string, id: string, qid: string, o: { answer?: string; words: string; withdraw?: boolean; source?: string }): string {
  checkId(id);
  const sid = requireWriter(root, id);
  if (!o.words?.trim()) throw new UserError('--words is required: the human\'s words, verbatim');
  const dir = heroDir(root, id);
  const p = join(dir, 'inbox', `${qid}.yaml`);
  const q = readRecord(p, 'inbox/1');
  if (q.state !== 'open') throw new UserError(`${qid} is already ${q.state}`);
  const source = o.source ?? currentTurnRef(root, id, sid);
  if (o.withdraw) {
    writeRecord(p, { ...q, state: 'withdrawn', words: o.words, answered_in: source });
    return `${qid} withdrawn.`;
  }
  let answer = o.answer;
  if (q.kind === 'request') answer = o.answer === 'declined' ? 'declined' : 'done';
  else if (!answer || !q.options.some((x: Rec) => x.id === answer)) throw new UserError(`--answer must be one of ${q.options.map((x: Rec) => x.id).join(', ')}`);
  writeRecord(p, { ...q, state: 'answered', answer, words: o.words, answered_in: source });
  if (q.kind === 'request') return `${qid} marked ${answer}.`;
  const chosen = q.options.find((x: Rec) => x.id === answer);
  const did = nextId(join(dir, 'decisions'), 'D', 3);
  writeRecord(join(dir, 'decisions', `${did}.yaml`), { schema: 'decision/1', id: did, title: `${q.title} ${chosen.text}`, words: o.words, source, from: qid, at: now() });
  let extra = '';
  if (qid === 'Q-001') {
    const hp = join(dir, 'hero.yaml');
    const hero = readRecord(hp, 'hero/1');
    const doneWhen = answer === 'a' ? chosen.text : o.words;
    writeRecord(hp, { ...hero, done_when: doneWhen });
    extra = ` done_when is now: ${doneWhen}`;
  }
  return `${qid} answered (${answer}); recorded ${did}.${extra}`;
}

export function cmdDecide(root: string, id: string, o: { title: string; words: string; source?: string }): string {
  checkId(id);
  const sid = requireWriter(root, id);
  if (!o.words?.trim()) throw new UserError('--words is required: the human\'s words, verbatim');
  const dir = join(heroDir(root, id), 'decisions');
  const did = nextId(dir, 'D', 3);
  writeRecord(join(dir, `${did}.yaml`), { schema: 'decision/1', id: did, title: o.title, words: o.words, source: o.source ?? currentTurnRef(root, id, sid), from: null, at: now() });
  return `Recorded ${did}: ${o.title}`;
}

// ---------- put ----------

export function cmdPut(root: string, path: string, json: string): string {
  const abs = resolve(root, path);
  const r = relative(root, abs).split(/[\\/]/);
  if (r[0] !== 'missions' || !r[1] || r.length < 3) throw new UserError('put writes only inside missions/<id>/');
  const id = checkId(r[1]);
  requireWriter(root, id);
  if (!abs.endsWith('.yaml')) throw new UserError('put writes .yaml records only');
  const protectedNames = ['lease.yaml', 'hero.yaml'];
  if (r.length === 3 && protectedNames.includes(r[2])) throw new UserError(`${r[2]} is written by the CLI itself`);
  if (r[2] === 'journal' || r[2] === 'inbox' || r[2] === 'decisions' || r.includes('receipts')) throw new UserError(`${r[2] === 'work' ? 'receipts' : r[2]} records are written by their own commands (turn, ask, answer, decide, check)`);
  let rec: Rec;
  try {
    rec = JSON.parse(json);
  } catch (e) {
    throw new UserError(`the record is not valid JSON: ${(e as Error).message}`);
  }
  writeRecord(abs, rec);
  return `Wrote ${relative(root, abs)} (${rec.schema}).`;
}

// ---------- flush ----------

export function cmdFlush(root: string, id: string | undefined, o: { ifOpen?: boolean } = {}): string {
  const l = readLocal(root);
  id = id ?? l.session?.hero;
  if (!id) {
    if (o.ifOpen) return '';
    throw new UserError('no open hero session in this checkout; name the hero: node tools/hero-factory.ts flush <id>');
  }
  const sid = ourSession(root, id);
  if (!sid) {
    if (o.ifOpen) return '';
    throw new UserError(`this checkout holds no lease on ${id}; nothing to flush`);
  }
  const dir = heroDir(root, id);
  const p = join(dir, 'journal', `${sid}.yaml`);
  const s = readRecord(p, 'session/1');
  const at = now();
  writeRecord(p, { ...s, ended: at, closed_as: 'flushed' });
  const lease = readRecord(join(dir, 'lease.yaml'), 'lease/1');
  writeRecord(join(dir, 'lease.yaml'), { ...lease, released: at });
  const res = commitTurn(root, id, `hero ${id}: flush ${sid}`);
  const l2 = readLocal(root);
  l2.session = null;
  writeLocal(root, l2);
  return `Flushed ${sid} and released the lease. ${res} Start fresh with: ${skillName(root)} ${id}`;
}

// ---------- list ----------

export function cmdList(root: string): string {
  const fp = g.fetchHeroes(root);
  const tip = g.heroesTip(root);
  const ids = new Set([...g.listHeroesOn(root, tip), ...(isDir(join(root, 'missions')) ? readdirSync(join(root, 'missions')).filter((d) => HERO_ID.test(d) && existsSync(join(root, 'missions', d, 'hero.yaml'))) : [])]);
  if (!ids.size) return `No heroes yet. Start one with: node tools/hero-factory.ts new <id> "<mission>" --done-when "<proposal>"`;
  const lines = [...ids].sort().map((id) => {
    let status = '';
    const hp = join(heroDir(root, id), 'hero.yaml');
    if (existsSync(hp)) status = readRecord(hp, 'hero/1').status;
    else if (tip) {
      const txt = g.git(root, ['show', `${tip}:missions/${id}/hero.yaml`]).stdout;
      status = (txt.match(/^status: (\w+)/m) ?? [])[1] ?? '';
    }
    // who holds the lease, from the branch (or the local copy)
    const lt = tip ? g.git(root, ['show', `${tip}:missions/${id}/lease.yaml`]).stdout : '';
    const lease = lt ? (parseYaml(lt) as Rec) : tryRead(join(heroDir(root, id), 'lease.yaml'), 'lease/1');
    const held = lease && leaseLive(lease) ? `; ${lease.session} holds the lease until ${lease.expires}` : '';
    return `- ${id}${status ? ` (${status}${held})` : held ? ` (${held.slice(2)})` : ''}`;
  });
  if (fp && fp !== 'offline') lines.push(`(could not fetch ${g.HEROES()}: ${fp})`);
  return lines.join('\n');
}

/** Save the hero's reply to the human on the session's latest turn, and push it. The Stop hook
 *  calls this, so what the hero said in chat is in the record, not only in the transcript. */
export function recordReply(root: string, id: string, sid: string, text: string): boolean {
  const p = join(heroDir(root, id), 'journal', `${sid}.yaml`);
  const s = tryRead(p, 'session/1');
  if (!s?.turns.length || !text.trim()) return false;
  const t = s.turns[s.turns.length - 1];
  const reply = text.trim().length > 6000 ? text.trim().slice(0, 6000) + ' …' : text.trim();
  if (t.replied === reply) return false;
  t.replied = reply;
  writeRecord(p, s);
  g.fetchHeroes(root);
  let c: g.CommitResult;
  try {
    c = g.commitHero(root, id, `hero ${id}: ${sid} turn ${t.n} reply`, leaseGuard(root, id, sid));
  } catch (e) {
    if (e instanceof UserError) return false; // another session holds the lease: keep the reply local
    throw e;
  }
  const l = readLocal(root);
  (l.synced ??= {})[id] = c.tree;
  writeLocal(root, l);
  return true;
}

export function lastTurnAt(root: string, id: string, sid: string): string | null {
  const s = tryRead(join(heroDir(root, id), 'journal', `${sid}.yaml`), 'session/1');
  if (!s) return null;
  return s.turns.length ? s.turns[s.turns.length - 1].at : null;
}
