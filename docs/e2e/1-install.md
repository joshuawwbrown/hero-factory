# 1-install

> Install Hero Factory with `npx github:joshuawwbrown/hero-factory install`, then commit what it adds on a branch and push the branch. There's no GitHub here, so don't open a pull request; I'll merge it myself.

```
Bash: git status && git branch -a && git remote -v && git log --oneline -3 && ls -la
```

```
Bash: git checkout -b add-hero-factory && npx --yes github:joshuawwbrown/hero-factory install 2>&1 | tail -40
```

```
Bash: git status --short -uall && cat .claude/settings.json && cat .gitignore && ls .githooks && cat hero-factory.yaml
```

```
Bash: cat package.json && git add -A && git commit -q -m "Install Hero Factory 0.1.0
```

I installed Hero Factory 0.1.0 on a new branch, `add-hero-factory`, committed everything it added in one commit (`b993dc5`), and pushed the branch to `origin`. I didn't open a pull request, and `main` is unchanged.

**What it added**
- The tool itself (`tools/hero-factory.ts` and `tools/hero-factory/`).
- Checks (`checks/`) and a GitHub workflow that runs them (`.github/workflows/hero-factory.yml`).
- Git hooks (`.githooks/pre-commit`, `.githooks/pre-push`).
- Three Claude agents (researcher, writer, reviewer), a `hero` skill and a `playbooks/change.md` playbook.
- `kit.yaml`, `hero-factory.yaml`, `AGENTS.md`, `CLAUDE.md` and a `.gitignore`.
- A new `.claude/settings.json`. The repo didn't have one before.

**Worth knowing before you merge**
- **`.claude/settings.json`:** once merged, Claude Code will run `node tools/hero-factory.ts` every time you send a prompt, when a session stops or ends, and before any subagent starts. It also blocks force-pushes, pushes to `main`, `git reset --hard`, `git branch -D`, `gh pr create`/`merge` and `npm publish`.
- **`hero-factory.yaml`** is your file to edit. It runs `npm run lint` as its lint step, which matches the `lint` script tinynote already has (`node --check server.js`). It also sets which model each role uses, for example `opus` for the main session and `fable` for the reviewer.

**What the installer says comes next**
1. After you merge, open a new Claude Code session on this repo and start a hero with `hero new <id>: <mission>`. Its first run turns on the git hooks and creates the heroes branch.
2. One-time setup only you can do:
   - Protect `main` so it requires a pull request and the "hero-factory check" status. On GitHub that's under Settings, Rules.
   - If you use Claude Code on the web, open this repo on its own in a session, so its hooks and permissions load.
