#!/usr/bin/env node
// The drift gate: run in CI to prove the vendored contract (schemas/ +
// fixtures/) still matches what contract-sync.mjs last recorded, AND that
// the vendored manifest schema still behaves like the Rust serde
// `deny_unknown_fields` validator it mirrors (accepts a well-formed
// manifest, rejects one with a missing or an extra field).
//
// Two independent ways this can fail:
//   1. Someone hand-edited schemas/ or fixtures/ without re-running
//      contract-sync.mjs (or ran contract-sync.mjs against a stale/edited
//      akashic-record checkout) -> sha256 mismatch.
//   2. The vendored schema itself no longer enforces the same shape as the
//      Rust side (e.g. someone loosened additionalProperties) -> ajv
//      accepts/rejects the wrong fixtures.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { hashTree } from "./lib/contract-hash.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const SCHEMAS_DIR = path.join(REPO_ROOT, "schemas");
const FIXTURES_DIR = path.join(REPO_ROOT, "fixtures");
const CONTRACT_VERSION_PATH = path.join(REPO_ROOT, "CONTRACT_VERSION.json");
const MANIFEST_SCHEMA_PATH = path.join(SCHEMAS_DIR, "manifest.schema.json");

let ok = true;
function fail(message) {
  console.error(`contract-gate: FAIL — ${message}`);
  ok = false;
}

if (!existsSync(CONTRACT_VERSION_PATH)) {
  fail(
    "CONTRACT_VERSION.json missing — run scripts/contract-sync.mjs and commit its output",
  );
  process.exit(1);
}

const recorded = JSON.parse(readFileSync(CONTRACT_VERSION_PATH, "utf8"));

// --- 1. drift check: recompute hashes over the vendored trees ---
const actualSchemasSha256 = hashTree(SCHEMAS_DIR);
const actualFixturesSha256 = hashTree(FIXTURES_DIR);

if (actualSchemasSha256 !== recorded.schemas_sha256) {
  fail(
    `vendored contract drifted from CONTRACT_VERSION — schemas_sha256 mismatch ` +
      `(recorded ${recorded.schemas_sha256}, actual ${actualSchemasSha256}). ` +
      `Re-run scripts/contract-sync.mjs and commit the result.`,
  );
}
if (actualFixturesSha256 !== recorded.fixtures_sha256) {
  fail(
    `vendored contract drifted from CONTRACT_VERSION — fixtures_sha256 mismatch ` +
      `(recorded ${recorded.fixtures_sha256}, actual ${actualFixturesSha256}). ` +
      `Re-run scripts/contract-sync.mjs and commit the result.`,
  );
}

if (!ok) {
  process.exit(1);
}

// --- 2. ajv parity check: manifest.schema.json must reject what Rust's
//        deny_unknown_fields would reject, and accept what it accepts ---
if (!existsSync(MANIFEST_SCHEMA_PATH)) {
  fail(`missing vendored schema: ${MANIFEST_SCHEMA_PATH}`);
  process.exit(1);
}

const manifestSchema = JSON.parse(readFileSync(MANIFEST_SCHEMA_PATH, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);
const validateManifest = ajv.compile(manifestSchema);

// A minimal, well-formed CorpusManifest — the vendored corpus fixtures don't
// include a standalone manifest example, so this mirrors the schema's own
// `required` list (repo, version, sha, index, languages, tool_version).
const validManifest = {
  repo: "example/repo",
  version: "1.0.0",
  sha: "0123456789abcdef0123456789abcdef01234567",
  index: "docs/README.md",
  languages: ["cpp"],
  tool_version: "0.1.0",
};

const missingRequiredFieldManifest = { ...validManifest };
delete missingRequiredFieldManifest.sha;

const extraFieldManifest = { ...validManifest, unexpected_field: "nope" };

if (!validateManifest(validManifest)) {
  fail(
    `manifest.schema.json rejected a well-formed manifest (unexpected): ` +
      ajv.errorsText(validateManifest.errors),
  );
}

if (validateManifest(missingRequiredFieldManifest)) {
  fail(
    'manifest.schema.json accepted a manifest missing a required field ("sha") — ' +
      "expected rejection to match Rust's required-field enforcement",
  );
}

if (validateManifest(extraFieldManifest)) {
  fail(
    'manifest.schema.json accepted a manifest with an extra field ("unexpected_field") — ' +
      "expected rejection to match Rust's #[serde(deny_unknown_fields)]",
  );
}

if (!ok) {
  process.exit(1);
}

console.log(
  "contract-gate: OK — vendored contract matches CONTRACT_VERSION.json; " +
    "manifest schema accepts valid / rejects missing-field / rejects extra-field",
);
