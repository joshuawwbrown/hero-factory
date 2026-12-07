# 3-go

> hero docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready

```
Skill: {"skill":"hero","args":"docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push
```

```
Bash: node tools/hero-factory.ts boot docs-port --request "docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell m
```

```
Bash: cat playbooks/change.md; ls missions/docs-port missions/docs-port/inbox; cat missions/docs-port/inbox/*.yaml; git status; git branch -a; git log --oneline -5; node tools/hero-factory.ts 2>&1 | head -4
```

```
Bash: W="docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready"
```

```
Bash: W="docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready"
```

```
Bash: cat server.js docs/setup.md docs/api.md hero-factory.yaml; ls -R checks
```

Recording your answers, then doing piece 1 (port) and piece 2 (/export) each on its own branch.

```
Bash: node tools/hero-factory.ts answer docs-port Q-002 --answer a --words "docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull
```

Now the specs and branch for piece 1.

```
Bash: set -e
```

```
Bash: git switch -c docs/setup-port main && node tools/hero-factory.ts put missions/docs-port/work/setup-port/spec.yaml '{"schema":"spec/1","goal":"Make docs/setup.md give the port server.js actually uses (
```

```
Agent: writer: Write setup.md port fix
```

```
Bash: git diff; node tools/hero-factory.ts check execute --task missions/docs-port/work/setup-port
```

```
Bash: git add docs/setup.md && git commit -q -m "docs: setup guide uses port 8080 and notes the PORT override
```

```
Agent: reviewer: Review setup.md port fix
```

Piece 1 approved in review; recording it, pushing the branch, then starting piece 2.

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/setup-port/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

```
Bash: git switch -c docs/api-export main && node tools/hero-factory.ts put missions/docs-port/work/api-export/spec.yaml '{"schema":"spec/1","goal":"Document the existing GET /export endpoint in docs/api.md 
```

```
Agent: writer: Write api.md /export docs
```

```
Bash: git status --short; git diff; node tools/hero-factory.ts check execute --task missions/docs-port/work/api-export && git add docs/api.md && git commit -q -m "docs: document GET /export in the API refer
```

```
Agent: reviewer: Review api.md /export docs
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/api-export/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

Both branches are pushed. Updating the plan and recording the turn.

```
Bash: node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"Fix the port in docs/setup.md (3000 -> 8080, note PORT override)","status":"done","check":"Q-0
```

Both branches are ready and pushed. I didn't open any pull requests, and `server.js` is unchanged on both.

**Piece 1: `docs/setup-port`** (commit `9436bfa`)
- In `docs/setup.md`, step 4 now opens `http://localhost:8080/notes`.
- I added one line under it: "The server listens on 8080 by default. Set the PORT environment variable to change it, e.g. `PORT=3000 npm start`."

**Piece 2: `docs/api-export`** (commit `0867928`)
- `docs/api.md` has a new `## GET /export` section after `POST /notes`. It says the endpoint returns every note as a Markdown list, one `- text (timestamp)` line per note, with content type `text/markdown`, as a download named `notes.md`.

For each branch, the edit touched only its one docs file, and the automated checks passed. The reviewer read each one fresh and approved it with no findings.

One question is still open. **Q-001 asks what counts as done.** My earlier suggestion said "merged via reviewed PRs", which doesn't fit your "no PRs for now". Is the mission done once these branches are pushed, or when they're merged? Either way, tell me whether you want PRs, a merge, or to leave the branches as they are. That's your call, and I won't do any of them unless you ask.
