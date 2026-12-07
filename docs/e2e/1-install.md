# 1-install

> Install Hero Factory with `npx github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme install`, then commit what it adds on a branch and push the branch. There's no GitHub here, so don't open a pull request; I'll merge it myself.

```
Bash: git status && git branch -a && git remote -v && git log --oneline -3
```

```
Bash: git checkout -b add-hero-factory && npx -y github:joshuawwbrown/hero-factory#claude/awesome-cray-ac2kta-9-readme install 2>&1 | tail -40
```

```
Bash: git status --short && git diff --stat && cat .claude/settings.json && cat .gitignore && git config --get core.hooksPath; echo "hooksPath exit $?"
```

```
Bash: git status --short; git diff --stat; cat .claude/settings.json; cat .gitignore; git config --get core.hooksPath
```

Everything is new files, with no existing files overwritten and no git config changed. Committing and pushing:

```
Bash: git add -A && git status --short | wc -l && git commit -q -m "Install Hero Factory 0.1.0
```

I installed Hero Factory 0.1.0, committed what it added on a new branch, `add-hero-factory`, and pushed that branch to `origin`. The commit is `097d57c`. I didn't open a pull request, and `main` hasn't changed.

**What the installer added (54 files, all new; it didn't change any existing file):**
- **The tool:** `tools/hero-factory.ts` and `tools/hero-factory/`.
- **Claude Code setup:** a `hero` skill, three agents (`researcher`, `writer`, `reviewer`) and `.claude/settings.json`.
- **Supporting files:** `checks/`, `playbooks/change.md`, `.githooks/`, `.github/workflows/hero-factory.yml`, `kit.yaml`, `AGENTS.md`, `CLAUDE.md` and `.gitignore`.
- **Your settings file:** `hero-factory.yaml`, where you set the model for each role, the lint command (`npm run lint`) and which checks to turn off.

**`.claude/settings.json` changes how Claude Code behaves in this repo once it's merged:**
- **Hooks:** it runs `tools/hero-factory.ts` every time you send a prompt, whenever Claude stops, before any subagent starts, and when a session ends.
- **Blocked commands:** Claude won't be allowed to force-push, push straight to `main`, delete branches, run `git reset --hard`, or create or merge pull requests.
- **Allowed without asking:** the tool's own commands.

**After you merge:**
1. Start a new Claude Code session on this repo and run `hero new <id>: <mission>`. Its first run turns on the git hooks and creates the heroes branch. Until then nothing has changed your git config.
2. The installer says you need to protect `main` yourself, by requiring a pull request and the "hero-factory check" status. That's a GitHub setting, so it won't apply on this local remote.
