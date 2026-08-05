/**
 * `Finding.rule`/`file`/`line`/`detail`/`severity` field names mirror the
 * Rust `ContractFinding` struct's serde shape exactly (see
 * `akashic-domain::types::corpus::ContractFinding`) — `line` is always
 * present (never omitted), `null` when there's no line context, matching
 * `Option<u32>` with no `skip_serializing_if`.
 *
 * `severity` extends the Rust `Severity` enum's two lowercase variants
 * (`"error"` / `"warn"`) with an `"info"` value: the packer's own cheap
 * `check()` reports informational findings (e.g. an exclude-glob preview
 * count) that the pure Rust contract algorithms never produce, since that
 * algorithm doesn't have a suppression-eligible "off" tier either.
 */
export type Severity = "error" | "warn" | "info";

export interface Finding {
  rule: string;
  file: string;
  line: number | null;
  detail: string;
  severity: Severity;
}
