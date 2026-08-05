import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { check } from "../src/check.ts";

function makeRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "packer-check-"));
}

function writeDocsToml(repoRoot: string, contents: string): void {
  mkdirSync(path.join(repoRoot, ".akashic"), { recursive: true });
  writeFileSync(path.join(repoRoot, ".akashic", "docs.toml"), contents);
}

function writeGoodFixture(repoRoot: string): void {
  writeDocsToml(
    repoRoot,
    `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
languages = ["en"]

[corpus]
exclude = ["internal/**"]
`,
  );
  mkdirSync(path.join(repoRoot, "include", "foo"), { recursive: true });
  writeFileSync(
    path.join(repoRoot, "include", "foo", "version.hpp"),
    "#define FOO_VERSION_MAJOR 1\n#define FOO_VERSION_MINOR 0\n#define FOO_VERSION_PATCH 0\n",
  );
  mkdirSync(path.join(repoRoot, "docs", "internal"), { recursive: true });
  writeFileSync(path.join(repoRoot, "docs", "index.md"), "# Index\n");
  writeFileSync(path.join(repoRoot, "docs", "internal", "secret.md"), "# Secret\n");
}

test("check: a good repo has no error findings", () => {
  const repoRoot = makeRepo();
  try {
    writeGoodFixture(repoRoot);
    const findings = check(repoRoot);
    const errors = findings.filter((f) => f.severity === "error");
    assert.deepEqual(errors, []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: missing docs.toml surfaces docs_toml_missing and stops there", () => {
  const repoRoot = makeRepo();
  try {
    const findings = check(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "docs_toml_missing");
    assert.equal(findings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: missing index file yields an index_missing error finding", () => {
  const repoRoot = makeRepo();
  try {
    writeGoodFixture(repoRoot);
    rmSync(path.join(repoRoot, "docs", "index.md"));
    const findings = check(repoRoot);
    const indexFindings = findings.filter((f) => f.rule === "index_missing");
    assert.equal(indexFindings.length, 1);
    assert.equal(indexFindings[0].severity, "error");
    assert.equal(indexFindings[0].file, "docs/index.md");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: unparseable version_header yields a version_header_unparseable error finding", () => {
  const repoRoot = makeRepo();
  try {
    writeGoodFixture(repoRoot);
    writeFileSync(
      path.join(repoRoot, "include", "foo", "version.hpp"),
      "#define FOO_VERSION_MAJOR 1\n#define FOO_VERSION_MINOR 0\n",
    );
    const findings = check(repoRoot);
    const versionFindings = findings.filter((f) => f.rule === "version_header_unparseable");
    assert.equal(versionFindings.length, 1);
    assert.equal(versionFindings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: missing docs_root directory yields a docs_root_missing error finding", () => {
  const repoRoot = makeRepo();
  try {
    writeGoodFixture(repoRoot);
    rmSync(path.join(repoRoot, "docs"), { recursive: true, force: true });
    const findings = check(repoRoot);
    const rootFindings = findings.filter((f) => f.rule === "docs_root_missing");
    assert.equal(rootFindings.length, 1);
    assert.equal(rootFindings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: reports an exclude preview count for a good repo", () => {
  const repoRoot = makeRepo();
  try {
    writeGoodFixture(repoRoot);
    const findings = check(repoRoot);
    const preview = findings.find((f) => f.rule === "exclude_preview");
    assert.ok(preview);
    assert.equal(preview.severity, "info");
    assert.match(preview.detail, /1 of 2 file/);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
