import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { loadDocsToml } from "./config.ts";
import { hasParitySection, runParity } from "./parity.ts";
import type { Finding } from "./types.ts";
import { parseVersionHeader } from "./version.ts";
import { walkDocs } from "./walk.ts";

function isDirectory(absPath: string): boolean {
  return existsSync(absPath) && statSync(absPath).isDirectory();
}

/**
 * Cheap, drift-free, local-only contract checks — no network, no deep
 * link/anchor/nav validation (that's the platform's job, via
 * `check --remote`). Checks: docs.toml loads + schema-valid, version_header
 * exists and parses, index exists, docs_root exists, plus an informational
 * exclude-glob preview count.
 */
export function check(repoRoot: string): Finding[] {
  const findings: Finding[] = [];

  const { config, findings: configFindings } = loadDocsToml(repoRoot);
  findings.push(...configFindings);
  if (!config) {
    return findings;
  }

  const docsRootAbs = path.join(repoRoot, config.docs_root);
  const docsRootExists = isDirectory(docsRootAbs);
  if (!docsRootExists) {
    findings.push({
      rule: "docs_root_missing",
      file: config.docs_root,
      line: null,
      detail: `docs_root "${config.docs_root}" does not exist or is not a directory`,
      severity: "error",
    });
  }

  const versionHeaderAbs = path.join(repoRoot, config.version_header);
  if (!existsSync(versionHeaderAbs)) {
    findings.push({
      rule: "version_header_missing",
      file: config.version_header,
      line: null,
      detail: `version_header "${config.version_header}" does not exist`,
      severity: "error",
    });
  } else {
    const text = readFileSync(versionHeaderAbs, "utf8");
    if (parseVersionHeader(text) === null) {
      findings.push({
        rule: "version_header_unparseable",
        file: config.version_header,
        line: null,
        detail: `version_header "${config.version_header}" does not contain a full #define X_VERSION_{MAJOR,MINOR,PATCH} triple`,
        severity: "error",
      });
    }
  }

  const indexAbs = path.join(repoRoot, config.index);
  if (!existsSync(indexAbs)) {
    findings.push({
      rule: "index_missing",
      file: config.index,
      line: null,
      detail: `index "${config.index}" does not exist`,
      severity: "error",
    });
  }

  if (docsRootExists) {
    const excludeGlobs = config.corpus.exclude;
    const allFiles = walkDocs(repoRoot, config.docs_root, []);
    const keptFiles = walkDocs(repoRoot, config.docs_root, excludeGlobs);
    const excludedCount = allFiles.length - keptFiles.length;
    findings.push({
      rule: "exclude_preview",
      file: config.docs_root,
      line: null,
      detail: `${excludeGlobs.length} exclude glob(s) configured; ${excludedCount} of ${allFiles.length} file(s) under docs_root would be excluded`,
      severity: "info",
    });

    // Opt-in: a repo with a [check.parity] section gets the docs↔API
    // identifier parity scan on every check run; repos without one see no
    // parity findings at all (use the standalone `parity` command to get a
    // parity_not_configured hint).
    if (hasParitySection(config)) {
      findings.push(...runParity(repoRoot, config));
    }
  }

  return findings;
}
