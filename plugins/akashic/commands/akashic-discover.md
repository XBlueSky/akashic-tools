---
description: List the internal libraries with docs published on Akashic Record, and install their generated per-repo skills into this project so they auto-trigger during future work.
argument-hint: "[repo ...] | --all"
---

# /akashic-discover

Solve the "I didn't know we had an internal library for that" problem:
enumerate every repo with docs published on Akashic Record, then install
the platform-generated per-repo `skill.md` files into this project's
`.claude/skills/` so those libraries surface *automatically* in future
sessions — a developer who never thinks to search still gets the right
library suggested when its triggers match.

## Step 1 — Resolve the platform base URL

Derive the platform's HTTP base URL, in this order:

1. `$AKASHIC_URL`, if set.
2. `$AKASHIC_MCP_URL` with a trailing `/mcp` stripped (the MCP endpoint
   lives on the same origin as the REST/docs surface).
3. Otherwise `http://localhost:8081` (the local-pilot default).

## Step 2 — Enumerate published docs

Call the `akashic` MCP server's `list_docs` tool with no repo filter to
enumerate every repo with published docs. If the MCP server isn't
connected, fall back to `GET <base>/api/v1/docs` (curl).

Present the result as a table — repo, latest version, and a one-line
description (from the repo's index page title/blurb if the listing itself
carries none) — so the user can see at a glance what exists. If the
listing is empty, say so and stop: nothing is published yet.

## Step 3 — Select repos

- `$ARGUMENTS` names specific repos → install exactly those (report any
  name that isn't in the listing rather than guessing).
- `--all` → install every listed repo.
- No arguments → show the table and ask which to install before writing
  anything.

## Step 4 — Install per-repo skills

For each selected repo:

1. Fetch `GET <base>/docs/{repo}/skill.md` — the platform-generated skill
   with when-to-use triggers for that repo's library.
2. On 404, skip that repo with a note: its skill isn't generated yet
   (derive may still be pending) — retry after the next publish.
3. Write the content to `.claude/skills/akashic-{repo}/SKILL.md` in the
   **current project**. These files are generated artifacts stamped with
   the corpus version — overwriting a previously installed copy with the
   newly fetched one is the point (it's an update), but never touch
   anything under `.claude/skills/` that isn't an `akashic-*` directory.

## Step 5 — Summary

Report: installed (repo → version, from the skill's version stamp),
skipped (with reason), and already-current. Then two reminders:

- The installed skills auto-trigger — no further setup; questions touching
  those libraries will now route through Akashic Record automatically.
- `.claude/skills/` is committable — committing it shares the discovery
  with every teammate (and every agent) working in this repo, which is
  usually the right call.
