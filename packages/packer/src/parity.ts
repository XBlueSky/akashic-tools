import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";

import { loadDocsToml, type DocsToml } from "./config.ts";
import type { Finding } from "./types.ts";
import { walkDocs } from "./walk.ts";

/** `[check.parity]` in `.akashic/docs.toml` — a packer-local section. The
 * vendored platform schema deliberately tolerates unmodeled `[check]`
 * content (no `additionalProperties: false`), so this config never touches
 * the platform contract and needs no schema sync to evolve. */
interface ParityConfig {
  /** Repo-root-relative globs selecting the API surface files (e.g. public
   * headers) documented identifiers are checked against. */
  apiGlobs: string[];
  /** Identifiers (raw span or normalized name) never reported. */
  ignore: Set<string>;
  /** Minimum identifier length considered — mirrors the platform EXPLAINS
   * linker's own minimum (3), below which matches are too noisy. */
  minLength: number;
}

const DEFAULT_MIN_LENGTH = 3;

/** Directories never walked when resolving `api_globs`, regardless of what
 * the glob's static prefix points at. */
const SKIP_DIRS = new Set([".git", "node_modules"]);

function configFinding(rule: string, detail: string, severity: Finding["severity"]): Finding {
  return { rule, file: ".akashic/docs.toml", line: null, detail, severity };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/** Returns the parsed `[check.parity]` config, or an error finding when the
 * section exists but is malformed. `null` config + `null` finding means the
 * section is absent entirely. */
function loadParityConfig(
  config: DocsToml,
): { parity: ParityConfig | null; finding: Finding | null } {
  const checkSection = (config as { check?: unknown }).check;
  if (typeof checkSection !== "object" || checkSection === null) {
    return { parity: null, finding: null };
  }
  const raw = (checkSection as { parity?: unknown }).parity;
  if (raw === undefined) {
    return { parity: null, finding: null };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      parity: null,
      finding: configFinding(
        "parity_config_invalid",
        "[check.parity] must be a table",
        "error",
      ),
    };
  }
  const section = raw as { api_globs?: unknown; ignore?: unknown; min_length?: unknown };
  if (!isStringArray(section.api_globs) || section.api_globs.length === 0) {
    return {
      parity: null,
      finding: configFinding(
        "parity_config_invalid",
        "[check.parity].api_globs must be a non-empty array of repo-root-relative globs",
        "error",
      ),
    };
  }
  if (section.ignore !== undefined && !isStringArray(section.ignore)) {
    return {
      parity: null,
      finding: configFinding(
        "parity_config_invalid",
        "[check.parity].ignore must be an array of strings",
        "error",
      ),
    };
  }
  if (
    section.min_length !== undefined &&
    (typeof section.min_length !== "number" ||
      !Number.isInteger(section.min_length) ||
      section.min_length < 1)
  ) {
    return {
      parity: null,
      finding: configFinding(
        "parity_config_invalid",
        "[check.parity].min_length must be a positive integer",
        "error",
      ),
    };
  }
  return {
    parity: {
      apiGlobs: section.api_globs,
      ignore: new Set(section.ignore ?? []),
      minLength: section.min_length ?? DEFAULT_MIN_LENGTH,
    },
    finding: null,
  };
}

export function hasParitySection(config: DocsToml): boolean {
  const checkSection = (config as { check?: unknown }).check;
  return (
    typeof checkSection === "object" &&
    checkSection !== null &&
    (checkSection as { parity?: unknown }).parity !== undefined
  );
}

/** Resolves `api_globs` to repo-root-relative file paths, walking only each
 * glob's static base directory (so `include/**` never traverses the whole
 * repo). */
function collectApiFiles(repoRoot: string, globs: string[]): string[] {
  const matched = new Set<string>();
  for (const glob of globs) {
    const { base } = picomatch.scan(glob);
    const isMatch = picomatch(glob);
    const baseAbs = path.join(repoRoot, base);
    if (!existsSync(baseAbs)) {
      continue;
    }
    if (statSync(baseAbs).isFile()) {
      if (isMatch(base)) {
        matched.add(base);
      }
      continue;
    }
    const walk = (relDir: string): void => {
      const absDir = path.join(repoRoot, relDir);
      for (const entry of readdirSync(absDir, { withFileTypes: true })) {
        const relPath = `${relDir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) {
            walk(relPath);
          }
        } else if (entry.isFile() && isMatch(relPath)) {
          matched.add(relPath);
        }
      }
    };
    walk(base);
  }
  return [...matched].sort();
}

const TOKEN_RE = /[A-Za-z_][A-Za-z0-9_]*/g;

/** Every identifier-shaped token appearing anywhere in the API files. A
 * deliberate tokenizer, not a parser: language-agnostic, and exactly the
 * granularity the platform's EXPLAINS Tier 1 linker matches docs spans at
 * (`chunks.name`, i.e. bare names). */
function collectApiTokens(repoRoot: string, files: string[]): Set<string> {
  const tokens = new Set<string>();
  for (const file of files) {
    let content: string;
    try {
      content = readFileSync(path.join(repoRoot, file), "utf8");
    } catch {
      continue;
    }
    for (const match of content.matchAll(TOKEN_RE)) {
      tokens.add(match[0]);
    }
  }
  return tokens;
}

const SEGMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Normalizes a backtick span into a checkable identifier, or `null` when
 * the span isn't identifier-shaped (an expression, a path, a CLI flag…).
 * Accepts `name`, `name()`, `ns::name`, `~Dtor` — the shapes the
 * docs-authoring rules tell pages to write API references in. */
function normalizeIdentifier(span: string): { name: string; segments: string[] } | null {
  let s = span.trim();
  if (s.endsWith("()")) {
    s = s.slice(0, -2);
  }
  if (s.length === 0) {
    return null;
  }
  const segments: string[] = [];
  for (const segment of s.split("::")) {
    const bare = segment.startsWith("~") ? segment.slice(1) : segment;
    if (!SEGMENT_RE.test(bare)) {
      return null;
    }
    segments.push(bare);
  }
  return { name: s, segments };
}

const FENCE_RE = /^\s*(```|~~~)/;
const INLINE_CODE_RE = /`([^`]+)`/g;

/** Runs the docs↔API parity scan for an already-loaded, already-validated
 * `docs.toml` whose `[check.parity]` section is present. Used by `check()`
 * so a repo that opted in gets parity findings on every check run. */
export function runParity(repoRoot: string, config: DocsToml): Finding[] {
  const { parity: parityConfig, finding: configError } = loadParityConfig(config);
  if (configError) {
    return [configError];
  }
  if (!parityConfig) {
    return [];
  }

  const apiFiles = collectApiFiles(repoRoot, parityConfig.apiGlobs);
  if (apiFiles.length === 0) {
    return [
      configFinding(
        "parity_api_files_empty",
        `[check.parity].api_globs matched no files (${parityConfig.apiGlobs.join(", ")})`,
        "warn",
      ),
    ];
  }
  const apiTokens = collectApiTokens(repoRoot, apiFiles);

  const findings: Finding[] = [];
  const pages = walkDocs(repoRoot, config.docs_root, config.corpus.exclude).filter(
    (f) => f.isMarkdown,
  );
  for (const page of pages) {
    const reported = new Set<string>();
    const lines = readFileSync(page.absPath, "utf8").split("\n");
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      if (FENCE_RE.test(lines[i])) {
        inFence = !inFence;
        continue;
      }
      if (inFence) {
        continue;
      }
      for (const match of lines[i].matchAll(INLINE_CODE_RE)) {
        const span = match[1].trim();
        const ident = normalizeIdentifier(span);
        if (
          !ident ||
          ident.name.length < parityConfig.minLength ||
          parityConfig.ignore.has(span) ||
          parityConfig.ignore.has(ident.name) ||
          reported.has(ident.name)
        ) {
          continue;
        }
        const unmatched = ident.segments.find((segment) => !apiTokens.has(segment));
        if (unmatched === undefined) {
          continue;
        }
        reported.add(ident.name);
        findings.push({
          rule: "parity_unknown_identifier",
          file: page.artifactPath,
          line: i + 1,
          detail:
            `\`${ident.name}\` not found in any api_globs file` +
            (ident.segments.length > 1 ? ` (segment "${unmatched}" unmatched)` : "") +
            " — documented API drift, or add it to [check.parity].ignore",
          severity: "warn",
        });
      }
    }
  }
  return findings;
}

/** Standalone entry (the `parity` CLI command): loads `.akashic/docs.toml`
 * itself and reports config/setup problems as findings — never throws. */
export function parity(repoRoot: string): Finding[] {
  const { config, findings } = loadDocsToml(repoRoot);
  if (!config) {
    return findings;
  }
  if (!hasParitySection(config)) {
    return [
      configFinding(
        "parity_not_configured",
        "no [check.parity] section in .akashic/docs.toml — add one with api_globs to enable the docs↔API parity check",
        "info",
      ),
    ];
  }
  const docsRootAbs = path.join(repoRoot, config.docs_root);
  if (!existsSync(docsRootAbs) || !statSync(docsRootAbs).isDirectory()) {
    return [
      {
        rule: "docs_root_missing",
        file: config.docs_root,
        line: null,
        detail: `docs_root "${config.docs_root}" does not exist or is not a directory`,
        severity: "error",
      },
    ];
  }
  return runParity(repoRoot, config);
}
