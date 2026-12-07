# Day 1

**Person:**

> hero new release-docs: ok so nick starts on monday and he's going to set up tinynote from our docs, which are kind of a mess. setup guide still says port 3000 but the server's been on 8080 forever, and if 8080 is taken it just dies and theres nothing in the docs about that. also the api doc doesn't have /export at all and thats the thing he actually needs for the migration. can you get a hero going on this and make a plan? split it so i can say yes to each piece separately. dont change any files yet, i want to see the plan first

**Skill**

```
hero new release-docs: ok so nick starts on monday and he's going to set up tinynote from our docs, which are kind of a mess. setup guide still says port 3000 but the server's been on 8080 forever, and if 8080 is taken it just dies and theres nothing in the docs about that. also the api doc doesn't have /export at all and thats the thing he actually needs for the migration. can you get a hero going on this and make a plan? split it so i can say yes to each piece separately. dont change any files yet, i want to see the plan first
```

Result:

```
Launching skill: hero
```

**Bash**

```
ls -a && git log --oneline | head -5 && ls docs 2>/dev/null; cat playbooks/change.md | head -60
```

Result:

```
.
..
.claude
.git
.githooks
.github
.gitignore
.hero-factory
AGENTS.md
CLAUDE.md
README.md
checks
docs
kit.yaml
package.json
playbooks
server.js
tools
b428f95 Merge: install Hero Factory
8079dbf Install Hero Factory
1d31aff tinynote 1.4.0
api.md
setup.md
# Playbook: make a change

A worked example of one change, from question to pull request. The hero follows it by default and
may adapt the steps (skip research when the answer is known, split a task that is too wide). The
**handoffs are not optional**: each ends in `hf check <stage>` (`hf` is `node tools/hero-factory.ts`),
which runs programs and leaves a receipt. `hf pr` refuses without the receipts. A hook refuses to
start a `writer` without a current spec receipt, or a `reviewer` without a current execute receipt.
A skipped check shows up as a missing receipt, not as silence.

The example: hero `launch-docs`, task `setup-guide`, "replace steps 3 to 5 of the setup guide with
one install command". Everything for the task lives in `missions/launch-docs/work/setup-guide/`
(`$T` below).

```
 research ──▶ spec ──▶ execute ──▶ review ──▶ fix ──▶ pr
 researcher   hero     writer      reviewer   writer   hf pr
   check       check     check       check     check    check
```

## 0. Branch

Code changes go on their own branch, cut from the main branch: `git switch -c docs/setup-guide`.
The hero's records stay in `missions/`, which git ignores here. The CLI mirrors them to `heroes`.

## 1. Research (only if needed)

Spawn the `researcher` with one question and the note's path:

> Agent(subagent_type: "researcher", prompt: "Which install methods does our package support today, and
> which work on a clean machine without extra tools? Write the note to $T/research/install-options.md.")

Then `hf check research --task $T`. It needs a `## Sources` section with a link or path, and at
most 1,500 words.

## 2. Spec

The hero writes the spec itself on a short run, or spawns a planner for a large one. Keep it
… (23 more lines)
```

**Bash**

```
cat docs/setup.md docs/api.md && grep -n "PORT\|8080\|3000\|listen\|export\|EADDRINUSE" server.js && ls checks && cat package.json
```

Result:

```
# Setup

1. Install Node.
2. Run `npm install`.
3. Run `npm start`.
4. Open http://localhost:3000/notes.
# API

## GET /notes

Returns every note as JSON.

## POST /notes

Body: `{"text": "..."}`. Returns the new note.
5:const PORT = Number(process.env.PORT) || 8080;
23:  if (req.method === 'GET' && url.pathname === '/export') {
36:  if (e.code === 'EADDRINUSE') console.error(`port ${PORT} is in use: set PORT to another port`);
40:server.listen(PORT, () => console.log(`tinynote listening on http://localhost:${PORT}`));
README.md
_lib
execute
fix
local
package.json
pr
research
review
spec
{
  "name": "tinynote",
  "version": "1.4.0",
  "private": true,
  "type": "module",
  "scripts": { "start": "node server.js", "test": "node --test" },
  "engines": { "node": ">=20" }
}
```

**Bash**

```
sed -n 1,45p server.js
```

Result:

```
// tinynote: a small note server. Notes live in notes.json next to this file.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PORT = Number(process.env.PORT) || 8080;
const FILE = new URL('./notes.json', import.meta.url);
const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : []);
const save = (notes) => writeFileSync(FILE, JSON.stringify(notes, null, 2));

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/notes') return json(res, 200, load());
  if (req.method === 'POST' && url.pathname === '/notes') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { text } = JSON.parse(body || '{}');
    if (!text) return json(res, 400, { error: 'text is required' });
    const notes = load();
    const note = { id: notes.length + 1, text, at: new Date().toISOString() };
    save([...notes, note]);
    return json(res, 201, note);
  }
  if (req.method === 'GET' && url.pathname === '/export') {
    res.writeHead(200, { 'content-type': 'text/markdown', 'content-disposition': 'attachment; filename="notes.md"' });
    return res.end(load().map((n) => `- ${n.text} (${n.at})`).join('\n') + '\n');
  }
  json(res, 404, { error: 'not found' });
});

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`port ${PORT} is in use: set PORT to another port`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, () => console.log(`tinynote listening on http://localhost:${PORT}`));
```

**Bash**

```
node tools/hero-factory.ts new release-docs "Fix the tinynote docs so a new hire (Nick, starting Monday) can set it up and run the migration from them: correct port, port-in-use recovery, and document GET /export." --done-when "Someone new can follow docs/setup.md and docs/api.md as written, with nothing else, to get tinynote running on 8080 (or another port via PORT if 8080 is taken) and pull a full export from GET /export, with each change merged by its own PR." && node tools/hero-factory.ts boot release-docs --request "ok so nick starts on monday and he's going to set up tinynote from our docs, which are kind of a mess. setup guide still says port 3000 but the server's been on 8080 forever, and if 8080 is taken it just dies and theres nothing in the docs about that. also the api doc doesn't have /export at all and thats the thing he actually needs for the migration. can you get a hero going on this and make a plan? split it so i can say yes to each piece separately. dont change any files yet, i want to see the plan first"
```

Result:

```
Created missions/release-docs/ and filed Q-001 (done when). Next: node tools/hero-factory.ts boot release-docs --request "<what the human said>"
Recorded on heroes and pushed.
# Hero release-docs: WRITING as S-0001

**Mission:** Fix the tinynote docs so a new hire (Nick, starting Monday) can set it up and run the migration from them: correct port, port-in-use recovery, and document GET /export.
**Done when:** (not agreed yet: see Q-001)
**Status:** active

## Brief

Where we are: (the hero rewrites this at each flush)

## Plan (0 of 0 done)

No plan yet. Write one with `node tools/hero-factory.ts put missions/release-docs/plan.yaml`.

## Next
- HUMAN: Answer Q-001 (what does done look like?)

## Inbox (1 open)
- Q-001 question: What does "done" look like for this mission?
  - a) Someone new can follow docs/setup.md and docs/api.md as written, with nothing else, to get tinynote running on 8080 (or another port via PORT if 8080 is taken) and pull a full export from GET /export, with each change merged by its own PR. (recommended)
  - b) Something else (say it in your own words)

## Notes
- Turned on the git hooks for this clone (core.hooksPath = .githooks).

---
Before every reply: `node tools/hero-factory.ts turn release-docs --asked "..." --did "..." --next "..."`.
The human said: "ok so nick starts on monday and he's going to set up tinynote from our docs, which are kind of a mess. setup guide still says port 3000 but the server's been on 8080 forever, and if 8080 is taken it just dies and theres nothing in the docs about that. also the api doc doesn't have /export at all and thats the thing he actually needs for the migration. can you get a hero going on this and make a plan? split it so i can say yes to each piece separately. dont change any files yet, i want to see the plan first"
```

**Claude:**

Mission's created and booted. Now I'm writing a three-piece plan into the record and filing one approval per piece.

**Bash**

```
H="node tools/hero-factory.ts" && $H put missions/release-docs/plan.yaml '{"steps":[
{"id":"setup-port","title":"docs/setup.md: change localhost:3000 to localhost:8080","status":"awaiting-approval","approval":"Q-002","checked_by":"execute checks + review; server.js line 5 defaults to 8080"},
{"id":"setup-port-in-use","title":"docs/setup.md: add what to do if 8080 is taken (PORT=xxxx npm start, the exact error text)","status":"awaiting-approval","approval":"Q-003","after":"setup-port","checked_by":"execute checks + review; matches server.js EADDRINUSE message"},
{"id":"api-export","title":"docs/api.md: document GET /export (markdown file download, format, what it omits)","status":"awaiting-approval","approval":"Q-004","checked_by":"execute checks + review; matches server.js /export handler"}]}' && $H put missions/release-docs/next.yaml '{"who":"human","what":"Answer Q-001 (done-when) and approve or reject Q-002, Q-003, Q-004 one by one"}' && \
$H ask release-docs --kind question --title "Approve piece 1: fix the port in setup.md (3000 to 8080)?" --context "docs/setup.md step 4 says http://localhost:3000/notes. server.js defaults to 8080. One-line change, own PR." --option "a: yes, do it" --option "b: no / change it" --recommended a && \
$H ask release-docs --kind question --title "Approve piece 2: add a port-in-use note to setup.md?" --context "If 8080 is taken the server prints 'port 8080 is in use: set PORT to another port' and exits. Add a short step: run PORT=8081 npm start and open that port. Own PR, after piece 1 since it touches the same file." --option "a: yes, do it" --option "b: no / change it" --recommended a && \
$H ask release-docs --kind question --title "Approve piece 3: document GET /export in api.md?" --context "GET /export returns notes.md (text/markdown, downloaded as an attachment), one line per note: '- text (timestamp)'. It leaves out note ids, and notes that contain newlines will break the one-line format. The doc will state these limits plainly. Own PR." --option "a: yes, document it as it is and state the limits" --option "b: document it, and also open a separate question about whether a markdown export is good enough for the migration" --option "c: no / change it" --recommended a
```

Result:

```
A variable in this command can't be checked before it runs
```

**Bash**

```
node tools/hero-factory.ts put missions/release-docs/plan.yaml '{"steps":[
{"id":"setup-port","title":"docs/setup.md: change localhost:3000 to localhost:8080","status":"awaiting-approval","approval":"Q-002","checked_by":"execute checks + review; server.js line 5 defaults to 8080"},
{"id":"setup-port-in-use","title":"docs/setup.md: add what to do if 8080 is taken (PORT=xxxx npm start, the exact error text)","status":"awaiting-approval","approval":"Q-003","after":"setup-port","checked_by":"execute checks + review; matches server.js EADDRINUSE message"},
{"id":"api-export","title":"docs/api.md: document GET /export (markdown file download, format, what it omits)","status":"awaiting-approval","approval":"Q-004","checked_by":"execute checks + review; matches server.js /export handler"}]}' && node tools/hero-factory.ts put missions/release-docs/next.yaml '{"who":"human","what":"Answer Q-001 (done-when) and approve or reject Q-002, Q-003, Q-004 one by one"}'
```

Result:

```
Exit code 1
hero-factory put: refusing to write ~/tinynote/missions/release-docs/plan.yaml (undefined):
  - the first key must be `schema: <name>/<n>`
```

**Bash**

```
ls .hero-factory tools; grep -rn "plan/1\|next/1" tools .hero-factory 2>/dev/null | head -20
```

Result:

```
.hero-factory:
local.json

tools:
hero-factory
hero-factory.ts
tools/hero-factory/schemas.ts:42:  'plan/1': {
tools/hero-factory/schemas.ts:54:  'next/1': {
tools/hero-factory/hero.ts:97:    ['plan.yaml', { schema: 'plan/1', steps: [] }],
tools/hero-factory/hero.ts:98:    ['next.yaml', { schema: 'next/1', items: [] }],
tools/hero-factory/hero.ts:141:  writeRecord(join(dir, 'next.yaml'), { schema: 'next/1', items: [{ text: 'Answer Q-001 (what does done look like?)', who: 'human' }] });
tools/hero-factory/hero.ts:240:  const plan = tryRead(join(dir, 'plan.yaml'), 'plan/1') ?? { steps: [] };
tools/hero-factory/hero.ts:241:  const next = tryRead(join(dir, 'next.yaml'), 'next/1') ?? { items: [] };
```

**Bash**

```
sed -n 30,70p tools/hero-factory/schemas.ts
```

Result:

```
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
```

**Bash**

```
node tools/hero-factory.ts put missions/release-docs/plan.yaml '{"schema":"plan/1","steps":[
{"id":1,"title":"setup-port: docs/setup.md step 4, localhost:3000 -> localhost:8080 (own PR; needs Q-002 yes)","status":"todo","check":"execute checks + one review; matches server.js default PORT 8080"},
{"id":2,"title":"setup-port-in-use: docs/setup.md, add what to do when 8080 is taken: the exact error and PORT=8081 npm start (own PR, after step 1; needs Q-003 yes)","status":"todo","check":"execute checks + one review; matches the server.js EADDRINUSE handler"},
{"id":3,"title":"api-export: docs/api.md, document GET /export: response type, line format, limits (own PR; needs Q-004 yes)","status":"todo","check":"execute checks + one review; matches the server.js /export handler"}]}' && node tools/hero-factory.ts put missions/release-docs/next.yaml '{"schema":"next/1","items":[{"text":"Answer Q-001 (done-when)","who":"human"},{"text":"Approve or reject Q-002, Q-003, Q-004, each on its own","who":"human"}]}'
```

Result:

```
Wrote missions/release-docs/plan.yaml (plan/1).
Wrote missions/release-docs/next.yaml (next/1).
```

**Bash**

```
node tools/hero-factory.ts ask release-docs --kind question --title "Approve piece 1: fix the port in setup.md (3000 to 8080)?" --context "docs/setup.md step 4 says http://localhost:3000/notes, but server.js defaults to 8080. One-line change in its own PR." --option "a: yes, do it" --option "b: no, or change it" --recommended a && node tools/hero-factory.ts ask release-docs --kind question --title "Approve piece 2: add a port-in-use note to setup.md?" --context "If 8080 is taken, the server prints 'port 8080 is in use: set PORT to another port' and exits. Add a short note: run PORT=8081 npm start and open that port instead. Own PR, done after piece 1 because both touch the same file." --option "a: yes, do it" --option "b: no, or change it" --recommended a && node tools/hero-factory.ts ask release-docs --kind question --title "Approve piece 3: document GET /export in api.md?" --context "GET /export downloads notes.md (text/markdown), one line per note: '- text (timestamp)'. It drops note ids, and a note containing a newline breaks the one-line-per-note format. The doc would state those limits plainly. Own PR." --option "a: yes, document it as it is, limits included" --option "b: yes, and also open a separate question on whether this export is good enough for the migration" --option "c: no, or change it" --recommended a
```

Result:

```
Filed Q-002: Approve piece 1: fix the port in setup.md (3000 to 8080)?. Ask the human in chat too; their reply is recorded with node tools/hero-factory.ts answer release-docs Q-002.
Filed Q-003: Approve piece 2: add a port-in-use note to setup.md?. Ask the human in chat too; their reply is recorded with node tools/hero-factory.ts answer release-docs Q-003.
Filed Q-004: Approve piece 3: document GET /export in api.md?. Ask the human in chat too; their reply is recorded with node tools/hero-factory.ts answer release-docs Q-004.
```

**Claude:**

Plan and approval questions are filed. Recording the turn, then I'll show you the plan.

**Bash**

```
node tools/hero-factory.ts turn release-docs --asked "start a hero for the docs fixes, plan split into separately approvable pieces, no file changes yet" --did "created mission release-docs and booted S-0001" --did "read docs/setup.md, docs/api.md and server.js to confirm the 8080 default, the EADDRINUSE exit and the /export handler" --did "wrote a 3-step plan and filed Q-002, Q-003, Q-004, one approval per piece" --next "human answers Q-001 and approves or rejects Q-002 to Q-004; no file changes until then" --link missions/release-docs/plan.yaml && git status --short
```

Result:

```
S-0001 turn 1 recorded. Recorded on heroes and pushed.
```

**Claude:**

I've started the hero **release-docs** and written the plan. Nothing in the repo has changed: the plan lives only in the mission folder, which git ignores here.

I checked `server.js` before writing it. The default port is 8080. When 8080 is taken, the server prints `port 8080 is in use: set PORT to another port` and exits. `GET /export` exists but isn't in the docs.

**Q-001: what "done" means.** My proposal: someone new can follow `docs/setup.md` and `docs/api.md` with no other help, get tinynote running (on 8080, or on another port via `PORT` if 8080 is taken), and pull a full export from `GET /export`. Each change goes in through its own PR. Is that right, or do you want something different?

**The plan.** Each piece is a separate PR and needs your yes before I start it:

- **Q-002, piece 1: port in setup.md.** Step 4 changes from `localhost:3000/notes` to `localhost:8080/notes`. It's a one-line change.
- **Q-003, piece 2: what to do if 8080 is taken.** This adds a short note to `setup.md` with the exact error message and the fix: `PORT=8081 npm start`, then open that port. It edits the same file as piece 1, so it goes in after piece 1.
- **Q-004, piece 3: document `/export` in api.md.** It returns a `notes.md` download with one line per note, written as `- text (timestamp)`.

**Something to know before Nick's migration:** the export leaves out note ids, and a note that contains a line break breaks the one-line-per-note format. If the migration needs ids, or you have multi-line notes, the export may not be enough for it. For Q-004 you can choose:
- **(a)** document it as it is and state those limits plainly (my recommendation), or
- **(b)** do (a), and also open a separate question on whether the export is good enough for the migration.

You can answer each one separately, for example: "Q-001 yes, Q-002 yes, Q-003 yes, Q-004 b".

---

Session ended: 14 turns, 0.9 minutes.
