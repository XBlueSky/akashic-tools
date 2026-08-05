// Deterministic content hashing for the vendored contract (schemas/ + fixtures/).
//
// Shared by contract-sync.mjs (which records the hash) and contract-gate.mjs
// (which recomputes it and compares) — both MUST hash the same way, so the
// walk/sort/digest logic lives here once rather than being duplicated.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Recursively list every file under `dir`, returned as POSIX-style paths
 * relative to `dir`, sorted lexicographically so the result is independent
 * of filesystem readdir order.
 */
function listFilesSorted(dir) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out.push(path.relative(dir, full).split(path.sep).join("/"));
      }
    }
  };
  walk(dir);
  out.sort();
  return out;
}

/**
 * Hash the full contents of a directory tree: sort relative file paths,
 * then feed "path\0content\0" for each into a single sha256 digest. Sorting
 * paths first makes the result independent of traversal/filesystem order;
 * hashing path alongside content catches renames, not just edits.
 *
 * Returns the hex digest, or the digest of an empty input if `dir` does not
 * exist (an absent vendored directory is a legitimate, hashable state).
 */
export function hashTree(dir) {
  const hash = createHash("sha256");
  let exists = true;
  try {
    statSync(dir);
  } catch {
    exists = false;
  }
  if (!exists) {
    return hash.digest("hex");
  }
  for (const relPath of listFilesSorted(dir)) {
    hash.update(relPath, "utf8");
    hash.update("\0");
    hash.update(readFileSync(path.join(dir, relPath)));
    hash.update("\0");
  }
  return hash.digest("hex");
}
