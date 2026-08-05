import test from "node:test";
import assert from "node:assert/strict";

import { parseVersionHeader } from "../src/version.ts";

test("parseVersionHeader: happy path extracts MAJOR/MINOR/PATCH in order", () => {
  const text = `#define MORPHEUS_VERSION_MAJOR 1
#define MORPHEUS_VERSION_MINOR 0
#define MORPHEUS_VERSION_PATCH 0
`;
  assert.deepEqual(parseVersionHeader(text), [1, 0, 0]);
});

test("parseVersionHeader: ignores surrounding noise and out-of-order defines", () => {
  const text = `// Copyright Acme Corp.
#pragma once

#define ACME_VERSION_MAJOR 12
#define ACME_VERSION_MINOR 34
#define ACME_BUILD_NUMBER 999
#define ACME_VERSION_PATCH 56
`;
  assert.deepEqual(parseVersionHeader(text), [12, 34, 56]);
});

test("parseVersionHeader: missing PATCH component returns null", () => {
  const text = `#define ACME_VERSION_MAJOR 1
#define ACME_VERSION_MINOR 2
`;
  assert.equal(parseVersionHeader(text), null);
});

test("parseVersionHeader: empty text returns null", () => {
  assert.equal(parseVersionHeader(""), null);
});
