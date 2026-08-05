import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import Ajv2020Import from "ajv/dist/2020.js";
import addFormatsImport from "ajv-formats";

import docsTomlSchema from "../../../schemas/docs-toml.schema.json" with { type: "json" };
import type { Finding } from "./types.ts";

// ajv v8's own .d.ts triggers a reproducible TypeScript false positive
// ("This expression is not constructable" / "not callable") when
// default-imported under `moduleResolution: NodeNext` from an ESM
// ("type": "module") file — the checker widens the import to the whole CJS
// module-namespace type instead of the exported class/function, even for a
// bare `import Ajv from "ajv"` in isolation (confirmed at runtime to be a
// type-checker-only false positive: Node's type-stripping execution and the
// tsup/esbuild CJS bundle both construct/call these fine). The minimal
// interfaces below type only what this module actually calls, so the real
// import stays a plain static `import` — required for tsup to bundle it
// (a `createRequire(import.meta.url)`-based workaround breaks once bundled
// to CJS, where esbuild empties out `import.meta`).
interface AjvValidateFunction {
  (data: unknown): boolean;
  errors?: Array<{ instancePath: string; message?: string }> | null;
}
interface AjvInstance {
  compile(schema: object): AjvValidateFunction;
}
interface Ajv2020Ctor {
  new (opts?: Record<string, unknown>): AjvInstance;
}

const Ajv2020 = Ajv2020Import as unknown as Ajv2020Ctor;
const addFormats = addFormatsImport as unknown as (ajv: AjvInstance) => void;

const DOCS_TOML_RELATIVE_PATH = ".akashic/docs.toml";

export interface DocsTomlCorpusSection {
  exclude: string[];
}

export interface DocsToml {
  version_header: string;
  docs_root: string;
  index: string;
  languages: string[];
  name: string | null;
  corpus: DocsTomlCorpusSection;
  /** Unmodeled-by-the-platform `[check]` section, passed through by the
   * schema's tolerance for unknown fields. `[check.parity]` is consumed
   * locally by `parity.ts` — packer-only, not part of the platform
   * contract. */
  check?: unknown;
}

export interface LoadDocsTomlResult {
  config: DocsToml | null;
  findings: Finding[];
}

let cachedValidate: AjvValidateFunction | null = null;
function getValidator(): AjvValidateFunction {
  if (!cachedValidate) {
    const ajv = new Ajv2020({ allErrors: true, useDefaults: true, strict: false });
    addFormats(ajv);
    cachedValidate = ajv.compile(docsTomlSchema);
  }
  return cachedValidate;
}

/**
 * Reads and validates `.akashic/docs.toml` — the pull-bootstrap docs
 * contract (see `akashic-domain::types::corpus::DocsToml`). Deliberately
 * tolerates unmodeled `[snippets]`/`[check]` TOML sections (the vendored
 * schema has no `additionalProperties: false`, matching the Rust
 * deserializer's lack of `deny_unknown_fields`), and applies the same
 * defaults the Rust `#[serde(default)]` fields would: `languages: []`,
 * `name: null`, `corpus.exclude: []`.
 *
 * Never throws — every failure mode (missing file, unparseable TOML,
 * schema-invalid contents) becomes a `Finding` with `config: null`.
 */
export function loadDocsToml(repoRoot: string): LoadDocsTomlResult {
  const tomlPath = path.join(repoRoot, DOCS_TOML_RELATIVE_PATH);

  if (!existsSync(tomlPath)) {
    return {
      config: null,
      findings: [
        {
          rule: "docs_toml_missing",
          file: DOCS_TOML_RELATIVE_PATH,
          line: null,
          detail: `${DOCS_TOML_RELATIVE_PATH} not found`,
          severity: "error",
        },
      ],
    };
  }

  const raw = readFileSync(tomlPath, "utf8");
  let parsed: unknown;
  try {
    parsed = parseToml(raw);
  } catch (err) {
    return {
      config: null,
      findings: [
        {
          rule: "docs_toml_parse_error",
          file: DOCS_TOML_RELATIVE_PATH,
          line: null,
          detail: `failed to parse TOML: ${err instanceof Error ? err.message : String(err)}`,
          severity: "error",
        },
      ],
    };
  }

  const validate = getValidator();
  if (!validate(parsed)) {
    return {
      config: null,
      findings: [
        {
          rule: "docs_toml_invalid",
          file: DOCS_TOML_RELATIVE_PATH,
          line: null,
          detail: validate.errors
            ? validate.errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ")
            : "schema validation failed",
          severity: "error",
        },
      ],
    };
  }

  const config = parsed as DocsToml;
  if (config.corpus === undefined || config.corpus === null) {
    config.corpus = { exclude: [] };
  } else if (config.corpus.exclude === undefined) {
    config.corpus.exclude = [];
  }

  return { config, findings: [] };
}
