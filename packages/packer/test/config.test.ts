import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { loadDocsToml } from "../src/config.ts";

function makeRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "packer-config-"));
}

function writeDocsToml(repoRoot: string, contents: string): void {
  mkdirSync(path.join(repoRoot, ".akashic"), { recursive: true });
  writeFileSync(path.join(repoRoot, ".akashic", "docs.toml"), contents);
}

test("loadDocsToml: good docs.toml loads with no findings, tolerating [snippets]/[check]", () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
languages = ["en"]

[corpus]
exclude = ["internal/**"]

[snippets]
enabled = true

[check]
strict = true
`,
    );
    const { config, findings } = loadDocsToml(repoRoot);
    assert.deepEqual(findings, []);
    assert.ok(config);
    assert.equal(config.version_header, "include/foo/version.hpp");
    assert.equal(config.docs_root, "docs");
    assert.equal(config.index, "docs/index.md");
    assert.deepEqual(config.languages, ["en"]);
    assert.deepEqual(config.corpus.exclude, ["internal/**"]);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("loadDocsToml: missing docs.toml file yields a docs_toml_missing error finding", () => {
  const repoRoot = makeRepo();
  try {
    const { config, findings } = loadDocsToml(repoRoot);
    assert.equal(config, null);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "docs_toml_missing");
    assert.equal(findings[0].severity, "error");
    assert.equal(findings[0].line, null);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("loadDocsToml: malformed TOML syntax yields a docs_toml_parse_error finding", () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(repoRoot, `version_header = "unterminated string\n`);
    const { config, findings } = loadDocsToml(repoRoot);
    assert.equal(config, null);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "docs_toml_parse_error");
    assert.equal(findings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("loadDocsToml: valid TOML missing a required field yields a docs_toml_invalid finding", () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `docs_root = "docs"
index = "docs/index.md"
`,
    );
    const { config, findings } = loadDocsToml(repoRoot);
    assert.equal(config, null);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "docs_toml_invalid");
    assert.equal(findings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("loadDocsToml: docs.toml without a [corpus] section defaults exclude to []", () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
`,
    );
    const { config, findings } = loadDocsToml(repoRoot);
    assert.deepEqual(findings, []);
    assert.ok(config);
    assert.deepEqual(config.corpus.exclude, []);
    assert.deepEqual(config.languages, []);
    assert.equal(config.name, null);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
