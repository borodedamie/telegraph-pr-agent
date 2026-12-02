// Turns a free-form question into a package and requested versions (FR-002). Deterministic, no model.
import { canonicalName, isPypiName } from "./pep440.js";

export type Ecosystem = "npm" | "PyPI";

export type ParseResult =
  | { kind: "ok"; ecosystem: Ecosystem; package: string; fromRequested: string | null; toRequested: string }
  | { kind: "needs_clarification"; reason: string }
  | { kind: "out_of_scope"; reason: string };

// Exact versions, partial versions ("18", "4.x") and simple ranges ("^4.1", ">=2.0.0", "~1.2").
const VERSION = /^(?:[\^~]|[<>]=?|=)?v?\d+(?:\.(?:\d+|x|\*)){0,2}(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i;
const NPM_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const NAME_AT_VERSION = /^(@?[^@\s]+)@(.+)$/;

// Words that sit between a package name and its versions, or that are never a package name.
const FILLER = new Set([
  "a", "an", "and", "the", "of", "in", "on", "for", "at", "from", "to", "into", "vs", "versus", "between",
  "version", "versions", "ver", "v", "release", "releases", "package", "npm", "library", "lib", "module",
  "upgrade", "upgrading", "update", "updating", "bump", "bumping", "migrate", "migrating", "move", "moving",
  "go", "going", "after", "since", "what", "changed", "changes", "change", "breaking", "is", "are", "was",
]);

// Signals that the question is about a package even when no version is named.
const PACKAGE_TALK = /\b(npm|package|upgrade|upgrading|migrat\w*|breaking|changelog|release|version|deprecat\w*)\b/i;

// PyPI (002 FR-001, FR-013, research R6, R12). The bare word "pip" is not a marker: it is also a package; the
// command `pip install` is. No marker means npm, as before. A marker stands alone: `pypi-utils` or `npm-check`
// are package names, not markers.
const PYPI_MARKER = /(?<![\w-])pypi(?:\.org)?(?![\w-])|(?<![\w-])python\s+package(?![\w-])/i;
const NPM_MARKER = /(?<![\w-])npm(?![\w-])/i;
// Python install commands and dependency files (US5).
const PY_COMMAND = /(?<![\w-])(?:uv\s+add|uv\s+pip\s+install|pip3?\s+install|python3?\s+-m\s+pip\s+install|poetry\s+add|pipenv\s+install|pdm\s+add)(?![\w-])/i;
const PY_FILE = /(?<![\w-])(?:pyproject\.toml|hatch\.toml|uv\.lock|poetry\.lock|pdm\.lock|pylock(?:\.[\w-]+)?\.toml|requirements[\w.-]*\.txt|Pipfile(?:\.lock)?)(?![\w-])/i;
// Pasted Python dependency snippets that do not name their file: `[project]`, `[tool.poetry.dependencies]`,
// `[dependency-groups]`, Pipfile's `[packages]`, a lockfile's `[[package]]`, or `requires-python`.
const PY_SNIPPET = /\[(?:project(?:\.optional-dependencies)?|tool\.(?:poetry|pdm|uv|hatch)(?:\.[\w.-]+)?|dependency-groups|packages|dev-packages)\]|\[\[package\]\]|(?<![\w-])requires-python(?![\w-])/i;
const NPM_FILE = /(?<![\w-])(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)(?![\w-])/i;
// A tool name is a marker unless it is the package asked about, which a version follows ("poetry from 1.0 to 2.0",
// or the npm form `uv@1.0.0`).
const TOOL_NAME = /(?<![\w-])(uv|poetry|pipenv|pdm|hatch)(?![\w-])/gi;
// Conda packages are not PyPI releases (FR-016).
const CONDA = /(?<![\w-])(?:conda|mamba)\s+install(?![\w-])|(?<![\w-])environment\.ya?ml(?![\w-])|(?<![\w-])conda-forge(?![\w-])/i;
// Sources that are not public PyPI (FR-016).
const NOT_PYPI_SOURCE: [RegExp, string][] = [
  [/git\+[a-z]+:\/\//i, "a git repository"],
  [/(?<![\w-])@\s*https?:\/\//i, "a URL"],
  [/--(?:extra-)?index-url(?![\w-])/i, "a package index other than public PyPI"],
  [/(?<![\w.-])path\s*=\s*["']/i, "a local path"],
];
// Any PEP 440 spelling, including ones outside the supported subset, so the resolver can refuse them by name, with an
// optional PEP 440 or Poetry operator in front (`^2.3`, `>=2.3`).
const PYPI_VERSION = /^(?:===|==|!=|~=|<=|>=|<|>|\^|~)?v?(?:\d+!)?\d+(?:\.(?:\d+|\*))*(?:[-_.]?(?:alpha|a|beta|b|preview|pre|rc|c|post|rev|r|dev)[-_.]?\d*)*(?:-\d+)?(?:\+[a-z0-9.]+)?$/i;
const PYPI_FILLER = new Set([...FILLER, "pypi", "pypi.org", "python"]);

interface Rules {
  ecosystem: Ecosystem;
  isVersion: (token: string) => boolean;
  isName: (word: string) => boolean;
  filler: Set<string>;
}

// The npm rules are exactly the ones used before PyPI support (FR-010).
const NPM_RULES: Rules = { ecosystem: "npm", isVersion: (t) => VERSION.test(t), isName: (w) => NPM_NAME.test(w), filler: FILLER };
const PYPI_RULES: Rules = { ecosystem: "PyPI", isVersion: (t) => PYPI_VERSION.test(t), isName: isPypiName, filler: PYPI_FILLER };

function cleanToken(raw: string): string {
  // Trailing sentence punctuation, and quotes or brackets around a word; a version keeps its inner dots.
  return raw.replace(/^[("'`\[]+/, "").replace(/[)"'`\],;:!?]+$/, "").replace(/\.+$/, "");
}

export function parse(query: string): ParseResult {
  const text = query
    .replace(/\s*(?:→|->|=>|⇒)\s*/g, " to ")
    .replace(/(\d)\.\.(?=v?\d)/g, "$1 to ")
    .trim();
  if (CONDA.test(text)) {
    return { kind: "out_of_scope", reason: "conda packages are not PyPI releases; this miner answers npm and PyPI packages" };
  }
  const pypi = PYPI_MARKER.test(text) || PY_COMMAND.test(text) || PY_FILE.test(text) || PY_SNIPPET.test(text) || hasToolNameMarker(text);
  if (pypi && (NPM_MARKER.test(text) || NPM_FILE.test(text))) {
    return { kind: "needs_clarification", reason: "the question names both npm and PyPI; ask about one of them" };
  }
  if (pypi) {
    for (const [pattern, source] of NOT_PYPI_SOURCE) {
      if (pattern.test(text)) return { kind: "out_of_scope", reason: `the dependency comes from ${source}, not from public PyPI` };
    }
    const fromForms = parsePythonForms(text);
    if (fromForms !== null) return fromForms;
  }
  const rules = pypi ? PYPI_RULES : NPM_RULES;
  const tokens = text.split(/\s+/).map(cleanToken).filter((t) => t !== "");

  const versions: { value: string; index: number }[] = [];
  const namedVersions: { name: string; value: string; index: number }[] = [];
  tokens.forEach((token, index) => {
    const at = NAME_AT_VERSION.exec(token);
    if (at && rules.isVersion(at[2])) namedVersions.push({ name: at[1].toLowerCase(), value: at[2], index });
    else if (rules.isVersion(token) && !isCount(tokens, index)) versions.push({ value: token, index });
  });

  const all = [...namedVersions.map((v) => ({ value: v.value, index: v.index })), ...versions].sort(
    (a, b) => a.index - b.index
  );

  const packageName = findPackage(tokens, namedVersions, all[0]?.index, rules);
  if (packageName === null) {
    if (all.length === 0 && !PACKAGE_TALK.test(text)) {
      return { kind: "out_of_scope", reason: "the question does not name a software package" };
    }
    if (namedVersions.length > 0) {
      return { kind: "needs_clarification", reason: "the question names more than one package" };
    }
    return { kind: "needs_clarification", reason: `name the ${rules.ecosystem} package and the target version` };
  }
  if (all.length === 0) return { kind: "needs_clarification", reason: `name the target version of ${packageName}` };
  if (all.length > 2) return { kind: "needs_clarification", reason: "the question names more than two versions" };

  const before = (index: number) => tokens[index - 1]?.toLowerCase();
  if (all.length === 1) {
    const word = before(all[0].index);
    if (word === "from" || word === "after" || word === "since") {
      return { kind: "needs_clarification", reason: `name the target version of ${packageName}` };
    }
    return { kind: "ok", ecosystem: rules.ecosystem, package: packageName, fromRequested: null, toRequested: stripV(all[0].value) };
  }

  let [from, to] = all;
  // "to 4.0.0 from 3.23.8", "4.0.0 from 3.23.8"
  if (before(to.index) === "from" && before(from.index) !== "from") [from, to] = [to, from];
  return { kind: "ok", ecosystem: rules.ecosystem, package: packageName, fromRequested: stripV(from.value), toRequested: stripV(to.value) };
}

// "the 3 breaking changes": a bare integer used as a count, not a version.
const COUNT_BEFORE = new Set(["the", "my", "our", "all", "top", "first", "last", "these", "those", "list"]);
const COUNT_AFTER = new Set(["breaking", "changes", "things", "items", "ways", "major", "biggest", "main"]);

// Words that join a version to another: the number after them is a version ("react 18 to 19 breaking changes").
const VERSION_JOINERS = new Set(["to", "from", "into", "vs", "versus", "and", "between", "after", "since"]);

// "react 19 breaking changes" is a version: a word after the number marks a count only when neither a
// package name nor a version-joining word comes right before it.
function isCount(tokens: string[], index: number): boolean {
  if (!/^\d+$/.test(tokens[index])) return false;
  const previous = tokens[index - 1]?.toLowerCase();
  if (previous !== undefined && COUNT_BEFORE.has(previous)) return true;
  const afterIsCountWord = COUNT_AFTER.has(tokens[index + 1]?.toLowerCase() ?? "");
  return afterIsCountWord && (previous === undefined || (FILLER.has(previous) && !VERSION_JOINERS.has(previous)));
}

function stripV(version: string): string {
  return version.replace(/^([\^~]|[<>]=?|=)?v/i, "$1");
}

/** The package is the name glued to a version (`zod@4.0.0`), else the nearest real word before the first version. */
function findPackage(
  tokens: string[],
  namedVersions: { name: string }[],
  firstVersionIndex: number | undefined,
  rules: Rules
): string | null {
  if (namedVersions.length > 0) {
    const names = new Set(namedVersions.map((v) => v.name));
    if (names.size > 1 || !rules.isName(namedVersions[0].name)) return null;
    return namedVersions[0].name;
  }
  if (firstVersionIndex === undefined) return null;
  for (let i = firstVersionIndex - 1; i >= 0; i--) {
    // npm names are lowercase; "React" in prose means the package react. PyPI names are case-insensitive.
    const word = tokens[i].toLowerCase();
    if (rules.filler.has(word)) continue;
    return rules.isName(word) && !rules.isVersion(word) ? word : null;
  }
  return null;
}

// --- Python tool forms (002 US5, research R12) ---
// Each form is an input adapter: it yields a package and a version or constraint, and together they become the
// same request as "What changed in the PyPI package X from A to B?".

function hasToolNameMarker(text: string): boolean {
  for (const match of text.matchAll(TOOL_NAME)) {
    const rest = text.slice(match.index! + match[0].length);
    if (!/^(?:@|\s+(?:from\s+)?v?\d)/i.test(rest)) return true;
  }
  return false;
}

const OPERATOR = String.raw`(?:===|==|!=|~=|<=|>=|<|>|\^|~)`;
const ENV_MARKER = new RegExp(
  String.raw`;\s*(?:(?:python_version|python_full_version|sys_platform|platform_\w+|os_name|implementation_\w+|extra)\s*(?:[<>=!~]=?|===|not\s+in|in)\s*(["'])[^"']*\1\s*(?:and|or)?\s*)+`,
  "gi"
);
const PIPFILE_LOCK = /"([A-Za-z0-9][A-Za-z0-9._-]*)"\s*:\s*\{\s*"version"\s*:\s*"([^"]+)"[^}]*\}/g;
const LOCK_ENTRY = /\bname\s*=\s*"([^"]+)"[\s,]*version\s*=\s*"([^"]+)"/g;
const NAME_AT = new RegExp(String.raw`(?<![\w-])([A-Za-z0-9][A-Za-z0-9._-]*)@(${OPERATOR}?\s*v?\d[^\s"',;]*)`, "g");
const TOML_LINE = /(?<![\w.-])([A-Za-z0-9][A-Za-z0-9._-]*)\s*=\s*(?:"([^"]*)"|\{[^}]*?\bversion\s*=\s*"([^"]*)"[^}]*\})/g;
const REQUIREMENT = new RegExp(
  String.raw`(?<![\w.@/-])([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)(?:\[[^\]]*\])?\s*((?:${OPERATOR}\s*v?\d[0-9A-Za-z.*!+_-]*\s*,?\s*)+)`,
  "g"
);
const BARE_VERSION = /(?<![\w.=<>~^!@-])v?\d+(?:\.\d+)+(?:[-_.]?(?:alpha|a|beta|b|preview|pre|rc|c|post|dev)\d*)*(?![\w.])/gi;
const CONSTRAINT_LIKE = new RegExp(String.raw`^\s*(?:\*|${OPERATOR}?\s*v?\d)`);
const INSTALL_BEFORE = /(?:uv\s+add|uv\s+pip\s+install|pip3?\s+install|python3?\s+-m\s+pip\s+install|poetry\s+add|pipenv\s+install|pdm\s+add)\s*["']?\s*$/i;
const TO_BEFORE = /(?:^|\s)(?:to|target|into|in)\s*["']?\s*$/i;
const FROM_BEFORE = /(?:^|\s)from\s*["']?\s*$/i;
// Words right before a bare version that name no package: "we are on 2.3.8", "target 3.0.6".
const NOT_A_NAME = new Set([...FILLER, "on", "have", "has", "had", "with", "target", "installed", "pinned", "currently", "now", "we", "i", "at", "using", "locked"]);

interface Mention {
  index: number;
  name: string | null;
  spec: string;
  role: "from" | "to" | null;
  lock: boolean;
}

// The interpreter, not a package: `python = "^3.10"` in Poetry, `requires-python = ">=3.10"`, "we run python >= 3.10".
const INTERPRETER = new Set(["python", "requires-python", "python-version", "python-requires"]);

function roleBefore(text: string, index: number, lock: boolean): Mention["role"] {
  const before = text.slice(Math.max(0, index - 60), index);
  if (INSTALL_BEFORE.test(before) || TO_BEFORE.test(before)) return "to";
  if (lock || FROM_BEFORE.test(before)) return "from";
  return null;
}

/** Reads the contract's Python tool forms; null when the question has none, so the word-based parser runs. */
function parsePythonForms(question: string): ParseResult | null {
  let text = question.replace(ENV_MARKER, (m) => " ".repeat(m.length));
  let mentions: Mention[] = [];
  const take = (pattern: RegExp, read: (m: RegExpExecArray) => { name: string; spec: string; lock: boolean } | null) => {
    for (const match of text.matchAll(pattern)) {
      const found = read(match as RegExpExecArray);
      if (found === null) continue;
      if (!INTERPRETER.has(canonicalName(found.name))) {
        mentions.push({ index: match.index!, name: found.name, spec: found.spec.replace(/\s+/g, "").replace(/,$/, ""), role: roleBefore(text, match.index!, found.lock), lock: found.lock });
      }
      text = text.slice(0, match.index!) + " ".repeat(match[0].length) + text.slice(match.index! + match[0].length);
    }
  };
  take(PIPFILE_LOCK, (m) => ({ name: m[1], spec: m[2], lock: true }));
  take(LOCK_ENTRY, (m) => ({ name: m[1], spec: m[2], lock: true }));
  take(NAME_AT, (m) => ({ name: m[1], spec: m[2], lock: false }));
  take(TOML_LINE, (m) => {
    const spec = m[2] ?? m[3];
    return CONSTRAINT_LIKE.test(spec) ? { name: m[1], spec, lock: false } : null;
  });
  take(REQUIREMENT, (m) => ({ name: m[1], spec: m[2], lock: false }));
  if (mentions.length === 0) return null;

  // Bare versions left in the text; the word right before one names its package when it is a real name.
  for (const match of text.matchAll(BARE_VERSION)) {
    const words = text.slice(0, match.index!).trim().split(/\s+/);
    const previous = cleanToken(words.at(-1) ?? "").toLowerCase();
    const name = previous !== "" && isPypiName(previous) && !NOT_A_NAME.has(previous) && !/^\d/.test(previous) ? previous : null;
    if (name !== null && INTERPRETER.has(name)) continue;
    mentions.push({ index: match.index!, name, spec: match[0].replace(/^v/i, ""), role: roleBefore(text, match.index!, false), lock: false });
  }
  mentions.sort((a, b) => a.index - b.index);

  const asked = askedPackage(mentions, text);
  if (asked.kind !== "ok") return asked;
  const packageName = asked.name;
  mentions = distinct(mentions.filter((m) => m.name === null || canonicalName(m.name) === canonicalName(packageName)));
  if (mentions.length > 2) return { kind: "needs_clarification", reason: "the question names more than two versions" };
  if (mentions.length === 1) {
    if (mentions[0].role === "from") return { kind: "needs_clarification", reason: `name the target version of ${packageName}` };
    return { kind: "ok", ecosystem: "PyPI", package: packageName, fromRequested: null, toRequested: mentions[0].spec };
  }
  let [from, to] = mentions;
  if ((from.role === "to" && to.role !== "to") || (to.role === "from" && from.role !== "from")) [from, to] = [to, from];
  return { kind: "ok", ecosystem: "PyPI", package: packageName, fromRequested: from.spec, toRequested: to.spec };
}

/**
 * The package asked about. A pasted lockfile, pyproject or requirements excerpt lists other packages too: a package
 * is the asked one when the prose names it or a version of it is given a role ("to", "from", an install command).
 * Listed lines alone (a lockfile entry, a dependency line) do not make a package asked about.
 */
function askedPackage(mentions: Mention[], prose: string): { kind: "ok"; name: string } | Extract<ParseResult, { kind: "needs_clarification" }> {
  const namesOf = (subset: Mention[]) => new Set(subset.flatMap((m) => (m.name === null ? [] : [canonicalName(m.name)])));
  const all = namesOf(mentions);
  if (all.size === 0) return { kind: "needs_clarification", reason: "name the PyPI package and the target version" };
  const words = new Set(prose.split(/\s+/).map((w) => canonicalName(cleanToken(w))));
  const signalled = namesOf(mentions.filter((m) => m.role === "to" || (m.role === "from" && !m.lock)));
  const asked = new Set([...all].filter((name) => signalled.has(name) || words.has(name)));
  const chosen = asked.size > 0 ? asked : all;
  if (chosen.size > 1) return { kind: "needs_clarification", reason: "the question names more than one package" };
  const name = [...chosen][0];
  return { kind: "ok", name: mentions.find((m) => m.name !== null && canonicalName(m.name) === name)!.name!.toLowerCase() };
}

/** The same version stated twice (`==2.3.8` in a lockfile or pin, `2.3.8` in the prose) is one mention; its role comes from either. */
function distinct(mentions: Mention[]): Mention[] {
  const kept: Mention[] = [];
  for (const mention of mentions) {
    const exact = (spec: string) => spec.replace(/^===?/, "");
    const same = kept.find((k) => exact(k.spec) === exact(mention.spec) && (k.role === null || mention.role === null || k.role === mention.role));
    if (same === undefined) kept.push(mention);
    else same.role ??= mention.role;
  }
  return kept;
}
