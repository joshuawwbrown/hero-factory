# 2-new

> hero new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it's been on 8080 for ages, and docs/api.md doesn't mention /export at all. make a plan with one piece per fix so i can say yes to each. don't change any files yet

```
Skill: {"skill":"hero","args":"new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it'
```

```
Bash: node tools/hero-factory.ts new docs-port "Bring the docs up to date: docs/setup.md says port 3000 but the server runs on 8080, and docs/api.md doesn't document /export." --done-when "docs/setup.md giv
```

```
Bash: ls; ls docs; grep -rn "3000\|8080" --exclude-dir=node_modules --exclude-dir=missions --exclude-dir=.git . | head -30; grep -rn "export" --include=*.ts --include=*.js --include=*.py -il --exclude-dir=n
```

```
Bash: cat server.js docs/setup.md docs/api.md
```

```
Bash: hf(){ node tools/hero-factory.ts "$@"; } && \
```

I'm saving the plan and the approval questions to the mission record. My first command was rejected, so I'm running it again in smaller pieces.

```
Bash: node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"Fix the port in docs/setup.md (3000 to 8080)","status":"todo","check":"human approves Q-002; r
```

```
Bash: node tools/hero-factory.ts ask docs-port --kind question --title "Step 1: fix the port in docs/setup.md" --context "setup.md step 4 says http://localhost:3000/notes; server.js uses the PORT env var, e
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/next.yaml '{"schema":"next/1","items":[{"text":"Answer Q-001 (done-when)","who":"human"},{"text":"Approve or decline Q-002 (step 1, port fix)","who":"
```

I've set up the `docs-port` mission and written a two-step plan. The docs themselves are unchanged. The only files written are the mission's own records in `missions/docs-port/`, which were saved to the `heroes` branch.

**What I found** (read-only):
- `server.js:5` uses the `PORT` environment variable if it's set, and 8080 otherwise. `docs/setup.md` step 4 says `http://localhost:3000/notes`, and that is the only mention of 3000 anywhere in the repo.
- `server.js:23` has `GET /export`, which downloads the notes as a markdown file called `notes.md`. Each note becomes one line: `- <text> (<timestamp>)`. `docs/api.md` only covers `GET /notes` and `POST /notes`.

**Three things for you to answer:**

**Q-001: What counts as done?** My suggestion:
- `setup.md` gives port 8080 everywhere.
- `api.md` describes `/export` the way the code actually behaves.
- Each fix gets your approval, then lands as its own reviewed PR.

Say yes or reword it.

**Q-002: Step 1, fix the port in `docs/setup.md`**
- a) Change 3000 to 8080, nothing more.
- **b) Change it to 8080 and add one line saying the `PORT` environment variable overrides it (recommended).** The server's own error message tells people to set `PORT` when the port is taken, so the docs should mention it.
- c) Not now.

**Q-003: Step 2, document `GET /export` in `docs/api.md`**
- **a) Add a `GET /export` section in the same style as the others: what it returns, the line format and the download filename (recommended).**
- b) Not now.

You can answer all three in one line, e.g. "Q-001 yes, Q-002 b, Q-003 a". Nothing gets edited until you approve a step.
