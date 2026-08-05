---
name: using-akashic
description: This skill should be used before answering any question about an internal C++ library, module, or API, or before making claims about internal code behavior that could instead be verified against maintained documentation. Trigger phrases include "how does the X library work", "what's the API for Y", "check the docs for Z", "查一下 X 的文件", "內部 library 怎麼用", "看一下 akashic 上的文件", "這支 API 怎麼用", "這個模組的設計是什麼", or any request to explain, review, or extend code from a repo known to publish docs on Akashic Record. Also trigger for questions about the Akashic Record authoring contract itself — "docs.toml schema", "怎麼寫文件", "authoring guide".
---

# Using Akashic Record

Teach the query workflow for consuming internal C++ library documentation and
the knowledge graph published on Akashic Record, via the `akashic` MCP
server this plugin configures (`.mcp.json`). This is not a tool-parameter
reference — consult each tool's own schema for call signatures. It is the
discipline of when and in what order to call them.

## Core rule: query before guessing

Before answering any question about an internal library's behavior, API
surface, or design rationale, query Akashic Record first. Do not answer from
training-data memory or from a partial local read of the repo — internal
libraries move fast, and the docs corpus on Akashic Record is the maintained
source of truth, kept in sync with the code it describes.

## Workflow

1. **Search first.** Call `search_knowledge` with `prefer_space=doc` and the
   target repo name folded into the query. This scopes results to the doc
   corpus (rather than graph/code nodes) and surfaces the most relevant
   page(s) directly.
2. **Read the full page.** Once a candidate page is found, call
   `get_docs_page` to read it in full. Search results are snippets — do not
   answer from a snippet alone.
3. **Browse when the target page is unknown.** If search does not surface an
   obvious hit, call `list_docs` (optionally scoped to a repo) to see what
   documentation exists rather than guessing at page names.
4. **Bulk/agent ingestion.** When a whole repo's docs corpus needs ingesting
   at once — not one page — fetch `llms.txt` (index) or `llms-full.txt`
   (full text) at the URL convention `/docs/{repo}/llms.txt` /
   `/docs/{repo}/llms-full.txt`, instead of paging through `list_docs` +
   `get_docs_page` one page at a time.
5. **Jump to code.** A docs page describes behavior; it does not replace
   reading the implementation. Use the EXPLAINS links / knowledge graph to
   jump from a documented concept to the actual source location it
   explains, before asserting current code behavior.
6. **Check for version skew.** Every docs page carries a version + commit
   SHA stamp. Compare it against the repo's current HEAD (or the commit
   under discussion) before treating the page as authoritative — a page
   stamped against an older SHA may describe removed or changed behavior.
   If skew is suspected, say so explicitly and prefer the code over the
   stale doc.
7. **Route contract questions differently.** If the question is about how
   to write conformant Akashic Record docs (`docs.toml` shape, required
   frontmatter, section conventions) rather than about a library's
   behavior, use `get_docs_schema`, `list_authoring_sections`, and
   `get_authoring_guide` instead of `search_knowledge` — these are a
   separate tool family for the authoring contract, not the doc corpus.

## Tool reference (this MCP server only)

| Step | Tool | Purpose |
| --- | --- | --- |
| Search | `search_knowledge` (`prefer_space=doc`) | Query-scoped search across the doc corpus |
| Read | `get_docs_page` | Full content of one docs page |
| Browse | `list_docs` | Enumerate available docs pages, optionally per repo |
| Bulk | `GET /docs/{repo}/llms.txt` / `llms-full.txt` (HTTP, not a tool call) | Whole-repo ingestion for agents |
| Skill | `GET /docs/{repo}/skill.md` (HTTP, not a tool call) | Generated per-repo SKILL.md with when-to-use triggers |
| Graph | EXPLAINS / graph tools | Docs-concept to source-code linking |
| Contract | `get_docs_schema`, `list_authoring_sections`, `get_authoring_guide` | Authoring rules, not library behavior |

These appear to Claude Code as `mcp__plugin_akashic_akashic__<tool-name>`
once the `akashic` MCP server connects (see `/mcp` to confirm connection).

## What not to do

- Do not answer questions about internal library behavior purely from
  general C++ knowledge or a repo's README — check Akashic Record first.
- Do not treat a docs page as current without checking its version/SHA
  stamp against the code under discussion.
- Do not use `search_knowledge` for authoring/contract questions — route
  those to the schema/authoring-guide tools instead.
