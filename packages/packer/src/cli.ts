#!/usr/bin/env node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { check } from "./check.ts";
import { pack } from "./pack.ts";
import { parity } from "./parity.ts";
import {
  RemoteIngestError,
  publish as remotePublish,
  renderFindings,
  resolveBaseUrl,
  resolveToken,
  validateRemote,
} from "./remote.ts";
import type { Finding } from "./types.ts";

function printFindingsHuman(findings: Finding[]): void {
  if (findings.length === 0) {
    console.log("check: OK — no findings");
    return;
  }
  for (const f of findings) {
    const loc = f.line != null ? `${f.file}:${f.line}` : f.file;
    console.log(`[${f.severity}] ${f.rule} (${loc}): ${f.detail}`);
  }
}

function usage(): string {
  return [
    "usage: akashic-docs-packer <check|parity|pack|publish> [options]",
    "",
    "  check [repoRoot] [--json] [--remote] [--base-url <url>]",
    "      Cheap local contract check. --remote additionally packs and POSTs",
    "      to <baseUrl>/api/v1/ingest/validate for authoritative findings",
    "      (needs --base-url or $AKASHIC_URL, and $AKASHIC_DOCS_TOKEN).",
    "      Runs the parity scan too when [check.parity] is configured.",
    "  parity [repoRoot] [--json]",
    "      Docs↔API identifier parity scan alone, driven by the",
    "      [check.parity] section of .akashic/docs.toml (api_globs, ignore,",
    "      min_length). Documented identifiers missing from the API surface",
    "      are reported as warn findings.",
    "  pack <repoRoot> --out <path>",
    "      Writes a byte-exact corpus.tar.gz.",
    "  publish [repoRoot] [--out <path>] [--base-url <url>] [--json]",
    "      Packs and publishes to <baseUrl>/api/v1/ingest/publish. --out",
    "      keeps the packed artifact instead of discarding it after upload.",
  ].join("\n");
}

function parseFlags(args: string[]): { positional: string[]; flags: Map<string, string | true> } {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const name = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags.set(name, next);
        i++;
      } else {
        flags.set(name, true);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function flagString(flags: Map<string, string | true>, name: string): string | undefined {
  const v = flags.get(name);
  return typeof v === "string" ? v : undefined;
}

/** Runs `fn` with a fresh temp-dir path for `corpus.tar.gz`, always cleaning
 * the temp dir up afterwards (success, thrown error, or rejected error
 * alike) — used whenever the caller didn't ask to keep the packed
 * artifact. */
async function withTempTarGz<T>(fn: (outPath: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(path.join(tmpdir(), "akashic-docs-packer-"));
  try {
    return await fn(path.join(dir, "corpus.tar.gz"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `err.detail.findings` is `[]` whenever the platform's rejection carried no
 * docs-contract findings — e.g. a generic auth/server-error `AppError`
 * (`Unauthorized`, `Internal server error`), which has nothing to do with
 * the corpus's own content. Falling back to just the local findings in that
 * case would let `check --remote`'s exit code go clean (0) on a remote check
 * that actually failed — a silent false pass. Synthesize one representative
 * error-severity finding from `err.detail.code`/`message` so a remote
 * rejection always contributes at least one error finding. */
function remoteRejectionAsFindings(err: RemoteIngestError, repoRoot: string): Finding[] {
  if (err.detail.findings.length > 0) {
    return err.detail.findings;
  }
  return [
    {
      rule: "remote_check_failed",
      file: repoRoot,
      line: null,
      detail: `${err.detail.code}: ${err.detail.message}`,
      severity: "error",
    },
  ];
}

async function runCheck(args: string[]): Promise<number> {
  const { positional, flags } = parseFlags(args);
  const repoRoot = positional[0] ?? process.cwd();
  const findings = check(repoRoot);

  let allFindings = findings;
  if (flags.get("remote")) {
    if (findings.some((f) => f.severity === "error")) {
      // The cheap local check already found blocking error(s) — those are
      // exactly the conditions `pack()` itself throws on (missing/invalid
      // docs.toml, missing version_header/index/docs_root), so skip the
      // network round-trip rather than fail packing right after reporting
      // the same problem locally.
      allFindings = [
        ...findings,
        {
          rule: "remote_check_skipped",
          file: repoRoot,
          line: null,
          detail: "skipped check --remote: local check already found blocking error(s)",
          severity: "info",
        },
      ];
    } else {
      const baseUrl = resolveBaseUrl(flagString(flags, "base-url"));
      const token = resolveToken();
      allFindings = await withTempTarGz(async (outPath) => {
        await pack(repoRoot, outPath);
        try {
          const result = await validateRemote(outPath, { baseUrl, token });
          return [...findings, ...result.warnings];
        } catch (err) {
          if (err instanceof RemoteIngestError) {
            return [...findings, ...remoteRejectionAsFindings(err, repoRoot)];
          }
          throw err;
        }
      });
    }
  }

  if (flags.get("json")) {
    console.log(JSON.stringify(allFindings, null, 2));
  } else {
    printFindingsHuman(allFindings);
  }

  return allFindings.some((f) => f.severity === "error") ? 1 : 0;
}

function runParityCommand(args: string[]): number {
  const { positional, flags } = parseFlags(args);
  const repoRoot = positional[0] ?? process.cwd();
  const findings = parity(repoRoot);
  if (flags.get("json")) {
    console.log(JSON.stringify(findings, null, 2));
  } else {
    printFindingsHuman(findings);
  }
  return findings.some((f) => f.severity === "error") ? 1 : 0;
}

async function runPack(args: string[]): Promise<number> {
  const { positional, flags } = parseFlags(args);
  const out = flags.get("out");
  if (typeof out !== "string") {
    console.error("pack: --out <path> is required");
    return 1;
  }
  const repoRoot = positional[0] ?? process.cwd();
  const manifest = await pack(repoRoot, out);
  console.log(`pack: wrote ${out}`);
  console.log(JSON.stringify(manifest, null, 2));
  return 0;
}

async function runPublish(args: string[]): Promise<number> {
  const { positional, flags } = parseFlags(args);
  const repoRoot = positional[0] ?? process.cwd();
  const baseUrl = resolveBaseUrl(flagString(flags, "base-url"));
  const token = resolveToken();
  const explicitOut = flagString(flags, "out");
  const asJson = Boolean(flags.get("json"));

  const run = async (outPath: string): Promise<number> => {
    await pack(repoRoot, outPath);
    try {
      const result = await remotePublish(outPath, { baseUrl, token });
      if (asJson) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        const replayedNote = result.replayed ? " [replayed]" : "";
        console.log(
          `publish: ${result.repo}@${result.version} (${result.sha}) — ${result.pages} pages, ${result.assets} assets${replayedNote}`,
        );
        if (result.warnings.length > 0) {
          console.log(renderFindings(result.warnings));
        }
      }
      return 0;
    } catch (err) {
      if (err instanceof RemoteIngestError) {
        if (asJson) {
          console.error(JSON.stringify({ error: err.detail }, null, 2));
        } else {
          console.error(renderFindings(err.detail.findings));
          console.error(`publish failed [${err.detail.code}]: ${err.detail.message}`);
        }
        return 1;
      }
      throw err;
    }
  };

  // Keeping the artifact (--out) skips the temp-dir cleanup path entirely —
  // the caller asked for it to stick around, success or failure.
  return explicitOut ? run(explicitOut) : withTempTarGz(run);
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "check":
      return runCheck(rest);
    case "parity":
      return runParityCommand(rest);
    case "pack":
      return runPack(rest);
    case "publish":
      return runPublish(rest);
    case "--help":
    case "-h":
      console.log(usage());
      return 0;
    default:
      console.error(usage());
      return 1;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
