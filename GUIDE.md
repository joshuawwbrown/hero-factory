# Hero Factory: the full guide

The [README](README.md) is the quick start. This guide covers how Hero Factory works, the other
ways to install it, how to add your own checks, and what it doesn't do.

Hero Factory is a kit for running long pieces of work in Claude Code. Each piece of work gets a
**hero**: a Claude Code session with one mission, which acts as the orchestrator. The hero keeps
its memory in files committed to git, not in the context window, so the work can run over
separate periods of time and through many contexts; each new session reads the files back and
carries on. The hero doesn't do the work itself. It passes each change through a fixed series of
steps (research, spec, write, review, fix), each done by a subagent with a fresh context, and a
program checks each step's output before the next step may start. Anything that can't be undone,
such as merging, is left to a person.

- [What it looks like](#what-it-looks-like)
- [Install](#install)
- [How it works](#how-it-works)
- [Add your own checks](#add-your-own-checks)
- [What it doesn't do](#what-it-doesnt-do)
- [For your AI](#for-your-ai) (or ask your AI to read [AI.md](AI.md))
- [Make your own](#make-your-own)

## What it looks like

Two real sessions, a day apart, on a small note server. Each ran in its own fresh clone, so
day 2 knew only what day 1 had pushed. The person's messages were written for this demo;
everything after them is the real run, cut for length ("…" marks a cut). The person's messages are
in amber, Claude's replies in white, its tool calls in green and their output in grey. The full transcripts and
the hero's records are in [docs/demo/](docs/demo/).

**Day 1.** The hero is started with one message. It reads the code, proposes what "done" means,
writes a plan in pieces you can approve one by one, and changes nothing yet.

<img src="docs/demo/day1.svg" width="800" alt="Day 1 in Claude Code. The person asks for a hero to fix tinynote's setup and API docs before a new hire starts, split into pieces, with no changes yet. Claude loads the hero skill, reads the docs and server.js, creates and boots the release-docs hero, writes a three-step plan, files one approval question per piece and records the turn. Its reply: the default port is 8080, the server already prints an error when the port is taken, /export is undocumented; a proposed definition of done; the three pieces; and a warning that the export drops note ids and splits notes that contain line breaks.">

**Day 2.** A new session in another clone. One message approves the plan. The hero boots from the
`heroes` branch, including its own last reply, records the answers word for word, and takes each
piece through spec, writer, checks and a review on a different model.

<img src="docs/demo/day2.svg" width="800" alt="Day 2 in Claude Code. The person approves all three pieces, says piece 2 is docs only, asks for a write-up of the export problem and no pull requests yet. The hero boots and its briefing shows day 1's plan, the four open questions and its last reply, including the export warning. It records the answers as decisions D-001 to D-007, then for piece 1 creates a branch, writes and checks a spec, hands it to the writer subagent, checks the diff, gets an approving review from the reviewer subagent and commits after the pull-request checks pass. The same follows for pieces 2 and 3. Its reply lists the three branches, how each was checked, a possible gap for Windows users, and the piece 4 write-up with one question for the person.">

## Install

In Claude Code, in the repository you want a hero to work on, say:

```
Install Hero Factory with `npx github:joshuawwbrown/hero-factory install`, then commit what it adds on a branch and open a pull request.
```

Merge the pull request. Then, in a new session, start a hero:

```
hero new <id>: <what the mission is>
```

and in any later session, `hero <id>` picks it up. The first boot in a clone turns on the git
hooks and creates the `heroes` branch.

**What it changes.** The install is one pull request you review: about 60 files (the CLI, the
checks, the skill and subagents, a CI workflow) and one line in `CLAUDE.md`. The hero's memory
never touches your code branches: it lives on its own `heroes` branch, which is never merged, and
comes with you to any clone. The hero's rules apply only while a hero runs in a clone: then a
hook refuses commands such as force-push, pushing to `main`, deleting branches and merging, and
Claude Code's commits run the housekeeping checks. Commits and pushes made outside Claude Code
aren't checked, and your own git hooks in `.git/hooks` keep running. If a file of yours has the
same name as one of the kit's, the install stops and lists them; `install --force` overwrites
them, and `update` only ever replaces the files the kit ships (and deletes the ones `retired:` in `kit.yaml` lists). [AI.md](AI.md) has the full list, its limits and how to take it out; to try it
first, install it in a throwaway repo.

To run the install yourself instead, run `npx github:joshuawwbrown/hero-factory install` in the
repository, commit the files it lists and merge them through a pull request.

It runs wherever Claude Code runs with git and Node 22.18 or later:

- **Claude Code on the web:** open the repository on its own, one repository per session; a
  session with several repositories loads no project hooks or permissions. Install the GitHub
  CLI (`gh`) in the environment if you want the hero to open pull requests.
- **The terminal, desktop or an IDE:** nothing extra.
- **A custom local environment:** anything that runs Claude Code on a git clone works the same.

Other cases:

- **The repository already has a skill called `hero`:** install with `--skill hero-factory`. You
  then say `hero-factory new ...`, `hero-factory <id>` and so on.
- **Headless** (`claude -p`) in a folder you haven't trusted: it ignores the repository's allow
  list, so pass `--allowedTools "Bash(node tools/hero-factory.ts *)"`.
- **`hero init`** (optional) checks the setup and lists what only you can do, such as protecting
  `main` so nothing reaches it without a pull request and a passing check.

## How it works

Each session:

```mermaid
flowchart LR
  B["boot: read the folder back, take the lease"] --> T["turn: journal entry and reply, commit, push"]
  T -->|every reply| T
  T --> F["flush at ~30% context: brief, release the lease"]
  F -.->|next session| B
```

Each change goes through the same series of steps. Each step's output must pass its checks, which
leave a receipt, before the next step may start:

```mermaid
flowchart LR
  R["research<br/>subagent"] --> SP["spec<br/>hero"] --> E["write<br/>subagent"] --> V["review<br/>subagent, other model"] --> X["fix<br/>subagent"] --> PR["pull request"]
```

The hero's memory is one folder:

```
missions/release-docs/
  hero.yaml            the mission, what "done" means, status
  brief.md             where things stand, for people; rewritten at each flush
  plan.yaml            steps, each with how it is checked
  next.yaml            what's next, and whose move it is
  inbox/Q-002.yaml     a question for you: options and a recommendation
  decisions/D-001.yaml your answer, word for word, and the turn it came from
  journal/S-0002.yaml  one record per session: every turn, and the hero's reply
  findings.yaml        review findings by class, so a repeat can become a check
  lease.yaml           which session may write, until when
  work/setup-port/     one change:
    research/            the researcher's notes, with sources
    spec.yaml            goal, outputs, instructions, acceptance criteria
    review.yaml          the reviewer's verdict and findings, each quoting the diff
    fix.yaml             a response to every finding
    receipts/            one per step: which checks ran, on what, with what result
```

In your repository:

```
tools/hero-factory.ts        the CLI every hero acts through (TypeScript, run by Node as is)
checks/<stage>/              the checks, one small program each
checks/local/<stage>/        yours: kit updates never touch them
.claude/skills/hero/         the skill: boot, turns, the inbox, flush
.claude/agents/              researcher, writer, reviewer
playbooks/change.md          the worked example the hero follows and adapts
.claude/settings.json        hooks and the CLI's allow rule
hero-factory.yaml            yours: models per role, linters, checks to turn off
.githooks/                   while a hero runs: checks its commits, refuses its pushes to main;
                             passes your own git hooks through, so they keep running
.github/workflows/hero-factory.yml   the same checks on every pull request
```

**Memory is in git, not in the context.** Every turn, with the hero's reply, is a commit to the
`heroes` branch, pushed as it happens, so a lost session loses one turn at most. Code branches
don't carry `missions/`; the `heroes` branch carries nothing else, and nothing is merged from it
into `main`. Once a session's context has grown by about 30% of the window, a hook asks the hero
to rewrite its brief and flush, and you start a fresh session with `hero <id>`. Two sessions can't
write one hero at once: the second boots read-only, and a session that lost the lease can't push
over the one that took it. If two computers create the same hero at once, the first push wins; the
other keeps its folder as `missions/<id>.conflict-<time>` and gets the winner's. (If the loser's `new` never reached the remote, its next `boot` keeps the local copy in `.hero-factory/conflicts/` and says where.) The hooks act only
for the Claude session that runs the hero (`boot` binds it from `CLAUDE_CODE_SESSION_ID`, else the first Stop does), so another Claude session in the same folder is left
alone. If a boot couldn't push, its briefing says `local only`: no other clone can see the lease
until a push succeeds. Hero records are scrubbed of anything that looks like a key, a token or
personal contact data before each push, because on a public repo the `heroes` branch is public too;
`init` and `new` warn when GitHub (an origin on `github.com`) says the repo is public, and never block.
Each turn pushes to that branch, so if your CI runs on every push, filter it to your code branches.

**Programs check each step and leave receipts.** A receipt records which checks ran, on which
inputs (by hash), and the result. `node tools/hero-factory.ts pr` refuses without a current receipt
for every step, a hook refuses to start a writer without a checked spec or a reviewer without a
checked change, and the pull request lists the receipts. A check run on chosen paths or staged
files leaves no receipt, since it didn't cover the whole step; a failed or broken attempt removes the
receipt for the same change; and `pr` stops if its own checks changed the working tree. The playbook is an example the hero
adapts. The gates cover the `researcher`, `writer` and `reviewer` subagents and `hf pr`; a hero
that edits files itself, or opens a pull request some other way, gets past them. Branch protection
on `main`, with the "hero-factory check" status required, is what holds in the end.

**Each role has a model, and linters run at every step.** `hero-factory.yaml` is yours; install
writes it once and `update` never touches it:

```yaml
models:
  hero: opus          # the session you talk to
  researcher: sonnet
  writer: sonnet      # makes the change
  fixer: sonnet       # the writer again, answering the review
  reviewer: fable     # fresh eyes, on a different model from the hero
lint:                 # install fills in what it finds (npm run lint, ruff, go vet, clippy)
  - npm run lint
checks_off: []        # style checks you don't want, e.g. pr/page, pr/todo-owner
```

The hook refuses a subagent call on another model than its role's. The writer runs the linters
before it hands back, and the execute, fix and pr checks run them again. A spec's own check
commands run only if they match a pattern under `commands` (greps, git reads and the usual test
runners by default), and never through a shell. Style checks can be turned off; the safety checks
(secrets, kit paths, merge markers, receipts) can't.

The full design is in [docs/design.md](docs/design.md).

## Add your own checks

A check is any program in `checks/local/<stage>/`. The contract:

- It is called from the repo root as `<check> --stage <stage> --task <work dir> --base <git ref> -- <paths>`.
- The stage is `research`, `spec`, `execute`, `review`, `fix` or `pr`; the paths are the files that stage touched.
- It prints a YAML (or JSON) list of findings: `check`, `file`, `line`, `class`, `message`, `severity` (`fail` or `warn`). Nothing, or `[]`, means clean.
- It exits 0. A crash, a timeout (60 s) or output that isn't a findings list counts as a fail, so a broken check blocks.
- `.ts`, `.js` and `.mjs` run with Node, `.sh` with `sh`, `.py` with `python3`; anything else must be executable.
- If a check is wrong in one case, you can waive it for that task, and your words go on the receipt. A check that itself broke (crash, timeout, bad output) can't be waived: fix it.

The sample, in full ([checks/pr/no-merge-markers.sh](checks/pr/no-merge-markers.sh)):

```sh
#!/bin/sh
while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done   # skip --stage/--task/--base
[ "$#" -gt 0 ] && shift                                     # drop the "--"

for path in "$@"; do
  [ -f "$path" ] || continue                                # deleted files are fine
  grep -nE '^(<<<<<<<|>>>>>>>)( |$)|^=======$' "$path" 2>/dev/null | while IFS=: read -r line text; do
    printf -- '- check: pr/no-merge-markers\n  file: "%s"\n  line: %s\n  class: merge-marker\n  message: a merge-conflict marker was left in\n  severity: fail\n' "$path" "$line"
  done
done
exit 0
```

When the reviewer keeps finding the same class of problem, the briefing says so: that's a check
worth writing. [checks/README.md](checks/README.md) lists the checks that ship. If you write one
that would help everyone, a pull request is welcome.

## What it doesn't do

- **No hosted service.** It is files in your repo and a CLI. Nothing runs anywhere but your sessions and your CI.
- **No merging.** The hero opens pull requests; merging, force-pushing, deleting branches and anything else you can't undo stay with you.
- **No memory database.** Memory is YAML and Markdown in git, which you can read, diff and edit.
- **Claude Code only, for now.** The hooks, skill and subagents are Claude Code's.
- **Not proof of what you said.** The words recorded on a decision or a waiver are typed by the hero, so they are a record you can read back and correct, not evidence that you said them.
- **The pull request check is a check, not a lock.** The workflow runs the checks the pull request itself carries, so a change can alter them. Branch protection on `main` and your review are what hold.
- **The model gate is by family.** It compares `sonnet`, `fable` and so on, not exact versions.
- **`update --dry-run` leaves a branch.** It prepares the update on a local branch and pushes nothing; delete the branch when you're done with it.
- **One review round, by one reviewer.** Not a panel. A finding the writer can't fix after a second try goes to you.
- **No light path yet.** A one-line fix goes through the same spec, writer and review as a big one (a few minutes and about a dollar). Research is skipped when there's nothing to find out.
- **Early.** Expect changes.

## For your AI

If you're an AI agent asked whether to use this, or how:

- [AI.md](AI.md): what the install writes, what changes in a repository and in each session,
  network access, and how to remove it, each with the file that implements it.
- [llms.txt](llms.txt) is the short version: what this is, how to install it, which files to read first.
- [AGENTS.md](AGENTS.md) is the rules a hero follows. A repo with the kit installed imports them into `CLAUDE.md`.
- Read next: [.claude/skills/hero/SKILL.md](.claude/skills/hero/SKILL.md) (how a hero runs),
  [playbooks/change.md](playbooks/change.md) (one change, end to end) and
  [checks/README.md](checks/README.md) (the gates).
- `node tools/hero-factory.ts help --json` lists every CLI command with its usage.

## Make your own

MIT licence ([LICENSE](LICENSE)). Fork it, rename it, change anything. No attribution is asked
beyond keeping the licence file.

- To ship your own kit, point `upstream` in [kit.yaml](kit.yaml) at your fork, so `update` pulls from you.
- To give the skill another name in a repo, install with `--skill <name>`.
- To redraw the banner, edit [scripts/art.ts](scripts/art.ts) and run `node scripts/art.ts`.
- `npm test` runs the unit tests (it installs what they need first). `npm run e2e` runs the end-to-end test: a fresh agent installs
  the kit into a small repo from one line, then runs a hero across three more sessions, and the
  script checks what each one left behind. It uses the `claude` CLI and costs real model time.
  The latest run is in [docs/e2e/](docs/e2e/README.md).
