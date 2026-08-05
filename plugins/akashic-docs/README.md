# akashic-docs

Publisher plugin for the [Akashic Record](https://github.com/XBlueSky/akashic-record)
platform — author and publish an internal C++ library's docs to Akashic
Record from Claude Code.

Depends on the sibling [`akashic`](../akashic) plugin (consumer / MCP
client), which auto-installs alongside it via `dependencies` in
`plugin.json`. Install `akashic-docs` alone if the goal is publishing; add
`akashic` too (or let the dependency pull it in) if you also want to query
the published docs and knowledge graph from the same repo.

## Install

Requires **Claude Code >= 2.1.110** (plugin dependency auto-install).

From the `akashic-tools` marketplace:

```
/plugin marketplace add XBlueSky/akashic-tools
/plugin install akashic-docs@akashic-tools
```

This also installs `akashic` automatically (same-marketplace dependency) —
no separate install step needed.

## What it does

- **`/docs-init`** — detects this repo's docs-publishing setup (version
  header, `docs_root`/index, nav structure, zh-TW subtree, git remote and
  CI host, public-header layout) and scaffolds only what's missing:
  `.akashic/docs.toml` (with `name` prefilled from the git remote and a
  `[check.parity]` section covering the detected API surface), a docs
  skeleton, a `## All pages` nav section, a CI snippet matched to the
  host (commented `.gitlab-ci.yml` jobs, or a
  `.github/workflows/akashic-docs.yml.disabled` workflow), and a
  `.claude/settings.json` snippet enabling both plugins from whichever
  marketplace this plugin was actually installed from. Never overwrites
  anything that already exists.
- **`/docs-check`** — runs the packer's contract check (local, or
  `--remote` for authoritative platform validation) plus the
  `[check.parity]` docs↔API identifier scan when configured, and walks
  through fixing whatever it finds, re-checking until clean.
- **`docs-authoring` skill** — the rules a conformant page has to follow
  (self-contained pages, the `**Language:**` line, untranslated
  identifiers, the GFM+alerts+mermaid+footnotes dialect, machine-readable
  tables), auto-triggered while writing or editing docs in a repo that
  publishes to Akashic Record. Points to the `akashic` MCP server's
  `list_authoring_sections` / `get_authoring_guide` tools for the full,
  always-current sectioned guide rather than duplicating it.

The actual packing/publishing CLI (`@xbluesky/akashic-docs-packer`, run via
`npx`) lives in this repo's `packages/packer` workspace — the commands
above drive it; they don't reimplement it.

## Flow

1. `/docs-init` — scaffold what's missing.
2. Author docs under `docs_root`, following the `docs-authoring` skill's
   rules (it triggers automatically while editing docs pages).
3. `/docs-check` — fix findings, re-run until clean.
4. Publish: `npx @xbluesky/akashic-docs-packer publish` (needs
   `$AKASHIC_URL` and `$AKASHIC_DOCS_TOKEN`), or uncomment the
   `akashic-docs-check` / `akashic-docs-publish` CI jobs `/docs-init`
   scaffolded once those variables are set as CI/CD variables.

## Configuration

| Variable | Used by | Notes |
| --- | --- | --- |
| `AKASHIC_URL` | `check --remote` / `publish` | Base URL of the Akashic Record instance to validate/publish against. Also settable via `--base-url`. |
| `AKASHIC_DOCS_TOKEN` | `check --remote` / `publish` | Bearer token for publishing. Env-only by design — never a CLI flag, to keep it out of shell history / `ps`. |
