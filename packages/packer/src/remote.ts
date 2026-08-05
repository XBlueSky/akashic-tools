import { readFileSync } from "node:fs";

import type { Finding } from "./types.ts";

/** Where and how to reach the platform's ingest endpoints. `baseUrl` comes
 * from `--base-url` / `$AKASHIC_URL`; `token` from `$AKASHIC_DOCS_TOKEN`
 * ONLY (never a CLI flag — a flag would land in shell history / `ps`). */
export interface RemoteAuthConfig {
  baseUrl: string;
  token: string;
}

/** `POST /api/v1/ingest/publish` 200 body — mirrors the Rust
 * `PublishResponse` (`akashic-http::api::routes::docs_publish`) field-for-
 * field: `warnings`/`error.findings` reuse the packer's own `Finding` type
 * (a strict superset of the platform's error/warn-only `ContractFinding`,
 * since `Finding.severity` also allows `"info"` — see `types.ts`; the
 * platform itself never emits `"info"`, so this is a safe supertype to
 * deserialize into, not a lossy narrowing). */
export interface PublishResult {
  repo: string;
  version: string;
  sha: string;
  pages: number;
  assets: number;
  warnings: Finding[];
  derive_job_id: string | null;
  replayed: boolean;
}

/** `POST /api/v1/ingest/validate` 200 body — the dry-run twin of
 * `PublishResult`, with no `derive_job_id`/`replayed` (neither concept
 * applies to a dry run; see the Rust `ValidateResponse`). */
export interface ValidateResult {
  repo: string;
  version: string;
  sha: string;
  pages: number;
  assets: number;
  warnings: Finding[];
}

/** Both endpoints' 4xx body — `akashic-http`'s `ErrorBody`/`ErrorDetail`. */
export interface RemoteErrorDetail {
  code: string;
  message: string;
  findings: Finding[];
}

/** Thrown by `publish`/`validateRemote` on any non-2xx response. Carries the
 * HTTP status and the parsed error detail so callers can render findings and
 * decide exit codes without re-parsing anything. */
export class RemoteIngestError extends Error {
  readonly status: number;
  readonly detail: RemoteErrorDetail;

  constructor(status: number, detail: RemoteErrorDetail) {
    super(`${detail.code}: ${detail.message}`);
    this.name = "RemoteIngestError";
    this.status = status;
    this.detail = detail;
  }
}

/** `--base-url` takes precedence over `$AKASHIC_URL`; neither present is a
 * clear, upfront error (no request is attempted). */
export function resolveBaseUrl(explicit?: string): string {
  const baseUrl = explicit ?? process.env.AKASHIC_URL;
  if (!baseUrl) {
    throw new Error(
      "no platform base URL: pass --base-url <url> or set $AKASHIC_URL",
    );
  }
  return baseUrl;
}

/** Bearer token is env-only by design — see `RemoteAuthConfig`'s doc
 * comment. */
export function resolveToken(): string {
  const token = process.env.AKASHIC_DOCS_TOKEN;
  if (!token) {
    throw new Error(
      "missing $AKASHIC_DOCS_TOKEN — publish / check --remote require a publish-token bearer (never passed as a flag)",
    );
  }
  return token;
}

interface RawResponse {
  status: number;
  ok: boolean;
  /** `undefined` when the body wasn't valid JSON — e.g. axum's own plain-
   * text 413 when the raw request body exceeds the route's `DefaultBodyLimit`
   * before the handler (and its `{error:{...}}` envelope) ever runs. */
  json: unknown;
  text: string;
}

async function postTarGz(url: string, tarGzPath: string, token: string): Promise<RawResponse> {
  const body = readFileSync(tarGzPath);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/gzip",
    },
    body,
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: res.status, ok: res.ok, json, text };
}

/** `body.error` is only ever a `RemoteErrorDetail` object for the
 * docs_publish-specific `{error:{code,message,findings}}` envelope
 * (`reject_response`, for contract/repo-mismatch rejections). The platform's
 * GENERIC `AppError` envelope — `{"error": "<string>"}`, e.g.
 * `Unauthorized`/`Internal server error` from the auth gate or any
 * unhandled `?`-propagated error, see `akashic-http/src/api/error.rs` — uses
 * the SAME `error` key but a bare string, not an object. Checking only
 * truthiness of `body.error` would treat that string as a `RemoteErrorDetail`
 * and crash downstream on `.findings` — validate the full shape instead. */
function isStructuredErrorDetail(value: unknown): value is RemoteErrorDetail {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as { code?: unknown; message?: unknown; findings?: unknown };
  return typeof v.code === "string" && typeof v.message === "string" && Array.isArray(v.findings);
}

function errorDetailFrom(raw: RawResponse): RemoteErrorDetail {
  const body = raw.json as { error?: unknown } | undefined;
  const errorValue = body?.error;
  if (isStructuredErrorDetail(errorValue)) {
    return errorValue;
  }
  // Either the generic `{"error":"<string>"}` AppError envelope (use the
  // string as the message) or a non-JSON/unexpected body (e.g. a raw axum
  // 413 before the handler's structured envelope ever runs) — either way, a
  // clear, structured error with no platform-reported findings.
  const message =
    typeof errorValue === "string" ? errorValue : raw.text || `request failed with status ${raw.status}`;
  return {
    code: `http_${raw.status}`,
    message,
    findings: [],
  };
}

/** `new URL(path, baseUrl)` throws a raw `ERR_INVALID_URL` for a scheme-less
 * base URL (e.g. `--base-url localhost:3000`) — a common typo — so wrap it
 * into a message that names the actual problem. */
function buildUrl(baseUrl: string, pathname: string): string {
  try {
    return new URL(pathname, baseUrl).toString();
  } catch {
    throw new Error(
      `invalid base URL "${baseUrl}" — must include a scheme, e.g. "https://${baseUrl}"`,
    );
  }
}

/** POSTs `tarGzPath`'s bytes to `<baseUrl>/api/v1/ingest/publish`. Resolves
 * with the parsed 200 body on success; rejects with `RemoteIngestError` on
 * any non-2xx response. */
export async function publish(tarGzPath: string, opts: RemoteAuthConfig): Promise<PublishResult> {
  const url = buildUrl(opts.baseUrl, "/api/v1/ingest/publish");
  const raw = await postTarGz(url, tarGzPath, opts.token);
  if (!raw.ok) {
    throw new RemoteIngestError(raw.status, errorDetailFrom(raw));
  }
  return raw.json as PublishResult;
}

/** POSTs `tarGzPath`'s bytes to `<baseUrl>/api/v1/ingest/validate` — the
 * authoritative dry-run pre-flight `check --remote` uses. Same success/error
 * contract as `publish`. */
export async function validateRemote(tarGzPath: string, opts: RemoteAuthConfig): Promise<ValidateResult> {
  const url = buildUrl(opts.baseUrl, "/api/v1/ingest/validate");
  const raw = await postTarGz(url, tarGzPath, opts.token);
  if (!raw.ok) {
    throw new RemoteIngestError(raw.status, errorDetailFrom(raw));
  }
  return raw.json as ValidateResult;
}

/** Formats findings as CI-log-pasteable lines: `file:line  rule  detail`
 * (no `line` → just `file`), one per finding, newline-joined. Works for
 * either severity the platform emits (`error`/`warn`) — severity isn't part
 * of the rendered line itself; callers decide blocking-vs-not from
 * `finding.severity` separately. Empty input renders a clean one-line
 * message rather than an empty string. */
export function renderFindings(findings: Finding[]): string {
  if (findings.length === 0) {
    return "no findings";
  }
  return findings
    .map((f) => {
      const loc = f.line != null ? `${f.file}:${f.line}` : f.file;
      return `${loc}  ${f.rule}  ${f.detail}`;
    })
    .join("\n");
}
