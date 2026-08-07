---
name: docs-authoring
description: This skill should be used when writing or editing documentation in a repo that publishes to Akashic Record — before authoring or editing any page under a docs_root, when a repo has `.akashic/docs.toml`, or on trigger phrases such as "write docs for this", "add a docs page", "update the docs", "does this page follow the docs rules", "幫我寫文件", "更新文件", "加一頁文件", "這個 repo 要發佈到 Akashic Record", "docs.toml 怎麼寫". Not for querying already-published docs (use the akashic plugin's using-akashic skill instead) and not for first-time repo scaffolding (use /docs-init instead).
---

# Docs Authoring for Akashic Record

Write pages that survive being pulled out of this repo, packed, and served
standalone on the Akashic Record platform — a reader can land on any page
from search or the knowledge graph with no other page open, so every page
has to carry its own context.

## Immutable core rules

These apply to every page under `docs_root`, regardless of repo or
language. All five are real requirements for every page — but they don't
carry the same enforcement guarantee, and treating them as equally policed
gives a false sense of safety.

- **Mechanically enforced.** `/docs-check` (locally), `/docs-check
  --remote` / actual publish (`/ingest/validate`), and the
  `check_docs_coverage` MCP tool all call the *same* Rust validator
  (`CorpusIngestService::validate_core` → `parse_nav`/`check_links`). It
  checks structural things: `docs.toml` validity, the version-header line
  parses, `index`/`docs_root` exist, the repo matches, UTF-8 encoding, nav
  parses, and — most relevant to the rules below — broken relative links,
  broken anchors, and orphan pages. A page that fails any of these is
  rejected at `--remote`/publish time, no exceptions.
- **Convention only — nothing automated checks this.** Rules 2 through 5
  below have zero tooling behind them anywhere in this stack. A page that
  violates them reports clean through `/docs-check`, `--remote`, and
  `check_docs_coverage` alike; they're caught only in human/agent review.
  A clean `/docs-check` run is not evidence these are fine too.

1. **Self-contained pages.** Never write "as discussed above" or "see the
   previous section" referring to a *different page* — the reader may not
   have read it, and the graph doesn't guarantee page order. A page may
   link to another page for more detail, but its own content must stand on
   its own. Within a single page, referring to an earlier heading on that
   same page is fine. *(Partially backed: a broken link to another page is
   caught by the validator above. Whether the prose actually stands on its
   own without one is a review judgment call, not a tool's.)*
2. **The `**Language:**` line.** Every page opens with an H1 title,
   immediately followed by a `**Language:** <code>` line (e.g. `en`,
   `zh-TW`) before any other content. This is how the platform tells pages
   in different languages apart and pairs them — omitting it, or putting
   other content before it, breaks that pairing. *(Convention only — not
   automated.)*
3. **Identifiers stay untranslated.** Function names, class/type names,
   config keys, CLI flags, and other API-surface identifiers are written
   exactly as they appear in code, in every language variant of a page —
   never transliterated or translated, even in a `zh-TW` page whose prose
   is otherwise in Traditional Chinese. A reader searching for a symbol
   name must find it verbatim regardless of which language page they land
   on. *(Partially backed: in a repo whose `docs.toml` has a
   `[check.parity]` section, `/docs-check` warns when a backtick
   identifier appears in no `api_globs` file — which catches translated,
   misspelled, or drifted identifiers. Prose-level translation of a name
   outside backticks is still a review judgment call.)*
4. **Dialect: GFM + GitHub alerts + mermaid + footnotes.** Write in GitHub
   Flavored Markdown. Use GitHub alert syntax for callouts (`> [!NOTE]`,
   `> [!WARNING]`, `> [!TIP]`, etc.) rather than ad hoc bold-text callouts.
   Mermaid code fences (` ```mermaid `) render as diagrams. Footnotes
   (`text[^1]` / `[^1]: note`) are supported for asides that would
   otherwise break a paragraph's flow. Don't reach for raw HTML or a
   non-GFM markdown extension — the platform's parser targets this exact
   dialect. *(Convention only — not automated.)*
5. **Tables must be machine-readable for parity.** A table is not just
   rendered for humans — parity tooling (the packer's `[check.parity]`
   identifier scan run by `/docs-check`, plus any repo-specific coverage
   test like the optional `test_akashic_docs_parity.py`) and the
   platform's own tooling parse table rows mechanically. Keep one row = one
   fact, avoid merged cells and multi-line cell content, and keep a
   column's meaning stable for every row in the table. A table that needs a
   footnote to explain what one of its own cells "really" means is a sign
   the table should be restructured, not footnoted around. *(Convention
   only — not automated.)*

## Where the full guide lives

This skill states the immutable core; it deliberately does not duplicate
the platform's full, sectioned authoring guide, which evolves independently
of this plugin. For anything beyond the five rules above — nav-index
structure, snippet conventions, asset/image handling, the complete
page-writing walkthrough — query the `akashic` MCP server (this plugin's
`akashic-docs` depends on `akashic`, so it's always available alongside
this skill):

1. Call `list_authoring_sections` to see the available sections (currently
   `overview`, `page-writing`, `bilingual`, `tables-for-parity`, `snippets`,
   `nav-index`, `assets`).
2. Call `get_authoring_guide` for the section that matches the question at
   hand, rather than guessing from memory or from this skill alone.

For `.akashic/docs.toml` schema questions specifically (required fields,
`[corpus]`/`[snippets]`/`[check]` shape), call `get_docs_schema("docs-toml")`
instead — that is the canonical, always-current schema, not this skill's
own paraphrase of it.

## Workflow

1. Before writing or editing a page, confirm `docs_root` and `index` from
   `.akashic/docs.toml` (run `/docs-init` first if the file doesn't exist
   yet).
2. Draft or edit the page following the five rules above.
3. For anything not covered by the five rules, pull the relevant
   `get_authoring_guide` section rather than improvising.
4. Run `/docs-check` before considering the page done — it catches broken
   links, missing nav entries, and contract violations before they reach
   the platform. `--remote` (and CI) run the platform's authoritative copy
   of this same check but need `$AKASHIC_DOCS_TOKEN` configured. While
   still drafting and without a token handy, call the `check_docs_coverage`
   MCP tool instead — it's a read-only call on the `akashic` server this
   plugin already depends on, needs no `$AKASHIC_DOCS_TOKEN` (the MCP call
   authenticates through your existing `akashic` OAuth login), and runs the
   identical validator against an in-memory `{path: content}` map of the
   pages being drafted, so links/anchors/nav get checked before anything
   touches disk or the platform.
