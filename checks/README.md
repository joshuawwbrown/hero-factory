# checks/

The checks are the gates between a hero's handoffs. Each one is a small program; the hero cannot
open a pull request until the checks for every stage have passed and left a receipt.

**Add your own in `checks/local/<stage>/`.** They run beside these, and `hero-factory update` never
touches them.

## The contract

- A check is any executable file in `checks/<stage>/` or `checks/local/<stage>/`, where the stage
  is `research`, `spec`, `execute`, `review`, `fix` or `pr`. (`fix` also runs the `execute` checks.)
  `.ts`, `.js` and `.mjs` files run with Node, `.sh` with `sh`, `.py` with `python3`; anything else
  must be executable. Files starting with `_` or `.`, and `.md`/`.yaml`/`.json` files, are skipped.
- It is called from the repo root as
  `<check> --stage <stage> --task <missions/<id>/work/<task>> --base <git ref> -- <paths...>`.
  The paths are the files the stage touched; `--base` is the merge base with the target branch.
- It prints a YAML list of findings (JSON is YAML too). Nothing, or `[]`, means clean:

  ```yaml
  - check: local/pr/no-console-log
    file: src/app.ts
    line: 12
    class: debug-print
    message: console.log left in
    severity: fail      # fail | warn
  ```

- Exit 0 means it ran, and the findings decide. Any other exit, a timeout (60 s by default;
  `HERO_FACTORY_CHECK_TIMEOUT_MS` changes it) or output that isn't that YAML counts as a
  failure of the check itself, so a broken check blocks rather than passes silently.
- If a check is wrong in one case, the human can waive it for that task:
  `hero-factory waive <task> <check> --words "<their words>"`. The receipt records the waiver
  and their words.

The sample to copy is [`pr/no-merge-markers.sh`](pr/no-merge-markers.sh): about ten lines of `sh`.

## What ships

| Stage | Check | Fails on (warns on) |
|---|---|---|
| research | `sources` | no Sources section with a link or path; over 1,500 words (long uncited paragraphs) |
| spec | `spec-shape` | not a valid `spec/1`; over 10 outputs; instructions over 300 words; a missing reference; outputs inside `missions/` (acceptance criteria too short to test) |
| execute, fix | `outputs-only` | a changed file the spec does not list as an output; no change at all |
| execute, fix | `lint` | any command under `lint` in `hero-factory.yaml` exiting non-zero |
| execute, fix | `spec-commands` | any of the spec's own `checks:` commands exiting non-zero (`! cmd`: exiting zero); a command that isn't one plain command, matches no pattern under `commands` in `hero-factory.yaml`, or writes a file |
| review | `review-shape` | not a valid `review/1`; a quote that is not in the diff; "changes" with no findings (more than 12 findings) |
| fix | `fix-response` | a review finding with no response in `fix.yaml`; a decline with no reason (warns: a "fixed" quote still being added; for `missing-case` it warns instead if the change is identical to the reviewed one, which needs a current review receipt, else the quote rule applies) |
| pr | `secrets` | key and token shapes, private keys, password literals, personal emails and phone numbers in added lines |
| pr | `file-size` | a file over 100 KB |
| pr | `scratch-files` | `.tmp`, `.bak`, `.orig`, `.log`, `scratch*`, `.DS_Store` and friends |
| pr | `todo-owner` | a new TODO or FIXME that names no owner |
| pr | `kit-paths` | a kit-owned file changed outside `hero-factory update` |
| pr | `page` | on README, llms.txt, AGENTS.md and docs: a command that doesn't exist, an image without alt text, a broken link or anchor, claim words, a name listed under `page_avoid` in `hero-factory.yaml` |
| pr | `lint` | the same linters, once more on the whole change |
| pr | `folder-width`, `test-beside`, `docs-touched` | (a folder over 30 entries; new code with no test; code changed with no doc) |
| pr | `no-merge-markers` | leftover conflict markers (the sample) |

**Style checks can be turned off** with `checks_off` in `hero-factory.yaml`: `page`, `todo-owner`,
`scratch-files`, `test-beside`, `docs-touched`, `file-size`, `folder-width`. The rest are safety
checks and always run.

Put `hero-factory: allow` on a line to exempt it from the line-based checks (secrets, TODOs and
page words), for example a deliberately fake key in a test.
