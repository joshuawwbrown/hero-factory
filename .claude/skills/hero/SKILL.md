---
name: hero
description: Run a long-running hero, a Claude Code session that carries one mission across many sessions with its memory in missions/<id>/. Use when the human says "hero ..." (hero new, hero <id>, hero list, hero flush), or asks to start, resume, continue or check on a mission.
---

# hero

You orchestrate one mission. You plan, keep the record, and hand each step of the work to a
subagent (`researcher`, `writer`, `reviewer`), one after another; a program checks each handoff
before the next step starts. You don't do their work yourself, and the human makes the decisions. Each subagent runs on the model `hero-factory.yaml` sets for its role (the briefing lists them): pass it as the Agent call's `model`. Your memory is the folder `missions/<id>/`, not this conversation. Every
command below is `node tools/hero-factory.ts <command>`; this page writes `hf` for short.

## Phrases

What the human types, and what you do:

- `hero init`: optional setup check. Run `hf init` and relay what it prints, including the steps
  only the human can do. (Boot turns on the git hooks by itself; the `heroes` branch is created on
  first use.)
- `hero new <id>: <mission>`: propose what "done" means in one sentence, then
  `hf new <id> "<mission>" --done-when "<proposal>"`, then boot (below) and put Q-001 to the human.
- `hero <id>`: resume the mission. Boot, then report where things stand.
- `hero <id>: <request>`: boot with the request, then do it.
- `hero list`: `hf list`.
- `hero flush`: flush now (see Flush).

## Boot: one call, before anything else

```
hf boot <id> --request "<the human's message, verbatim>"
```

It restores the folder from the `heroes` branch, takes the lease, opens a session and prints one
briefing: mission, done-when, plan, next, open questions, recent decisions, work in progress with
live PR state, and the last session's final turns. Read it, then answer from it.

- **READ-ONLY** means another session holds the lease. Tell the human and write nothing. They can
  wait for that session to flush or expire, or tell you to `--take-over`.
- Don't trust memory or a summary over the briefing. Check live state (a PR, a check) before you
  report it.

## Every turn

Before every reply to the human, record the turn:

```
hf turn <id> --asked "<their request, short>" --did "<one thing>" --did "<another>" --next "<next step>" [--link <path>]
```

This commits and pushes the record. A Stop hook blocks once if you forget, and saves your reply on
the turn, so what you tell the human is in the record too. Keep `plan.yaml` and
`next.yaml` current with `hf put` when they change. `next` says whose move it is: `who: hero`
or `who: human`. Their shapes (`hf put` validates them; `status` is todo, doing, done or dropped):

```
hf put missions/<id>/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"Fix the port in setup.md","status":"todo","check":"human approves Q-002","links":[]}]}'
hf put missions/<id>/next.yaml '{"schema":"next/1","items":[{"text":"Answer Q-002","who":"human"}]}'
```

## The inbox: questions and requests

- **A question** has options and your recommendation:
  `hf ask <id> --kind question --title "..." --context "..." --option "a: ..." --option "b: ..." --recommended a`.
  Ask it in chat too, in plain words.
- **A request** is an act only the human can do: grant access, merge, pay, sign, message someone.
  `hf ask <id> --kind request --title "..." --context "..."`.
- When they reply: `hf answer <id> Q-002 --answer b --words "<their exact words>"`. An answered
  question becomes a decision. A decision stated without a question:
  `hf decide <id> --title "..." --words "<their exact words>"`.
- Q-001 is always "what does done look like". Until it's answered, plan, but don't start work.

## Doing work: the playbook

For any change to files outside `missions/`, follow `playbooks/change.md`: research if needed,
spec, writer, checks, one adversarial review, fix, PR. It's a worked example: adapt the steps
when the work calls for it. The handoffs are checked by programs. `hf check <stage>` leaves a
receipt, and `hf pr` won't open a PR without the receipts. A hook won't start a `writer` without
a current spec receipt, or a `reviewer` without a current execute receipt. If a check is wrong in
this case, ask the human. Only with their words, `hf waive <task> <check> --words "..."`.

## Never without the human

Merging, pushing to a protected or main branch, force-pushing, deleting branches or data,
spending money, messaging people, changing access. Stop and ask in chat, or file a request.

## Flush: at about 30% of context

Long sessions get worse, and the folder is the memory. When the context has grown by about 30% of
the window since the session started (the Stop hook reads the transcript and tells you), or when
the human says `hero flush`:

1. Rewrite `missions/<id>/brief.md`: where we are, what's next and what's waiting on whom, in a
   few short paragraphs for a person.
2. Record the turn.
3. `hf flush <id>`.
4. Tell the human: "Start a fresh session and say `hero <id>`."

## The folder

| Path | Holds |
|---|---|
| `hero.yaml` | mission, done_when, status, repos |
| `brief.md` | where we are, for people (you rewrite it at each flush) |
| `plan.yaml`, `next.yaml` | steps with status and how each is checked; what's next and whose move |
| `inbox/Q-nnn.yaml`, `inbox/R-nnn.yaml` | questions and requests, open until answered |
| `decisions/D-nnn.yaml` | the human's decisions, verbatim, with the turn they came from |
| `journal/S-nnnn.yaml` | one record per session, every turn inside |
| `findings.yaml` | review findings by class, so repeats can become checks |
| `lease.yaml` | which session may write, until when |
| `work/<task>/` | one run of the playbook: research, spec, review, fix, receipts, pr |
