# Design

How Hero Factory works and why it is built this way. The [README](../README.md) shows it running;
this page is for someone deciding whether to trust it, change it or build their own.

## The problem

A Claude Code session is good at a task that fits in one context window. Work that spans days
doesn't. The context fills, the session ends, and the next one starts from nothing. Whatever was
decided, tried or half-done lives only in a transcript nobody reads. Long sessions have a second
problem: one agent doing research, writing and reviewing its own work in one context grades its
own homework.

## The idea

A **hero** is a Claude Code session with one mission and a folder for its memory. It is not a
specialist. It plans, keeps the record and hands each piece of work to a **subagent** with a
narrow job: a researcher finds things out, a writer changes files, a reviewer attacks the change.
The human decides anything that matters and does anything that can't be undone.

The **factory** is the kit that makes this repeatable in any repo: a CLI, a skill, three agent
files, a playbook, a set of checks, hooks and a CI workflow. One repo can hold many heroes, one
per mission.

Three choices shape the rest:

1. **Memory is files in git, not context.** Every turn is written down and pushed before the hero
   replies, so ending a session, on purpose or not, costs at most one turn.
2. **Programs check the handoffs.** Prompts ask an agent to behave; checks find out whether it
   did. Each handoff ends in a check that writes a receipt, and the pull request is refused without
   them.
3. **The human's words are the record.** Questions go to an inbox with options and a
   recommendation. Answers are stored verbatim with the turn they came from. An inference is
   never filed as a decision.

## The hero's folder

`missions/<id>/` holds everything the hero knows:

| File | What it is |
|---|---|
| `hero.yaml` | mission, what "done" means (agreed with the human as the first question), status |
| `brief.md` | where things stand, in prose, for people; rewritten at each flush |
| `plan.yaml` | steps, each with its status and how it will be checked |
| `next.yaml` | the next moves, and whose move each one is |
| `inbox/Q-nnn.yaml`, `inbox/R-nnn.yaml` | open questions (options, a recommendation) and requests (acts only the human can do) |
| `decisions/D-nnn.yaml` | the human's decisions, verbatim, with their source |
| `journal/S-nnnn.yaml` | one file per session, one entry per turn: what was asked, what was done, what's next, and the hero's reply |
| `findings.yaml` | review findings by class, so a recurring class can become a check |
| `lease.yaml` | which session may write, until when |
| `work/<task>/` | one run of the playbook: research notes, spec, review, fix, receipts, PR record |

Records are YAML with a schema name (`schema: plan/1`). Agents write them only through the CLI,
which validates them, so a malformed record is refused when it's written, not discovered later.
`brief.md` and research notes are Markdown because people read them.

## Where the folder lives: the `heroes` branch

The hero's records change every turn. Code changes go through pull requests. Mixing the two
would put a commit on every branch for every turn, and conflicts between the record and the code.

So they are kept apart. `missions/` is ignored on code branches. The CLI mirrors the folder to a
separate branch, `heroes`, which holds only `missions/` and is never merged anywhere. It writes
with git plumbing and a private index, so the working tree and the current branch are never
touched. A rejected push (another session wrote first) is retried on top of the new tip. `boot`
restores the folder from `heroes` on any clone, which is how a fresh cloud session finds
yesterday's work.

`main` stays the product plus the kit. Kit updates arrive as a pull request into `main`. The
hero's history is `git log heroes`.

## Sessions, the lease and turns

- **boot** is one command and the first thing a hero does. It restores the folder, takes a 30-minute
  lease, opens a session record and prints a briefing: mission, plan, open questions, recent
  decisions, and the previous session's last turns. If another live session holds the lease, the
  briefing says READ-ONLY and the hero writes nothing. A lease that ran out marks its session
  abandoned.
- **turn** comes before every reply. It appends to the journal, renews the lease, commits and
  pushes. When the reply is done, the Stop hook saves its text on that turn, so what the hero told
  the human is in the record and the next briefing shows it. If another session wrote the hero in the meantime, the turn is refused, so two sessions
  never interleave one record.
- **flush** closes the session and releases the lease. A hook nudges it once the context has
  grown by about 30% of the window since the session started (the fixed start, system prompt and
  project files, doesn't count). That leaves room to finish a step, and it keeps the hero working in a context
  small enough to stay sharp. The next session starts fresh with the brief.

## The playbook and its receipts

One change runs through six stages, each ending in a check:

| Stage | Who | Check | Receipt input → output |
|---|---|---|---|
| research | researcher | sources cited, length bound | → notes |
| spec | the hero | schema; at most 10 outputs; instructions under 300 words; references exist | notes → spec |
| execute | writer | only the spec's outputs changed; the spec's own commands pass | spec → diff |
| review | reviewer | schema; every quote appears in the diff | diff → review |
| fix | writer | every finding answered; the execute checks again | review → diff |
| pr | `pr` command | the housekeeping set (secrets, sizes, scratch files, the page...) | diff |

A receipt records the checks that ran, the SHA-256 of the stage's input and output, and the result.
A receipt is current only while those hashes still match, so editing the spec after it was
checked, or changing the code after the review, makes the next stage's gate fail. `pr` needs current
spec, execute and review receipts, plus a fix receipt when the review asked for changes or the diff
moved after it. Its "How it was checked" section is generated from the receipts, the findings and
the fix responses. A skipped check shows up as a missing receipt, not as silence.

The **review** is one round, by one reviewer with fresh context: the spec and the diff, nothing
else. The playbook asks for a different model from the hero's, the strongest available, and for
the pull request to say so when the review was same-model; that part is an instruction, not a gate. Its findings quote the diff, and the review check verifies every quote, so a finding about
code that isn't there is rejected. If the writer can't fix a finding on the second try, it goes to
the human. Panels of reviewers and extra stages were left out on purpose: each adds cost and a place
for agents to agree with each other.

The playbook itself is a worked example, and the hero may adapt it: skip research when the answer
is known, split a task that is too wide. The receipts are the part it can't adapt.

## Checks

A check is a program, in any language, that takes the stage, the task folder, a base ref and the
changed paths, and prints a list of findings. Exit 0 means it ran. A crash, a timeout or output
that isn't a findings list counts as a failure, so a broken check blocks instead of passing.
Waivers exist for a check that is wrong in one case. They need the human's words, which go on the
receipt.

`checks/<stage>/` ships with the kit and is replaced by updates. `checks/local/<stage>/` belongs to
the repo, and updates never touch it. The same `check pr` runs in three places: the git pre-commit
hook (on Claude Code's commits while a hero runs), `pr` itself, and the GitHub Action on every pull
request. So a check holds whether or not the
hero remembers it.

`findings.yaml` keeps review findings by class. When a class recurs, the briefing points it out:
that's a check worth writing, which turns an expensive model's repeated catch into a cheap
program.

## Guards

| Guard | What it does | What it doesn't |
|---|---|---|
| `AGENTS.md` and the skill | tell the hero the rules, including "ask before anything irreversible" | enforce anything |
| PreToolUse hook on `Bash` | while a hero runs in the clone, refuses force pushes, pushes to `main`, deletes, `reset --hard`, merging, `npm publish`, `gh pr create` | catch every spelling of a command, or hold ordinary sessions (on purpose: only heroes are held to these) |
| Stop hook | blocks once when a reply ends with no turn recorded; nudges the flush | run when hooks don't load (see below) |
| PreToolUse hook on `Agent` | refuses a writer without a current spec receipt, a reviewer without a current execute receipt | inspect what the subagent then does |
| git hooks | while a hero runs in the clone, on Claude Code's commits and pushes: pre-commit runs `check pr --staged`, pre-push refuses `main`; the clone's own hooks run first | touch the human's own commits, or apply with hooks turned off |
| GitHub Action | runs `check pr` on every pull request | block a merge unless `main` is protected |
| Branch protection on `main` | the real guard: nothing reaches `main` without a pull request and a passing check | exist unless the human turns it on (`install` lists the step) |

## Where it runs

The kit is installed into each repo a hero works on, rather than kept in one central repo
that reaches out to others. The reason is Claude Code itself: a cloud session with more than one
repository loads no project hooks or permission rules, while a single-repo session does. Installed
per repo, every session is single-repo and every guard loads.

`install` (`npx github:joshuawwbrown/hero-factory install`, which an agent can run) copies the kit-owned paths (listed in `kit.yaml`), merges `.claude/settings.json`
without removing anything, adds the rules to `AGENTS.md` (or to `HERO-FACTORY.md`, imported from
`CLAUDE.md`, when the repo has its own `AGENTS.md`), and never overwrites `checks/local/`. If the
repo has its own `hero` skill, `install --skill <name>` installs the kit's skill under another name.
`update` fetches the upstream kit and opens a pull request with the kit-owned paths replaced and
everything else kept. The `kit-paths` check fails any other change to kit-owned files, so a local
fix either becomes a local check or goes upstream.

The CLI is TypeScript that Node 22.18+ runs without a build step. Its one dependency, a YAML parser,
installs itself beside it on first use. The npm package carries a prebuilt copy for `npx`.

## Claude Code behaviour this relies on

Checked against the Claude Code documentation, and where marked, by running it:

| Behaviour | Status |
|---|---|
| A `PreToolUse` hook with matcher `Agent` sees `subagent_type` and `prompt` in `tool_input`, and can deny with `permissionDecision: "deny"` | documented; observed in a headless run |
| A `Stop` hook can block with `{"decision": "block", "reason": ...}`; `stop_hook_active` marks the retry | documented; observed |
| No hook input reports how full the context is | documented. The flush nudge reads the latest usage from the session transcript, and falls back to the transcript's size in bytes divided by 8. |
| `SessionEnd` fires on clear, resume, logout, prompt-input exit and other exits, and needs an explicit timeout for anything slow | documented. Whether it fires when a cloud session is reclaimed after going idle is not documented, so it is best effort; the last turn is already pushed. |
| A cloud session with several repositories loads no project hooks or permissions | documented; the reason for installing per repo |
| `gh pr create` and other GraphQL-based `gh` commands are refused in cloud sessions | observed; `pr` and `update` use the REST API through `gh api` |
| Headless `claude -p` in an untrusted folder ignores the project's allow rules but still runs its hooks | observed; the README gives the `--allowedTools` flag |
| Permission rules match `Bash(cmd *)` | documented |

## Not in this version

Check baselines (grandfathering existing failures), automatic proposals of new checks from
repeated findings, plugin packaging, a recorded terminal demo (the README uses stills from a real
run), support for agents other than Claude Code.

## Numbers

| What | Value | Set in |
|---|---|---|
| lease | 30 minutes, renewed every turn | `tools/hero-factory/hero.ts` |
| flush nudge | growth of 30% of a 200k-token context since the session's first model call | `HERO_FACTORY_FLUSH_TOKENS` or `HERO_FACTORY_CONTEXT_TOKENS` |
| check timeout | 60 s | `HERO_FACTORY_CHECK_TIMEOUT_MS` |
| models | hero opus, researcher sonnet, writer sonnet, fixer sonnet, reviewer fable | `hero-factory.yaml` `models` |
| linters | what install finds; run at execute, fix and pr | `hero-factory.yaml` `lint` |
| research note | at most 1,500 words, with sources | `checks/research/sources.ts` |
| spec | at most 10 outputs, instructions under 300 words | `checks/spec/spec-shape.ts` |
| review | a warning past 12 findings | `checks/review/review-shape.ts` |
| file size in a PR | 100 KB | `checks/pr/file-size.ts` |
