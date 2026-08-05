import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as tar from "tar";

import { loadDocsToml } from "./config.ts";
import { parseVersionHeader } from "./version.ts";
import { walkDocs } from "./walk.ts";
import pkg from "../package.json" with { type: "json" };

/** Mirrors `akashic-domain::types::corpus::CorpusManifest` field-for-field
 * (same names, same order, no extras) — the platform's manifest validator
 * uses `#[serde(deny_unknown_fields)]`. */
export interface CorpusManifest {
  repo: string;
  version: string;
  sha: string;
  index: string;
  languages: string[];
  tool_version: string;
}

export interface PackOptions {
  /** Override for the commit sha (tests / non-git checkouts); defaults to
   * `git rev-parse HEAD` run in `repoRoot`. */
  sha?: string;
}

function tryGitOutput(repoRoot: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf8")
      .trim();
  } catch {
    return null;
  }
}

function gitRemoteTail(repoRoot: string): string | null {
  const url = tryGitOutput(repoRoot, ["remote", "get-url", "origin"]);
  if (!url) {
    return null;
  }
  const tail = url.replace(/\/+$/, "").split(/[/:]/).pop();
  if (!tail) {
    return null;
  }
  return tail.replace(/\.git$/, "");
}

/**
 * Builds the `CorpusManifest` and writes `corpus.tar.gz` to `outPath`: root
 * layout `manifest.json` + the docs tree copied byte-exactly (via
 * `fs.copyFileSync`) under each file's docsRoot-prefixed `artifactPath`
 * (e.g. `docs/README.md`), so `manifest.index` (copied as-is from
 * `docs.toml`) resolves against a real path inside the artifact.
 */
export async function pack(
  repoRoot: string,
  outPath: string,
  opts: PackOptions = {},
): Promise<CorpusManifest> {
  const { config, findings } = loadDocsToml(repoRoot);
  if (!config) {
    const detail = findings.map((f) => `${f.rule}: ${f.detail}`).join("; ");
    throw new Error(`cannot pack: invalid or missing .akashic/docs.toml (${detail})`);
  }

  const versionHeaderAbs = path.join(repoRoot, config.version_header);
  let versionText: string;
  try {
    versionText = readFileSync(versionHeaderAbs, "utf8");
  } catch {
    throw new Error(`cannot pack: version_header "${config.version_header}" does not exist`);
  }
  const parsedVersion = parseVersionHeader(versionText);
  if (!parsedVersion) {
    throw new Error(
      `cannot pack: version_header "${config.version_header}" does not contain a full #define X_VERSION_{MAJOR,MINOR,PATCH} triple`,
    );
  }

  const sha = opts.sha ?? tryGitOutput(repoRoot, ["rev-parse", "HEAD"]);
  if (!sha) {
    throw new Error(
      "cannot pack: no sha given and `git rev-parse HEAD` failed (is repoRoot a git checkout?)",
    );
  }

  const repo = config.name ?? gitRemoteTail(repoRoot) ?? path.basename(path.resolve(repoRoot));

  const manifest: CorpusManifest = {
    repo,
    version: parsedVersion.join("."),
    sha,
    index: config.index,
    languages: config.languages,
    tool_version: pkg.version,
  };

  const files = walkDocs(repoRoot, config.docs_root, config.corpus.exclude);

  const stagingDir = mkdtempSync(path.join(tmpdir(), "akashic-docs-packer-"));
  try {
    writeFileSync(path.join(stagingDir, "manifest.json"), JSON.stringify(manifest, null, 2));
    for (const file of files) {
      const dest = path.join(stagingDir, ...file.artifactPath.split("/"));
      mkdirSync(path.dirname(dest), { recursive: true });
      copyFileSync(file.absPath, dest);
    }

    mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    await tar.create(
      { gzip: true, file: outPath, cwd: stagingDir, portable: true },
      readdirSync(stagingDir),
    );
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }

  return manifest;
}
