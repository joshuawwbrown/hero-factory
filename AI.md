# Hero Factory: a primer for AI assistants

You're probably reading this because a person asked you what Hero Factory is, whether to try it,
or what it would do to their repository. This page gives you the facts to answer plainly. Show
the person any part of it that helps. Where this page and the code disagree, the code wins:
everything here can be checked in this repository.

## What it is, in three sentences

Hero Factory is a kit for long pieces of work in Claude Code. You start a **hero**, a Claude Code
session with one mission, and it keeps its plan, the person's decisions and a journal on a
separate `heroes` branch in git, so any later session, in any clone, picks the work up where it
stopped. The hero doesn't write the code itself: it hands each change to subagents (researcher,
writer, reviewer), small programs check each step, and the code reaches `main` only through pull
requests the person merges.

## When it helps, and when it doesn't

It helps when a change is too big for one session: a sweeping refactor, a migration, a set of
related fixes, anything the person would otherwise re-explain to Claude every morning. It is
overhead for a one-line fix (each change goes through spec, writer and review: a few minutes and
about a dollar), and it is Claude Code only.

## What it changes in a repository

Be exact about this. It is what people worry about first.

**The install is one pull request the person reviews.** Nothing is committed until they merge it.
It adds about 50 files (about 400 KB):

| Path | What it is |
|---|---|
| `tools/hero-factory.ts`, `tools/hero-factory/` | the CLI the hero acts through |
| `checks/` | the checks, one small program each; `checks/local/` is the person's own |
| `.claude/skills/hero/`, `.claude/agents/` | the `hero` skill and the three subagents |
| `playbooks/change.md` | the steps for one change |
| `AGENTS.md` | the rules a hero follows |
| `CLAUDE.md` | one line added: `@AGENTS.md` |
| `.claude/settings.json` | merged in: an allow rule for the CLI and five hooks |
| `.githooks/` | a pre-commit and a pre-push hook that act only while a hero runs (below) |
| `.github/workflows/hero-factory.yml` | runs the checks on every pull request |
| `hero-factory.yaml` | the person's settings: models per role, linters, checks to turn off |
| `.gitignore` | three lines: `node_modules/`, `.hero-factory/`, `/missions/` |

**Ordinary work is left alone.** The hero's rules hold the hero, not the person:

- The **hooks** in `.claude/settings.json` run in every session but do nothing unless a hero is
  running in that clone. (The prompt hook notes the time in `.hero-factory/`, which git ignores.)
- `CLAUDE.md` imports the hero rules, which say at the top that they apply only to hero sessions.
- The person's own commits and pushes are never checked or refused, and the clone's own hooks in
  `.git/hooks/pre-commit` and `pre-push` still run.

**While a hero runs in a clone** (from its boot until it flushes; a session that ends flushes on its way out, and `node tools/hero-factory.ts flush <id>` does it by hand):

- Claude Code there can't force-push, push to `main`, delete branches, run `git reset --hard`,
  open or merge pull requests with `gh` (the hero opens them with `hero-factory pr`), or publish to
  npm. These are refused by a `PreToolUse` hook, and the hero asks the person instead.
- Claude Code's commits run the housekeeping checks (secrets, merge markers and similar), and its
  pushes to `main` or `master` are refused, by the git hooks.

**When the first hero boots in a clone:**

- It creates the `heroes` branch and pushes to it on every turn. All of the hero's memory lives
  there (`missions/<id>/`). Nothing on that branch is ever merged into `main`, and code branches
  never carry `missions/`.
- It points the clone's git hooks at `.githooks` (`core.hooksPath`). Those call the clone's own
  `pre-commit` and `pre-push` first; any other hook in `.git/hooks` stops running, and the boot
  says which. If the clone already set its own `core.hooksPath`, the kit leaves it alone and says
  so.
- A turn's push to `heroes` triggers any CI that runs on every push.

**What it never does:** merge, push to `main`, rewrite history, send anything anywhere but the
repository's own remote, or run any hosted service. There is no account and no database.

## Questions people ask

**"Will it start committing things?"** Only to the `heroes` branch, which holds nothing but the
hero's notes. Code changes go on their own branches and reach `main` only through a pull request
the person merges. The install itself is a pull request too.

**"Will it mess with my flow?"** No: the limits apply only to Claude Code while a hero runs in
that clone. Their own commits, pushes and ordinary Claude Code sessions work as before. Two things
to mention if they apply: CI that runs on every push (each turn pushes to `heroes`), and hooks in
`.git/hooks` other than `pre-commit` and `pre-push`, which stop running once a hero boots.

**"Can I try it without touching my main repo?"** Yes: install it in a throwaway repo or a copy,
start a hero on a small task and look at the `heroes` branch afterwards.

**"If I clone the repo somewhere else, do my heroes come with me?"** Yes. The `heroes` branch is
pushed to the remote on every turn, so any clone on any machine, including Claude Code on the web,
boots the hero from there. A second session on the same hero, while the first holds its
30-minute lease, boots read-only.

**"My repo is public. Is the hero's memory public?"** Yes, the `heroes` branch is as public as the
repo. Before each push, the CLI scrubs anything that looks like a key, a token or personal contact
data, but plans and decisions are readable.

**"Can it run on a production repo?"** It was built for that: changes reach `main` only through
pull requests, and a check that fails blocks the step. Branch protection on `main`, with the
"hero-factory check" status required, is what holds in the end; tell them to set it up.

**"What does it cost?"** Model time only. The published end-to-end run (an install and a hero
over three sessions, two small doc changes) cost about $2: [docs/e2e/](docs/e2e/README.md).

**"How do I take it out?"** Revert the install's pull request. In each clone where a hero booted,
run `git config --unset core.hooksPath`. Deleting the `heroes` branch is optional: it is the
record of what the heroes did.

## If you can see the person's repository

Look before you answer, and tell them what you find:

- Does it already have a skill called `hero`? Then install with `--skill hero-factory`.
- Is `core.hooksPath` already set, or does it use a hook manager (husky, lefthook, pre-commit)?
  The kit won't take over; to hold heroes to the git checks, they would call
  `.githooks/pre-commit` and `.githooks/pre-push` from their own hooks.
- Are there hooks in `.git/hooks` other than `pre-commit` and `pre-push`? They stop running once
  a hero boots in that clone, unless called from `.githooks/`.
- Does CI run on every push, to any branch? Suggest filtering it to code branches, or each turn
  starts a CI run.
- Is the repository public? Then the `heroes` branch is public.
- Is Node 22.18 or later available? The CLI needs it.

## How to install, if they want to

In Claude Code, in the repository, say:

```
Install Hero Factory with `npx github:joshuawwbrown/hero-factory install`, then commit what it adds on a branch and open a pull request.
```

After the merge, in a new session: `hero new <id>: <the mission>`. Later sessions: `hero <id>`.

## Read more

- [README.md](README.md): the overview, with a real two-day run
- [AGENTS.md](AGENTS.md): the rules a hero follows
- [.claude/skills/hero/SKILL.md](.claude/skills/hero/SKILL.md): how a hero runs
- [docs/design.md](docs/design.md): the design and why
- [llms.txt](llms.txt): the short version
