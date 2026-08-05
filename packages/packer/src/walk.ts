import { readdirSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";

export interface WalkedFile {
  /** docsRoot-prefixed path (e.g. `docs/README.md`) — matches the platform's
   * corpus key convention (see `akashic-ingestion::corpus_pull`). */
  artifactPath: string;
  /** Absolute path to the real file on disk. */
  absPath: string;
  isMarkdown: boolean;
}

/**
 * Recursively walks `docsRoot` (relative to `repoRoot`), skipping any entry
 * (file or directory) whose docsRoot-relative path matches an exclude glob —
 * matching a directory prunes its whole subtree rather than just filtering
 * individual files.
 */
export function walkDocs(
  repoRoot: string,
  docsRoot: string,
  excludeGlobs: string[],
): WalkedFile[] {
  const absDocsRoot = path.join(repoRoot, docsRoot);
  const isExcluded = excludeGlobs.length > 0 ? picomatch(excludeGlobs) : () => false;
  const results: WalkedFile[] = [];

  function walk(relDir: string): void {
    const absDir = path.join(absDocsRoot, relDir);
    const entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (isExcluded(relPath)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(relPath);
      } else if (entry.isFile()) {
        results.push({
          artifactPath: path.posix.join(docsRoot, relPath),
          absPath: path.join(absDir, entry.name),
          isMarkdown: relPath.endsWith(".md"),
        });
      }
    }
  }

  walk("");
  return results;
}
