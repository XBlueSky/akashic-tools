# akashic

Consumer plugin for the [Akashic Record](https://github.com/XBlueSky/akashic-record)
platform — query internal C++ library docs and the knowledge graph from
Claude Code via MCP.

Install this plugin in any repo where an agent needs to look up internal
library documentation instead of guessing. Use the sibling
[`akashic-docs`](../akashic-docs) plugin instead (or in addition) if the goal
is to *author and publish* a repo's docs to Akashic Record — it depends on
`akashic` and pulls it in automatically.

## Install

From the `akashic-tools` marketplace:

```
/plugin marketplace add XBlueSky/akashic-tools
/plugin install akashic@akashic-tools
```

## What it does

Enabling this plugin connects Claude Code to the Akashic Record MCP server
and loads the `using-akashic` skill, which teaches the query workflow:
search the docs corpus before answering questions about an internal
library, read full pages instead of snippets, jump from a docs concept to
the source code it explains via the knowledge graph, and check a page's
version/commit stamp for skew before trusting it. See
[`skills/using-akashic/SKILL.md`](./skills/using-akashic/SKILL.md) for the
full workflow.

It also ships **`/akashic-discover`** — enumerate every internal library
with docs published on the platform and install their generated per-repo
skills (`/docs/{repo}/skill.md`) into the current project's
`.claude/skills/`, so those libraries auto-trigger in future sessions
instead of relying on a developer knowing to search for them.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `AKASHIC_MCP_URL` | `http://localhost:8081/mcp` | HTTP endpoint of the Akashic Record MCP server. Set this to an internal deployment's URL once one exists; the localhost default is for local pilot/dev use. |

No token or header needs to be configured. `.mcp.json` declares a plain
HTTP MCP server with zero auth fields — Claude Code handles the OAuth flow
automatically.

## First use

The first time an `akashic` MCP tool is called, Claude Code opens a browser
window to complete OAuth against the Akashic Record instance at
`AKASHIC_MCP_URL`. No manual token setup is required. Subsequent calls reuse
the established session.

## Verifying the connection

Run `/mcp` inside Claude Code to confirm the `akashic` server is connected.
Tools it provides appear as `mcp__plugin_akashic_akashic__<tool-name>`
(e.g. `search_knowledge`, `get_docs_page`, `list_docs`).
