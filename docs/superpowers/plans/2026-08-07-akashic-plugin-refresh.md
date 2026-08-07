# Akashic Consumer Plugin Refresh — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Realign akashic-tools to the post-refactor platform contract (single port 8081, all-tools auth, CIMD OAuth) and extend the `akashic` consumer plugin with four knowledge-work skills plus a lightweight session-start hook.

**Architecture:** All work is inside this marketplace repo. Task 1 fixes stale contract references and refreshes vendored-contract provenance; Tasks 2–3 add four SKILL.md files (full content in this plan); Task 4 adds the hook; Task 5 updates docs/versions and runs the full verification pass. Spec: `docs/superpowers/specs/2026-08-07-akashic-plugin-refresh-design.md`.

**Tech Stack:** Claude Code plugin layout (skills/, hooks/, .mcp.json), bash, JSON. No packer (TypeScript) changes.

## Global Constraints

- Plugin file content is English; skill `description` frontmatter additionally carries 繁體中文 trigger phrases.
- `${CLAUDE_PLUGIN_ROOT}` for every intra-plugin path; no absolute paths anywhere.
- No changes under `plugins/akashic-docs/` or `packages/` (except a minimal line edit if the Task 1 sweep finds a stale contract reference there — report it first).
- Default port is 8081 everywhere; `8080` must not appear outside `docs/proposals/` and `docs/superpowers/`.
- `.mcp.json` must NOT gain a `headers` field (it would break the automatic OAuth flow).
- Conventional commit messages (semantic-release parses them).
- Skill bodies teach when/in-what-order, never tool parameters; tool signatures live in each tool's schema.

**Controller notes (not implementer tasks):**

- After Task 2 and Task 3 reviews, additionally dispatch the `plugin-dev:skill-reviewer` agent on each new skill; triage its findings like review findings.
- The final whole-branch review additionally includes a `plugin-dev:plugin-validator` agent run over both plugins.
- The live drill (spec §7.5: local marketplace install + CIMD OAuth against the dev stack through nginx) is operator-in-the-loop, after merge readiness — not part of any task below.
- Implementers for Tasks 2–3 must load `plugin-dev:skill-development` via the Skill tool before writing; Task 4's implementer loads `plugin-dev:hook-development`.

---

### Task 1: Contract realignment + provenance refresh

**Files:**
- Modify: `plugins/akashic/.mcp.json`
- Modify: `plugins/akashic/commands/akashic-discover.md` (one line)
- Regenerate: `CONTRACT_VERSION.json` (via `scripts/contract-sync.mjs`)

**Interfaces:**
- Consumes: akashic-record checkout at `../akashic-record`, main @ `6c2bd9c`.
- Produces: 8081 defaults that Tasks 4–5 repeat verbatim.

- [ ] **Step 1: Rewrite `.mcp.json`** with exactly:

```json
{
  "mcpServers": {
    "akashic": {
      "type": "http",
      "url": "${AKASHIC_MCP_URL:-http://localhost:8081/mcp}"
    }
  }
}
```

- [ ] **Step 2: Fix the discover fallback.** In `plugins/akashic/commands/akashic-discover.md`, replace the line

```
3. Otherwise `http://localhost:8080` (the local-pilot default).
```

with

```
3. Otherwise `http://localhost:8081` (the local-pilot default).
```

- [ ] **Step 3: Residue sweep.** Run:

```bash
grep -rn -i --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=docs \
  -e '8080' -e '/sse' -e 'MCP_LOOPBACK' -e 'anonymous' .
```

Expected: zero hits (exit 1). If anything unexpected appears (e.g. inside `packages/*/dist`), report it in your report file with context instead of editing blindly — the controller decides whether it is in scope.

- [ ] **Step 4: Commit**

```bash
git add plugins/akashic/.mcp.json plugins/akashic/commands/akashic-discover.md
git commit -m "fix(akashic): realign MCP defaults to the single-port 8081 contract"
```

- [ ] **Step 5: Refresh contract provenance.** Run:

```bash
cd ../akashic-record && git rev-parse HEAD   # must print 6c2bd9c...; if not, STOP and report
cd - && node scripts/contract-sync.mjs
git diff --stat
```

Expected: only `CONTRACT_VERSION.json` changed, and within it only `source_commit` and `synced_at` (schemas/fixtures hashes identical). If a hash changed, STOP and report BLOCKED — that is contract drift the spec says must be surfaced, not papered over.

- [ ] **Step 6: Gate check.** Run `node scripts/contract-gate.mjs`. Expected: exit 0, no FAIL lines.

- [ ] **Step 7: Commit**

```bash
git add CONTRACT_VERSION.json
git commit -m "chore(contract): refresh provenance to akashic-record 6c2bd9c"
```

---

### Task 2: Skills — capturing-knowledge + tracing-decisions

**Files:**
- Create: `plugins/akashic/skills/capturing-knowledge/SKILL.md`
- Create: `plugins/akashic/skills/tracing-decisions/SKILL.md`

**Interfaces:**
- Consumes: house style from `plugins/akashic/skills/using-akashic/SKILL.md` (read it first).
- Produces: skill names `capturing-knowledge` and `tracing-decisions`, cross-referenced by Tasks 3–5.

- [ ] **Step 1: Load the `plugin-dev:skill-development` skill** via the Skill tool. Read `plugins/akashic/skills/using-akashic/SKILL.md` for house style.

- [ ] **Step 2: Write `capturing-knowledge/SKILL.md`** with exactly this content:

````markdown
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
````

- [ ] **Step 3: Write `tracing-decisions/SKILL.md`** with exactly this content:

````markdown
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
````

- [ ] **Step 4: Sanity checks.** Run:

```bash
npx --yes @anthropic-ai/claude-code plugin validate .
```

Expected: PASS (both new skills discovered, no schema errors).

- [ ] **Step 5: Commit**

```bash
git add plugins/akashic/skills/capturing-knowledge plugins/akashic/skills/tracing-decisions
git commit -m "feat(akashic): capturing-knowledge and tracing-decisions skills"
```

---

### Task 3: Skills — exploring-code-graph + assessing-impact

**Files:**
- Create: `plugins/akashic/skills/exploring-code-graph/SKILL.md`
- Create: `plugins/akashic/skills/assessing-impact/SKILL.md`

**Interfaces:**
- Consumes: house style from `using-akashic`; skill names from Task 2 for cross-references.
- Produces: skill names `exploring-code-graph` and `assessing-impact`, referenced by Tasks 4–5.

- [ ] **Step 1: Load the `plugin-dev:skill-development` skill** via the Skill tool. Read `plugins/akashic/skills/using-akashic/SKILL.md` for house style.

- [ ] **Step 2: Write `exploring-code-graph/SKILL.md`** with exactly this content:

````markdown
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
````

- [ ] **Step 3: Write `assessing-impact/SKILL.md`** with exactly this content:

````markdown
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
````

- [ ] **Step 4: Sanity checks.** Run:

```bash
npx --yes @anthropic-ai/claude-code plugin validate .
```

Expected: PASS (all four new skills discovered).

- [ ] **Step 5: Commit**

```bash
git add plugins/akashic/skills/exploring-code-graph plugins/akashic/skills/assessing-impact
git commit -m "feat(akashic): exploring-code-graph and assessing-impact skills"
```

---

### Task 4: Session-start availability probe hook

**Files:**
- Create: `plugins/akashic/hooks/hooks.json`
- Create: `plugins/akashic/hooks/session-start.sh`

**Interfaces:**
- Consumes: base-URL derivation convention from `/akashic-discover` (AKASHIC_URL → AKASHIC_MCP_URL minus `/mcp` → `http://localhost:8081`); the four skill names from Tasks 2–3.
- Produces: nothing consumed by later tasks (Task 5 documents the hook).

- [ ] **Step 1: Load the `plugin-dev:hook-development` skill** via the Skill tool.

- [ ] **Step 2: Write `hooks/hooks.json`** with exactly this content (plugin wrapper format — NOT the flat settings format):

```json
{
  "description": "Inject a short availability note when an Akashic Record platform is reachable",
  "hooks": {
    "SessionStart": [
      {
        "matcher": "*",
        "hooks": [
          {
            "type": "command",
            "command": "bash ${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

- [ ] **Step 3: Write `hooks/session-start.sh`** with exactly this content:

```bash
#!/bin/bash
# SessionStart probe: if an Akashic Record platform is reachable, inject a
# short availability note into the session context. In every other case —
# no curl, no env, server down — exit 0 with no output: an offline machine
# must never see noise from this hook.
#
# The additionalContext string below must stay free of double quotes and
# backslashes: it is spliced into JSON via printf without an escaper.
set -euo pipefail

command -v curl >/dev/null 2>&1 || exit 0

base=""
if [ -n "${AKASHIC_URL:-}" ]; then
  base="${AKASHIC_URL%/}"
elif [ -n "${AKASHIC_MCP_URL:-}" ]; then
  base="${AKASHIC_MCP_URL%/}"
  base="${base%/mcp}"
else
  base="http://localhost:8081"
fi

curl -fsS --max-time 2 "${base}/health" >/dev/null 2>&1 || exit 0

context="Akashic Record platform is online at ${base} (MCP server: akashic). All MCP tools require login; Claude Code runs the OAuth consent flow automatically on the first tool call. For repo context, consider get_project_summary. Skills: capturing-knowledge, exploring-code-graph, assessing-impact, tracing-decisions, using-akashic."

printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "${context}"
```

- [ ] **Step 4: Make it executable:** `chmod +x plugins/akashic/hooks/session-start.sh`

- [ ] **Step 5: Test the server-down path.** Run:

```bash
AKASHIC_URL=http://127.0.0.1:9 bash plugins/akashic/hooks/session-start.sh; echo "exit=$?"
```

Expected: no output, `exit=0`.

- [ ] **Step 6: Test the server-up path.** Run:

```bash
d=$(mktemp -d) && touch "$d/health"
(cd "$d" && exec python3 -m http.server 18099 >/dev/null 2>&1) & srv=$!
sleep 1
AKASHIC_URL=http://127.0.0.1:18099 bash plugins/akashic/hooks/session-start.sh | python3 -m json.tool
kill "$srv"; rm -rf "$d"
```

Expected: pretty-printed JSON with `hookSpecificOutput.additionalContext` mentioning `http://127.0.0.1:18099`. (If port 18099 is taken, pick another free port.)

- [ ] **Step 7: Validate the hook schema.** Locate and run plugin-dev's validator:

```bash
find ~/.claude/plugins/cache -path '*hook-development*' -name 'validate-hook-schema.sh' | head -1
bash <that-path> plugins/akashic/hooks/hooks.json
```

Expected: PASS. If the script cannot be found, report it in your report file (do not skip silently).

- [ ] **Step 8: Commit**

```bash
git add plugins/akashic/hooks
git commit -m "feat(akashic): session-start availability probe hook"
```

---

### Task 5: Docs, versioning, and full verification pass

**Files:**
- Modify: `plugins/akashic/.claude-plugin/plugin.json`
- Modify: `plugins/akashic/README.md`
- Modify: `README.md` (repo root)
- Modify: `.claude-plugin/marketplace.json`

**Interfaces:**
- Consumes: everything from Tasks 1–4 (8081 defaults, four skill names, hook behavior).
- Produces: release-ready branch.

- [ ] **Step 1: Bump the plugin manifest.** Rewrite `plugins/akashic/.claude-plugin/plugin.json` as:

```json
{
  "name": "akashic",
  "version": "0.2.0",
  "description": "Consumer plugin for the Akashic Record platform — internal library docs, knowledge notes, decision history, and code-graph analysis via MCP",
  "author": {
    "name": "XBlueSky"
  },
  "license": "MIT",
  "repository": "https://github.com/XBlueSky/akashic-tools",
  "keywords": [
    "akashic-record",
    "documentation",
    "knowledge-graph",
    "code-graph",
    "decisions",
    "mcp",
    "cpp"
  ]
}
```

- [ ] **Step 2: Update the marketplace description.** In `.claude-plugin/marketplace.json`, set `metadata.description` to:

```
akashic docs kit — publish & consume internal C++ library docs and team knowledge (notes, decisions, code graph) on the Akashic Record platform
```

- [ ] **Step 3: Add the authentication section.** Read `plugins/akashic/README.md` first. Add the section below (adapting the heading level to the file's structure), and remove/reword any existing text that contradicts it (e.g. anonymous access or port 8080 mentions — there should be none left after Task 1, but README prose may paraphrase). Add the same section to the root `README.md` after the "Quick install" section:

```markdown
## Authentication

Every MCP tool on the platform requires a Bearer token — there is no
anonymous tier (anonymous requests get HTTP 401 with an RFC 9728
`WWW-Authenticate` challenge).

**Default (interactive):** nothing to configure. The first tool call
triggers Claude Code's automatic OAuth flow against the platform (client
ID metadata documents plus a consent page in your browser). Approve once;
the issued `ak_*` token has a 90-day sliding TTL, so re-consent is rare.

**Headless / CI fallback:** register the server manually with a static
bearer instead of the plugin's OAuth flow:

    claude mcp add --transport http akashic https://<host>/mcp \
      --header "Authorization: Bearer ak_..."

A `glpat-...` GitLab Personal Access Token also works as the bearer value.

Use HTTPS for anything beyond the local pilot (`http://localhost:8081`).
```

- [ ] **Step 4: Document the new surface.** In `plugins/akashic/README.md`, extend the feature list: the four new skills (one line each, using the skill names), and the session-start hook (one short paragraph: probes `<base>/health` with a 2-second timeout; silent when unreachable; set `AKASHIC_URL` or `AKASHIC_MCP_URL` to point it at a non-default platform). Mirror a one-line summary in the root `README.md` plugin table.

- [ ] **Step 5: Full verification pass.** Run and record each result:

```bash
npm run typecheck && npm test && npm run build
npx --yes @anthropic-ai/claude-code plugin validate .
node scripts/contract-gate.mjs
grep -rn -i --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=docs \
  -e '8080' -e '/sse' -e 'MCP_LOOPBACK' . || echo SWEEP-CLEAN
grep -rn -i --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=docs \
  -e 'anonymous' . | grep -v 'Authentication\|anonymous tier\|anonymous requests' || echo ANON-CLEAN
```

Expected: all green; `SWEEP-CLEAN` prints; `ANON-CLEAN` prints — the only "anonymous" mentions left in the repo are the intentional ones inside the two Authentication sections this task adds ("no anonymous tier", "anonymous requests get HTTP 401"), which the second grep's filter excludes. Any other hit on either grep is a failure.

- [ ] **Step 6: Lockfile tripwire (only if any step ran `npm install`):**

```bash
grep -c 'npm.synology.inc' package-lock.json
```

Expected: 0.

- [ ] **Step 7: Commit**

```bash
git add plugins/akashic/.claude-plugin/plugin.json plugins/akashic/README.md README.md .claude-plugin/marketplace.json
git commit -m "docs(akashic): authentication guide, v0.2.0, knowledge-work surface"
```
