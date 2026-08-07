---
name: exploring-code-graph
description: This skill should be used when exploring or onboarding onto a codebase indexed on Akashic Record, or answering structural questions — where a symbol is defined or used, how a request flows, how modules cluster. Trigger phrases include "how is this codebase structured", "where is X defined", "who calls Y", "trace this flow", "這個 repo 的架構長怎樣", "這個函式誰在用", "從入口追一下流程", or starting work in an unfamiliar repo that is indexed on the platform.
---

# Exploring the Code Graph

Exploration order for a codebase indexed on Akashic Record, via the
`akashic` MCP server. This is not a tool-parameter reference — consult
each tool's own schema for call signatures.

## Core rule: wide to narrow

Start from aggregated views and descend to symbols — never the reverse. A
symbol-level answer without the module context around it misleads: the
definition you found may be one of three implementations, or dead code.

## Workflow

1. **Get the lay of the land.** `get_project_summary` — branches, note
   counts by category, module and chunk counts. In an unfamiliar repo this
   step is not optional.
2. **Architecture questions go to the aggregate tools.** `global_query`
   answers broad architecture and theme questions from Leiden community
   summaries — for a targeted two-symbol relationship, use the symbol and
   flow tools below instead. `detect_code_communities` shows how the call
   graph clusters into modules-in-practice (which may differ from the
   directory layout — and symbols with no CALLS edges appear in no
   community at all).
3. **Navigate symbols precisely.** `goto_definition` resolves a name to
   its definition(s); `find_references` lists direct call sites;
   `find_implementations` resolves direct (single-hop) trait/class
   implementation relations — incoming (who implements this) or outgoing
   (what this declares) per call; reaching transitive implementors
   through an intermediate abstraction takes repeated calls.
4. **Follow the flow.** `traverse_code_calls` walks CALLS edges upstream
   or downstream from a symbol; `trace_execution_flow` traces from entry
   points (API handlers, main, tests) down through the system.
5. **Unknown name? Search first.** When the symbol's exact name is
   unknown, `search_knowledge` with mode `code` finds it; then continue
   with the precise tools.
6. **Respect confidence.** CALLS edges carry confidence scores. Treat
   low-confidence edges as leads to verify in source, not as facts to
   assert.

## Tools

| Step | Tool | Purpose |
| --- | --- | --- |
| Overview | `get_project_summary` | Repo-level counts and recent activity |
| Architecture | `global_query`, `detect_code_communities` | Community-level structure |
| Symbols | `goto_definition`, `find_references`, `find_implementations` | Precise navigation |
| Flow | `traverse_code_calls`, `trace_execution_flow` | Call-graph traversal |
| Fallback | `search_knowledge` (mode `code`) | Find symbols by fuzzy name |

These appear to Claude Code as `mcp__plugin_akashic_akashic__<tool-name>` once the
`akashic` MCP server connects (see `/mcp` to confirm connection).

## What not to do

- Do not assert code behavior from graph edges alone — read the source for
  anything low-confidence or surprising.
- Do not skip `get_project_summary` in an unfamiliar repo.
- Do not page through symbols one by one when a single traverse or flow
  call answers the question.
- Before *changing* what you found, switch to the `assessing-impact`
  skill.
