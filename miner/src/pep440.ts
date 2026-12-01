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

// --- Constraints (002 US5, research R11) ---

/** One clause of a PEP 440 specifier set or a Poetry constraint, tested against a semver form. */
type Clause = (version: string, original: string) => boolean;

export interface Constraint {
  clauses: Clause[];
  /** A clause names a pre-release (`>=2.0rc1`), which lets pre-releases match (PEP 440). */
  namesPre: boolean;
}

const release = (v: string) => `${semver.major(v)}.${semver.minor(v)}.${semver.patch(v)}`;
const parts = (text: string) => text.replace(/^v/i, "").split(/[-_.]?(?:alpha|a|beta|b|preview|pre|rc|c)/i)[0].split(".");

/** `==2.3.*`: the release segment starts with the given parts; pre-releases of those releases included. */
function prefixClause(prefix: string[]): Clause {
  return (v) => {
    const own = [semver.major(v), semver.minor(v), semver.patch(v)];
    return prefix.every((p, i) => own[i] === Number(p));
  };
}

/** `>=low, <high` in semver forms; `high` excludes its own pre-releases, as PEP 440 `<` does. */
function rangeClause(low: string, high: string | null): Clause {
  return (v) => semver.gte(v, low) && (high === null || (semver.lt(v, high) && !(semver.prerelease(v) !== null && release(v) === high)));
}

/** The upper bound of a Poetry caret: the first non-zero part given is bumped (`^0.2.3` → 0.3.0). */
function caretUpper(given: number[]): string {
  const index = given.findIndex((n) => n !== 0);
  const bump = index === -1 ? given.length - 1 : index;
  const upper = [0, 0, 0];
  for (let i = 0; i < bump; i++) upper[i] = given[i];
  upper[bump] = given[bump] + 1;
  return upper.join(".");
}

function parseClause(raw: string): { clause: Clause; pre: boolean } | null {
  const text = raw.trim();
  if (text === "*") return { clause: () => true, pre: false };
  const match = /^(===|==|!=|~=|<=|>=|<|>|\^|~)?\s*(.+)$/.exec(text);
  if (match === null) return null;
  const [, op = "", value] = match;
  if (op === "===") return { clause: (_v, original) => original === value, pre: false };
  if (/^v?\d+(?:\.\d+)*\.\*$/i.test(value)) {
    if (op !== "" && op !== "==" && op !== "!=") return null;
    const prefix = prefixClause(value.replace(/^v/i, "").replace(/\.\*$/, "").split("."));
    return { clause: op === "!=" ? (v, o) => !prefix(v, o) : prefix, pre: false };
  }
  const mapped = toSemver(value);
  if (mapped === null) return null;
  const pre = semver.prerelease(mapped) !== null;
  const given = parts(value).map(Number);
  switch (op) {
    case "":
    case "==":
      return { clause: (v) => semver.eq(v, mapped), pre };
    case "!=":
      return { clause: (v) => !semver.eq(v, mapped), pre };
    case ">=":
      return { clause: (v) => semver.gte(v, mapped), pre };
    case ">":
      return { clause: (v) => semver.gt(v, mapped), pre };
    case "<=":
      return { clause: (v) => semver.lte(v, mapped), pre };
    case "<":
      // PEP 440: `<V` excludes pre-releases of V unless V is one.
      return { clause: (v) => semver.lt(v, mapped) && (pre || semver.prerelease(v) === null || release(v) !== release(mapped)), pre };
    case "~=": {
      // `~=2.3` is `>=2.3, ==2.*`; `~=2.3.1` is `>=2.3.1, ==2.3.*`. Needs at least two release parts.
      if (given.length < 2) return null;
      const prefix = prefixClause(given.slice(0, -1).map(String));
      return { clause: (v, o) => semver.gte(v, mapped) && prefix(v, o), pre };
    }
    case "^":
      return { clause: rangeClause(mapped, caretUpper(given)), pre };
    case "~": {
      // Poetry: `~2.3.1` and `~2.3` stay below 2.4.0; `~2` stays below 3.0.0.
      const upper = given.length >= 2 ? `${given[0]}.${given[1] + 1}.0` : `${given[0] + 1}.0.0`;
      return { clause: rangeClause(mapped, upper), pre };
    }
  }
  return null;
}

/** A PEP 440 specifier set or a Poetry constraint (comma-joined clauses), or null when it is neither. */
export function parseConstraint(text: string): Constraint | null {
  const pieces = text.split(",").map((p) => p.trim()).filter((p) => p !== "");
  if (pieces.length === 0) return null;
  const clauses: Clause[] = [];
  let namesPre = false;
  for (const piece of pieces) {
    const parsed = parseClause(piece);
    if (parsed === null) return null;
    clauses.push(parsed.clause);
    namesPre ||= parsed.pre;
  }
  return { clauses, namesPre };
}

/**
 * The highest published PyPI candidate satisfying a constraint, under the miner's rules: versions in `skip`
 * (yanked, no files) never count, and pre-releases only when the constraint names one or no final release
 * satisfies it (PEP 440). This is candidate selection for one package, not a package manager's resolution.
 */
export function highestSatisfying(
  constraint: Constraint,
  versions: string[],
  skip: Set<string>,
  spelling: Record<string, string> = {}
): string | null {
  const satisfying = versions
    .filter((v) => !skip.has(v))
    .filter((v) => constraint.clauses.every((clause) => clause(v, spelling[v] ?? v)))
    .sort(semver.compare);
  const finals = satisfying.filter((v) => semver.prerelease(v) === null);
  if (constraint.namesPre || finals.length === 0) return satisfying.at(-1) ?? null;
  return finals.at(-1) ?? null;
}
