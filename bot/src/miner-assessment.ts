import semver from "semver";
import { z } from "zod";
import type { Dependency } from "./scan.js";
import { canonicalName, toSemver } from "../../miner/src/pep440.js";

/** Change kinds in display order: the most consequential first. */
export const CHANGE_KINDS = ["breaking", "deprecation", "security_fix"] as const;

export class NotFoundAssessmentError extends Error {}

/** The target version is reported to introduce a vulnerability: never published without manual review. */
export class IntroducedVulnerabilityError extends Error {}

/** Our package-release miner's id until Telegraph renumbered miners in Dec 2026 (it became 5083). Older ledger
 * rows and every existing workflow's default PREFERRED_MINER_ID still say 7314, so it stays an alias for our miner. */
export const MIGRATION_MINER_ID = "7314";
/** How our miner is found after a renumbering: its registered slug and its URL. */
export const MIGRATION_MINER_SLUG = "package-release-intel";
export const MIGRATION_MINER_URL = "https://telegraph-pr-miner-n30sk.vercel.app";
/** The name our miner's answers carry; on saved rows it tells our old 7314 apart from any later holder of that id. */
export const MIGRATION_MINER_NAME = "Package Release Intelligence";
/** Whether a miner about to be paid is ours: only its current id from the node counts, since ids get reassigned. */
export const isMigrationMiner = (minerId: string, currentId?: string | null): boolean =>
  !!currentId && minerId === currentId;
/** Whether a recorded answer came from our miner: its current id, or 7314 with our name (rows before the renumbering). */
export const isMigrationAnswer = (
  answer: { minerId: string; minerName?: string | null },
  currentId?: string | null,
): boolean =>
  isMigrationMiner(answer.minerId, currentId) ||
  (answer.minerId === MIGRATION_MINER_ID && answer.minerName === MIGRATION_MINER_NAME);
export const migrationPrompt = (dependency: Dependency): string =>
  `What changed in ${dependency.ecosystem === "PyPI" ? "the PyPI package " : ""}${dependency.package} from ${dependency.currentVersion} to ${dependency.targetVersion}?`;

/** A PyPI version miner 7314 can order (FR-003): one to three release parts, optionally a pre-release. */
export const pypiVersionSupported = (version: string): boolean =>
  toSemver(version) !== null;

// Validate the fields the adapter consumes; the miner owns its full response schema.
const migrationAnswer = z.object({
  outcome: z.enum(["found", "not_found"]),
  request: z
    .object({
      ecosystem: z.enum(["npm", "PyPI"]),
      package: z.string(),
      fromResolved: z.string().nullable(),
      toResolved: z.string().nullable(),
    })
    .nullable(),
  changes: z.array(
    z.object({
      kind: z.enum(["breaking", "deprecation", "security_fix"]),
      version: z.string(),
      evidenceType: z.enum(["documented", "repository_evidence", "inferred"]),
      change: z.string().min(1),
      excerpt: z.string().min(1).nullable(),
      sourceId: z.string(),
      migration: z.string().nullable(),
    }),
  ),
  security: z.object({
    status: z.enum(["complete", "partial", "unavailable", "not_checked"]),
    advisories: z.array(
      z.object({
        id: z.string(),
        aliases: z.array(z.string()),
        sourceId: z.string(),
        fromAffected: z.enum(["yes", "no", "unknown"]),
        targetAffected: z.enum(["yes", "no", "unknown"]),
        conclusion: z.enum([
          "fixed_by_upgrade",
          "still_affected",
          "introduced_by_upgrade",
          "not_applicable",
          "unknown",
        ]),
      }),
    ),
  }),
  coverage: z.object({ complete: z.boolean() }).nullable(),
  sources: z.array(z.object({ id: z.string(), url: z.string().url() })),
});

/** Convert evidence for the verified npm or PyPI version pair; not_found is a distinct report-only outcome. */
export const migrationFindings = (
  response: unknown,
  dependencies: Dependency[],
) => {
  const answer = migrationAnswer.parse(
    typeof response === "string" ? JSON.parse(response) : response,
  );
  if (answer.outcome === "not_found")
    throw new NotFoundAssessmentError(
      "Suitable release information was not found; no update prepared",
    );
  const request = answer.request;
  if (!request || !answer.coverage)
    throw new Error("Found migration requires resolved versions and coverage");
  // PyPI names and versions match in normalised form: Flask_SQLAlchemy is Flask-SQLAlchemy, 3.0 is 3.0.0.
  // The miner orders PyPI versions as semver (FR-003), so the same mapping orders them here.
  const pypi = request.ecosystem === "PyPI";
  const name = (value: string) => (pypi ? canonicalName(value) : value);
  const ordered = (value: string | null | undefined) =>
    pypi && value ? toSemver(value) : (value ?? null);
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    ordered(a) !== null && ordered(a) === ordered(b);
  const dependency = dependencies.find(
    (entry) =>
      entry.ecosystem === request.ecosystem &&
      name(entry.package) === name(request.package) &&
      same(entry.currentVersion, request.fromResolved) &&
      same(entry.targetVersion, request.toResolved),
  );
  if (!dependency)
    throw new Error(
      "Miner migration does not match the verified dependency and versions",
    );
  if (
    answer.security.advisories.some(
      (advisory) => advisory.conclusion === "introduced_by_upgrade",
    )
  ) {
    throw new IntroducedVulnerabilityError(
      "Miner reports a vulnerability introduced by the target version; manual review required",
    );
  }
  const changes = answer.changes.filter(
    (change) =>
      change.evidenceType === "documented" &&
      change.excerpt &&
      semver.valid(ordered(change.version)) &&
      semver.gt(ordered(change.version)!, ordered(dependency.currentVersion)!) &&
      semver.lte(ordered(change.version)!, ordered(dependency.targetVersion)!),
  );
  const fixed = answer.security.advisories.filter(
    (advisory) =>
      ["complete", "partial"].includes(answer.security.status) &&
      advisory.conclusion === "fixed_by_upgrade" &&
      advisory.fromAffected === "yes" &&
      advisory.targetAffected === "no",
  );
  if (!changes.length && !fixed.length) return [];
  const sourceIds = [...changes, ...fixed].map((entry) => entry.sourceId);
  const sources = [
    ...new Set(
      sourceIds.map((id) => {
        const source = answer.sources.find((entry) => entry.id === id);
        if (
          !source ||
          new URL(source.url).protocol !== "https:" ||
          new URL(source.url).username ||
          new URL(source.url).password
        ) {
          throw new Error(
            "Miner evidence requires a matching HTTPS source without credentials",
          );
        }
        return source.url;
      }),
    ),
  ].slice(0, 20);
  const cves = [
    ...new Set(fixed.flatMap((advisory) => [advisory.id, ...advisory.aliases])),
  ]
    .filter((id) => /^CVE-\d{4}-\d{4,}$/.test(id))
    .slice(0, 50);
  const counts = CHANGE_KINDS.map(
    (kind) =>
      `${changes.filter((change) => change.kind === kind).length} ${kind.replace("_", " ")}`,
  ).join(", ");
  const reason = [
    `Release coverage: ${answer.coverage.complete ? "complete" : "partial"}; security check: ${answer.security.status}. Manual migration review required.`,
    `Documented changes: ${counts}.`,
    `Advisories still affecting the target: ${answer.security.advisories.filter((advisory) => advisory.targetAffected === "yes").length}.`,
    `Advisories: ${answer.security.advisories.map((advisory) => `${advisory.id}: ${advisory.conclusion}`).join("; ") || "none reported"}.`,
  ]
    .join("\n")
    .slice(0, 4000);
  // Most consequential first: breaking, then deprecations, then security fixes; oldest version first within each.
  const listed = [...changes]
    .sort(
      (a, b) =>
        CHANGE_KINDS.indexOf(a.kind) - CHANGE_KINDS.indexOf(b.kind) ||
        semver.compare(ordered(a.version)!, ordered(b.version)!),
    )
    .slice(0, 200)
    .map((change) => {
      const quote = change.excerpt!.trim();
      const migration = change.migration?.trim() || null;
      return {
        kind: change.kind,
        version: change.version,
        change: change.change.trim().slice(0, 2000),
        // Shown only when it adds something beyond the change text itself.
        quote: quote === change.change.trim() ? null : quote.slice(0, 2000),
        migration:
          migration && migration !== change.change.trim() && migration !== quote
            ? migration.slice(0, 2000)
            : null,
      };
    });
  return [
    {
      ecosystem: dependency.ecosystem,
      package: dependency.package,
      source: dependency.source,
      currentVersion: dependency.currentVersion,
      targetVersion: dependency.targetVersion,
      issue: cves.length ? "cve" : "outdated",
      reason,
      cves,
      sources,
      changes: listed,
    },
  ];
};
