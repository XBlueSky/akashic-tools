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
