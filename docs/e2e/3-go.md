# 3-go

> hero docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready

```
Skill: {"skill":"hero","args":"docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push
```

```
Bash: node tools/hero-factory.ts boot docs-port --request "docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell m
```

```
Bash: cat playbooks/change.md && ls missions/docs-port missions/docs-port/* && cat missions/docs-port/inbox/*.yaml && git status && git branch -a && git log --oneline -5 && node tools/hero-factory.ts help 2
```

```
Bash: W="docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready"
```

```
Bash: W="docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready"
```

```
Bash: cat server.js docs/setup.md docs/api.md; ls -R checks
```

Recording your answers, then running the playbook for each doc fix.

```
Bash: node tools/hero-factory.ts answer docs-port Q-002 --answer b --words "docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull
```

Now specs for both tasks.

```
Bash: cat checks/spec/spec-shape.ts | head -60; cat checks/execute/spec-commands.ts | head -40; cat package.json
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/setup-port/spec.yaml '{"schema":"spec/1","goal":"Make docs/setup.md give the port the server really uses: 8080, overridable with the PORT environ
```

```
Bash: git switch -c docs/setup-port && node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"Fix the port in docs/setup.md (3000 to 8080, PORT override)",
```

```
Agent: writer: Fix port in setup.md
```

```
Bash: git diff && node tools/hero-factory.ts check execute --task missions/docs-port/work/setup-port
```

```
Agent: reviewer: Review setup.md port fix
```

Step 1 passed review; committing and pushing its branch, then starting step 2.

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/setup-port/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

```
Bash: git switch -q main && git switch -c docs/api-export
```

```
Agent: writer: Document GET /export
```

```
Bash: git diff && node tools/hero-factory.ts check execute --task missions/docs-port/work/api-export
```

```
Agent: reviewer: Review /export docs
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/api-export/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

Both branches are pushed; I'm confirming server.js is untouched and updating the mission record.

```
Bash: git diff --name-only main origin/docs/setup-port; git diff --name-only main origin/docs/api-export
```

Both doc fixes are done and their branches are pushed. I didn't open any pull requests, and `server.js` is untouched: each branch changes exactly one doc file.

**1. `docs/setup-port`**, which changes `docs/setup.md`
- Step 4 now says `http://localhost:8080/notes` instead of 3000.
- I added one line after the list: "The server listens on 8080 unless the PORT environment variable is set, e.g. `PORT=3000 npm start`." This is option b of Q-002, the one I recommended; I took your "yes" to mean that one.

**2. `docs/api-export`**, which changes `docs/api.md`
- It adds a `## GET /export` section after `POST /notes`. The section says the endpoint returns every note as `text/markdown`, downloaded as `notes.md`. It gives the line format `- <text> (<at>)`, where `<at>` is the ISO 8601 timestamp, and shows one example line.

Each branch is cut from `main` and has one commit. Both passed the playbook's automated checks, and a separate review on a different model approved each one with no findings.

**Still open:** Q-001, what "done" means for this mission. My proposed answer says each fix lands as its own reviewed PR, which doesn't match "no PRs for now". When you're ready, you can either have me open the PRs or merge the branches yourself, and then confirm or reword Q-001.
