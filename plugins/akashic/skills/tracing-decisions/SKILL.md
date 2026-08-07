---
name: tracing-decisions
description: This skill should be used when answering why existing code or architecture is the way it is, when suspecting a pattern is deliberate, or before proposing to undo or rework an existing design. Trigger phrases include "why is this designed this way", "is this intentional", "who decided this", "what's the history here", "當初為什麼這樣設計", "這是不是故意的", "這段的歷史是什麼", or any review comment proposing to remove something that looks odd but might be load-bearing.
---

# Tracing Decisions

Discipline for answering "why is it like this" from recorded history on
Akashic Record, instead of guessing from code archaeology. This is not a
tool-parameter reference — consult each tool's own schema for call signatures.

## Core rule: recorded decisions beat inference

Before explaining or challenging an existing design, check whether a
DECISION note answers it. Code shows *what*; only the decision record
shows *what else was considered and why it lost*. Proposing to undo a
recorded decision without reading it first wastes everyone's time.

## Workflow

1. **Start from the symbol.** Call `trace_decision_history` on the
   function or type under discussion — it returns the decisions attached
   to it and their SUPERSEDES chains.
2. **Follow the lineage.** For one specific decision,
   `get_decision_lineage` returns the full SUPERSEDES chain plus the code
   the decision is attached to. The newest decision governs; a superseded
   one explains history, not current policy.
3. **Read the narrative when context is thin.** `list_sagas` for the
   repo, then `get_saga_timeline` for the chronological thread (including
   superseded notes) around an issue, branch, or topic.
4. **Quote, don't paraphrase from memory.** When the answer comes from a
   decision note, cite it (id and title) so the human can follow the
   trail.
5. **Record new decisions.** When the discussion *changes* the decision,
   hand off to the `capturing-knowledge` skill: save a DECISION note and
   supersede the old one.

## Tools

| Step | Tool | Purpose |
| --- | --- | --- |
| Symbol history | `trace_decision_history` | Decisions attached to a symbol + chains |
| Lineage | `get_decision_lineage` | Full SUPERSEDES chain for one decision |
| Narrative | `list_sagas`, `get_saga_timeline` | Chronological thread around a topic |

These appear to Claude Code as `mcp__plugin_akashic_akashic__<tool-name>` once the
`akashic` MCP server connects (see `/mcp` to confirm connection).

## What not to do

- Do not answer "why" questions purely from code reading when decision
  records exist — check first.
- Do not treat a superseded decision as current policy.
- Do not leave a reversed decision unrecorded — capture it via the
  `capturing-knowledge` skill.
- For how-does-this-library-work documentation questions, use the
  `using-akashic` skill — this skill is for recorded decision history.
