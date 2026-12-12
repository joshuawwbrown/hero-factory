# Hero Factory: what it installs and what it changes

A description of Hero Factory at kit version 0.1.0 (`kit.yaml`), for deciding whether to install
it. Each section names the file that implements it; the tests are in `tests/`.

## Summary

Hero Factory is a kit for work in Claude Code that spans several sessions. A **hero** is a Claude
Code session with one mission. Its plan, the person's decisions and a journal are files under
`missions/<id>/`, committed to a separate `heroes` branch, so a later session in any clone can
read them back. The hero's rules (`AGENTS.md`) have it hand each change to three subagents
(researcher, writer, reviewer). Check programs (`checks/`) run between the steps, and the CLI
opens a pull request only when the check receipts are current (`tools/hero-factory/pr.ts`). The
CLI has no merge command.

It is designed for changes too large for one session. Every change that reaches a pull request,
a one-line fix included, needs spec, execute and review receipts. It needs Claude Code, git,
Node 22.18 or later, and the GitHub CLI (`gh`) to open pull requests.

## What the install writes

`npx github:joshuawwbrown/hero-factory install` fetches this repository through npm and runs its
CLI, which copies files into the working tree of the current repository (`cmdInstall` in
`tools/hero-factory/kit.ts`). The command does not commit, push or open a pull request; the
README suggests committing the result on a branch and merging it by pull request. In an empty
repository, version 0.1.0 writes 54 files, about 190 KB.

| Path | Effect |
|---|---|
| `tools/hero-factory.ts`, `tools/hero-factory/` | The CLI. Its first run does `npm install` of one dependency (`yaml`) into `tools/hero-factory/node_modules`. |
| `checks/` | The check programs. `checks/local/` is the repository's own and is not overwritten. |
| `.claude/skills/hero/` | The `hero` skill. If the repository has a different `hero` skill, the install stops; `--skill <name>` installs under another name. |
| `.claude/agents/` | `researcher.md`, `writer.md`, `reviewer.md`. Existing files with these names are overwritten. |
| `playbooks/change.md`, `kit.yaml` | The steps for one change; the kit's version and file list. |
| `AGENTS.md` | The hero's rules. If the repository has its own `AGENTS.md`, the rules go to `HERO-FACTORY.md` and one line naming that file is appended to `AGENTS.md`. |
| `CLAUDE.md` | One line appended: `@AGENTS.md` (or `@HERO-FACTORY.md`). |
| `.claude/settings.json` | Merged: two allow rules (`Bash(node tools/hero-factory.ts *)`, `Bash(npx hero-factory *)`) and five hooks. Existing entries are kept, except 20 deny rules that earlier kit versions added (`RETIRED_DENY` in `kit.ts`, for example `Bash(git reset --hard *)`); those are removed if present. |
| `.githooks/` | `pre-commit` and `pre-push`. Not used until a hero boots in the clone. |
| `.github/workflows/hero-factory.yml` | A GitHub Action that runs `check pr` on every pull request, with `contents: read`. |
| `hero-factory.yaml` | Settings: model per role, linters, checks turned off. Written once. |
| `.gitignore` | Adds `node_modules/`, `.hero-factory/`, `/missions/`. |

## Effects on every Claude Code session in the repository

Source: `.claude/settings.json`, `tools/hero-factory/hooks.ts`.

- `UserPromptSubmit` writes the time to `.hero-factory/local.json`, which git ignores.
- `Stop`, `SessionEnd`, and `PreToolUse` on Bash and on Agent return without acting unless a hero
  is running in the clone.
- The allow rules let Claude Code run the CLI without a permission prompt.
- `CLAUDE.md` loads the hero's rules into each session. Their first lines say that sessions not
  running a hero are not bound by them.

Commits and pushes made outside Claude Code: the git hooks run the clone's own
`.git/hooks/pre-commit` or `pre-push`, then exit when the `CLAUDECODE` environment variable is
unset (`.githooks/`).

## While a hero is running in a clone

A hero is running from `boot` until `flush`. The `SessionEnd` hook attempts a flush, and
`node tools/hero-factory.ts flush <id>` does it by hand. The state does not end when the
30-minute lease expires, and it covers every Claude Code session in that clone.

- Bash commands that match the patterns in `HERO_DENY` (`hooks.ts`) are denied: force-push, push
  to `main` or `master`, `git push --delete`, `git branch -D`, `git reset --hard`, `gh pr create`,
  `gh pr merge`, a merge through `gh api`, `gh repo delete`, `npm publish`. The match is on the
  command text. Other spellings, such as `git -C . push --force` or a command inside `bash -c`,
  are not matched.
- A call to the `researcher`, `writer` or `reviewer` subagent is denied unless it passes the
  model that `hero-factory.yaml` sets for the role; `writer` and `reviewer` calls are also denied
  unless the prompt names a task folder with a current check receipt.
- Once `core.hooksPath` points at `.githooks`, Claude Code's commits run `check pr --staged`
  (secrets, merge markers and similar), and its pushes to `main` or `master` are refused.

Branch protection on `main` that requires a pull request and the "hero-factory check" status
does not depend on these patterns and local hooks; `init` prints that without it "the hero's own
gates are the only guard."

## What a hero's first boot does to a clone

Source: `tools/hero-factory/hero.ts`, `git.ts`, `secrets.ts`.

- The `heroes` branch is created if it does not exist, with no history in common with `main`. The
  CLI builds its commits with a private index, so the checked-out branch is not touched. No
  command in the kit merges it.
- Records are pushed to `origin` at `new`, `boot`, each `turn`, each saved reply and `flush`:
  typically two pushes per turn. CI that runs on a push to any branch runs for each.
- `boot` sets `core.hooksPath` to `.githooks` if it is unset. Hooks in `.git/hooks` other than
  `pre-commit` and `pre-push` (`commit-msg`, for example) then stop running; the boot output
  lists them. If `core.hooksPath` is already set (husky, lefthook), `boot` leaves it and prints
  that the kit's git hooks are not running; the existing hooks can call them.
- Before each commit, the records are scrubbed with the patterns in `secrets.ts`: common key and
  token formats, `password: value` forms, addresses at consumer mail domains, and US-format phone
  numbers. Everything else, including plans, decisions, the hero's replies and work email
  addresses, is committed as written. On a public repository the `heroes` branch is public.
- A second session that boots the same hero while its lease is live gets a read-only briefing,
  unless it passes `--take-over`.

## Network access

The CLI runs `git fetch` and `git push` against `origin`; `gh api` to open pull requests and read
their state; and `npm install` for `yaml` on first run. `hero-factory update` clones
`https://github.com/joshuawwbrown/hero-factory` and opens a pull request with the newer kit
files. The kit has no server or database of its own.

## Cost

One recorded run is in [docs/e2e/README.md](docs/e2e/README.md): an install and three hero
sessions making two small documentation changes cost $1.90 of model usage. That run opened no
pull requests and did not use GitHub.

## Removal

Reverting the install commit removes the files and restores `.claude/settings.json`. In each
clone where a hero booted, `git config --unset core.hooksPath` restores the previous git hooks.
What remains: the `heroes` branch, and the untracked folders `.hero-factory/`, `missions/` and
`tools/hero-factory/node_modules/`.

## Use

The kit can be installed in a copy or a scratch repository first. After the install is merged,
`hero new <id>: <mission>` in a new Claude Code session starts a hero, and `hero <id>` resumes
it. On Claude Code on the web, project hooks and permissions load only when the session has one
repository (`README.md`).

## Related files

- [README.md](README.md): the quick start
- [GUIDE.md](GUIDE.md): the full guide, with a recorded two-session run
- [AGENTS.md](AGENTS.md): the hero's rules
- [.claude/skills/hero/SKILL.md](.claude/skills/hero/SKILL.md): how a hero runs
- [docs/design.md](docs/design.md): the design
- [llms.txt](llms.txt): a shorter summary
