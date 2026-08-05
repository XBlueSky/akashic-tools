import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Regression for a review-caught Critical: the platform's *generic* AppError
// envelope (`{"error": "<string>"}` — `akashic-http::api::error::AppError`'s
// `Unauthorized`/`Internal`/etc. variants, returned by the auth gate and any
// unhandled `?`-propagated error in the publish/validate handlers) is a
// DIFFERENT shape from the docs_publish-specific `{"error": {code, message,
// findings}}` envelope `reject_response` builds. `errorDetailFrom` used to
// check only truthiness of `body.error`, so a bare string got treated as a
// `RemoteErrorDetail` object — `err.detail.findings` was then `undefined`,
// which crashed `check --remote` (`[...findings, ...undefined]` →
// "TypeError: undefined is not iterable") and `publish`'s human-readable
// output (`renderFindings(undefined)` → `undefined.length` throws). An
// invalid/expired/wrong-repo token — the single most common real CI failure
// — crashed with a raw TypeError instead of a clean message. These tests
// spawn the actual CLI (not just remote.ts in isolation) against a local
// mock server returning exactly that generic shape, for both `check --remote`
// and `publish`, in both human and `--json` output modes.
//
// Uses `execFile` (async), NOT `execFileSync` — a synchronous spawn would
// block this process's event loop, deadlocking against the mock HTTP server
// that lives in this same process (the server could never accept/respond to
// the child's request while the parent is synchronously blocked waiting for
// the child to exit).
const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKER_ROOT = path.join(__dirname, "..");
const CLI = path.join(PACKER_ROOT, "src", "cli.ts");

function makeRepo(): string {
  const repoRoot = mkdtempSync(path.join(tmpdir(), "packer-cli-err-"));
  mkdirSync(path.join(repoRoot, ".akashic"), { recursive: true });
  writeFileSync(
    path.join(repoRoot, ".akashic", "docs.toml"),
    `version_header = "include/foo/version.hpp"\ndocs_root = "docs"\nindex = "docs/index.md"\n`,
  );
  mkdirSync(path.join(repoRoot, "include", "foo"), { recursive: true });
  writeFileSync(
    path.join(repoRoot, "include", "foo", "version.hpp"),
    "#define FOO_VERSION_MAJOR 1\n#define FOO_VERSION_MINOR 0\n#define FOO_VERSION_PATCH 0\n",
  );
  mkdirSync(path.join(repoRoot, "docs"), { recursive: true });
  writeFileSync(path.join(repoRoot, "docs", "index.md"), "# Index\n");
  execFileSync("git", ["init", "-q"], { cwd: repoRoot });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: repoRoot });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: repoRoot });
  execFileSync("git", ["add", "-A"], { cwd: repoRoot });
  execFileSync("git", ["commit", "-q", "-m", "initial"], { cwd: repoRoot });
  return repoRoot;
}

interface MockServer {
  baseUrl: string;
  close: () => Promise<void>;
}

/** Local `node:http` stand-in for the platform, returning exactly the
 * generic `{"error": "<string>"}` shape — never a real network call. */
function startMockServer(status: number, body: unknown): Promise<MockServer> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Node's own `--experimental-strip-types` runtime warning lands on stderr
 * alongside the CLI's own output (this harness runs the raw `.ts` source,
 * relying on Node 22.7+'s type-stripping, same as every other test file in
 * this package) — strip it so stderr assertions/JSON-parsing only see what
 * the CLI itself actually printed. */
function stripNodeRuntimeNoise(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\(node:\d+\) ExperimentalWarning|^\(Use `node --trace-warnings/.test(line))
    .join("\n");
}

async function runCli(args: string[], env: Record<string, string>): Promise<CliResult> {
  try {
    const { stdout, stderr } = await execFileAsync("node", [CLI, ...args], {
      cwd: PACKER_ROOT,
      env: { ...process.env, ...env },
      encoding: "utf8",
    });
    return { code: 0, stdout, stderr: stripNodeRuntimeNoise(stderr) };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: e.stdout ?? "", stderr: stripNodeRuntimeNoise(e.stderr ?? "") };
  }
}

const genericErrorScenarios = [
  { name: "401 Unauthorized", status: 401, body: { error: "Unauthorized" } },
  { name: "500 Internal server error", status: 500, body: { error: "Internal server error" } },
];

/** The actual V8 messages the bug produced (captured while reproducing it):
 * `[...findings, ...err.detail.findings]` on a string `err.detail` throws
 * "... is not iterable"; `renderFindings(err.detail.findings)` /
 * `findings.length` throws "Cannot read properties of undefined". Neither
 * message contains the literal word "TypeError", so that's not a reliable
 * signal — this is. */
const RAW_CRASH_LEAK = /is not iterable|Cannot read propert/i;

function parseJsonOrFail(text: string, label: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    assert.fail(
      `${label} was not valid JSON (likely a crash before any output was written): ${JSON.stringify(text)} (parse error: ${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

for (const scenario of genericErrorScenarios) {
  test(`check --remote: generic AppError shape (${scenario.name}) is a clean error, not a crash`, async () => {
    const repoRoot = makeRepo();
    const server = await startMockServer(scenario.status, scenario.body);
    try {
      const result = await runCli(["check", repoRoot, "--remote"], {
        AKASHIC_URL: server.baseUrl,
        AKASHIC_DOCS_TOKEN: "akp_test",
      });
      assert.notEqual(result.code, 0, "must fail closed (non-zero exit)");
      assert.doesNotMatch(result.stdout, RAW_CRASH_LEAK);
      assert.doesNotMatch(result.stderr, RAW_CRASH_LEAK);
      assert.match(result.stdout, /remote_check_skipped|http_\d{3}|\[error\]/);
    } finally {
      await server.close();
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  test(`check --remote --json: generic AppError shape (${scenario.name}) is a clean error, not a crash`, async () => {
    const repoRoot = makeRepo();
    const server = await startMockServer(scenario.status, scenario.body);
    try {
      const result = await runCli(["check", repoRoot, "--remote", "--json"], {
        AKASHIC_URL: server.baseUrl,
        AKASHIC_DOCS_TOKEN: "akp_test",
      });
      assert.notEqual(result.code, 0, "must fail closed (non-zero exit)");
      assert.doesNotMatch(result.stderr, RAW_CRASH_LEAK);
      const findings = parseJsonOrFail(result.stdout, "stdout") as Array<{ severity: string; rule: string }>;
      assert.ok(Array.isArray(findings));
      assert.ok(findings.some((f) => f.severity === "error" && f.rule === "remote_check_failed"));
    } finally {
      await server.close();
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  test(`publish: generic AppError shape (${scenario.name}) is a clean error, not a crash`, async () => {
    const repoRoot = makeRepo();
    const server = await startMockServer(scenario.status, scenario.body);
    try {
      const result = await runCli(["publish", repoRoot], {
        AKASHIC_URL: server.baseUrl,
        AKASHIC_DOCS_TOKEN: "akp_test",
      });
      assert.notEqual(result.code, 0, "must fail closed (non-zero exit)");
      assert.doesNotMatch(result.stdout, RAW_CRASH_LEAK);
      assert.doesNotMatch(result.stderr, RAW_CRASH_LEAK);
      assert.match(result.stderr, /publish failed/);
    } finally {
      await server.close();
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  test(`publish --json: generic AppError shape (${scenario.name}) is a clean error, not a crash`, async () => {
    const repoRoot = makeRepo();
    const server = await startMockServer(scenario.status, scenario.body);
    try {
      const result = await runCli(["publish", repoRoot, "--json"], {
        AKASHIC_URL: server.baseUrl,
        AKASHIC_DOCS_TOKEN: "akp_test",
      });
      assert.notEqual(result.code, 0, "must fail closed (non-zero exit)");
      assert.doesNotMatch(result.stdout, RAW_CRASH_LEAK);
      const parsed = parseJsonOrFail(result.stderr, "stderr") as {
        error: { code: string; message: string; findings: unknown[] };
      };
      assert.ok(parsed.error);
      assert.equal(typeof parsed.error.code, "string");
      assert.equal(typeof parsed.error.message, "string");
      assert.ok(Array.isArray(parsed.error.findings));
    } finally {
      await server.close();
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });
}
