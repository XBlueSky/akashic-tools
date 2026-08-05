import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { walkDocs } from "../src/walk.ts";

function makeRepo(): string {
  const repoRoot = mkdtempSync(path.join(tmpdir(), "packer-walk-"));
  mkdirSync(path.join(repoRoot, "docs", "guide"), { recursive: true });
  mkdirSync(path.join(repoRoot, "docs", "internal"), { recursive: true });
  writeFileSync(path.join(repoRoot, "docs", "index.md"), "# Index\n");
  writeFileSync(path.join(repoRoot, "docs", "guide", "setup.md"), "# Setup\n");
  writeFileSync(path.join(repoRoot, "docs", "logo.png"), "not-really-a-png");
  writeFileSync(path.join(repoRoot, "docs", "internal", "secret.md"), "# Secret\n");
  return repoRoot;
}

test("walkDocs: recursively walks docsRoot, prefixing artifactPath with docsRoot", () => {
  const repoRoot = makeRepo();
  try {
    const files = walkDocs(repoRoot, "docs", []);
    const artifactPaths = files.map((f) => f.artifactPath).sort();
    assert.deepEqual(artifactPaths, [
      "docs/guide/setup.md",
      "docs/index.md",
      "docs/internal/secret.md",
      "docs/logo.png",
    ]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("walkDocs: isMarkdown is true only for .md files", () => {
  const repoRoot = makeRepo();
  try {
    const files = walkDocs(repoRoot, "docs", []);
    const byPath = new Map(files.map((f) => [f.artifactPath, f]));
    assert.equal(byPath.get("docs/index.md")?.isMarkdown, true);
    assert.equal(byPath.get("docs/logo.png")?.isMarkdown, false);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("walkDocs: exclude globs are relative to docsRoot and drop whole subtrees", () => {
  const repoRoot = makeRepo();
  try {
    const files = walkDocs(repoRoot, "docs", ["internal/**"]);
    const artifactPaths = files.map((f) => f.artifactPath).sort();
    assert.deepEqual(artifactPaths, [
      "docs/guide/setup.md",
      "docs/index.md",
      "docs/logo.png",
    ]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("walkDocs: absPath points at the real file on disk", () => {
  const repoRoot = makeRepo();
  try {
    const files = walkDocs(repoRoot, "docs", []);
    const index = files.find((f) => f.artifactPath === "docs/index.md");
    assert.equal(index?.absPath, path.join(repoRoot, "docs", "index.md"));
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
