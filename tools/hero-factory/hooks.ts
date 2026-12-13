// Claude Code hook handlers, run as `hero-factory hook <event>` from .claude/settings.json.
// Each reads the hook's JSON on stdin and answers in the form that event expects.
import { readSettings } from './settings.ts';
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { cmdFlush, lastTurnAt, ourSession, readLocal, recordReply, writeLocal } from './hero.ts';
import { findTaskInText, receiptStatus } from './receipts.ts';
import { now, skillName } from './util.ts';

export interface HookOut {
  out: string;
  code: number;
}

const allow: HookOut = { out: '', code: 0 };

/** True when this hook call comes from another Claude Code session than the one bound to the hero. */
function foreign(l: ReturnType<typeof readLocal>, input: Record<string, any>): boolean {
  const bound = l.session?.claude;
  return !!bound && typeof input.session_id === 'string' && bound !== input.session_id;
}

export function hookPrompt(root: string, input: Record<string, any> = {}): HookOut {
  const l = readLocal(root);
  if (foreign(l, input)) return allow;
  l.last_prompt = now();
  writeLocal(root, l);
  return allow;
}

/** Stop: block once if the open hero session has no turn since the last prompt; save the reply on
 *  the turn; nudge a flush near 30%. */
export function hookStop(root: string, input: Record<string, any>): HookOut {
  let l = readLocal(root);
  const s = l.session;
  if (!s || !ourSession(root, s.hero)) return allow;
  if (foreign(l, input)) return allow; // another Claude session in this folder: not the hero's stop
  if (!s.claude && typeof input.session_id === 'string') {
    s.claude = input.session_id; // the first stop binds the hero to the Claude session running it
    writeLocal(root, l);
  }
  const last = lastTurnAt(root, s.hero, s.id);
  if (l.last_prompt && (!last || Date.parse(last) < Date.parse(l.last_prompt))) {
    if (input.stop_hook_active) return allow; // blocked once already
    return block(`Hero ${s.hero} (${s.id}) has no turn recorded for the human's last message. Record it before you finish: node tools/hero-factory.ts turn ${s.hero} --asked "..." --did "..." --next "..."`);
  }
  const reply = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : lastReply(input.transcript_path);
  if (reply && recordReply(root, s.hero, s.id, reply)) l = readLocal(root);
  const used = contextTokens(input.transcript_path);
  const limit = flushAt();
  const grown = used ? used.tokens - used.start : 0;
  if (used && grown >= limit && l.nudged?.[s.id] !== 'flush') {
    l.nudged = { ...(l.nudged ?? {}), [s.id]: 'flush' };
    writeLocal(root, l);
    return block(`The context has grown by about ${Math.round(grown / 1000)}k tokens since this session started${used.rough ? ' (rough estimate)' : ''}, past the flush point (${Math.round(limit / 1000)}k, 30% of the window). Finish the current step, rewrite missions/${s.hero}/brief.md, record the turn, run node tools/hero-factory.ts flush ${s.hero}, and tell the human to start a fresh session with: ${skillName(root)} ${s.hero}`);
  }
  return allow;
}

function block(reason: string): HookOut {
  return { out: JSON.stringify({ decision: 'block', reason }), code: 0 };
}

/** The text of the newest assistant message in the transcript (the reply the human sees). */
export function lastReply(transcript?: string): string | null {
  if (!transcript || !existsSync(transcript)) return null;
  const size = statSync(transcript).size;
  const want = Math.min(size, 512 * 1024);
  const buf = Buffer.alloc(want);
  const fd = openSync(transcript, 'r');
  try {
    readSync(fd, buf, 0, want, size - want);
  } finally {
    closeSync(fd);
  }
  for (const line of buf.toString('utf8').split('\n').reverse()) {
    if (!line.includes('"assistant"')) continue;
    try {
      const e = JSON.parse(line);
      if (e?.type !== 'assistant' || e.isSidechain) continue;
      const text = (e.message?.content ?? []).filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n').trim();
      if (text) return text;
    } catch {
      /* a partial first line */
    }
  }
  return null;
}

/** The flush point in tokens: HERO_FACTORY_FLUSH_TOKENS, else 30% of HERO_FACTORY_CONTEXT_TOKENS (default 200k). */
export function flushAt(): number {
  if (process.env.HERO_FACTORY_FLUSH_TOKENS) return Number(process.env.HERO_FACTORY_FLUSH_TOKENS);
  return Math.round(0.3 * Number(process.env.HERO_FACTORY_CONTEXT_TOKENS ?? 200_000));
}

/**
 * How full the context is, and how full it was at the start. No hook input reports it, so read the
 * transcript: an assistant entry's usage (input plus cache reads and writes) is the size of the
 * context it was given. The first one is the session's fixed start (system prompt, tools, project
 * files), which can be a large share of the window before any work; the flush point counts growth
 * from there. Without usage, fall back to the transcript's size in bytes / 8 as a rough proxy.
 */
export function contextTokens(transcript?: string): { tokens: number; start: number; rough: boolean } | null {
  if (!transcript || !existsSync(transcript)) return null;
  const size = statSync(transcript).size;
  const chunk = (from: number, len: number) => {
    const buf = Buffer.alloc(len);
    const fd = openSync(transcript, 'r');
    try {
      readSync(fd, buf, 0, len, from);
    } finally {
      closeSync(fd);
    }
    return buf.toString('utf8').split('\n');
  };
  const usage = (line: string): number | null => {
    if (!line.includes('"usage"')) return null;
    try {
      const u = JSON.parse(line)?.message?.usage;
      if (u && typeof u.input_tokens === 'number') return u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
    } catch {
      /* a line cut by the chunk */
    }
    return null;
  };
  const want = Math.min(size, 512 * 1024);
  let tokens: number | null = null;
  for (const line of chunk(size - want, want).reverse()) if ((tokens = usage(line)) !== null) break;
  if (tokens === null) return { tokens: Math.round(size / 8), start: 0, rough: true };
  let start: number | null = null;
  for (const line of chunk(0, want)) if ((start = usage(line)) !== null) break;
  return { tokens, start: start ?? 0, rough: false };
}

/** Model families compared loosely: "fable" matches claude-fable-5-2, "opus" matches claude-opus-5-5. */
const sameModel = (a: string, b: string) => {
  const fam = (s: string) => ['fable', 'opus', 'sonnet', 'haiku'].find((f) => s.toLowerCase().includes(f)) ?? s.toLowerCase().trim();
  return fam(a) === fam(b);
};

/**
 * PreToolUse on Agent: each role runs on its model from hero-factory.yaml; a writer needs a current
 * spec receipt; a reviewer a current execute receipt.
 */
export function hookPreAgent(root: string, input: Record<string, any>): HookOut {
  const ti = input.tool_input ?? {};
  const type = String(ti.subagent_type ?? '');
  if (type !== 'writer' && type !== 'reviewer' && type !== 'researcher') return allow;
  if (!activeHero(root)) return allow; // an ordinary session may use these agents freely
  const models = readSettings(root).models;
  const want = type === 'writer' ? [models.writer, models.fixer] : [models[type]];
  const given = typeof ti.model === 'string' ? ti.model : '';
  if (!given || !want.some((m) => sameModel(given, m))) {
    const say = type === 'writer' && models.writer !== models.fixer ? `"${models.writer}" (or "${models.fixer}" in the fix stage)` : `"${want[0]}"`;
    return deny(`${given ? `A ${type} runs on ${say} here, not "${given}"` : `Pass the ${type}'s model on the call: model: ${say}`} (hero-factory.yaml models; the human can change it there).`);
  }
  if (type === 'researcher') return allow;
  const prompt = String(ti.prompt ?? '');
  const wd = findTaskInText(root, prompt);
  if (!wd) return deny(`A ${type} works on one task: name its folder in the prompt (missions/<id>/work/<task>/spec.yaml), so the receipt can be checked.`);
  const stage = type === 'writer' ? 'spec' : 'execute';
  let st: ReturnType<typeof receiptStatus>;
  try {
    st = receiptStatus(root, wd, stage);
  } catch (e) {
    return deny(`Cannot check the ${stage} receipt for ${wd.slice(root.length + 1)}: ${(e as Error).message}`); // e.g. git failed
  }
  if (st.current) return allow;
  const run = /\brun\b/.test(st.why) ? '' : ` Run the check first (node tools/hero-factory.ts check ${stage} --task ${wd.slice(root.length + 1)}).`;
  return deny(`No current ${stage} receipt for ${wd.slice(root.length + 1)}: ${st.why}.${run}`);
}

/** The hero holding the lease in this clone, or null. Hero-only rules apply only while there is one. */
export function activeHero(root: string): string | null {
  const l = readLocal(root);
  return l.session && ourSession(root, l.session.hero) ? l.session.hero : null;
}

/** Commands a hero leaves to the human. Ordinary sessions in the repo aren't held to these. */
export const HERO_DENY: { re: RegExp; what: string }[] = [
  { re: /^git\s+push\b.*\s(--force(-with-lease)?|-f)(=|\s|$)/, what: 'force-pushing' },
  { re: /^git\s+push\b.*\s\+\S/, what: 'force-pushing' },
  { re: /^git\s+push\b.*\s(--delete|-d)(\s|$)/, what: 'deleting a branch' },
  { re: /^git\s+push\b.*\s:\S/, what: 'deleting a branch' },
  { re: /^git\s+push\b.*\s(\S*:)?(refs\/heads\/)?(main|master)(\s|$)/, what: 'pushing to main' },
  { re: /^git\s+branch\b.*\s(-D|--delete\s+--force|--force\s+--delete)(\s|$)/, what: 'deleting a branch' },
  { re: /^git\s+reset\b.*\s--hard(\s|$)/, what: 'git reset --hard' },
  { re: /^gh\s+pr\s+(create|merge)\b/, what: 'gh pr create or merge (a hero opens pull requests with hero-factory pr, and never merges)' },
  { re: /^gh\s+api\b.*\/pulls\/\d+\/merge\b/, what: 'merging a pull request' },
  { re: /^gh\s+repo\s+delete\b/, what: 'deleting a repository' },
  { re: /^npm\s+publish\b/, what: 'publishing to npm' },
];

/** Which hero-only rule a shell command breaks, if any. Each part of a compound command is checked. */
export function heroDenied(command: string): string | null {
  for (let part of command.split(/&&|\|\||[;|\n]/)) {
    part = part.trim().replace(/^(\w+=\S*\s+)+/, '').replace(/^(sudo|command|exec)\s+/, '');
    const hit = HERO_DENY.find((d) => d.re.test(part));
    if (hit) return hit.what;
  }
  return null;
}

/** PreToolUse(Bash): while a hero runs in this clone, refuse the acts that are the human's. */
export function hookPreBash(root: string, input: Record<string, any>): HookOut {
  const hero = activeHero(root);
  if (!hero) return allow;
  const what = heroDenied(String(input.tool_input?.command ?? ''));
  if (!what) return allow;
  return deny(`Hero ${hero} is running in this clone, and ${what} is the human's to do. Ask in chat, or file a request: node tools/hero-factory.ts ask ${hero} --kind request ...`);
}

function deny(reason: string): HookOut {
  return { out: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }), code: 0 };
}

export function hookSessionEnd(root: string, input: Record<string, any> = {}): HookOut {
  if (foreign(readLocal(root), input)) return allow;
  try {
    cmdFlush(root, undefined, { ifOpen: true });
    return allow;
  } catch {
    return allow; // best effort: the last turn is already pushed
  }
}

export function readStdin(): Record<string, any> {
  try {
    const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs');
    const t = fs.readFileSync(0, 'utf8');
    return t.trim() ? JSON.parse(t) : {};
  } catch {
    return {};
  }
}

export function runHook(root: string, event: string): HookOut {
  // for the git hooks: prints the hero holding the lease here and exits 0, else exits 1 (reads no stdin)
  if (event === 'active') {
    const hero = activeHero(root);
    return hero ? { out: hero, code: 0 } : { out: '', code: 1 };
  }
  const input = readStdin();
  const log = process.env.HERO_FACTORY_HOOK_LOG;
  if (log) {
    // debugging aid: append each hook's input, one JSON line per call
    const fs = process.getBuiltinModule('node:fs') as typeof import('node:fs');
    fs.appendFileSync(log, JSON.stringify({ at: now(), event, input }) + '\n');
  }
  switch (event) {
    case 'prompt':
      return hookPrompt(root, input);
    case 'stop':
      return hookStop(root, input);
    case 'pre-agent':
      return hookPreAgent(root, input);
    case 'pre-bash':
      return hookPreBash(root, input);
    case 'session-end':
      return hookSessionEnd(root, input);
  }
  return { out: '', code: 0 };
}
