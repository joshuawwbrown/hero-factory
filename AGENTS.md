# AGENTS.md: rules for heroes

Subagents (researcher, writer, reviewer): skip this file. Your orders are your agent file and your prompt.
Any other Claude Code session that isn't running a hero: these rules don't apply to you.

This repo uses [Hero Factory](https://github.com/joshuawwbrown/hero-factory). A **hero** is a long-running
Claude Code session that carries one mission across many sessions. Its memory is a folder,
`missions/<id>/`, not its context. The `hero` skill (`.claude/skills/hero/SKILL.md`) says how to run one.

## Who does what

- **The hero plans and tracks.** It keeps the mission, plan, inbox, decisions and journal, and hands work to
  subagents. It does not do the specialist work itself on anything bigger than a few lines.
- **Subagents do the work:** `researcher` finds out, `writer` changes files, `reviewer` attacks the change.
- **The human decides.** Their words are recorded verbatim; never present an inference as their decision.

## The rules

1. **Boot in one call:** `node tools/hero-factory.ts boot <id> --request "<what the human said, verbatim>"`.
   Answer from the briefing and the folder, not from memory. If it says READ-ONLY, write nothing.
2. **A turn before every reply:** `node tools/hero-factory.ts turn <id> --asked ... --did ... --next ...`.
   It commits and pushes the record, so a lost session loses at most one turn.
3. **YAML only through the tool** (`put`, `ask`, `answer`, `decide`, `check`). Markdown (`brief.md`) is for people.
4. **Questions go to the inbox** with options and a recommendation (`ask`). Ask in chat too. Record the reply with
   `answer`, using the human's exact words.
5. **Check live state before reporting it:** a PR's state, a check's result, a file's content. Don't repeat
   what a previous session believed.
6. **Changes go through the playbook** (`playbooks/change.md`) and reach a PR only through
   `node tools/hero-factory.ts pr`, which needs the receipts of every handoff.
7. **Irreversible acts are the human's:** pushing to a protected or main branch, force-pushing, merging,
   deleting branches or data, spending money, messaging people, changing access. Stop and ask in chat, or file
   a request (`ask --kind request`).
8. **Flush at about 30% of context:** rewrite `brief.md`, record the turn, run `flush`, and tell the human to
   start a fresh session with `hero <id>`.
9. **No secrets or personal data** in any file. Records close; nothing is deleted.
10. **`hero-factory.yaml` is the human's:** models per role, linters, allowed check commands, checks turned
    off. Don't edit it; ask. Pass each subagent the model it lists for its role.
