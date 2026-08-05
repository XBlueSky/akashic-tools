#!/usr/bin/env node
// Vendors the docs-corpus contract from the akashic-record platform repo into
// this kit repo, so the packer can validate offline against the SAME schemas
// and golden fixtures the platform's Rust code treats as canonical.
//
// Source of truth: $AKASHIC_RECORD_ROOT (default: an akashic-record checkout
// sitting next to this repo, i.e. ../akashic-record). A relative value is
// resolved against this repo's root, not the caller's cwd.
//   backend/schemas/{manifest,docs-toml}.schema.json  -> schemas/
//   backend/crates/akashic-domain/tests/fixtures/corpus/**  -> fixtures/corpus/
//
// Run this whenever the platform's schemas or golden fixtures change, then
// commit the result. contract-gate.mjs (run in CI) fails the build if the
// vendored copy drifts from what's recorded in CONTRACT_VERSION.json.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashTree } from "./lib/contract-hash.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const RECORD_ROOT = path.resolve(
  REPO_ROOT,
  process.env.AKASHIC_RECORD_ROOT ?? "../akashic-record",
);

const SCHEMA_FILENAMES = ["manifest.schema.json", "docs-toml.schema.json"];
const SOURCE_SCHEMAS_DIR = path.join(RECORD_ROOT, "backend/schemas");
const SOURCE_FIXTURES_CORPUS_DIR = path.join(
  RECORD_ROOT,
  "backend/crates/akashic-domain/tests/fixtures/corpus",
);

const DEST_SCHEMAS_DIR = path.join(REPO_ROOT, "schemas");
const DEST_FIXTURES_DIR = path.join(REPO_ROOT, "fixtures");
const DEST_FIXTURES_CORPUS_DIR = path.join(DEST_FIXTURES_DIR, "corpus");
const CONTRACT_VERSION_PATH = path.join(REPO_ROOT, "CONTRACT_VERSION.json");

function die(message) {
  console.error(`contract-sync: ${message}`);
  process.exit(1);
}

if (!existsSync(RECORD_ROOT)) {
  die(
    `AKASHIC_RECORD_ROOT does not exist: ${RECORD_ROOT} ` +
      "(set $AKASHIC_RECORD_ROOT to point at a checkout of akashic-record)",
  );
}
if (!existsSync(SOURCE_FIXTURES_CORPUS_DIR)) {
  die(`source fixtures dir not found: ${SOURCE_FIXTURES_CORPUS_DIR}`);
}

// --- schemas ---
mkdirSync(DEST_SCHEMAS_DIR, { recursive: true });
for (const filename of SCHEMA_FILENAMES) {
  const src = path.join(SOURCE_SCHEMAS_DIR, filename);
  if (!existsSync(src)) {
    die(`source schema not found: ${src}`);
  }
  cpSync(src, path.join(DEST_SCHEMAS_DIR, filename));
}

// --- fixtures/corpus (recursive; replace any prior vendored copy wholesale so
//     deletions on the source side are reflected too, not just additions) ---
rmSync(DEST_FIXTURES_CORPUS_DIR, { recursive: true, force: true });
mkdirSync(DEST_FIXTURES_DIR, { recursive: true });
cpSync(SOURCE_FIXTURES_CORPUS_DIR, DEST_FIXTURES_CORPUS_DIR, { recursive: true });

// --- record provenance + content hashes ---
const sourceCommit = execFileSync(
  "git",
  ["-C", RECORD_ROOT, "rev-parse", "HEAD"],
  { encoding: "utf8" },
).trim();

const contractVersion = {
  source_commit: sourceCommit,
  schemas_sha256: hashTree(DEST_SCHEMAS_DIR),
  fixtures_sha256: hashTree(DEST_FIXTURES_DIR),
  synced_at: new Date().toISOString(),
};

writeFileSync(
  CONTRACT_VERSION_PATH,
  `${JSON.stringify(contractVersion, null, 2)}\n`,
);

console.log(`contract-sync: vendored contract from ${RECORD_ROOT}`);
console.log(JSON.stringify(contractVersion, null, 2));
