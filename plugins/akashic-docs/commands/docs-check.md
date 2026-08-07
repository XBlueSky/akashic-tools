---
description: Run the Akashic Record docs contract check and drive a fix-and-recheck loop until it's clean.
argument-hint: "[--remote]"
allowed-tools: Bash(npx:*), Bash(node:*), Read, Edit, Write, Glob, Grep
---

# /docs-check

Validate this repo's `.akashic/docs.toml` contract and docs corpus against
the Akashic Record publishing rules, then guide the user through fixing
whatever the check finds — looping until it's clean rather than reporting
once and stopping.

## Running the check

Prefer the published CLI over any local path:

```
!`npx --yes @xbluesky/akashic-docs-packer check --json $ARGUMENTS`
```

`$ARGUMENTS` passes through whatever the user typed after `/docs-check` —
most commonly nothing (cheap, local-only check) or `--remote` (also packs
the corpus and POSTs it to the platform's `/api/v1/ingest/validate` for
authoritative validation; needs `$AKASHIC_URL` — or `--base-url <url>` — and
`$AKASHIC_DOCS_TOKEN` in the environment). Always add `--json` so findings
can be parsed and re-rendered clearly, rather than relying on the CLI's own
plain-text formatting.

**Do not hardcode a bundled-dist path** like
`${CLAUDE_PLUGIN_ROOT}/../../packages/packer/dist/akashic-docs-packer.cjs`
as the primary invocation — that relative layout only exists inside a
checkout of the `akashic-tools` repo itself, not once this plugin is
installed from a marketplace or npm cache, where no `packages/` sibling
exists next to the installed plugin directory. `npx` resolves the published
`@xbluesky/akashic-docs-packer` package regardless of how the plugin was
installed, so it's the only invocation that works in both contexts.

*Fallback note, not the default path:* if `npx` can't reach the npm
registry (offline / air-gapped) **and** the current repo happens to be an
`akashic-tools` checkout with `packages/packer/dist/akashic-docs-packer.cjs`
already built (`npm run build` in that repo), that file can be invoked
directly with `node packages/packer/dist/akashic-docs-packer.cjs check`.
Mention this only if the primary `npx` invocation actually fails to
resolve the package — don't default to it.

## Presenting findings

Each finding has `rule`, `file`, `line` (nullable), `detail`, and
`severity` (`error` | `warn` | `info`). Group by severity, errors first,
and explain each one in plain language rather than dumping the raw JSON:

| Rule | Meaning | Typical fix |
| --- | --- | --- |
| `docs_toml_missing` | `.akashic/docs.toml` doesn't exist | Run `/docs-init` |
| `docs_toml_parse_error` | The TOML itself doesn't parse | Fix the syntax error at the reported detail |
| `docs_toml_invalid` | Parses, but fails the schema (missing/wrong-typed field) | Add/correct the field named in `detail` |
| `docs_root_missing` | `docs_root` path doesn't exist or isn't a directory | Fix the path, or create the directory |
| `version_header_missing` | `version_header` path doesn't exist | Fix the path, or run `/docs-init`'s detection again |
| `version_header_unparseable` | File exists but has no full `#define X_VERSION_{MAJOR,MINOR,PATCH}` triple | Add the missing `#define` line(s) |
| `index_missing` | `index` path doesn't exist | Fix the path, or create the index page |
| `remote_check_failed` (only with `--remote`) | The platform rejected the packed corpus | Read `detail` for the platform's own error/findings and fix accordingly |
| `remote_check_skipped` (info, only with `--remote`) | Local errors already found — network round-trip was skipped | Fix the local errors first, then re-run with `--remote` |
| `exclude_preview` (info) | Preview of how many files `[corpus].exclude` globs would drop | Informational only — verify the count matches intent |
| `parity_unknown_identifier` (warn) | A backtick identifier in a docs page isn't found in any `[check.parity].api_globs` file — likely docs drift, and the platform's EXPLAINS docs↔code linking would fail to anchor it | Fix the identifier (or the docs), or add a deliberate exception to `[check.parity].ignore` |
| `parity_config_invalid` | `[check.parity]` exists but is malformed (missing/invalid `api_globs`, bad `ignore`/`min_length` type) | Correct the section per `detail` |
| `parity_api_files_empty` (warn) | `[check.parity].api_globs` matched no files | Fix the globs — they're repo-root-relative |

The exit code is `1` whenever any `error`-severity finding is present, `0`
otherwise — `warn`/`info` findings don't block, but still surface them so
the user can decide.

## Fix loop

1. Run the check (above).
2. If there are zero `error`-severity findings, report success (mention any
   remaining `warn`/`info` findings as non-blocking) and stop.
3. Otherwise, walk each `error` finding, propose a concrete fix (use Read
   to inspect the relevant file, Edit/Write to apply the fix — for docs
   content issues, consult the `docs-authoring` skill's rules for what a
   conformant page looks like), and apply it once the user confirms scope
   (e.g. which path to use when detection was ambiguous).
4. Re-run the check with the **same** flags the user originally invoked
   with, and go back to step 2.

Only re-run with `--remote` when the user actually asked for it — it costs
a network round trip and requires the publish token, so don't silently add
it to a plain `/docs-check` re-run just because it was available.
