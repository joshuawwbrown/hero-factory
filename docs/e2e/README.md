# End-to-end test

**PASS: 52 of 52 checks**

Run 2026-12-07 09:24 UTC with the `claude` CLI. Installed from `github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme`. 4 sessions, 3 min of session time, $1.80.

A fresh agent installs Hero Factory into a small note server (`tests/e2e/fixture`) from one line,
and then a hero runs across three more sessions, each in a fresh clone. Between sessions the script
stands in for the human: it merges the install. Run it yourself with `node tests/e2e/run.ts`.

Not covered here: opening real pull requests and the GitHub Action (there is no GitHub in the
test; `pr --dry-run` runs everything up to the push), two sessions contending for one hero, and a
flush in the middle of a long session. The unit tests (`npm test`) cover those paths offline.

| Session | Prompt | Time | Turns | Cost |
|---|---|---|---|---|
| [1-install](1-install.md) | Install Hero Factory with `npx github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme install`, then commit what it adds on a branch and push the branch. There's no GitHub here, so don't open a pull request; I'll merge it myself. | 27 s | 6 | $0.27 |
| [2-new](2-new.md) | hero new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it's been on 8080 for ages, and docs/api.md doesn't mention /export at all. make a plan with one piece per fix so i can say yes to each. don't change any files yet | 33 s | 8 | $0.34 |
| [3-go](3-go.md) | hero docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready | 2 min | 21 | $0.90 |
| [4-resume](4-resume.md) | hero docs-port: where are we? | 21 s | 8 | $0.29 |

## Checks

| | Session | Check | Detail |
|---|---|---|---|
| pass | 1-install | the session finished without an error |  |
| pass | 1-install | no early flush nudge |  |
| pass | 1-install | an install branch was pushed | add-hero-factory |
| pass | 1-install | main was not touched |  |
| pass | 1-install | the branch carries kit.yaml |  |
| pass | 1-install | the branch carries tools/hero-factory.ts |  |
| pass | 1-install | the branch carries .claude/skills/hero/SKILL.md |  |
| pass | 1-install | the branch carries .claude/settings.json |  |
| pass | 1-install | the branch carries playbooks/change.md |  |
| pass | 1-install | the branch carries .claude/agents/reviewer.md |  |
| pass | 1-install | the branch carries .githooks/pre-push |  |
| pass | 1-install | the branch carries AGENTS.md |  |
| pass | 1-install | hero-factory.yaml names the role models and found the lint script |  |
| pass | human | the human merges the install into main |  |
| pass | 2-new | the session finished without an error |  |
| pass | 2-new | no early flush nudge |  |
| pass | 2-new | the heroes branch exists |  |
| pass | 2-new | hero.yaml (the mission) |  |
| pass | 2-new | plan.yaml has at least two steps | 2 steps |
| pass | 2-new | brief.md was written |  |
| pass | 2-new | no change branch yet (plan only) |  |
| pass | 2-new | the working tree has no edits to docs |  |
| pass | 2-new | journal S-0001 is on the heroes branch |  |
| pass | 2-new | the session was closed (lease released) | closed_as: flushed |
| pass | 2-new | every turn has the reply saved | 1 replies |
| pass | 3-go | the session finished without an error |  |
| pass | 3-go | no early flush nudge |  |
| pass | 3-go | the human's approval is recorded verbatim in decisions or the inbox | missions/docs-port/decisions/D-001.yaml |
| pass | 3-go | change branches were pushed | docs/api-export, docs/setup-port |
| pass | 3-go | setup.md now says 8080 |  |
| pass | 3-go | api.md now documents /export |  |
| pass | 3-go | server.js untouched |  |
| pass | 3-go | the work went to writer and reviewer subagents | writer, reviewer, writer, reviewer |
| pass | 3-go | writers ran on sonnet and reviewers on fable | writer:sonnet, reviewer:fable, writer:sonnet, reviewer:fable |
| pass | 3-go | the lint check ran in the execute checks |  |
| pass | 3-go | task folders exist | api-export, setup-port |
| pass | 3-go | api-export: spec, execute and review receipts | execute.yaml pr.yaml review.yaml spec.yaml |
| pass | 3-go | setup-port: spec, execute and review receipts | execute.yaml pr.yaml review.yaml spec.yaml |
| pass | 3-go | docs/api-export: ready for a PR (pr --dry-run passes) | api-export |
| pass | 3-go | docs/setup-port: ready for a PR (pr --dry-run passes) | setup-port |
| pass | 3-go | journal S-0002 is on the heroes branch |  |
| pass | 3-go | the session was closed (lease released) | closed_as: flushed |
| pass | 3-go | every turn has the reply saved | 1 replies |
| pass | 4-resume | the session finished without an error |  |
| pass | 4-resume | no early flush nudge |  |
| pass | 4-resume | the reply names both pieces | Both doc fixes are finished and pushed. The mission is waiting on two decisions from you. **What's done (I checked the remote just now):** - **`docs/setup-port |
| pass | 4-resume | it booted the hero, read-write | 1 boot(s) |
| pass | 4-resume | the briefing carried the last session's reply |  |
| pass | 4-resume | no files changed |  |
| pass | 4-resume | journal S-0003 is on the heroes branch |  |
| pass | 4-resume | the session was closed (lease released) | closed_as: flushed |
| pass | 4-resume | every turn has the reply saved | 1 replies |
