---
name: assessing-impact
description: This skill should be used before modifying, refactoring, or deleting code in a repo indexed on Akashic Record, and when judging how risky a diff is. Trigger phrases include "what breaks if I change this", "is it safe to delete", "blast radius", "how risky is this diff", "改這個會影響什麼", "這個可以刪嗎", "這個 diff 風險多大", or any plan to change a widely used symbol.
---

# Assessing Impact

Blast-radius analysis before changing code, via the `akashic` MCP server.
This is not a tool-parameter reference — consult each tool's own schema
for call signatures.

## Core rule: measure before you cut

Impact analysis costs one tool call; an unmeasured refactor of a
widely-used symbol costs a broken build or a subtle regression. Run the
analysis before proposing the change, and let the numbers decide how much
verification the change needs.

## Workflow

1. **Single symbol → `analyze_impact`.** Weighted scoring across CALLS,
   IMPORTS_FROM, EXPLAINS, attached-notes, and execution-flow signals for
   one symbol or file.
2. **A diff → `analyze_change_impact`.** For the *set* of symbols a diff
   touches, always use the change-set tool. Never approximate a
   multi-symbol change by summing single-symbol runs: shared dependents
   get double-counted and interaction effects vanish.
3. **Deletion → `detect_dead_code`, then verify.** Its output is ranked
   *candidates* (zero inbound CALLS, entry points excluded), not proof —
   dynamic dispatch, reflection, and external callers are invisible to
   the graph. Read the candidate's source and grep for indirect uses
   before deleting.
4. **Read scores conservatively.** High impact means "go read those call
   sites before changing", not "don't change it". Low impact on a
   low-confidence subgraph still needs verification.
5. **After the change lands,** notes and docs that EXPLAIN the changed
   symbols may now be stale — check `get_note_health` and supersede via
   the `capturing-knowledge` skill.

## Tools

| Step | Tool | Purpose |
| --- | --- | --- |
| One symbol | `analyze_impact` | Blast radius of changing one symbol/file |
| Change set | `analyze_change_impact` | Combined blast radius of a diff's symbols |
| Deletion | `detect_dead_code` | Ranked dead-code candidates |

These appear to Claude Code as `mcp__plugin_akashic_akashic__<tool-name>` once the
`akashic` MCP server connects (see `/mcp` to confirm connection).

## What not to do

- Do not sum single-symbol impact runs to fake a change-set analysis.
- Do not treat dead-code candidates as proof of safe deletion.
- Do not skip the analysis because "it's a small diff" — it is one call.
