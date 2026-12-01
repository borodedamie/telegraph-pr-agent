// PyPI versions and names (002 research R1, R3, R6). The miner orders versions with semver, so a supported
// subset of PEP 440 is mapped onto semver at the boundary; everything outside it is refused, never guessed.
import semver from "semver";

// semver/internal/constants.js: MAX_LENGTH and MAX_SAFE_INTEGER.
const MAX_LENGTH = 256;

// One to three release parts, an optional `v`, and an optional pre-release in any PEP 440 spelling.
// Longer labels come first so `preview` is not read as `pre` + `view`.
const SUPPORTED = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-_.]?(alpha|a|beta|b|preview|pre|rc|c)(?:[-_.]?(\d+))?)?$/i;

const PRE_LABEL: Record<string, "alpha" | "beta" | "rc"> = {
  a: "alpha", alpha: "alpha", b: "beta", beta: "beta", rc: "rc", c: "rc", pre: "rc", preview: "rc",
};

/** The semver form of a PyPI version, or null when it is outside the supported subset (FR-003). */
export function toSemver(version: string): string | null {
  if (version.length > MAX_LENGTH) return null;
  const match = SUPPORTED.exec(version.trim());
  if (match === null) return null;
  const [, major, minor = "0", patch = "0", label, preNumber = "0"] = match;
  const parts = [major, minor, patch, ...(label ? [preNumber] : [])].map(Number);
  if (parts.some((n) => n > Number.MAX_SAFE_INTEGER)) return null;
  const release = parts.slice(0, 3).join(".");
  return label ? `${release}-${PRE_LABEL[label.toLowerCase()]}.${parts[3]}` : release;
}

/** Orders two PyPI versions; both must be inside the supported subset. */
export function comparePep440(a: string, b: string): number {
  const left = toSemver(a);
  const right = toSemver(b);
  if (left === null || right === null) {
    throw new Error(`cannot order PyPI version ${left === null ? a : b}: outside the supported PEP 440 subset`);
  }
  return semver.compare(left, right);
}

export type Placement = "outside" | "inside" | "maybe";

const RELEASE_SEGMENT = /^v?(?:(\d+)!)?(\d+(?:\.\d+)*)/i;

function releaseSegment(version: string): { epoch: bigint; parts: bigint[] } | null {
  const match = RELEASE_SEGMENT.exec(version.trim());
  if (match === null) return null;
  return { epoch: BigInt(match[1] ?? "0"), parts: match[2].split(".").map((p) => BigInt(p)) };
}

function compareSegments(a: bigint[], b: bigint[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0n;
    const y = b[i] ?? 0n;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Where a published version the miner cannot order sits relative to `from` < v ≤ `to` (research R1).
 * Only what can be established is claimed: an epoch of 1 or more sorts after every epoch-0 version; otherwise
 * the release segment decides, and a segment equal to `from`'s or `to`'s cannot be ruled in or out.
 */
export function placeUnordered(version: string, from: string, to: string): Placement {
  const own = releaseSegment(version);
  const low = releaseSegment(from);
  const high = releaseSegment(to);
  if (own === null || low === null || high === null) return "maybe";
  if (own.epoch > 0n) return "outside";
  const vsLow = compareSegments(own.parts, low.parts);
  const vsHigh = compareSegments(own.parts, high.parts);
  if (vsLow < 0 || vsHigh > 0) return "outside";
  if (vsLow === 0 || vsHigh === 0) return "maybe";
  return "inside";
}

/** PEP 503 normalised name: lowercase, runs of `-`, `_` and `.` become one `-`. */
export function canonicalName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, "-");
}

/** PEP 508 distribution name: letters, digits, `.`, `_`, `-`, starting and ending with a letter or digit. */
export function isPypiName(name: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(name);
}
