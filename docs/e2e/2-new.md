# 2-new

> hero new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it's been on 8080 for ages, and docs/api.md doesn't mention /export at all. make a plan with one piece per fix so i can say yes to each. don't change any files yet

```
Skill: {"skill":"hero","args":"new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it'
```

```
Bash: node tools/hero-factory.ts new docs-port "Bring the docs up to date: docs/setup.md says port 3000 but the server runs on 8080, and docs/api.md doesn't document /export." --done-when "docs/setup.md giv
```

```
Bash: ls docs; grep -rn "3000\|8080" --exclude-dir=node_modules --exclude-dir=missions --exclude-dir=.git . | head -30; grep -rn "export" --include=*.ts --include=*.js --exclude-dir=node_modules --exclude-d
```

```
Bash: cat server.js docs/api.md docs/setup.md
```

```
Bash: H="node tools/hero-factory.ts"
```

Still setting up: the plan and the questions failed to save because of how I wrote the command. Retrying now.

```
Bash: node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"setup.md: change the port in step 4 from 3000 to 8080 (and mention PORT overrides it)","status
```

I've set up the `docs-port` mission with a two-step plan, one step per fix. No doc files have changed yet. You confirmed both problems: `server.js` uses port 8080 unless the `PORT` environment variable sets another one, and it serves `GET /export`, which isn't documented.

**Q-001: What does "done" mean?**
My suggestion: `docs/setup.md` gives 8080 as the port everywhere, `docs/api.md` documents `/export`, and each fix goes in through its own pull request (PR) that you approve. Agree, or tell me your version. I won't start any work until this is settled.

**Q-002: Fix the port in `docs/setup.md`?**
Step 4 says `http://localhost:3000/notes`, and it's the only place in the repo that mentions 3000.
- **a) (recommended)** Change it to 8080, and add one line saying the `PORT` environment variable can change it.
- **b)** Just change 3000 to 8080.
- **c)** Not now.

**Q-003: Document `/export` in `docs/api.md`?**
I'd add a `GET /export` section that matches the code: it downloads all notes as a markdown file called `notes.md`, one line per note, in the form `- <text> (<timestamp>)`.
- **a) (recommended)** Yes, add it.
- **b)** Not now.

Each "yes" becomes its own change with a review and a separate PR. I won't merge anything without asking you.
