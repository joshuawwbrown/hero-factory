# The demo run

What the commands printed during the demo mission, saved as they came out. The hero's own records
are in [missions/demo/](../../missions/demo/), and the change it produced is
[missions/demo/work/setup-guide/change.diff](../../missions/demo/work/setup-guide/change.diff).

The sample app was a small note server with a thin setup guide. The hero ran the playbook once:
research (a Sonnet researcher), a spec, the change (a Sonnet writer), one adversarial review (a
different, stronger model, with fresh context), one fix, and `pr --dry-run`, because the sample's
origin was a local repo with no GitHub behind it. Then it flushed. Day 2 booted on a fresh clone,
with nothing local, and the briefing came back from the `heroes` branch.

The human's answer to Q-001 was given by the session that built the kit, standing in for a person;
D-001 says so.

| File | Step |
|---|---|
| [01-new.txt](01-new.txt) | `new`: the hero and Q-001 |
| [02-boot.txt](02-boot.txt) | day 1 `boot` |
| [03-answer.txt](03-answer.txt) | the answer to Q-001, recorded as D-001 |
| [04-check-research.txt](04-check-research.txt) | `check research` |
| [05-check-spec.txt](05-check-spec.txt) | `check spec` |
| [06-check-execute.txt](06-check-execute.txt) | `check execute` |
| [07-check-review.txt](07-check-review.txt) | `check review` |
| [08-check-fix.txt](08-check-fix.txt) | `check fix` |
| [09-pr-dry-run.txt](09-pr-dry-run.txt) | `pr --dry-run` |
| [10-flush.txt](10-flush.txt) | `flush` |
| [11-day2-boot.txt](11-day2-boot.txt) | day 2 `boot`, from a fresh clone |
