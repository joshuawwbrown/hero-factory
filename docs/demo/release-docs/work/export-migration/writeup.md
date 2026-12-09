# Piece 4: is GET /export enough for the migration?

Write-up only. Nothing is built (D-006), and server.js is not touched before Monday (D-005).

## What the export gives today

`GET /export` returns `notes.md`, one line per note: `- <text> (<at>)` (server.js, the `/export` handler).

## Where it falls short for a migration

1. **No ids.** The output has no `id`. If the target system needs to keep ids, for example because
   something links to a note by id, those links can't be rebuilt from the export.
2. **Line breaks.** A note with a newline in its text spans several lines. A parser that reads one line per
   note would split it into broken pieces, and nothing marks where a note ends.
3. **Ambiguous text.** A note whose text ends in something like `(2026-...)` can't be reliably
   separated from the timestamp. That's rare, but a parser has to guess.
4. **Lossy by design.** It's a human-readable Markdown list, not a data format, so there's no way to
   round-trip it.

## What already works without any change

`GET /notes` returns the full records as JSON, including `id`, `text` and `at`, with line breaks intact. The same data is in
`notes.json` next to server.js. **For the migration, Nick can probably read `GET /notes` (or copy
`notes.json`) instead of `/export`, with no code change.** That's worth confirming against whatever the
migration actually needs. I don't know its target format.

## Options (for after Monday, if wanted)

- **a) Docs only:** in the migration notes, say to use `GET /notes` or `notes.json`, not `/export`. No code.
  (Recommended first step.)
- **b) Add a machine-readable export,** for example `GET /export?format=json`, or NDJSON with ids. This is a small server change
  plus a test, and it would be its own PR.
- **c) Fix the Markdown export:** add ids, and escape or indent line breaks. It changes an existing
  output that someone may already rely on, so I'd go with (b) over this.

## Open question for the human

What does the migration read, and does it need ids? That decides whether (a) is enough.
