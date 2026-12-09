# Playbook: make a change

A worked example of one change, from question to pull request. The hero follows it by default and
may adapt the steps (skip research when the answer is known, split a task that is too wide). The
**handoffs are not optional**: each ends in `hf check <stage>` (`hf` is `node tools/hero-factory.ts`),
which runs programs and leaves a receipt. `hf pr` refuses without the receipts. A hook refuses to
start a `writer` without a current spec receipt, or a `reviewer` without a current execute receipt.
A skipped check shows up as a missing receipt, not as silence.

The example: hero `launch-docs`, task `setup-guide`, "replace steps 3 to 5 of the setup guide with
one install command". Everything for the task lives in `missions/launch-docs/work/setup-guide/`
(`$T` below).

```
 research ──▶ spec ──▶ execute ──▶ review ──▶ fix ──▶ pr
 researcher   hero     writer      reviewer   writer   hf pr
   check       check     check       check     check    check
```

## 0. Branch

Code changes go on their own branch, cut from the main branch: `git switch -c docs/setup-guide`.
The hero's records stay in `missions/`, which git ignores here. The CLI mirrors them to `heroes`.

## 1. Research (only if needed)

Spawn the `researcher` with one question and the note's path:

> Agent(subagent_type: "researcher", model: "sonnet", prompt: "Which install methods does our package support today, and
> which work on a clean machine without extra tools? Write the note to $T/research/install-options.md.")

Then `hf check research --task $T`. It needs a `## Sources` section with a link or path, and at
most 1,500 words.

## 2. Spec

The hero writes the spec itself on a short run, or spawns a planner for a large one. Keep it
small: one goal, at most 10 outputs, instructions under 300 words. Detail goes in a reference
file, not the spec.

```
hf put $T/spec.yaml '{"schema":"spec/1",
  "goal":"Replace steps 3-5 of docs/setup.md with one install command.",
  "outputs":["docs/setup.md"],
  "references":["missions/launch-docs/work/setup-guide/research/install-options.md","docs/setup.md"],
  "instructions":"Keep the tone of the existing guide. Use npx, which the research found works everywhere.",
  "acceptance":["The guide has one install command and it runs on a clean machine.","Steps 1, 2 and 6 are unchanged."],
  "checks":["npm run docs:links"]}'
hf check spec --task $T
```

## 3. Execute

Spawn the `writer` with the spec's path. Name the path in the prompt: the hook looks for it there.

> Agent(subagent_type: "writer", model: "sonnet", prompt: "Make the change in missions/launch-docs/work/setup-guide/spec.yaml.")

Pass the writer's model from `hero-factory.yaml` as the call's `model` (`sonnet` unless the human
changed it; the fixer's in the fix stage).

Then `hf check execute --task $T`. The writer may have changed only the spec's outputs, every
`checks/` rule for the change must pass, and so must the repo's linters (`lint` in
`hero-factory.yaml`) and the spec's own commands. A spec command is one plain command that matches
a pattern under `commands` in `hero-factory.yaml` (greps, git reads, the test runner); `! cmd`
means it must fail. If it fails, send
the writer the findings and run the check again. Cheap checks run here, before the review, so the
expensive model doesn't spend its time on what a script can catch.

## 4. Adversarial review: one round

Spawn the `reviewer` with fresh context: the spec and the diff, nothing else. Pass the reviewer's
model from `hero-factory.yaml` (the briefing lists it; `fable` unless the human changed it) as the
call's `model`. The gate refuses a call on another model. If it's the same model as yours, the PR
body flags a same-model review from the fields recorded below.

> Agent(subagent_type: "reviewer", model: "fable", prompt: "Review the change for
> missions/launch-docs/work/setup-guide/spec.yaml. The diff: git diff $(git merge-base HEAD origin/main).")

Write its JSON reply as the record, then check it. Every quote must appear in the diff. Before
`put`, add two fields to the reviewer's JSON: `model`, the model you passed to the Agent call
(here `fable`), and `hero_model`, your own model (here `opus`). Write both in the short alias form
(`opus`, `fable`, `sonnet`, `haiku`), not a full ID. That is the one instruction for the same-model
case: do not write a note yourself. `hf pr` names the reviewer's model
in the PR body and flags a same-model review when the two are equal.

```
hf put $T/review.yaml '<the reviewer's JSON, plus "model":"fable","hero_model":"opus">'
hf check review --task $T
```

The findings are copied into `findings.yaml`. When the same class keeps coming back, the briefing
says so: that's a check worth writing in `checks/local/`.

## 5. Fix

If the verdict is `changes`, send the `writer` the spec and the findings. Record its answer to
each finding, then check it. The fix stage re-runs the execute checks and checks that every
finding has a response.

```
hf put $T/fix.yaml '{"schema":"fix/1","responses":[{"finding":1,"action":"fixed","note":"names config.yaml and the port setting"}]}'
hf check fix --task $T
```

Still failing after a second try? Stop and ask the human. Don't loop.

If the verdict is `approve` and nothing changed since, skip this step.

## 6. Pull request

Commit the change on its branch, then:

```
git commit -am "docs: one-command install in the setup guide"
hf pr --task $T --title "Setup guide: one install command" \
  --what "Steps 3-5 of docs/setup.md become one npx command." \
  --why "New users got stuck on step 4 (Q-002)."
```

`hf pr` needs current spec, execute and review receipts (and a fix receipt when the review asked for
changes). It runs `check pr` (the housekeeping set), pushes the branch, opens the PR through
GitHub's REST API with a "How it was checked" section built from the receipts, and reads it back.
The same `check pr` runs again in the GitHub Action on every PR.

Then record the turn, and file a request for the merge: merging is the human's.

```
hf ask launch-docs --kind request --title "Merge PR #12 (setup guide)" --context "Checks and review passed; see the PR body."
```
