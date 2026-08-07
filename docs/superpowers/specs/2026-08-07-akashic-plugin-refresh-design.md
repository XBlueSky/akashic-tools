# Akashic Consumer Plugin Refresh — Design

Date: 2026-08-07
Status: approved (design); this document is the spec for the implementation plan.
Platform reference: akashic-record main @ `6c2bd9c` (MCP refactor epic, PR #5).

## 1. Background & goal

akashic-record's MCP refactor epic changed the platform contract underneath
this marketplace:

- Single backend listener on port **8081** serving both the REST API and the
  MCP endpoint at `/mcp` (streamable HTTP, protocol revision 2026-07-28,
  stateless). The old standalone MCP listener on 8080 is gone.
- **All 27 MCP tools require a Bearer token.** Anonymous requests — including
  `tools/list` — get HTTP 401 with an RFC 9728 `WWW-Authenticate` challenge.
- OAuth uses **CIMD** (client ID metadata documents, SEP-991) plus a consent
  page. Claude Code's automatic OAuth flow works against it out of the box:
  the first tool call opens a browser consent page; no manual token pasting.
  `ak_*` tokens have a 90-day sliding TTL; `glpat-*` GitLab PATs also work as
  bearer values.

The `akashic` consumer plugin predates all of this (`.mcp.json` and
`/akashic-discover` still default to 8080; no auth documentation), and its
skill coverage stops at docs consumption — the knowledge-note, saga,
decision, and code-graph tool families (the majority of the 27 tools) have
no skill teaching when or how to use them.

**Goal:** (a) realign akashic-tools to the new platform contract; (b) extend
the consumer plugin from "docs lookup" to full knowledge work: four new
skills plus a lightweight session-start hook.

## 2. Scope

**In scope** — all inside this repo:

- `plugins/akashic`: `.mcp.json`, `commands/akashic-discover.md`, `README.md`,
  four new skills, new `hooks/`, version bump.
- Root `README.md` and `.claude-plugin/marketplace.json` description touch-ups.
- `CONTRACT_VERSION.json` provenance refresh (re-sync against akashic-record
  main @ `6c2bd9c`).

**Out of scope:**

- `plugins/akashic-docs` content and `packages/` (the packer) — untouched
  unless the residue sweep (§3.4) finds a stale contract reference, in which
  case the fix is the minimal line edit only.
- CI workflow changes; any akashic-record backend change.
- Migrating `commands/akashic-discover.md` to the skills layout. `commands/`
  is an acceptable legacy layout for existing plugins, and migrating would
  change the user-facing invocation for zero benefit.

## 3. Contract realignment

### 3.1 `.mcp.json`

Default URL becomes 8081; everything else stays:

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

Deliberately **no `headers` field**: a hardcoded
`Authorization: Bearer ${AKASHIC_TOKEN}` with the variable unset would send
a broken header and interfere with Claude Code's automatic OAuth flow. The
manual-token path is documentation, not configuration (§3.3).

### 3.2 `/akashic-discover`

Step 1's base-URL fallback changes from `http://localhost:8080` to
`http://localhost:8081`. No other logic changes.

### 3.3 Authentication documentation

Both the plugin README and the root README gain an authentication section:

- **Primary path:** install the plugin, use any akashic tool; Claude Code
  runs the OAuth flow automatically against the platform (CIMD + consent
  page in the browser). Nothing to configure. Tokens slide (90-day TTL), so
  re-consent is rare.
- **Fallback path** (headless/CI): manual bearer via
  `claude mcp add --transport http akashic <url> --header "Authorization: Bearer ak_..."`
  (a `glpat-*` GitLab PAT also works as the bearer value).
- Production guidance stays HTTPS; `http://localhost:8081` is the local-pilot
  default only.

### 3.4 Residue sweep

Repo-wide grep for stale contract references — `8080`, `/sse`,
`MCP_LOOPBACK`, and anonymous-read phrasing ("no auth required",
"anonymous read") — must come back **zero**, excluding `docs/proposals/`
(historical records) and this spec.

### 3.5 Contract provenance

Re-run `scripts/contract-sync.mjs` against akashic-record main @ `6c2bd9c`
and commit the refreshed `CONTRACT_VERSION.json`. Expected: schemas/fixtures
hashes **unchanged** (the MCP epic did not touch the docs contract), only
`source_commit`/`synced_at` move. If a hash changes, stop and surface the
drift — do not paper over it.

## 4. New skills (`plugins/akashic/skills/`)

Conventions for all four — `using-akashic` is the template:

- Third-person `description` frontmatter with concrete trigger phrases in
  both English and 繁體中文.
- Lean imperative body teaching **when and in what order** to call tools —
  not a tool-parameter reference (each tool's schema owns its signature).
- A tool table, a "What not to do" section, and a note that tools appear as
  `mcp__plugin_akashic_akashic__<tool-name>` once connected.
- Where two skills border each other (e.g. a decision question turning into
  a new note), cross-reference the sibling skill by name.

### 4.1 `capturing-knowledge`

Discipline for writing to the knowledge base.

- **Triggers:** the user asks to record/save a finding, decision, config
  quirk, or onboarding note; a debugging session ends with a root cause
  worth keeping; 「記下來」、「存到 akashic」、「這個發現要留著」.
- **Core discipline:** search before saving (`search_knowledge` first — the
  platform has a dedup gate, but the skill's job is to avoid near-duplicates
  the gate can't see); pick the right category
  (ARCHITECTURE / BUG_FIX / CONFIG / ONBOARDING / DECISION) with one line of
  guidance each; outdated notes get `supersede_note`, never a delete or a
  contradicting duplicate; attach to the current repo/branch and saga when
  one exists (`list_sagas`); periodically surface `get_note_health` when
  working a repo with many stale notes.
- **Tools:** `search_knowledge`, `save_note`, `supersede_note`,
  `get_note_health`, `list_sagas`.

### 4.2 `exploring-code-graph`

Exploration order for an unfamiliar codebase indexed on the platform.

- **Triggers:** onboarding onto a repo, "how is this codebase structured",
  "where is X defined/used", 「這個 repo 的架構長怎樣」、「這個函式誰在用」.
- **Core discipline:** wide-to-narrow — `get_project_summary` first for the
  lay of the land; `global_query` / `detect_code_communities` for
  architecture questions; then symbol-level navigation
  (`goto_definition`, `find_references`, `find_implementations`); then flow
  (`traverse_code_calls` upstream/downstream, `trace_execution_flow` from
  entry points). Fall back to `search_knowledge` mode=`code` when the symbol
  name is unknown. Graph answers carry confidence — treat low-confidence
  edges as leads, not facts.
- **Tools:** `get_project_summary`, `global_query`,
  `detect_code_communities`, `goto_definition`, `find_references`,
  `find_implementations`, `traverse_code_calls`, `trace_execution_flow`,
  `search_knowledge`.

### 4.3 `assessing-impact`

Blast-radius analysis before changing code.

- **Triggers:** about to modify/refactor/delete a symbol, reviewing a diff's
  risk, "what breaks if I change this", 「改這個會影響什麼」、「這個可以刪嗎」.
- **Core discipline:** single symbol → `analyze_impact`; a change set (the
  symbols a diff touches) → `analyze_change_impact` — never approximate a
  multi-symbol change by summing single-symbol runs; deletion candidates →
  `detect_dead_code`, but its output is candidates ranked by absence of
  inbound CALLS, not proof (dynamic dispatch, reflection, external callers)
  — verify before deleting. Read weighted scores conservatively; high impact
  means "go read those call sites", not "don't change it".
- **Tools:** `analyze_impact`, `analyze_change_impact`, `detect_dead_code`.

### 4.4 `tracing-decisions`

Answering "why is the code like this" from recorded history.

- **Triggers:** why-questions about existing design, suspicion that a
  pattern is deliberate, before proposing to undo something,
  「當初為什麼這樣設計」、「這是不是故意的」.
- **Core discipline:** check recorded decisions before guessing from code
  archaeology — `trace_decision_history` on the symbol; follow the
  SUPERSEDES chain via `get_decision_lineage` (the newest decision governs;
  a superseded one explains history, not policy); for narrative context read
  the saga timeline (`list_sagas` → `get_saga_timeline`). When the
  conversation *produces* a new decision, hand off to `capturing-knowledge`
  to record it as a DECISION note superseding the old one.
- **Tools:** `trace_decision_history`, `get_decision_lineage`, `list_sagas`,
  `get_saga_timeline`.

## 5. Session-start hook (`plugins/akashic/hooks/`)

Lightweight presence probe — no token, no `/mcp` call, no quota use.

`hooks/hooks.json`, plugin wrapper format:

```json
{
  "description": "Inject a small availability note when an Akashic Record platform is reachable",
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

`hooks/session-start.sh` behavior:

1. Resolve base URL exactly like `/akashic-discover`: `$AKASHIC_URL`, else
   `$AKASHIC_MCP_URL` with trailing `/mcp` stripped, else
   `http://localhost:8081`.
2. `curl -fsS --max-time 2 <base>/health`. Unreachable, non-2xx, or curl
   absent → **exit 0 with no output** (offline machines stay silent; a hook
   must never nag).
3. Reachable → emit JSON on stdout:
   `{"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": "..."}}`
   where the context is a short fixed blurb: platform online at `<base>`;
   MCP tools require login (automatic OAuth on first call); consider
   `get_project_summary` for repo context; the four knowledge skills exist.
4. `set -euo pipefail`, every variable quoted, no state files, no writes.

The real project summary is fetched by Claude through the authenticated MCP
connection when actually needed — never by the hook.

## 6. Versioning & release

- `plugins/akashic/.claude-plugin/plugin.json`: `0.1.0` → `0.2.0`; refresh
  `description`/`keywords` to mention knowledge-graph workflows alongside
  docs.
- `.claude-plugin/marketplace.json` `metadata.description`: add a
  knowledge-graph phrase; keep the C++ docs positioning.
- Conventional commits throughout (semantic-release reads them).

## 7. Verification & acceptance

1. Existing gates stay green: `npm run typecheck` / `npm test` /
   `npm run build` (packer untouched — pure regression check),
   `npx @anthropic-ai/claude-code plugin validate .`,
   `node scripts/contract-gate.mjs` (after §3.5 provenance refresh).
2. Hook checks: plugin-dev's `validate-hook-schema.sh` passes on
   `hooks/hooks.json`; `session-start.sh` exercised both ways — server up
   (valid JSON with additionalContext) and server down (exit 0, empty
   output).
3. AI review: `plugin-dev:plugin-validator` agent over both plugins;
   `plugin-dev:skill-reviewer` agent over each of the four new skills;
   findings triaged like any review findings.
4. Acceptance grep (§3.4) returns zero.
5. **Live drill** (operator-in-the-loop, doubles as akashic-record spec
   §9.3's manual drill): `/plugin marketplace add` with the local path,
   install `akashic`, connect to the dev stack through nginx, complete the
   CIMD OAuth consent in the browser, then call `get_project_summary` and
   one graph tool. Log the outcome in the akashic-record ops log.
6. If any step runs `npm install`:
   `grep -c npm.synology.inc package-lock.json` must be 0.

## 8. Execution shape

Feature branch in this repo (working name
`feat/contract-8081-knowledge-skills`), subagent-driven development with
per-task review, single PR to main. Expected decomposition (~5 tasks):

1. Contract realignment: `.mcp.json`, `/akashic-discover`, residue sweep,
   provenance refresh (§3).
2. Skills pair one: `capturing-knowledge` + `tracing-decisions` (§4.1, §4.4
   — they cross-reference each other).
3. Skills pair two: `exploring-code-graph` + `assessing-impact` (§4.2, §4.3).
4. Session-start hook (§5).
5. Docs & release: auth sections, READMEs, version/description bumps (§3.3,
   §6), full verification pass (§7.1–7.4).

Implementer briefs must instruct loading the relevant plugin-dev skill
(skill-development for tasks 2–3, hook-development for task 4) before
writing files. The live drill (§7.5) runs after merge readiness, with the
operator.

**Global constraints (bind every task):**

- Plugin file content is English; skill descriptions additionally carry
  繁體中文 trigger phrases.
- `${CLAUDE_PLUGIN_ROOT}` for every intra-plugin path; no absolute paths.
- No changes under `plugins/akashic-docs/` or `packages/` beyond §3.4
  minimal line edits.
- Default port is 8081 everywhere; 8080 must not appear outside
  `docs/proposals/` and this spec.
- New user-facing invocables (if any emerge) use the skills layout, not
  `commands/`.
