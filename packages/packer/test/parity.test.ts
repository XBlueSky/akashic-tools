import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { check } from "../src/check.ts";
import { parity } from "../src/parity.ts";

function makeRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "packer-parity-"));
}

function writeDocsToml(repoRoot: string, contents: string): void {
  mkdirSync(path.join(repoRoot, ".akashic"), { recursive: true });
  writeFileSync(path.join(repoRoot, ".akashic", "docs.toml"), contents);
}

const BASE_TOML = `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
languages = ["en"]

[corpus]
exclude = ["internal/**"]
`;

const PARITY_SECTION = `
[check.parity]
api_globs = ["include/**/*.hpp"]
`;

/** A repo whose header declares foo_init / foo_shutdown / FooClient (inside
 * namespace foo), and whose docs may or may not reference them. */
function writeFixture(repoRoot: string, toml: string, indexMd: string): void {
  writeDocsToml(repoRoot, toml);
  mkdirSync(path.join(repoRoot, "include", "foo"), { recursive: true });
  writeFileSync(
    path.join(repoRoot, "include", "foo", "version.hpp"),
    "#define FOO_VERSION_MAJOR 1\n#define FOO_VERSION_MINOR 0\n#define FOO_VERSION_PATCH 0\n",
  );
  writeFileSync(
    path.join(repoRoot, "include", "foo", "client.hpp"),
    [
      "namespace foo {",
      "int foo_init(int flags);",
      "void foo_shutdown();",
      "class FooClient {",
      " public:",
      "  void connect();",
      "};",
      "}  // namespace foo",
    ].join("\n"),
  );
  mkdirSync(path.join(repoRoot, "docs"), { recursive: true });
  writeFileSync(path.join(repoRoot, "docs", "index.md"), indexMd);
}

test("parity: documented identifiers that exist in the API surface produce no findings", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\nCall `foo_init` then `FooClient` and finally `foo_shutdown()`.\n",
    );
    const findings = parity(repoRoot);
    assert.deepEqual(findings, []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: an identifier missing from the API surface yields parity_unknown_identifier (warn) with file+line", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\nCall `foo_init` first.\n\nThen call `foo_teardown`.\n",
    );
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "parity_unknown_identifier");
    assert.equal(findings[0].severity, "warn");
    assert.equal(findings[0].file, "docs/index.md");
    assert.equal(findings[0].line, 5);
    assert.match(findings[0].detail, /foo_teardown/);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: fenced code blocks are not scanned for identifiers", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\n```cpp\nauto x = totally_fictional_example();\n```\n\nCall `foo_init`.\n",
    );
    const findings = parity(repoRoot);
    assert.deepEqual(findings, []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: identifiers shorter than min_length are skipped; min_length is configurable", () => {
  const repoRoot = makeRepo();
  try {
    // `on` (2 chars) is under the default min_length of 3 — skipped even
    // though it appears nowhere in the API surface.
    writeFixture(repoRoot, BASE_TOML + PARITY_SECTION, "# Index\n\nSet `on` to enable.\n");
    assert.deepEqual(parity(repoRoot), []);

    // Raising min_length to 12 now also skips `foo_teardown` (12 chars is
    // NOT under the threshold — use 13 to skip it).
    writeDocsToml(
      repoRoot,
      BASE_TOML + PARITY_SECTION + "min_length = 13\n",
    );
    writeFileSync(
      path.join(repoRoot, "docs", "index.md"),
      "# Index\n\nCall `foo_teardown`.\n",
    );
    assert.deepEqual(parity(repoRoot), []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: the ignore list suppresses findings for listed identifiers", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION + 'ignore = ["foo_teardown"]\n',
      "# Index\n\nCall `foo_teardown`.\n",
    );
    assert.deepEqual(parity(repoRoot), []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: qualified names check every segment against the API surface", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\nUse `foo::FooClient` normally, but `foo::Nonexistent` drifted.\n",
    );
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.match(findings[0].detail, /foo::Nonexistent/);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: each unknown identifier is reported once per file, at its first occurrence", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\nCall `foo_teardown`.\n\nAgain: `foo_teardown`.\n",
    );
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].line, 3);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: pages dropped by [corpus].exclude are not scanned", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(repoRoot, BASE_TOML + PARITY_SECTION, "# Index\n\nCall `foo_init`.\n");
    mkdirSync(path.join(repoRoot, "docs", "internal"), { recursive: true });
    writeFileSync(
      path.join(repoRoot, "docs", "internal", "notes.md"),
      "# Notes\n\n`completely_unknown_name` here.\n",
    );
    assert.deepEqual(parity(repoRoot), []);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: api_globs that match no files yield parity_api_files_empty (warn)", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + "\n[check.parity]\napi_globs = [\"src/**/*.nothing\"]\n",
      "# Index\n",
    );
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "parity_api_files_empty");
    assert.equal(findings[0].severity, "warn");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: a [check.parity] section without api_globs yields parity_config_invalid (error)", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(repoRoot, BASE_TOML + "\n[check.parity]\nignore = []\n", "# Index\n");
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "parity_config_invalid");
    assert.equal(findings[0].severity, "error");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("parity: no [check.parity] section yields a single parity_not_configured info finding", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(repoRoot, BASE_TOML, "# Index\n");
    const findings = parity(repoRoot);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "parity_not_configured");
    assert.equal(findings[0].severity, "info");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("check: runs parity when [check.parity] is configured, stays silent when absent", () => {
  const repoRoot = makeRepo();
  try {
    writeFixture(
      repoRoot,
      BASE_TOML + PARITY_SECTION,
      "# Index\n\nCall `foo_teardown`.\n",
    );
    const withParity = check(repoRoot);
    assert.equal(withParity.filter((f) => f.rule === "parity_unknown_identifier").length, 1);

    writeDocsToml(repoRoot, BASE_TOML);
    const withoutParity = check(repoRoot);
    assert.equal(withoutParity.filter((f) => f.rule.startsWith("parity_")).length, 0);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
