/**
 * Parses `#define X_VERSION_{MAJOR,MINOR,PATCH} N` lines out of a C/C++
 * version header. Mirrors `akashic-domain::algos::corpus_contract::parse_version_header`
 * exactly (same regex, same "all three or null" semantics) so the packer's
 * offline check agrees with the platform's own parse.
 */

const VERSION_DEFINE_RE = /#define\s+\w+_VERSION_(MAJOR|MINOR|PATCH)\s+(\d+)/g;

export function parseVersionHeader(text: string): [number, number, number] | null {
  let major: number | null = null;
  let minor: number | null = null;
  let patch: number | null = null;

  for (const match of text.matchAll(VERSION_DEFINE_RE)) {
    const value = Number(match[2]);
    switch (match[1]) {
      case "MAJOR":
        major = value;
        break;
      case "MINOR":
        minor = value;
        break;
      case "PATCH":
        patch = value;
        break;
    }
  }

  if (major === null || minor === null || patch === null) {
    return null;
  }
  return [major, minor, patch];
}
