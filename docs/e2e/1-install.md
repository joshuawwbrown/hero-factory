# 1-install

> Install Hero Factory with `npx github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme install`, then commit what it adds on a branch and push the branch. There's no GitHub here, so don't open a pull request; I'll merge it myself.

```
Bash: git status; git branch -a; git remote -v; git log --oneline -3
```

```
Bash: git checkout -b install-hero-factory && npx -y github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme install 2>&1 | tail -40
```

```
Bash: git status --short; git diff; cat .claude/settings.json; ls -la .githooks; cat .gitignore
```

```
Bash: git add -A && git status --short | wc -l && git commit -q -F - <<'EOF'
```

I installed Hero Factory 0.1.0, committed the 48 files it added as `30b5dd6` on a new branch, `install-hero-factory`, and pushed that branch to `origin`. `main` is unchanged, and I didn't open a pull request.

**What it added:**
- **The tool:** `tools/hero-factory.ts` and the `tools/hero-factory/` folder.
- **Claude Code setup:** a `hero` skill and three agents: researcher, writer and reviewer.
- **Supporting files:** `checks/`, `playbooks/change.md` and `kit.yaml`.
- **Git and CI:** pre-commit and pre-push hooks in `.githooks/`, and a check in `.github/workflows/hero-factory.yml`.
- **Project files:** new `AGENTS.md`, `CLAUDE.md` and `.gitignore`. The `.gitignore` ignores `node_modules/`, `.hero-factory/` and `/missions/`.
- **`.claude/settings.json`:** this is new, since the repo had no settings file. It does three things:
  - **Allows** commands that run the tool.
  - **Blocks** force pushes, pushing to `main`, deleting branches, `git reset --hard`, creating or merging PRs with `gh`, and `npm publish`.
  - **Adds hooks** that run the tool automatically in Claude Code sessions on this repo: when you send a message, when Claude stops, before a subagent is launched, and when a session ends.

I checked what was added before committing and saw nothing secret.

**What the installer says comes next:**
1. After you merge, start a new Claude Code session on this repo and run `hero new <id>: <mission>`. The first run turns on the git hooks and creates a `heroes` branch.
2. Two things only you can do, once:
   - On GitHub, protect `main` so it requires a pull request and the "hero-factory check" status.
   - On Claude Code on the web, open this repo by itself so its hooks and permissions load.
