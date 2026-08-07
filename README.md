# akashic-tools

The akashic docs kit: a Claude Code plugin marketplace for publishing and
consuming internal C++ library documentation on the [Akashic
Record](https://github.com/XBlueSky/akashic-record) platform.

This repository ships two plugins from a single marketplace:

| Plugin | Role | What it gives you |
| --- | --- | --- |
| [`akashic`](./plugins/akashic) | Consumer | Query Akashic Record's docs, knowledge notes, decisions, and code graph via MCP (five skills, `/akashic-discover`, and a session-start availability hook). |
| [`akashic-docs`](./plugins/akashic-docs) | Publisher | Author and publish a repo's C++ library docs to Akashic Record (`.akashic/docs.toml` scaffolding, CI publish commands). Depends on `akashic`, which auto-installs alongside it. |

Plugin dependencies (`akashic-docs` → `akashic`) require **Claude Code
>= 2.1.110**.

## Quick install

Add the marketplace once, then enable either or both plugins:

```
/plugin marketplace add XBlueSky/akashic-tools
/plugin install akashic@akashic-tools
/plugin install akashic-docs@akashic-tools
```

Installing `akashic-docs` alone also pulls in `akashic` automatically
(same-marketplace dependency).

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

## Repository layout

```
.claude-plugin/marketplace.json   marketplace manifest (lists both plugins)
plugins/akashic/                  consumer plugin (MCP client, /akashic-discover)
plugins/akashic-docs/             publisher plugin (commands + docs.toml scaffolding)
packages/                         TS workspace — the docs "packer" CLI/library
```

## Environment variables

| Variable | Used by | Default | Notes |
| --- | --- | --- | --- |
| `AKASHIC_MCP_URL` | `akashic` plugin's `.mcp.json`, its SessionStart hook, and `/akashic-discover` | `http://localhost:8081/mcp` | HTTP MCP endpoint for Akashic Record. OAuth is handled automatically by Claude Code — no manual token needed here. |
| `AKASHIC_URL` | packer `publish` / `check --remote` (also `--base-url`); also the `akashic` plugin's SessionStart hook and `/akashic-discover` | — | Base URL of the Akashic Record instance to publish docs to. |
| `AKASHIC_DOCS_TOKEN` | packer `publish` / `check --remote` | — | Bearer token sent as `Authorization: Bearer $AKASHIC_DOCS_TOKEN` when publishing. |

## Status

The kit is complete: marketplace + both plugin skeletons, the `akashic`
plugin's MCP config (OAuth-backed HTTP connection; five skills —
`using-akashic`, `capturing-knowledge`, `tracing-decisions`,
`exploring-code-graph`, `assessing-impact`; `/akashic-discover` for
installing per-repo skills from the platform; and a SessionStart hook that
surfaces platform availability), the `akashic-docs` plugin's commands
(`/docs-init` scaffolding with git-host
detection and GitHub/GitLab CI snippets, `/docs-check` fix loop,
`docs-authoring` skill), and the `@xbluesky/akashic-docs-packer` CLI
(`check`/`parity`/`pack`/`publish`, `--remote` platform validation, the
`[check.parity]` docs↔API identifier scan) all land and are wired to the
environment variables above. CI runs typecheck/test/build (Linux +
Windows), `plugin validate`, and a contract-sync gate (vendored
schemas/fixtures drift + ajv parity) on every push/PR. The packer is not
yet published to npm (deliberately — see `.releaserc.json`'s `dryRun`).

## License

MIT
