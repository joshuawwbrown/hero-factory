# 2-new

> hero new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it's been on 8080 for ages, and docs/api.md doesn't mention /export at all. make a plan with one piece per fix so i can say yes to each. don't change any files yet

```
Skill: {"skill":"hero","args":"new docs-port: our docs are out of date. docs/setup.md says the server runs on port 3000 but it'
```

```
Bash: ls; ls docs; grep -rn "3000\|8080\|export" --include=* -I . 2>/dev/null | grep -v node_modules | grep -v "^./tools\|^./.claude\|^./playbooks\|^./missions" | head -30
```

```
Bash: cat server.js docs/setup.md docs/api.md
```

Facts confirmed. Creating the mission.

```
Bash: node tools/hero-factory.ts new docs-port "Bring docs up to date: setup.md port 3000 -> 8080, and document GET /export in api.md" --done-when "docs/setup.md gives port 8080 (and the PORT override) and 
```

```
Bash: H="node tools/hero-factory.ts" && \
```

```
Bash: \
```

Retrying the same steps without the line continuations.

```
Bash: node tools/hero-factory.ts ask docs-port --kind question --title "Approve piece 1: fix the port in docs/setup.md" --context "server.js:5 uses PORT env or 8080; docs/setup.md:6 says http://localhost:30
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"Fix the port in docs/setup.md (3000 -> 8080, note PORT override)","status":"todo","check":"hum
```

```
Bash: node tools/hero-factory.ts turn docs-port --asked "new mission: plan port fix and /export docs, one piece per fix, no file changes" --did "Confirmed against server.js: port is 8080 (PORT env overrides
```

I've set up mission **docs-port** and written a plan with one piece per fix. I haven't touched `docs/` or `server.js`; the only writes so far are the mission's own records.

I checked `server.js` first, and both problems are real:
- **Port:** the server uses the `PORT` environment variable and falls back to 8080 (`server.js:5`). `docs/setup.md:6` still says `http://localhost:3000/notes`.
- **Export:** `GET /export` exists (`server.js:23`). It sends back all notes as a Markdown list (`- text (timestamp)`) as a file called `notes.md`. `docs/api.md` only covers `GET /notes` and `POST /notes`.

Three things need your answer:

**Q-001: What counts as done?** My suggestion: `docs/setup.md` shows port 8080 and mentions that `PORT` can change it, `docs/api.md` documents `GET /export`, both match `server.js`, and each change gets reviewed and merged through a PR you approve. Is that right?

**Q-002, piece 1: fix the port in `docs/setup.md`.** Change 3000 to 8080 and add one line saying `PORT` overrides it.
- a) Yes, as described *(recommended)*
- b) Yes, but only change 3000 to 8080, with no line about `PORT`
- c) Hold off

**Q-003, piece 2: document `GET /export` in `docs/api.md`.** Add a `## GET /export` section in the same style as the existing ones, saying what it returns and that it downloads as `notes.md`.
- a) Yes, as described *(recommended)*
- b) Yes, but with different wording or detail (tell me how)
- c) Hold off

Each piece you approve gets its own spec, edit, review and PR. Nothing gets merged without you.
