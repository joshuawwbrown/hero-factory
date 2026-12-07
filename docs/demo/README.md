# The demo run

Two real Claude Code sessions with Hero Factory, a day apart, on a small note server called
tinynote. Each session ran headless (`claude -p`) in its own fresh clone, so the second one knew
only what the first had pushed to the `heroes` branch.

The person's two messages were written for the demo. Everything after them is the real run.

| File | What it is |
|---|---|
| [day1.svg](day1.svg), [day2.svg](day2.svg) | the sessions as the README shows them, cut for length ("…" marks a cut) |
| [day1.json](day1.json), [day2.json](day2.json) | what those pictures are drawn from (`node scripts/demo.ts`) |
| [day1.md](day1.md), [day2.md](day2.md) | the full transcripts: every tool call and its result, nothing cut except output past 60 lines |
| [release-docs/](release-docs/) | the hero's folder as the `heroes` branch held it after day 2 |
| [release-docs/*.diff](release-docs/) | the three changes, one per branch (piece 2's branch is built on piece 1's) |

The sample app: `server.js` listens on `PORT` or 8080, prints an error and exits when the port is
taken, and serves `/notes` and `/export`. Its `docs/setup.md` said port 3000, and `docs/api.md`
didn't mention `/export`.

What earlier runs of the same demo found in the kit:

- The hero raised a problem in its reply on day 1 that never reached its records, so day 2 couldn't
  recall it. The Stop hook now saves each reply on its turn, and the next boot shows it; this run
  has that fix.
- The hero had to read the source to learn the plan's format (day 1 shows two failed tries). The
  skill now shows the format; this run predates that.
- In day 2, the gate before the reviewer refused twice: the hero had checked piece 2 against piece
  1's branch, and the gate compares against `main`. It re-ran the check the gate's way and went on.

- At the end of day 2 the flush hook fired early ("hit its context limit"): it counted the
  session's fixed start (system prompt, tools, project files) against the 30%. It now counts only
  growth since the session's first model call.
