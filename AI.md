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
repository, version 0.1.0 writes 62 files, about 200 KB.

Before writing anything, the install lists the kit's files that already exist in the repository
with different content and stops if there are any, unless the repository holds a Hero Factory
`kit.yaml` from an earlier install. `install --force` overwrites them. `hero-factory update`
replaces only the files the kit ships; the repository's own files in `checks/` and `.githooks/`
stay, and `checks/local/` is never touched. A file the kit used to ship and no longer does is
removed only if the upstream `kit.yaml` lists it under `retired:` (empty in 0.1.0).

| Path | Effect |
|---|---|
| `tools/hero-factory.ts`, `tools/hero-factory/` | The CLI. Its first run does `npm install` of one dependency (`yaml`) into `tools/hero-factory/node_modules`. |
| `checks/` | The check programs. `checks/local/` is the repository's own and is not overwritten. |
| `.claude/skills/hero/` | The `hero` skill. If the repository has a different `hero` skill, the install stops; `--skill <name>` installs under another name. |
| `.claude/agents/` | `researcher.md`, `writer.md`, `reviewer.md`. A different file with one of these names stops the install; `--force` overwrites it. |
| `playbooks/change.md`, `kit.yaml` | The steps for one change; the kit's version and file list. |
| `AGENTS.md` | The hero's rules. If the repository has its own `AGENTS.md`, the rules go to `HERO-FACTORY.md` and one line naming that file is appended to `AGENTS.md`. |
| `CLAUDE.md` | One line appended: `@AGENTS.md` (or `@HERO-FACTORY.md`). |
| `.claude/settings.json` | Merged: two allow rules (`Bash(node tools/hero-factory.ts *)`, `Bash(npx hero-factory *)`) and five hooks. Existing entries are kept, except 20 deny rules that earlier kit versions added (`RETIRED_DENY` in `kit.ts`, for example `Bash(git reset --hard *)`); those are removed only if all 20 are present (a settings file that has some of them keeps them). |
| `.githooks/` | `pre-commit`, `pre-push`, and 8 pass-through scripts for the clone's other common hooks (`commit-msg`, `post-commit`, `post-checkout` and others). Not used until a hero boots in the clone. |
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

Commits and pushes made outside Claude Code: the `pre-commit` and `pre-push` hooks run the
clone's own hook of that name, then exit when the `CLAUDECODE` environment variable is unset
(`.githooks/`). The pass-through scripts (`commit-msg`, `post-commit` and the rest) only run the
clone's own hook of that name.

## While a hero is running in a clone

A hero is running from `boot` until `flush`. The `SessionEnd` hook attempts a flush, and
`node tools/hero-factory.ts flush <id>` does it by hand. The state does not end when the
30-minute lease expires. The hooks act only for the Claude Code session that runs the hero: `boot` records that session's
id (`CLAUDE_CODE_SESSION_ID`, which equals the `session_id` hooks receive) in `.hero-factory/local.json`.
When the variable is not set, the first `Stop` hook after `boot` records it instead. `boot` resets it, and
`Stop`, `SessionEnd` and prompt hooks from another Claude Code session in
the same folder are ignored. The Bash and subagent rules below apply to every session in the clone.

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
- `new` on an id that another clone created first (its push is rejected and the retry finds the
  hero on the branch) keeps the local folder as `missions/<id>.conflict-<yyyymmddhhmmss>`, restores
  the other clone's folder from the branch and fails; the conflict folder is not a hero. A folder is
  restored through a sibling temporary folder, so a failed restore leaves the existing one.
- `boot` that ends WRITING without a successful push prints `(local only: not pushed)` in its header
  and a note that the lease is visible only in this clone until a push succeeds.
- Records are pushed to `origin` at `new`, `boot`, each `turn`, each saved reply and `flush`:
  typically two pushes per turn. CI that runs on a push to any branch runs for each. A fetch or
  push that takes more than 10 seconds counts as offline: the record is committed locally, the
  boot or turn output says it was not pushed and why, and the next turn (or boot) pushes it.
- `boot` sets `core.hooksPath` to `.githooks` if it is unset. The clone's own hooks in
  `.git/hooks` keep running: `.githooks/` passes through `prepare-commit-msg`, `commit-msg`,
  `post-commit`, `pre-rebase`, `post-checkout`, `post-merge`, `pre-merge-commit` and
  `post-rewrite`, and `pre-commit` and `pre-push` run theirs first. Hooks of other types
  (`reference-transaction`, `applypatch-msg` and `sendemail-validate`, for example) stop running;
  the boot output lists the ones present. If `core.hooksPath` is already set (husky, lefthook), `boot` leaves it and prints
  that the kit's git hooks are not running; the existing hooks can call them.
- Before each commit, every text file in the hero's folder (any extension; files containing NUL
  bytes are skipped) is scrubbed with the patterns in `secrets.ts`: common key and
  token formats, `password: value` forms, addresses at consumer mail domains, and US-format phone
  numbers. Everything else, including plans, decisions, the hero's replies and work email
  addresses, is committed as written. On a public repository the `heroes` branch is public: `init` and `new` ask GitHub, only when the origin URL contains `github.com` or `HERO_FACTORY_REPO` is set (`gh api
  repos/<owner>/<repo>`, skipped offline) and print a warning when the repository is public. They
  never refuse.
- A second session that boots the same hero while its lease is live gets a read-only briefing,
  unless it passes `--take-over`.

## Limits

Source: `tools/hero-factory/hero.ts`, `pr.ts`, `checks.ts`, `kit.ts`, `.github/workflows/hero-factory.yml`.

- An expired lease only lets another session take over. Once one has, the old session's writes are
  refused: its turns stay in its working tree and are not pushed.
- `check` run on explicit paths, or with `--staged` on the `pr` stage (the `pre-commit` hook does the
  latter; on other stages `--staged` changes nothing), writes no
  receipt and removes none; the report says so. A failed run, or an error after the stage is
  valid (no checks found, a failed `npm install`, a hashing error), removes the stage's receipt for
  the same change; a receipt for other work stays. A `--base` that is not a commit is refused before
  any of that, and leaves receipts alone. A waiver does not cover a `broken-check` finding
  (a check that crashed, timed out or printed something that is not findings): it still fails.
- `pr` runs `git status --porcelain` again after the checks and stops if they changed the working
  tree or HEAD. Its push, like `update`'s, may take six times as long as the other pushes (60 seconds by default), because the repository's own pre-push hook runs in it.
- The "human's words" on a decision, an answer or a waiver are typed into the CLI by the hero. They
  are a record of what the hero reports the person said, not proof of it.
- The pull request workflow runs the `check pr` programs that the pull request itself carries. A
  change to those programs changes the check, so the workflow is a check and not a security gate.
  Branch protection and the human's review of the pull request are what hold.
- The gates cover the three subagents and `pr`. A hero that edits files itself, or opens a pull
  request another way, is not stopped by them.
- The model gate compares model families (`sonnet`, `fable`), not exact versions. A subagent call
  on another version of the named family passes.
- `hero-factory update --dry-run` prepares the update branch locally and leaves it in the clone;
  nothing is pushed.

## Network access

The CLI runs `git fetch` and `git push` against `origin`; `gh api` to open pull requests, read
their state and read whether the repository is public (`init`, `new`); and `npm install` for `yaml` on first run. `hero-factory update` clones
`https://github.com/joshuawwbrown/hero-factory` (timeout 60 seconds) and opens a pull request with the newer kit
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
