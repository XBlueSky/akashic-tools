import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { publish, validateRemote, renderFindings, resolveToken, RemoteIngestError } from "../src/remote.ts";
import type { Finding } from "../src/types.ts";

interface CapturedRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

interface MockResponse {
  status: number;
  body: unknown;
}

interface MockServer {
  baseUrl: string;
  requests: CapturedRequest[];
  close: () => Promise<void>;
}

/** Local `node:http` stand-in for the platform — no test here ever talks to
 * a real akashic-record instance. */
function startMockServer(respond: (req: CapturedRequest) => MockResponse): Promise<MockServer> {
  const requests: CapturedRequest[] = [];
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const captured: CapturedRequest = {
          method: req.method ?? "",
          url: req.url ?? "",
          headers: req.headers,
          body: Buffer.concat(chunks),
        };
        requests.push(captured);
        const { status, body } = respond(captured);
        const text = JSON.stringify(body);
        res.writeHead(status, { "content-type": "application/json" });
        res.end(text);
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

function makeTarGzFixture(): { path: string; bytes: Buffer; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "packer-remote-test-"));
  const file = path.join(dir, "corpus.tar.gz");
  // Not a real tar.gz — remote.ts only needs to ship bytes verbatim; the
  // mock server never actually untars anything.
  const bytes = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef]);
  writeFileSync(file, bytes);
  return { path: file, bytes, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("publish: happy path posts the tar.gz with Bearer auth and application/gzip, returns parsed body", async () => {
  const fixture = makeTarGzFixture();
  const successBody = {
    repo: "acme-corpus",
    version: "1.2.3",
    sha: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
    pages: 5,
    assets: 2,
    warnings: [],
    derive_job_id: "0d1c9a2e-1111-4a2b-8c3d-0123456789ab",
    replayed: false,
  };
  const server = await startMockServer(() => ({ status: 200, body: successBody }));
  try {
    const result = await publish(fixture.path, { baseUrl: server.baseUrl, token: "akp_test_token" });
    assert.deepEqual(result, successBody);

    assert.equal(server.requests.length, 1);
    const req = server.requests[0];
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/v1/ingest/publish");
    assert.equal(req.headers.authorization, "Bearer akp_test_token");
    assert.equal(req.headers["content-type"], "application/gzip");
    assert.deepEqual(req.body, fixture.bytes);
  } finally {
    await server.close();
    fixture.cleanup();
  }
});

test("publish: 4xx surfaces a RemoteIngestError carrying error.findings", async () => {
  const fixture = makeTarGzFixture();
  const errorBody = {
    error: {
      code: "contract",
      message: "corpus fails contract validation",
      findings: [
        { rule: "broken_link", file: "docs/x.md", line: 3, detail: "target anchor not found", severity: "error" },
      ],
    },
  };
  const server = await startMockServer(() => ({ status: 422, body: errorBody }));
  try {
    await assert.rejects(
      () => publish(fixture.path, { baseUrl: server.baseUrl, token: "akp_test_token" }),
      (err: unknown) => {
        assert.ok(err instanceof RemoteIngestError);
        assert.equal(err.status, 422);
        assert.deepEqual(err.detail, errorBody.error);
        const rendered = renderFindings(err.detail.findings);
        assert.equal(rendered, "docs/x.md:3  broken_link  target anchor not found");
        return true;
      },
    );
  } finally {
    await server.close();
    fixture.cleanup();
  }
});

// Regression: the platform's GENERIC AppError envelope (`{"error":
// "<string>"}` — `Unauthorized`/`Internal server error`/etc. from
// `akashic-http/src/api/error.rs`'s auth gate or any unhandled
// `?`-propagated error) is a DIFFERENT shape from the docs_publish-specific
// `{error:{code,message,findings}}` envelope. `errorDetailFrom` used to
// check only truthiness of `body.error`, so this string got treated as a
// `RemoteErrorDetail` object — `err.detail.findings` was `undefined`,
// crashing every caller that touched it. Verified end-to-end (including the
// crash reproduction) in `test/cli-remote-errors.test.ts`; this is the
// fast, direct check that `publish`/`validateRemote` themselves never
// surface a malformed `detail`.
for (const [name, fn] of [
  ["publish", publish],
  ["validateRemote", validateRemote],
] as const) {
  test(`${name}: generic AppError string-shaped error (401 Unauthorized) never yields a malformed detail`, async () => {
    const fixture = makeTarGzFixture();
    const server = await startMockServer(() => ({ status: 401, body: { error: "Unauthorized" } }));
    try {
      await assert.rejects(
        () => fn(fixture.path, { baseUrl: server.baseUrl, token: "akp_test_token" }),
        (err: unknown) => {
          assert.ok(err instanceof RemoteIngestError);
          assert.equal(err.status, 401);
          assert.equal(typeof err.detail.code, "string");
          assert.equal(err.detail.message, "Unauthorized");
          assert.deepEqual(err.detail.findings, []);
          // Must never throw — this is exactly what crashed before the fix.
          assert.equal(renderFindings(err.detail.findings), "no findings");
          return true;
        },
      );
    } finally {
      await server.close();
      fixture.cleanup();
    }
  });
}

test("validateRemote: happy path posts to /api/v1/ingest/validate and returns parsed body", async () => {
  const fixture = makeTarGzFixture();
  const successBody = {
    repo: "acme-corpus",
    version: "1.2.3",
    sha: "cafebabecafebabecafebabecafebabecafebabe",
    pages: 5,
    assets: 2,
    warnings: [
      { rule: "stale_snippet", file: "docs/guide.md", line: null, detail: "snippet source drifted", severity: "warn" },
    ],
  };
  const server = await startMockServer(() => ({ status: 200, body: successBody }));
  try {
    const result = await validateRemote(fixture.path, { baseUrl: server.baseUrl, token: "akp_test_token" });
    assert.deepEqual(result, successBody);

    assert.equal(server.requests.length, 1);
    const req = server.requests[0];
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/v1/ingest/validate");
    assert.equal(req.headers.authorization, "Bearer akp_test_token");
    assert.equal(req.headers["content-type"], "application/gzip");
    assert.deepEqual(req.body, fixture.bytes);
  } finally {
    await server.close();
    fixture.cleanup();
  }
});

test("validateRemote: 4xx surfaces a RemoteIngestError carrying error.findings", async () => {
  const fixture = makeTarGzFixture();
  const errorBody = {
    error: {
      code: "repo_mismatch",
      message: 'manifest.repo "other" does not match expected repo "acme-corpus"',
      findings: [] as Finding[],
    },
  };
  const server = await startMockServer(() => ({ status: 403, body: errorBody }));
  try {
    await assert.rejects(
      () => validateRemote(fixture.path, { baseUrl: server.baseUrl, token: "akp_test_token" }),
      (err: unknown) => {
        assert.ok(err instanceof RemoteIngestError);
        assert.equal(err.status, 403);
        assert.deepEqual(err.detail, errorBody.error);
        return true;
      },
    );
  } finally {
    await server.close();
    fixture.cleanup();
  }
});

test("resolveToken: missing $AKASHIC_DOCS_TOKEN throws a clear error and touches no network", async () => {
  const previous = process.env.AKASHIC_DOCS_TOKEN;
  delete process.env.AKASHIC_DOCS_TOKEN;
  try {
    assert.throws(() => resolveToken(), /AKASHIC_DOCS_TOKEN/);
  } finally {
    if (previous !== undefined) {
      process.env.AKASHIC_DOCS_TOKEN = previous;
    }
  }
});

test("renderFindings: renders error and warn findings as file:line  rule  detail lines", () => {
  const findings: Finding[] = [
    { rule: "broken_link", file: "docs/x.md", line: 3, detail: "target anchor not found", severity: "error" },
    { rule: "stale_snippet", file: "docs/guide.md", line: null, detail: "snippet source drifted", severity: "warn" },
  ];
  const rendered = renderFindings(findings);
  assert.equal(
    rendered,
    "docs/x.md:3  broken_link  target anchor not found\ndocs/guide.md  stale_snippet  snippet source drifted",
  );
});

test("renderFindings: empty findings produces a clean, non-empty message", () => {
  const rendered = renderFindings([]);
  assert.equal(rendered, "no findings");
});
