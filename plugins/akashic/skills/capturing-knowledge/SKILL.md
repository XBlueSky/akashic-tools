---
name: capturing-knowledge
description: This skill should be used when a finding, decision, configuration quirk, or onboarding lesson is worth recording to the Akashic Record knowledge base, or when an existing note turns out to be outdated. Trigger phrases include "save this to akashic", "record this decision", "write this down for the team", "this note is stale", "記下來", "存到 akashic", "這個發現要留著", "這則筆記過時了", or the natural end of a debugging or architecture discussion that produced a conclusion worth keeping.
---

# Capturing Knowledge

Discipline for writing to the Akashic Record knowledge base via the
`akashic` MCP server: when to save, how to categorize, and how to retire
outdated notes. This is not a tool-parameter reference — consult each
tool's own schema for call signatures.

## Core rule: search before saving

Before every `save_note`, run `search_knowledge` (mode `notes`) with the
key terms of the would-be note. The platform's dedup gate is semantic
(embedding similarity): it hard-blocks near-duplicates and warns on
moderate overlap, but it cannot decide *intent* for you — skip saving,
supersede the older note, or save anyway because the overlap is
superficial. Searching first is how you make that call before the gate
forces it. If an existing note already covers the fact and is correct, do
not save. If it exists but is outdated, supersede it (step 5) instead of
adding a contradicting sibling.

## Workflow

1. **Decide it is worth keeping.** Save conclusions, not process: root
   causes, design decisions and their why, non-obvious configuration,
   onboarding gotchas. Do not save what the repo already records (code
   structure, git history, README content).
2. **Search first.** `search_knowledge` with mode `notes`, scoped to the
   repo, before writing anything.
3. **Pick exactly one category:**
   - `ARCHITECTURE` — how and why a system is shaped: boundaries,
     responsibilities, data flow.
   - `BUG_FIX` — root cause and fix of a specific defect.
   - `CONFIG` — non-obvious configuration, environment, or deployment
     facts.
   - `ONBOARDING` — what a newcomer needs that no document covers.
   - `DECISION` — a choice made among named alternatives, with the why.
4. **Save.** Call `save_note` linked to the current repo and branch. State
   the fact, the why, and how to apply it. If a saga exists for the
   current thread of work, attach the note by reusing the saga's exact
   `issue_ref`/`topic` string from `list_sagas` output — attachment is by
   exact string match, and a mistyped string silently starts a new saga.
5. **Retire what it replaces.** If the new note replaces an old one, pass
   the old note's id in `save_note`'s `supersedes` field — one atomic
   call, and the recovery path the dedup gate's WARN message itself
   recommends. Use the standalone `supersede_note` tool to link two notes
   that are both already saved. Never delete, and never leave two
   contradicting notes live.
6. **Tend the garden occasionally.** When working in a repo with many
   notes, check `get_note_health` for stale or unused notes and propose
   supersedes for the ones you can improve.

## Tools

| Step | Tool | Purpose |
| --- | --- | --- |
| Search | `search_knowledge` (mode `notes`) | Find semantic duplicates before saving |
| Save | `save_note` | Write the note (category + repo/branch link) |
| Retire | `save_note` (`supersedes`) or `supersede_note` | Replace atomically, or link after the fact |
| Sagas | `list_sagas` | Find the narrative thread to attach to |
| Hygiene | `get_note_health` | Stale detection and usage stats |

These appear to Claude Code as `mcp__plugin_akashic_akashic__<tool-name>` once the
`akashic` MCP server connects (see `/mcp` to confirm connection).

## What not to do

- Do not save without searching first.
- Do not delete or contradict an outdated note — supersede it.
- Do not save session-local trivia or facts derivable from the code.
- Do not pick `DECISION` for a mere observation — a decision names the
  alternatives it beat. For *reading* decision history, use the
  `tracing-decisions` skill.
