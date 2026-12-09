# release-docs: where we are

Done-when is agreed (D-001). Someone new can follow docs/setup.md and docs/api.md to get tinynote running on
8080 (or another port via PORT) and pull a full export from GET /export, with each change merged by its own PR.

Pieces 1-3 are done and committed on local branches. None is pushed and no PRs are open, because the human said not to open them (D-007):
- `docs/setup-port` (088f58d): step 4 port 3000 -> 8080.
- `docs/setup-port-in-use` (9ce2968), built on top of piece 1: "If port 8080 is taken" section. Docs only, no server.js change (D-005).
  The error text was checked by running a second server on a taken port. It gives only the macOS/Linux form of the command; Windows isn't covered.
- `docs/api-export` (0035e28): GET /export documented with its limits.
Each piece passed the execute checks and a fable review (approve, no findings), and check pr passes on each.

Piece 4 is a write-up only (D-006), in work/export-migration/writeup.md. /export is lossy (no ids, notes with line breaks get split),
so the migration should probably read GET /notes or notes.json instead. Options (a) docs, (b) a JSON export, (c) fix the Markdown export.

Waiting on the human (reviewing tonight): which PRs to open (piece 2's goes after piece 1's), whether to push the branches, and
what the migration reads and whether it needs ids. When they say to open PRs, run `hf pr` per task. The receipts are current.
