// Plain-text rendering of an answer (FR-013): the `answer` field, readable without the structured parts.
import semver from "semver";
import type { Advisory, Answer, ChangeItem, Coverage } from "./types.js";
import { toSemver } from "./pep440.js";

type Renderable = Omit<Answer, "answer" | "summary" | "confidence">;

const KIND_TITLES: Record<ChangeItem["kind"], string> = {
  breaking: "Breaking",
  deprecation: "Deprecations",
  security_fix: "Security fixes",
};

const MAX_LISTED_NOT_COVERED = 10;
// Releases that only point elsewhere get a line each up to this many; the rest are named on one line.
const MAX_UNASSESSED_LINES = 3;
// The QA judge reads only the first 512 tokens of question and answer, so the main changes go first.
const MAX_KEY_CHANGES = 5;
const KEY_CHANGE_MAX_CHARS = 90;

function plural(count: number, word: string, many = `${word}s`): string {
  return `${count} ${count === 1 ? word : many}`;
}

function counts(changes: ChangeItem[]): string {
  const breaking = changes.filter((c) => c.kind === "breaking").length;
  const deprecations = changes.filter((c) => c.kind === "deprecation").length;
  const fixes = changes.filter((c) => c.kind === "security_fix").length;
  const parts = [plural(breaking, "breaking change"), plural(deprecations, "deprecation")];
  if (fixes > 0) parts.push(plural(fixes, "documented security fix", "documented security fixes"));
  return parts.join(", ");
}

/**
 * Runs of releases not covered for the same reason with no covered release between them, so a large jump cut by a
 * budget reads "9.0.0–9.6.0 (budget, 12 releases)" instead of twelve entries. `notCovered` itself keeps every release.
 */
function notCoveredGroups(coverage: NonNullable<Answer["coverage"]>): { text: string; count: number }[] {
  const reasons = new Map(coverage.notCovered.map((n) => [n.version, n.reason.replace("_", " ")]));
  const all = [...coverage.covered, ...reasons.keys()].sort(semver.compare);
  type Group = { first: string; last: string; reason: string; count: number };
  const groups: Group[] = [];
  // Cast, so TypeScript does not narrow it to null for the whole loop.
  let current = null as Group | null;
  for (const version of all) {
    const reason = reasons.get(version);
    if (reason === undefined) {
      current = null;
    } else if (current?.reason === reason) {
      current.last = version;
      current.count++;
    } else {
      current = { first: version, last: version, reason, count: 1 };
      groups.push(current);
    }
  }
  return groups.map((g) => ({
    text: g.count === 1 ? `${g.first} (${g.reason})` : `${g.first}–${g.last} (${g.reason}, ${g.count} releases)`,
    count: g.count,
  }));
}

export function coverageLine(coverage: NonNullable<Answer["coverage"]>): string {
  if (coverage.complete) return `Coverage complete (${plural(coverage.covered.length, "release")}).`;
  const unordered = unorderedText(coverage.unordered ?? []);
  if (coverage.notCovered.length === 0) {
    return `Coverage partial: ${plural(coverage.covered.length, "release")} covered; ${unordered}.`;
  }
  const groups = notCoveredGroups(coverage);
  const listed = groups.slice(0, MAX_LISTED_NOT_COVERED).map((g) => g.text).join(", ");
  const more = groups.slice(MAX_LISTED_NOT_COVERED).reduce((sum, g) => sum + g.count, 0);
  return `Coverage partial: ${coverage.covered.length} of ${coverage.covered.length + coverage.notCovered.length} releases covered; not covered ${listed}${more > 0 ? ` and ${more} more` : ""}${unordered ? `; ${unordered}` : ""}.`;
}

/** PyPI releases outside the supported version format (002 research R1), which the miner does not order. */
function unorderedText(unordered: NonNullable<Coverage["unordered"]>): string {
  if (unordered.length === 0) return "";
  const inside = unordered.filter((u) => u.placement === "inside").map((u) => u.version);
  const maybe = unordered.filter((u) => u.placement === "maybe").map((u) => u.version);
  const parts = [
    ...(inside.length > 0 ? [`not covered ${inside.join(", ")} (version format not supported)`] : []),
    ...(maybe.length > 0 ? [`unordered, may be in range: ${maybe.join(", ")}`] : []),
  ];
  return parts.join("; ");
}

function securityLine(security: Answer["security"]): string {
  switch (security.status) {
    case "complete":
      return security.advisories.length === 0
        ? `Security: OSV checked at ${security.checkedAt}, no known advisories.`
        : `Security: OSV checked at ${security.checkedAt}, ${plural(security.advisories.length, "advisory", "advisories")}.`;
    case "partial":
      return "Security: the OSV check was partial; the advisory list may be incomplete.";
    case "unavailable":
      return "Security: OSV could not be reached; advisories were not checked.";
    case "not_checked":
      return "Security: advisories were not checked.";
  }
}

function conclusionText(advisory: Advisory, from: string, to: string): string {
  switch (advisory.conclusion) {
    case "fixed_by_upgrade":
      return `Fixed by this upgrade: ${from} is affected, ${to} is not.`;
    case "still_affected":
      return `Warning: ${to} is still affected; upgrading from ${from} does not resolve it.`;
    case "introduced_by_upgrade":
      return `Warning: the upgrade introduces it: ${from} is not affected, ${to} is.`;
    case "not_applicable":
      return `Neither ${from} nor ${to} is in its affected ranges.`;
    case "unknown":
      return "Its affected ranges could not be read; check the advisory before relying on this upgrade.";
  }
}

/** One line per advisory, most serious conclusions first; the release-note quote when a note names it. */
function advisoryLines(answer: Renderable): string[] {
  const { security, request } = answer;
  if (security.advisories.length === 0 || request?.fromResolved == null || request.toResolved === null) return [];
  const order: Advisory["conclusion"][] = ["introduced_by_upgrade", "still_affected", "unknown", "fixed_by_upgrade", "not_applicable"];
  const sorted = [...security.advisories].sort((a, b) => order.indexOf(a.conclusion) - order.indexOf(b.conclusion));
  const lines = ["", "Advisories (OSV):"];
  for (const advisory of sorted) {
    const names = [...advisory.aliases, advisory.displaySeverity].join(", ");
    const title = advisory.summary ? ` ${advisory.summary}.` : "";
    const note = answer.changes.find((c) => c.id === advisory.releaseNoteItemId);
    const quote = note ? ` Release notes: "${note.excerpt}" [${note.sourceId}]` : "";
    lines.push(`- ${advisory.id} (${names}) [${advisory.sourceId}].${title} ${conclusionText(advisory, request.fromResolved, request.toResolved)}${quote}`);
  }
  return lines;
}

function migrationText(item: ChangeItem): string {
  if (item.migrationEvidence === "manual_review") return "Migration: manual review needed.";
  return `Migrate (${item.migrationEvidence}): ${item.migration}`;
}

const NOT_SAFE = "This is not a sign that the upgrade is safe: no change list could be built, so review it before upgrading.";

export interface Lookups {
  /** URLs read, or answered "does not exist" (404). */
  checked: string[];
  /** URLs looked up but not read: an outage, a timeout or over the size cap. */
  unreadable: string[];
  /** Line-start releases whose notes list no change and only point to a guide: their changes are not in the answer. */
  unassessed?: { version: string; url: string }[];
}

export function render(
  answer: Renderable,
  rulesOnly: boolean,
  lookups: Lookups = { checked: [], unreadable: [] }
): { answer: string; summary: string } {
  const request = answer.request;
  if (answer.outcome !== "found" || request === null || request.fromResolved === null || request.toResolved === null) {
    const summary = answer.clarification ?? summaryFor(answer);
    const lines = [summary];
    if (answer.outcome === "not_found") {
      if (answer.coverage !== null) lines.push(coverageLine(answer.coverage));
      const looked = lookups.checked.length > 0 ? lookups.checked : answer.sources.map((s) => s.url);
      if (looked.length > 0) lines.push(`Checked: ${looked.join(", ")}.`);
      if (lookups.unreadable.length > 0) {
        lines.push(`Could not read, so material may exist that this answer did not see: ${lookups.unreadable.join(", ")}.`);
      }
      lines.push(NOT_SAFE);
      // The advisory check stands on its own: a missing change list does not make it less true.
      if (answer.security.status !== "not_checked") lines.push(securityLine(answer.security), ...advisoryLines(answer));
    }
    if (answer.outcome === "temporarily_unavailable") {
      lines.push("This is not an answer about the upgrade: its release material could not be read yet.");
    }
    if (answer.sources.length > 0) lines.push("", sourcesLine(answer));
    return { answer: lines.join("\n"), summary };
  }

  const released = answer.targetReleasedAt ? ` (released ${answer.targetReleasedAt.slice(0, 10)})` : "";
  const header = `${request.package} ${request.fromResolved} → ${request.toResolved}${released}: ${counts(answer.changes)}.`;
  const lines = [header];
  const keyChanges = keyChangesLine(answer.changes);
  if (keyChanges) lines.push(keyChanges);
  // A from-version taken from a PyPI range is not the "latest stable before the line" default (002 US5).
  if (request.fromAssumed && request.fromRequested === null) {
    lines.push(`(from version assumed: ${request.fromResolved}, the latest stable release before the ${request.toResolved} line)`);
  }
  const requested = requestedLine(request);
  if (requested !== null) lines.push(requested);
  lines.push(coverageLine(answer.coverage!));
  lines.push(securityLine(answer.security));
  const unassessed = lookups.unassessed ?? [];
  for (const gap of unassessed.slice(0, MAX_UNASSESSED_LINES)) {
    lines.push(`Not assessed: the ${gap.version} release notes list no changes and point to ${gap.url}; changes described there are not in this answer.`);
  }
  if (unassessed.length > MAX_UNASSESSED_LINES) {
    const rest = unassessed.slice(MAX_UNASSESSED_LINES).map((gap) => gap.version);
    lines.push(`Not assessed either, for the same reason: ${rest.join(", ")}.`);
  }
  if (rulesOnly) {
    lines.push("Notice: the model pass did not run. Marked sections and common breaking-change phrases in major releases were read; other prose may hold changes this list misses.");
  }

  let number = 0;
  for (const kind of ["breaking", "deprecation", "security_fix"] as const) {
    const items = answer.changes.filter((c) => c.kind === kind);
    if (items.length === 0) continue;
    lines.push("", `${KIND_TITLES[kind]}:`);
    for (const item of items) {
      number++;
      const evidence =
        item.evidenceType === "inferred"
          ? `Inferred from ${item.inferredFrom.join(", ")}.`
          : `Evidence (${item.evidenceType.replace("_", " ")}): "${item.excerpt}" [${item.sourceId}]`;
      lines.push(`${number}. ${item.change} (${item.version}). ${migrationText(item)} ${evidence}`);
    }
  }
  if (answer.changes.length === 0) {
    lines.push(
      "",
      answer.coverage!.complete
        ? "No breaking changes or deprecations are documented in the covered releases."
        : "The releases not covered may still hold breaking changes or deprecations; none were found in the covered releases."
    );
  }
  lines.push(...advisoryLines(answer));
  lines.push("", sourcesLine(answer));
  return { answer: lines.join("\n"), summary: summaryFor(answer) };
}

// A PyPI request that is not one exact version: a constraint (`>=3.0,<3.1`, `^3.0`), resolved to a candidate.
function isPypiRange(spec: string | null): boolean {
  return spec !== null && toSemver(spec.replace(/^===?/, "")) === null;
}

function requestedLine(request: NonNullable<Answer["request"]>): string | null {
  if (request.fromRequested === request.fromResolved && request.toRequested === request.toResolved) return null;
  const head = `Requested ${request.fromRequested ?? "(not given)"} → ${request.toRequested}; resolved ${request.fromResolved} → ${request.toResolved}`;
  if (request.ecosystem === "PyPI" && (isPypiRange(request.fromRequested) || isPypiRange(request.toRequested))) {
    return `${head} (a range resolves to the highest PyPI candidate satisfying it, not to what a package manager would install).`;
  }
  return `${head}.`;
}

/**
 * PyPI answers are cached by resolved versions, so every way of asking for the same upgrade shares one answer
 * (002 US5). A cached answer still echoes the question that computed it; this puts the current question's
 * requested versions in its place. Only the "Requested … resolved …" line depends on them.
 */
export function restateRequest(answer: Answer, fromRequested: string | null, toRequested: string): Answer {
  const request = answer.request;
  if (request === null || (request.fromRequested === fromRequested && request.toRequested === toRequested)) return answer;
  const restated = { ...request, fromRequested, toRequested };
  if (answer.outcome !== "found" || answer.coverage === null) return { ...answer, request: restated };
  const before = requestedLine(request);
  const after = requestedLine(restated);
  const lines = answer.answer.split("\n").filter((line) => line !== before);
  const at = lines.indexOf(coverageLine(answer.coverage));
  if (at === -1) throw new Error("cached answer has no coverage line to place the requested versions before");
  if (after !== null) lines.splice(at, 0, after);
  return { ...answer, request: restated, answer: lines.join("\n") };
}

function keyChangesLine(changes: ChangeItem[]): string | null {
  const ordered = (["breaking", "deprecation", "security_fix"] as const).flatMap((kind) => changes.filter((c) => c.kind === kind));
  if (ordered.length === 0) return null;
  const shown = ordered.slice(0, MAX_KEY_CHANGES).map((item) => {
    const text = item.change.replace(/\.$/, "");
    return text.length > KEY_CHANGE_MAX_CHARS ? `${text.slice(0, KEY_CHANGE_MAX_CHARS - 1)}…` : text;
  });
  const more = ordered.length > shown.length ? `; and ${ordered.length - shown.length} more below` : "";
  return `Key changes: ${shown.join("; ")}${more}.`;
}

function sourcesLine(answer: Renderable): string {
  return `Sources: ${answer.sources.map((s) => `[${s.id}] ${s.url}`).join(" ")}`;
}

function summaryFor(answer: Renderable): string {
  const request = answer.request;
  switch (answer.outcome) {
    case "found": {
      const coverage = answer.coverage!.complete ? "coverage complete" : "coverage partial";
      return `Upgrading ${request!.package} ${request!.fromResolved} → ${request!.toResolved}: ${counts(answer.changes)} found in the release material; ${coverage}.`;
    }
    case "not_found": {
      if (!request) return "Nothing was found for this question.";
      const range = `${request.package} ${request.fromResolved ?? request.fromRequested ?? "?"} → ${request.toResolved ?? request.toRequested ?? "?"}`;
      // Every release cut by this answer's own limits: nothing was read, which is not the same as nothing existing.
      const notCovered = answer.coverage?.notCovered ?? [];
      if (notCovered.length > 0 && notCovered.every((gap) => gap.reason === "budget")) {
        return `No release material read for ${range}: the range is larger than one answer reads. Ask about a smaller range.`;
      }
      return `No release material found for ${range}.`;
    }
    case "needs_clarification":
      return "The question needs a clearer package or version.";
    case "out_of_scope":
      // The one intended change to npm output in 002 (FR-010 exception): "npm only" stopped being true.
      // Out-of-scope answers are never cached (answer.ts stores computed answers only), so no old text is served.
      return "This miner answers package upgrade questions for npm and PyPI.";
    case "temporarily_unavailable":
      return "A required source is temporarily unavailable; try again later.";
  }
}
