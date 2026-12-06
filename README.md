<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/art/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/art/banner-light.svg">
  <img src="docs/art/banner-dark.svg" width="760" alt="Hero Factory: a small factory turns out heroes on a conveyor belt, each carrying a flag with a mission name. The front hero, flag launch-docs, leads a squad: a ranger with a map who researches, a smith with a hammer who writes, a wizard with a lens who reviews.">
</picture>

**A factory for long-running Claude Code heroes: one hero per mission, a squad of specialist
subagents behind it, memory kept in files, not context.**

Copy it, change it, ship your own heroes. MIT.

Claude Code's context ends when it fills or the session closes. A hero writes its mission, plan,
decisions and a journal entry every turn to a folder that git keeps on a `heroes` branch, and a new
session starts by reading that folder back in one command. Its playbook hands the work to
subagents, and the CLI won't open a pull request until each handoff's checks have passed; commands
you can't undo are on a deny list, and the hero is told to ask you first.

- [See it](#see-it)
- [Try it](#try-it)
- [How it works](#how-it-works)
- [Add your own checks](#add-your-own-checks)
- [What it doesn't do](#what-it-doesnt-do)
- [For your AI](#for-your-ai)
- [Make your own](#make-your-own)

## See it

These are stills from a real run: a demo hero rewrote the setup guide of a small sample app. Every
record it wrote is in [missions/demo/](missions/demo/), and each command's output is in
[docs/demo/](docs/demo/). The human's answer on day 1 was given by the session that built this
kit, standing in for a person; the hero's decision record says so.

**Day 1.** You start a hero in chat. It proposes what "done" means and files that as its first
question, because the mission isn't agreed until you agree it.

```
> hero new demo: rewrite our setup guide
```

```
# Hero demo: WRITING as S-0001

**Mission:** Rewrite the setup guide so a new user gets a running install without help.
**Done when:** (not agreed yet: see Q-001)

## Inbox (1 open)
- Q-001 question: What does "done" look like for this mission?
  - a) A new user follows docs/setup.md from a fresh clone to a running tinynote without asking anyone. (recommended)
  - b) Something else (say it in your own words)
```

You answer `a`. Your words are recorded as decision D-001. Then the squad works through the
playbook, and each handoff ends in a check that leaves a receipt:

```
check execute --task missions/demo/work/setup-guide: 2 check(s), 2 path(s)
PASS (0 warning(s))
Receipt: missions/demo/work/setup-guide/receipts/execute.yaml
```

The reviewer runs on a different, stronger model, with fresh context: the spec and the diff, nothing
else. It found one case the writer missed:

```
1. [missing-case] Step 4 invites the reader to pick another port, but steps 5 and 6 then state
   the printed line, the browser URL and the curl command with 3000 fixed. [...]
   → fixed: Steps 4-6 now say to use your own port in the printed line, the URL and the curl
   command; the hero ran the steps with port 4123 and saved and read a note.
```

The pull request's "How it was checked" section is built from the receipts (abridged here):

```
| Stage   | Checks                                                        | Result |
|---------|---------------------------------------------------------------|--------|
| research| research/sources                                              | pass   |
| spec    | spec/spec-shape                                               | pass   |
| execute | execute/outputs-only, execute/spec-commands                   | pass   |
| review  | review/review-shape                                           | pass   |
| fix     | execute/outputs-only, execute/spec-commands, fix/fix-response | pass   |
| pr      | pr/secrets, pr/file-size, pr/page, ... (10 checks)            | pass   |
```

The hero files one more question for you (put the clone URL in step 2?), rewrites its brief and
flushes. The session ends.

**Day 2.** A fresh session, on a fresh clone with nothing local. You say:

```
> hero demo
```

```
# Hero demo: WRITING as S-0002

**Mission:** Rewrite the setup guide so a new user gets a running install without help.
**Done when:** A new user follows docs/setup.md from a fresh clone to a running tinynote without asking anyone.

## Plan (3 of 5 done)
- [doing] 4. Adversarial review and fix (check: node tools/hero-factory.ts check fix --task missions/demo/work/setup-guide)
- [todo] 5. Open the PR; the human merges (check: human)

## Inbox (1 open)
- Q-002 question: Put the clone URL in step 2?
  - a) Yes: add the URL to step 2 in a follow-up change (recommended)
  - b) No: anyone reading the guide already has the repo

## Last session: S-0001 (flushed), its last turns
- turn 5: writer fixed the finding; check fix passed; Ran the guide's steps on port 4123 ...
```

Everything above came back from the `heroes` branch. The full briefing is
[docs/demo/11-day2-boot.txt](docs/demo/11-day2-boot.txt).

## Try it

You need Claude Code, git, Node 22.18 or later and, to open pull requests, the GitHub CLI (`gh`).

**In a repo you already have** (the kit lives in each repo a hero works on):

```
npx hero-factory install
```

Commit what it added on a branch and merge it through a pull request. Then open the repo in Claude
Code, on the web or in a terminal, and say:

```
hero init
```

It turns on the git hooks, creates the `heroes` branch and lists the steps only you can do, such
as protecting `main` if your GitHub plan allows it. Then start a hero:

```
hero new launch-docs: rewrite our setup guide
```

and, in any later session:

```
hero launch-docs
```

**With no repo yet:** use this repository as a template on GitHub, open your copy in Claude Code,
and say `hero init`.

**If your repo already has a skill called `hero`,** install the kit's skill under another name.
You then say `hero-factory init`, `hero-factory new ...` and so on:

```
npx hero-factory install --skill hero-factory
```

**Running Claude Code headless** (`claude -p`) in a folder you haven't trusted yet: it ignores the
repo's allow list, so pass the CLI's permission yourself:

```
claude -p "hero launch-docs" --allowedTools "Bash(node tools/hero-factory.ts *)"
```

## How it works

```mermaid
flowchart TB
  subgraph S["Every session"]
    direction LR
    B["boot: read the folder back, take the lease"] --> T["turn: journal entry, commit, push"]
    T --> T
    T --> F["flush at ~30% context: brief, release the lease"]
  end
  subgraph P["The playbook, for each change"]
    direction LR
    R["research (ranger)"] -->|check| SP["spec (the hero)"]
    SP -->|check| E["execute (smith)"]
    E -->|check| V["review (wizard)"]
    V -->|check| X["fix (smith)"]
    X -->|check| PR["pr: opened only with every receipt"]
  end
  T -.-> R
  F -.->|next session| B
```

A hero is a Claude Code session following the `hero` skill. Its memory is one folder:

```
missions/launch-docs/
  hero.yaml            the mission, what "done" means, status
  brief.md             where things stand, for people; rewritten at each flush
  plan.yaml            steps, each with how it is checked
  next.yaml            what's next, and whose move it is
  inbox/Q-002.yaml     a question for you: options and a recommendation
  decisions/D-001.yaml your answer, word for word, and the turn it came from
  journal/S-0002.yaml  one record per session, every turn inside
  findings.yaml        review findings by class, so a repeat can become a check
  lease.yaml           which session may write, until when
  work/setup-guide/    one run of the playbook:
    research/            the researcher's notes, with sources
    spec.yaml            goal, outputs, instructions, acceptance criteria
    review.yaml          the reviewer's verdict and findings, each quoting the diff
    fix.yaml             a response to every finding
    receipts/            one per stage: which checks ran, on what, with what result
```

In your repo:

```
tools/hero-factory.ts        the CLI every hero acts through (TypeScript, run by Node as is)
checks/<stage>/              the gates, one small program each
checks/local/<stage>/        yours: kit updates never touch them
.claude/skills/hero/         the skill: boot, turns, the inbox, flush
.claude/agents/              researcher, writer, reviewer
playbooks/change.md          the worked example the hero follows and adapts
.claude/settings.json        hooks, the CLI's allow rule, the deny list
.githooks/                   pre-commit runs the checks; pre-push refuses main
.github/workflows/hero-factory.yml   the same checks on every pull request
```

**Memory is the repo, not the context.** Every turn is a commit to the `heroes` branch, pushed as it
happens, so a lost session loses one turn at most. Code branches don't carry `missions/` (this
repo's demo is the one exception, kept as an example); the `heroes` branch carries nothing else,
and nothing is merged into `main`. At about 30% of the
context window, a hook asks the hero to rewrite its brief and flush, and you start a fresh session
with `hero <id>`. Two sessions can't write one hero at once: the second boots read-only.

**Programs check each handoff and leave receipts.** A receipt records which checks ran, on which
inputs (by hash), and the result. `node tools/hero-factory.ts pr` refuses without a current receipt
for every stage, a hook refuses to start a writer without a checked spec or a reviewer without a
checked change, and the pull request shows the receipts. So you can see which checks ran instead of
trusting the prompt. The playbook is an example the hero adapts; the receipts are what it can't skip.

The full design is in [docs/design.md](docs/design.md).

## Add your own checks

A check is any program in `checks/local/<stage>/`. The contract:

- It is called from the repo root as `<check> --stage <stage> --task <work dir> --base <git ref> -- <paths>`.
- The stage is `research`, `spec`, `execute`, `review`, `fix` or `pr`; the paths are the files that stage touched.
- It prints a YAML (or JSON) list of findings: `check`, `file`, `line`, `class`, `message`, `severity` (`fail` or `warn`). Nothing, or `[]`, means clean.
- It exits 0. A crash, a timeout (60 s) or output that isn't a findings list counts as a fail, so a broken check blocks.
- `.ts`, `.js` and `.mjs` run with Node, `.sh` with `sh`, `.py` with `python3`; anything else must be executable.
- If a check is wrong in one case, you can waive it for that task, and your words go on the receipt.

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
- **One review round, by one reviewer.** Not a panel. A finding the writer can't fix after a second try goes to you.
- **Early.** A few people are trying it. Expect changes.

## For your AI

If you're an AI agent asked whether to use this, or how:

- [llms.txt](llms.txt) is the short version: what this is, how to install it, which files to read first.
- [AGENTS.md](AGENTS.md) is the rules a hero follows. A repo with the kit installed imports them into `CLAUDE.md`.
- Read next: [.claude/skills/hero/SKILL.md](.claude/skills/hero/SKILL.md) (how a hero runs),
  [playbooks/change.md](playbooks/change.md) (one change, end to end) and
  [checks/README.md](checks/README.md) (the gates).
- `node tools/hero-factory.ts help --json` lists every CLI command with its usage.

## Make your own

MIT ([LICENSE](LICENSE)). Fork it, rename it, change anything. No attribution is asked beyond
keeping the licence file.

- To ship your own kit, point `upstream` in [kit.yaml](kit.yaml) at your fork, so `update` pulls from you.
- To give the skill another name in a repo, install with `--skill <name>`.
- To redraw the banner, edit [scripts/art.ts](scripts/art.ts) and run `node scripts/art.ts`.
