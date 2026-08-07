# akashic

Consumer plugin for the [Akashic Record](https://github.com/XBlueSky/akashic-record)
platform — query internal C++ library docs, team knowledge notes, decision
history, and the code graph from Claude Code via MCP.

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
and loads five skills that structure how Claude Code works with the
platform:

- **`using-akashic`** — search the docs corpus before answering questions
  about an internal library, read full pages instead of snippets, jump
  from a docs concept to the source code it explains via the knowledge
  graph, and check a page's version/commit stamp for skew before trusting
  it. See [`skills/using-akashic/SKILL.md`](./skills/using-akashic/SKILL.md)
  for the full workflow.
- **`capturing-knowledge`** — record a finding, decision, configuration
  quirk, or onboarding lesson to the knowledge base, and retire notes that
  turn out to be stale.
- **`tracing-decisions`** — answer "why is this designed this way" from
  recorded decision history on the platform instead of guessing from code
  archaeology.
- **`exploring-code-graph`** — explore or onboard onto a codebase indexed
  on Akashic Record: where a symbol is defined, who calls it, how a
  request flows.
- **`assessing-impact`** — blast-radius analysis before modifying,
  refactoring, or deleting code in an indexed repo.

It also ships **`/akashic-discover`** — enumerate every internal library
with docs published on the platform and install their generated per-repo
skills (`/docs/{repo}/skill.md`) into the current project's
`.claude/skills/`, so those libraries auto-trigger in future sessions
instead of relying on a developer knowing to search for them.

On session start, a hook probes `<base>/health` with a 2-second timeout
and, if an Akashic Record platform is reachable, injects a short
availability note into context; it stays silent whenever the probe fails
or times out. Set `AKASHIC_URL` or `AKASHIC_MCP_URL` to point the probe at
a non-default platform.

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `AKASHIC_MCP_URL` | `http://localhost:8081/mcp` | HTTP endpoint of the Akashic Record MCP server. Set this to an internal deployment's URL once one exists; the localhost default is for local pilot/dev use. |

`.mcp.json` declares a plain HTTP MCP server with zero static auth
fields — Claude Code obtains and manages the required bearer token via
OAuth automatically. See [Authentication](#authentication) below for the
headless/CI fallback.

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

## Verifying the connection

Run `/mcp` inside Claude Code to confirm the `akashic` server is connected.
Tools it provides appear as `mcp__plugin_akashic_akashic__<tool-name>`
(e.g. `search_knowledge`, `get_docs_page`, `list_docs`).
