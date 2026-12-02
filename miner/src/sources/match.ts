// Matches release tags and changelog headings to package versions (research R5, FR-007).
import semver from "semver";
import { canonicalName, toSemver } from "../pep440.js";

const VERSION = String.raw`(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)`;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** The version a tag names for this package, or null. Monorepos require the package name in the tag or body. */
export function matchRelease(
  tag: string,
  body: string,
  packageName: string,
  monorepo: boolean
): string | null {
  const name = escape(packageName);
  const shortName = escape(packageName.replace(/^@[^/]+\//, ""));
  const prefixed = new RegExp(`^(?:${name}|${shortName})(?:@|-v|/v|@v)${VERSION}$`);
  const plain = new RegExp(`^v?${VERSION}$`);

  const prefixedMatch = prefixed.exec(tag);
  if (prefixedMatch) return semver.valid(prefixedMatch[1]);
  // A tag naming another package (`other@1.2.3`) is never ours.
  if (/[@/]|-v\d/.test(tag)) return null;

  const plainMatch = plain.exec(tag);
  if (!plainMatch) return null;
  if (monorepo && !new RegExp(`(^|[^\\w@/-])${name}([^\\w-]|$)`).test(body)) return null;
  return semver.valid(plainMatch[1]);
}

export interface ChangelogSection {
  version: string;
  text: string;
}

const HEADING = new RegExp(
  String.raw`^#{1,4}\s+\[?(?:([\w@/.-]+)@)?v?` + VERSION + String.raw`\]?(?:\([^)]*\))?(?:\s.*)?$`,
  "gm"
);
// An underlined heading, as in express's History.md: "5.0.0 / 2024-09-10" over a line of "=".
const UNDERLINED = new RegExp(String.raw`^v?` + VERSION + String.raw`(?:[ \t][^\n]*)?\n(?:={3,}|-{3,})[ \t]*$`, "gm");

/**
 * Splits a changelog into this package's version sections; each runs from its heading to the next version
 * heading. A heading naming another package (`## @scope/other@2.0.0` in a monorepo root changelog) is skipped.
 */
export function splitChangelog(text: string, packageName: string): ChangelogSection[] {
  const shortName = packageName.replace(/^@[^/]+\//, "");
  const underlined = [...text.matchAll(UNDERLINED)].map((m) => Object.assign([m[0], undefined, m[1]], { index: m.index }));
  const headings = [...text.matchAll(HEADING), ...underlined].sort((a, b) => a.index! - b.index!);
  const sections: ChangelogSection[] = [];
  headings.forEach((heading, i) => {
    const prefix = heading[1];
    if (prefix !== undefined && prefix !== packageName && prefix !== shortName) return;
    const version = semver.valid(heading[2]);
    if (version === null) return;
    const end = i + 1 < headings.length ? headings[i + 1].index : text.length;
    sections.push({ version, text: text.slice(heading.index, end).trimEnd() });
  });
  return sections;
}

// --- PyPI (002 FR-006, research R5). npm matching above is unchanged. ---

/**
 * The version a tag names for a PyPI project, as a semver form, or null. Accepts `3.0.0`, `v3.1`, `2.0.0rc1` and
 * `<name>-3.0.0` / `<name>@3.0.0`; a version outside the supported PEP 440 subset is never matched.
 */
export function matchPypiRelease(tag: string, body: string, packageName: string, monorepo: boolean): string | null {
  const names = [...new Set([packageName, canonicalName(packageName)])].map(escape).join("|");
  const prefixed = new RegExp(`^(?:${names})[-_@/]v?(.+)$`, "i").exec(tag);
  if (prefixed) return toSemver(prefixed[1]);
  if (/[@/]/.test(tag)) return null;
  const mapped = toSemver(tag);
  if (mapped === null) return null;
  if (monorepo && !new RegExp(`(^|[^\\w@/-])(?:${names})([^\\w-]|$)`, "i").test(body)) return null;
  return mapped;
}

// A PEP 440 version as written in a heading; toSemver decides whether it is one the miner orders.
const PYPI_VERSION = String.raw`(\d+(?:\.\d+)*(?:[-_.]?[A-Za-z]+\d*)*)`;
// reStructuredText: "Version 3.0.0" or "2.0.0 (2023-04-26)" over a line of =, -, ~ or ^.
const PYPI_UNDERLINED = new RegExp(String.raw`^(?:Version[ \t]+)?v?` + PYPI_VERSION + String.raw`(?:[ \t][^\n]*)?\n([=~^-])\2{2,}[ \t]*$`, "gm");
// Markdown: "## 2.10.0", "## v2.10.0 (2024-11-20)", "## [3.1] - date".
const PYPI_HEADING = new RegExp(String.raw`^#{1,4}[ \t]+\[?(?:Version[ \t]+)?v?` + PYPI_VERSION + String.raw`\]?(?:[ \t].*)?$`, "gm");

/** Splits a PyPI project's changelog (`.rst`, `.md` or `.txt`) into version sections keyed by semver form. */
export function splitPypiChangelog(text: string): ChangelogSection[] {
  const headings = [...text.matchAll(PYPI_UNDERLINED), ...text.matchAll(PYPI_HEADING)].sort((a, b) => a.index! - b.index!);
  const sections: ChangelogSection[] = [];
  headings.forEach((heading, i) => {
    const version = toSemver(heading[1]);
    if (version === null) return;
    const end = i + 1 < headings.length ? headings[i + 1].index : text.length;
    sections.push({ version, text: text.slice(heading.index, end).trimEnd() });
  });
  return sections;
}
