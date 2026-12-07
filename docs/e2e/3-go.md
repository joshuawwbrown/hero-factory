# 3-go

> hero docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready

```
Skill: {"skill":"hero","args":"docs-port: yes to both pieces, docs only, don't touch the server. go ahead and do them, and push
```

```
Bash: node tools/hero-factory.ts boot docs-port --request "yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they
```

```
Bash: cat playbooks/change.md; cat hero-factory.yaml; git status; git branch -a; git log --oneline -5; ls missions/docs-port missions/docs-port/work 2>/dev/null
```

Recording the human's answers first.

```
Bash: W="yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. tell me when they're ready"
```

```
Bash: node tools/hero-factory.ts answer docs-port Q-002 --answer a --words "yes to both pieces, docs only, don't touch the server. go ahead and do them, and push the branches, but don't open pull requests. 
```

```
Bash: cat docs/setup.md docs/api.md server.js package.json
```

Task 1: the port fix.

```
Bash: git switch -c docs/setup-port && node tools/hero-factory.ts put missions/docs-port/work/setup-port/spec.yaml '{"schema":"spec/1","goal":"Make docs/setup.md give the port the server actually uses (8080
```

```
Agent: writer: Write setup.md port fix
```

```
Bash: node tools/hero-factory.ts check execute --task missions/docs-port/work/setup-port; git diff
```

```
Agent: reviewer: Review setup.md port fix
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/setup-port/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

```
Bash: git push -u origin docs/setup-port 2>&1 | tail -3 && git switch main && git switch -c docs/api-export
```

The port fix is pushed on `docs/setup-port`. Now starting the `/export` docs on `docs/api-export`.

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/api-export/spec.yaml '{"schema":"spec/1","goal":"Document GET /export in docs/api.md so it matches server.js.","outputs":["docs/api.md"],"referen
```

```
Agent: writer: Write api.md export section
```

```
Bash: node tools/hero-factory.ts check execute --task missions/docs-port/work/api-export; git diff
```

```
Agent: reviewer: Review api.md export section
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/work/api-export/review.yaml '{"schema":"review/1","verdict":"approve","findings":[],"model":"fable","hero_model":"opus"}' && node tools/hero-factory.t
```

Now updating the plan and record.

```
Bash: H="node tools/hero-factory.ts"; $H put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"setup.md: change the port in step 4 from 3000 to 8080 (and mention PORT overrides it)"
```

```
Bash: node tools/hero-factory.ts put missions/docs-port/plan.yaml '{"schema":"plan/1","steps":[{"id":1,"title":"setup.md: change the port in step 4 from 3000 to 8080 (and mention PORT overrides it)","status
```

Both doc fixes are done and pushed, each on its own branch. I didn't open any pull requests and didn't touch `server.js`.

**`docs/setup-port`** changes `docs/setup.md`:
- Step 4 now says `http://localhost:8080/notes` instead of `3000`.
- A new line under the steps says the server uses 8080 by default and that the `PORT` environment variable changes it, e.g. `PORT=3000 npm start`.

**`docs/api-export`** changes `docs/api.md`:
- A new `GET /export` section says it downloads every note as `notes.md` (`text/markdown`), one line per note: `- <text> (<timestamp>)`, with the timestamp as the note's ISO 8601 creation time. I checked this against `server.js`.

For each branch, the automated checks passed (lint, the spec's text checks, and a check that only the one doc file changed). A separate review on a different model approved each change with no findings.

Two things are still yours:
- **Q-001 (what "done" means):** this is still open, and I started work before it was settled because you said to go ahead. My earlier suggestion ended with "each fix merged via its own approved PR", which no longer fits since you don't want PRs. Do you want to call it done now that the branches are pushed, or once they're merged?
- **The two branches:** they're waiting on `origin`. Tell me if you want PRs opened later; merging stays with you.
