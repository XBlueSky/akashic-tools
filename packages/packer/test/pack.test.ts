import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as tar from "tar";

import { pack } from "../src/pack.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VENDORED_GOOD_FIXTURE = path.join(__dirname, "..", "..", "..", "fixtures", "corpus", "good");

function makeRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "packer-pack-"));
}

function writeDocsToml(repoRoot: string, contents: string): void {
  mkdirSync(path.join(repoRoot, ".akashic"), { recursive: true });
  writeFileSync(path.join(repoRoot, ".akashic", "docs.toml"), contents);
}

function writeVersionHeader(repoRoot: string): void {
  mkdirSync(path.join(repoRoot, "include", "foo"), { recursive: true });
  writeFileSync(
    path.join(repoRoot, "include", "foo", "version.hpp"),
    "#define FOO_VERSION_MAJOR 2\n#define FOO_VERSION_MINOR 3\n#define FOO_VERSION_PATCH 4\n",
  );
}

/** Copies the vendored good corpus fixture tree into `<repoRoot>/docs/`, plus
 * an extra excludable file and a binary-ish asset, so packing has more than
 * plain markdown to prove byte-exactness on. */
function writeDocsFromVendoredFixture(repoRoot: string): void {
  const docsDir = path.join(repoRoot, "docs");
  mkdirSync(path.join(docsDir, "guide"), { recursive: true });
  writeFileSync(
    path.join(docsDir, "index.md"),
    readFileSync(path.join(VENDORED_GOOD_FIXTURE, "index.md")),
  );
  writeFileSync(
    path.join(docsDir, "guide", "setup.md"),
    readFileSync(path.join(VENDORED_GOOD_FIXTURE, "guide", "setup.md")),
  );
  writeFileSync(
    path.join(docsDir, "guide", "usage.md"),
    readFileSync(path.join(VENDORED_GOOD_FIXTURE, "guide", "usage.md")),
  );
  // A binary-ish asset, to prove the copy isn't text-mode-mangled.
  writeFileSync(path.join(docsDir, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0xff, 0x0a]));
  mkdirSync(path.join(docsDir, "internal"), { recursive: true });
  writeFileSync(path.join(docsDir, "internal", "secret.md"), "# Secret internal notes\n");
}

async function untar(outPath: string): Promise<string> {
  const extractDir = mkdtempSync(path.join(tmpdir(), "packer-extract-"));
  await tar.extract({ file: outPath, cwd: extractDir });
  return extractDir;
}

test("pack: manifest fields are correct and the artifact is byte-exact to source", async () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
languages = ["en"]
`,
    );
    writeVersionHeader(repoRoot);
    writeDocsFromVendoredFixture(repoRoot);

    const outPath = path.join(repoRoot, "corpus.tar.gz");
    const manifest = await pack(repoRoot, outPath, { sha: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef" });

    assert.equal(manifest.version, "2.3.4");
    assert.equal(manifest.sha, "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
    assert.equal(manifest.index, "docs/index.md");
    assert.deepEqual(manifest.languages, ["en"]);
    assert.equal(manifest.repo, path.basename(repoRoot));
    assert.equal(typeof manifest.tool_version, "string");
    assert.ok(manifest.tool_version.length > 0);

    const extractDir = await untar(outPath);
    try {
      const extractedManifest = JSON.parse(
        readFileSync(path.join(extractDir, "manifest.json"), "utf8"),
      );
      assert.deepEqual(extractedManifest, manifest);

      for (const rel of ["docs/index.md", "docs/guide/setup.md", "docs/guide/usage.md", "docs/logo.png", "docs/internal/secret.md"]) {
        const extracted = readFileSync(path.join(extractDir, rel));
        const source = readFileSync(path.join(repoRoot, rel));
        assert.deepEqual(extracted, source, `${rel} must be byte-identical to source`);
      }
      // And, independently, the markdown must match the ORIGINAL vendored
      // fixture bytes too (not just the tempdir copy of it).
      assert.deepEqual(
        readFileSync(path.join(extractDir, "docs", "index.md")),
        readFileSync(path.join(VENDORED_GOOD_FIXTURE, "index.md")),
      );
    } finally {
      rmSync(extractDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("pack: exclude glob genuinely drops matching files from the artifact", async () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"

[corpus]
exclude = ["internal/**"]
`,
    );
    writeVersionHeader(repoRoot);
    writeDocsFromVendoredFixture(repoRoot);

    const outPath = path.join(repoRoot, "corpus.tar.gz");
    await pack(repoRoot, outPath, { sha: "cafebabecafebabecafebabecafebabecafebabe" });

    const extractDir = await untar(outPath);
    try {
      assert.ok(!existsSync(path.join(extractDir, "docs", "internal")));
      // Non-excluded files must still be present.
      assert.ok(existsSync(path.join(extractDir, "docs", "index.md")));
    } finally {
      rmSync(extractDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("pack: falls back to the git remote's tail when docs.toml has no name override", async () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
`,
    );
    writeVersionHeader(repoRoot);
    writeDocsFromVendoredFixture(repoRoot);

    execFileSync("git", ["init", "-q"], { cwd: repoRoot });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoRoot });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repoRoot });
    execFileSync(
      "git",
      ["remote", "add", "origin", "git@github.com:some-group/real-repo-name.git"],
      { cwd: repoRoot },
    );

    const outPath = path.join(repoRoot, "corpus.tar.gz");
    const manifest = await pack(repoRoot, outPath, { sha: "abc123abc123abc123abc123abc123abc123abcd" });
    assert.equal(manifest.repo, "real-repo-name");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("pack: uses `git rev-parse HEAD` when no sha override is given", async () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
`,
    );
    writeVersionHeader(repoRoot);
    writeDocsFromVendoredFixture(repoRoot);

    execFileSync("git", ["init", "-q"], { cwd: repoRoot });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoRoot });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repoRoot });
    execFileSync("git", ["add", "-A"], { cwd: repoRoot });
    execFileSync("git", ["commit", "-q", "-m", "initial"], { cwd: repoRoot });
    const expectedSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot })
      .toString()
      .trim();

    const outPath = path.join(repoRoot, "corpus.tar.gz");
    const manifest = await pack(repoRoot, outPath);
    assert.equal(manifest.sha, expectedSha);
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("pack: docs.toml `name` override takes precedence for manifest.repo", async () => {
  const repoRoot = makeRepo();
  try {
    writeDocsToml(
      repoRoot,
      `name = "acme-corpus"
version_header = "include/foo/version.hpp"
docs_root = "docs"
index = "docs/index.md"
`,
    );
    writeVersionHeader(repoRoot);
    writeDocsFromVendoredFixture(repoRoot);

    const outPath = path.join(repoRoot, "corpus.tar.gz");
    const manifest = await pack(repoRoot, outPath, { sha: "0000000000000000000000000000000000000000" });
    assert.equal(manifest.repo, "acme-corpus");
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("pack: throws when .akashic/docs.toml is missing or invalid", async () => {
  const repoRoot = makeRepo();
  try {
    const outPath = path.join(repoRoot, "corpus.tar.gz");
    await assert.rejects(() => pack(repoRoot, outPath, { sha: "1111111111111111111111111111111111111111" }));
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
