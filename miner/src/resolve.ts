// Resolves the package and both versions against the npm registry (research R4, FR-003 to FR-005).
import semver from "semver";
import { z } from "zod";
import { canonicalJson } from "./cache.js";
import { highestSatisfying, parseConstraint, toSemver } from "./pep440.js";
import { pypiUrl, reducePypiProject } from "./pypi.js";
import { fetchDocument, type Retrieval, type SourceDocument } from "./sources/fetch.js";
import type { NormalizedRequest } from "./types.js";

// Only the fields the miner uses are kept, hashed and snapshotted.
export const Packument = z.object({
  name: z.string(),
  versions: z.array(z.string()),
  time: z.record(z.string()),
  "dist-tags": z.record(z.string()),
  repository: z
    .union([z.string(), z.object({ type: z.string().optional(), url: z.string().optional(), directory: z.string().optional() })])
    .nullable(),
  homepage: z.string().nullable().default(null),
  // PyPI only (002 data-model.md); absent from npm packuments, so their reduced text and hashes are unchanged.
  ecosystem: z.literal("PyPI").optional(),
  /** Semver form → PyPI's spelling, where they differ (`3.1.0` → `3.1`). */
  spelling: z.record(z.string()).optional(),
  yanked: z.array(z.string()).optional(),
  noFiles: z.array(z.string()).optional(),
  /** Published versions outside the supported PEP 440 subset, as PyPI spells them. */
  unordered: z.array(z.string()).optional(),
});
export type Packument = z.infer<typeof Packument>;

// Lenient on purpose: a fully unpublished package has no `versions` and an object in `time.unpublished`, and some
// packages publish `repository` as an array. Fields that do not fit are dropped rather than failing the answer.
const RawPackument = z.object({
  name: z.string(),
  versions: z.record(z.unknown()).default({}),
  time: z.record(z.unknown()).default({}),
  "dist-tags": z.record(z.unknown()).default({}),
  repository: z.unknown(),
  homepage: z.unknown(),
});

function stringValues(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function reduceRepository(repository: unknown): Packument["repository"] {
  const first = Array.isArray(repository) ? repository[0] : repository;
  const parsed = Packument.shape.repository.safeParse(first ?? null);
  return parsed.success ? parsed.data : null;
}

export function reducePackument(body: string): string {
  const raw = RawPackument.parse(JSON.parse(body));
  const reduced: Packument = {
    name: raw.name,
    versions: Object.keys(raw.versions),
    time: stringValues(raw.time),
    "dist-tags": stringValues(raw["dist-tags"]),
    repository: reduceRepository(raw.repository),
    homepage: typeof raw.homepage === "string" ? raw.homepage : null,
  };
  return canonicalJson(reduced);
}

export function registryUrl(name: string): string {
  // Scoped names keep the @ and encode the slash: @scope%2Fname.
  return `https://registry.npmjs.org/${name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name)}`;
}

export type ResolveResult =
  | {
      kind: "ok";
      request: NormalizedRequest;
      targetReleasedAt: string | null;
      /** Every published version, ascending. */
      versions: string[];
      packument: Packument;
      registry: SourceDocument;
    }
  | { kind: "unknown_package"; reason: string }
  | { kind: "needs_clarification"; reason: string; request: NormalizedRequest; registry: SourceDocument }
  | { kind: "version_missing"; reason: string; request: NormalizedRequest; registry: SourceDocument }
  /** PyPI: a requested version outside the supported PEP 440 subset (002 FR-003), answered out_of_scope. */
  | { kind: "unsupported_version"; reason: string; request: NormalizedRequest; registry: SourceDocument };

export interface Requested {
  ecosystem?: "npm" | "PyPI";
  package: string;
  fromRequested: string | null;
  toRequested: string;
}

export async function resolve(retrieval: Retrieval, requested: Requested): Promise<ResolveResult> {
  // Never look a PyPI question up on npm: same names are different packages (002 FR-001).
  if (requested.ecosystem === "PyPI") return resolvePypi(retrieval, requested);
  const registry = await fetchDocument(retrieval, registryUrl(requested.package), {
    headers: { accept: "application/json" },
    toText: reducePackument,
  });
  if (registry === null) return { kind: "unknown_package", reason: `no npm package named ${requested.package}` };
  const packument = Packument.parse(JSON.parse(registry.text));
  if (packument.versions.length === 0) {
    return { kind: "unknown_package", reason: `${requested.package} has no published versions on npm (it may have been unpublished)` };
  }
  return resolveVersions(packument, registry, requested);
}

export function resolveVersions(packument: Packument, registry: SourceDocument, requested: Requested): ResolveResult {
  const versions = packument.versions.filter((v) => semver.valid(v) !== null).sort(semver.compare);
  const request: NormalizedRequest = {
    ecosystem: "npm",
    package: requested.package,
    fromRequested: requested.fromRequested,
    toRequested: requested.toRequested,
    fromResolved: null,
    toResolved: null,
    fromAssumed: false,
  };

  const to = resolveOne(versions, requested.toRequested);
  if (to === null) {
    return { kind: "version_missing", reason: missingReason(requested.package, requested.toRequested, versions), request, registry };
  }
  request.toResolved = to;

  let from: string | null;
  if (requested.fromRequested !== null) {
    from = resolveOne(versions, requested.fromRequested);
    if (from === null) {
      return { kind: "version_missing", reason: missingReason(requested.package, requested.fromRequested, versions), request, registry };
    }
  } else {
    const assumed = defaultFrom(versions, to);
    if (assumed.kind === "none") return { kind: "needs_clarification", reason: assumed.reason, request, registry };
    from = assumed.version;
    request.fromAssumed = true;
  }
  request.fromResolved = from;

  if (!semver.lt(from, to)) {
    return { kind: "needs_clarification", reason: `the "from" version ${from} is not lower than the target ${to}`, request, registry };
  }
  return { kind: "ok", request, targetReleasedAt: packument.time[to] ?? null, versions, packument, registry };
}

/** Names the published stable versions just below and above the one asked for (spec US2, scenario 2). */
function missingReason(name: string, spec: string, versions: string[]): string {
  const stable = versions.filter((v) => semver.prerelease(v) === null);
  const target = semver.coerce(spec)?.version;
  const closest = target
    ? [stable.filter((v) => semver.lte(v, target)).at(-1), stable.find((v) => semver.gt(v, target))]
    : [stable.at(-1)];
  const named = closest.filter((v): v is string => v !== undefined);
  const hint =
    named.length === 0
      ? "; it has no stable release"
      : `; the closest published ${named.length === 1 ? "version is" : "versions are"} ${named.join(" and ")}`;
  return `${name} has no published version ${spec}${hint}`;
}

/** An exact version must be published as written; a range resolves to its highest published match. */
function resolveOne(versions: string[], spec: string): string | null {
  const exact = semver.valid(spec);
  if (exact !== null) return versions.includes(exact) ? exact : null;
  if (semver.validRange(spec) === null) return null;
  return semver.maxSatisfying(versions, spec);
}

/** FR-004: the highest stable version below the target's major line, or below 0.y.0 for a 0.y.z target. */
export function defaultFrom(
  versions: string[],
  target: string
): { kind: "ok"; version: string } | { kind: "none"; reason: string } {
  const parsed = semver.parse(target)!;
  let bound: string;
  if (parsed.major >= 1) bound = `${parsed.major}.0.0`;
  else if (parsed.minor >= 1) bound = `0.${parsed.minor}.0`;
  else return { kind: "none", reason: `name the "from" version: ${target} is a 0.0.x release with no default` };

  const below = versions.filter((v) => semver.prerelease(v) === null && semver.lt(v, bound));
  if (below.length === 0) return { kind: "none", reason: `name the "from" version: no stable release below ${bound}` };
  return { kind: "ok", version: below[below.length - 1] };
}

/**
 * PyPI (002 FR-002 to FR-004). Versions in the packument are already semver (pypi.ts); a requested version is
 * exact under PEP 440 equality (`3` is 3.0.0, never a range), and one outside the supported subset is refused.
 * The returned request carries semver forms for the pipeline; answer.ts shows PyPI's spelling.
 */
async function resolvePypi(retrieval: Retrieval, requested: Requested): Promise<ResolveResult> {
  const registry = await fetchDocument(retrieval, pypiUrl(requested.package), {
    headers: { accept: "application/json" },
    toText: reducePypiProject,
  });
  if (registry === null) return { kind: "unknown_package", reason: `no PyPI project named ${requested.package}` };
  const packument = Packument.parse(JSON.parse(registry.text));
  if (packument.versions.length === 0 && (packument.unordered ?? []).length === 0) {
    return { kind: "unknown_package", reason: `${packument.name} has no published versions on PyPI` };
  }
  const request: NormalizedRequest = {
    ecosystem: "PyPI",
    package: packument.name,
    fromRequested: requested.fromRequested,
    toRequested: requested.toRequested,
    fromResolved: null,
    toResolved: null,
    fromAssumed: false,
  };
  // A yanked release or one with no files is never what someone has installed, nor a candidate for a range.
  const skipped = new Set([...(packument.yanked ?? []), ...(packument.noFiles ?? [])]);
  // An exact version (`2.3.8`, `==2.3.8`, a lockfile's) must be published as written, yanked or not; a PEP 440 or
  // Poetry constraint becomes the highest PyPI candidate satisfying it (US5, research R11).
  type Picked = { kind: "ok"; version: string; fromConstraint: boolean } | { kind: "missing"; reason: string } | { kind: "unsupported"; reason: string };
  const pick = (spec: string): Picked => {
    const exact = toSemver(spec.replace(/^===?/, ""));
    if (exact !== null) {
      return packument.versions.includes(exact)
        ? { kind: "ok", version: exact, fromConstraint: false }
        : { kind: "missing", reason: missingReason(packument.name, spec.replace(/^===?/, ""), packument.versions).replace("published version", "PyPI release") };
    }
    const constraint = parseConstraint(spec);
    if (constraint === null) return { kind: "unsupported", reason: unsupportedReason(spec) };
    const candidate = highestSatisfying(constraint, packument.versions, skipped, packument.spelling ?? {});
    if (candidate === null) {
      const latest = packument.versions.filter((v) => !skipped.has(v) && semver.prerelease(v) === null).at(-1);
      return { kind: "missing", reason: `${packument.name} has no PyPI release satisfying ${spec}${latest ? `; the latest release is ${packument.spelling?.[latest] ?? latest}` : ""}` };
    }
    return { kind: "ok", version: candidate, fromConstraint: true };
  };
  const failed = (picked: Exclude<Picked, { kind: "ok" }>): ResolveResult =>
    picked.kind === "unsupported"
      ? { kind: "unsupported_version", reason: picked.reason, request: pypiSpelling(request, packument), registry }
      : { kind: "version_missing", reason: picked.reason, request: pypiSpelling(request, packument), registry };

  const pickedTo = pick(requested.toRequested);
  const pickedFrom = requested.fromRequested === null ? null : pick(requested.fromRequested);
  for (const picked of [pickedTo, pickedFrom]) if (picked !== null && picked.kind === "unsupported") return failed(picked);
  if (pickedTo.kind !== "ok") return failed(pickedTo);
  const to = pickedTo.version;
  request.toResolved = to;

  let from: string;
  if (pickedFrom !== null) {
    if (pickedFrom.kind !== "ok") return failed(pickedFrom);
    from = pickedFrom.version;
    request.fromAssumed = pickedFrom.fromConstraint;
  } else {
    const assumed = defaultFrom(packument.versions.filter((v) => !skipped.has(v)), to);
    if (assumed.kind === "none") return { kind: "needs_clarification", reason: assumed.reason, request: pypiSpelling(request, packument), registry };
    from = assumed.version;
    request.fromAssumed = true;
  }
  request.fromResolved = from;

  if (!semver.lt(from, to)) {
    return { kind: "needs_clarification", reason: `the "from" version ${from} is not lower than the target ${to}`, request: pypiSpelling(request, packument), registry };
  }
  return { kind: "ok", request, targetReleasedAt: packument.time[to] ?? null, versions: packument.versions, packument, registry };
}

/** The request as PyPI spells the versions (`3.1`, not `3.1.0`); the pipeline keeps the semver forms. */
export function pypiSpelling(request: NormalizedRequest, packument: Packument): NormalizedRequest {
  const spell = (version: string | null) => (version === null ? null : packument.spelling?.[version] ?? version);
  return { ...request, fromResolved: spell(request.fromResolved), toResolved: spell(request.toResolved) };
}

function unsupportedReason(version: string): string {
  const rule = /!/.test(version)
    ? "it has an epoch"
    : /\+/.test(version)
      ? "it is a local version"
      : /dev/i.test(version)
        ? "it is a development release"
        : /post|rev|[0-9]r[0-9]*$|-r$|[0-9]-[0-9]+$/i.test(version)
          ? "it is a post release"
          : /^v?\d+(\.\d+){3,}/.test(version)
            ? "it has more than three release parts"
            : "it is outside the PEP 440 subset this miner orders";
  return `PyPI version ${version} is not supported: ${rule}`;
}
