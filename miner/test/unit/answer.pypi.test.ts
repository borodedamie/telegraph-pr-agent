import { describe, expect, it } from "vitest";
import { answerQuestion } from "../../src/answer.js";
import { MemoryStore, getSnapshot } from "../../src/cache.js";
import { pypiUrl } from "../../src/pypi.js";
import { registryUrl } from "../../src/resolve.js";
import type { SafeResponse } from "../../src/safeFetch.js";
import { PYPI_CHANGELOG_NAMES } from "../../src/sources/github.js";
import { OSV_QUERY_URL } from "../../src/sources/osv.js";
import { OSV_NONE, fixtureFetcher } from "../fixtures.js";

const WERKZEUG = {
  [pypiUrl("werkzeug")]: "pypi/werkzeug.json",
  "https://api.github.com/repos/pallets/werkzeug/releases?per_page=100&page=1": "github/werkzeug.releases.1.json",
  "https://api.github.com/repos/pallets/werkzeug/git/trees/HEAD?recursive=1": "github/werkzeug.tree.json",
  "https://raw.githubusercontent.com/pallets/werkzeug/HEAD/CHANGES.rst": "github/werkzeug.CHANGES.rst",
  ...OSV_NONE,
};
const URLLIB3 = {
  [pypiUrl("urllib3")]: "pypi/urllib3.json",
  "https://api.github.com/repos/urllib3/urllib3/releases?per_page=100&page=1": "github/urllib3.releases.1.json",
  "https://api.github.com/repos/urllib3/urllib3/git/trees/HEAD?recursive=1": "github/urllib3.tree.json",
  "https://raw.githubusercontent.com/urllib3/urllib3/HEAD/CHANGES.rst": "github/urllib3.CHANGES.rst",
  ...OSV_NONE,
};
const RAW = "https://raw.githubusercontent.com/example/pyproj/HEAD/";
const PYPROJ_BASE = {
  [pypiUrl("pyproj")]: "pypi/synthetic-pyproj.json",
  "https://api.github.com/repos/example/pyproj/releases?per_page=100&page=1": "negative/github/empty.releases.json",
  "https://api.github.com/repos/example/pyproj/git/trees/HEAD?recursive=1": "negative/github/empty.tree.json",
  ...OSV_NONE,
};
const PYPROJ = { ...PYPROJ_BASE, [`${RAW}CHANGES.rst`]: "github/pyproj.CHANGES.rst" };

async function ask(question: string, files: Record<string, string>, fetcher = fixtureFetcher(files).fetcher) {
  const store = new MemoryStore();
  const result = await answerQuestion(question, { store, env: {}, fetcher, caller: null });
  return { ...result, store };
}

/** Serves fixtures, but answers `status` for every URL `failing` matches. */
function failing(files: Record<string, string>, match: (url: string) => boolean, status: number) {
  const { fetcher } = fixtureFetcher(files);
  return async (url: string, options?: { body?: string }): Promise<SafeResponse> =>
    match(url) ? { status, url, headers: {}, body: "", notModified: false } : fetcher(url, options);
}

describe("US1: sourced answers for PyPI upgrades (002 T018)", () => {
  it("answers werkzeug 2.3.8 → 3.0.6 from its releases and CHANGES.rst, every excerpt in its source", async () => {
    const { answer, store } = await ask("What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?", WERKZEUG);
    expect(answer.outcome).toBe("found");
    expect(answer.request).toMatchObject({ ecosystem: "PyPI", package: "Werkzeug", fromResolved: "2.3.8", toResolved: "3.0.6" });
    expect(answer.coverage).toMatchObject({ complete: true, covered: ["3.0.0", "3.0.1", "3.0.2", "3.0.3", "3.0.4", "3.0.5", "3.0.6"] });
    expect(answer.sources.map((s) => s.url)).toContain("https://raw.githubusercontent.com/pallets/werkzeug/HEAD/CHANGES.rst");
    expect(answer.changes.some((c) => c.kind === "breaking" && c.version === "3.0.0")).toBe(true);
    for (const item of answer.changes.filter((c) => c.excerpt !== null)) {
      const source = answer.sources.find((s) => s.id === item.sourceId)!;
      expect((await getSnapshot(store, source.snapshotKey))!).toContain(item.excerpt);
    }
  });

  it("answers urllib3 1.26.20 → 2.5.0 with the 2.0.0 breaking changes", async () => {
    const { answer } = await ask("What changed in the PyPI package urllib3 from 1.26.20 to 2.5.0?", URLLIB3);
    expect(answer.outcome).toBe("found");
    expect(answer.coverage?.complete).toBe(true);
    expect(answer.changes.filter((c) => c.kind === "breaking" && c.version === "2.0.0").length).toBeGreaterThan(5);
  });

  it("places unorderable releases by research R1 and shows PyPI's spelling", async () => {
    const { answer } = await ask("What changed in the PyPI package pyproj from 1.0 to 2.0?", PYPROJ);
    expect(answer.outcome).toBe("found");
    expect(answer.request).toMatchObject({ package: "PyProj", fromResolved: "1.0", toResolved: "2.0" });
    expect(answer.coverage).toMatchObject({
      complete: false,
      covered: ["2.0.0"],
      notCovered: [],
      unordered: [
        { version: "1.0.post1", placement: "maybe" },
        { version: "1.5.post1", placement: "inside" },
        { version: "2.0.dev1", placement: "maybe" },
      ],
    });
    expect(answer.answer).toContain("not covered 1.5.post1 (version format not supported)");
  });

  it("assumes the highest installable release as 'from', skipping yanked and file-less ones", async () => {
    const { answer } = await ask("What changed in the PyPI package pyproj 3.0?", PYPROJ);
    expect(answer.request).toMatchObject({ fromResolved: "2.0", toResolved: "3.0", fromAssumed: true });
  });
});

describe("PyPI resolution outcomes (002 T014)", () => {
  it("refuses a requested version outside the subset as out_of_scope, naming the rule", async () => {
    const epoch = await ask("What changed in the PyPI package pyproj from 1.0 to 1!0.5?", PYPROJ);
    expect(epoch.answer.outcome).toBe("out_of_scope");
    expect(epoch.answer.summary).toContain("it has an epoch");
    const post = await ask("What changed in the PyPI package pyproj from 1.0.post1 to 2.0?", PYPROJ);
    expect(post.answer.outcome).toBe("out_of_scope");
    expect(post.answer.summary).toContain("it is a post release");
  });

  it("answers not_found for an unpublished version, naming the closest releases", async () => {
    const { answer } = await ask("What changed in the PyPI package pyproj from 1.0 to 2.5?", PYPROJ);
    expect(answer.outcome).toBe("not_found");
    expect(answer.summary).toMatch(/no PyPI release 2\.5/);
  });

  it("answers out_of_scope for an unknown project and temporarily_unavailable when PyPI is down", async () => {
    const unknown = await ask("What changed in the PyPI package no-such-project-xyz from 1.0 to 2.0?", {});
    expect(unknown.answer.outcome).toBe("out_of_scope");
    expect(unknown.answer.summary).toContain("no PyPI project named no-such-project-xyz");
    const down = await ask("PyPI package pyproj 1.0 to 2.0", PYPROJ, failing(PYPROJ, (url) => url.startsWith("https://pypi.org/"), 503));
    expect(down.answer.outcome).toBe("temporarily_unavailable");
  });
});

describe("PyPI changelog discovery (002 T016, FR-006)", () => {
  it.each(PYPI_CHANGELOG_NAMES)("finds %s when it is the only changelog", async (name) => {
    const files = { ...PYPROJ_BASE, [`${RAW}${name}`]: "github/pyproj.CHANGES.rst" };
    const { answer } = await ask("PyPI package pyproj 1.0 to 2.0", files);
    expect(answer.outcome).toBe("found");
    expect(answer.sources.map((s) => s.url)).toContain(`${RAW}${name}`);
  });

  it("reads only the first of two changelogs", async () => {
    const files = { ...PYPROJ, [`${RAW}CHANGELOG.md`]: "github/pyproj.CHANGES.rst" };
    const fixtures = fixtureFetcher(files);
    await ask("PyPI package pyproj 1.0 to 2.0", files, fixtures.fetcher);
    expect(fixtures.urls).toContain(`${RAW}CHANGES.rst`);
    expect(fixtures.urls).not.toContain(`${RAW}CHANGELOG.md`);
  });

  it("falls through to releases only when there is no changelog", async () => {
    const { answer } = await ask("PyPI package pyproj 1.0 to 2.0", PYPROJ_BASE);
    expect(answer.outcome).toBe("not_found");
  });
});

describe("GitHub failures versus missing sources (002 T017, research R9)", () => {
  it("answers not_found, with the reason, when the project names no repository", async () => {
    const { answer } = await ask("PyPI package sshuttle 1.3.2 to 2.0.0", { [pypiUrl("sshuttle")]: "pypi/sshuttle.json", ...OSV_NONE });
    expect(answer.outcome).toBe("not_found");
  });

  it("answers temporarily_unavailable when GitHub fails and nothing was read", async () => {
    const fetcher = failing(PYPROJ, (url) => url.startsWith("https://api.github.com/"), 503);
    const { answer } = await ask("PyPI package pyproj 1.0 to 2.0", PYPROJ, fetcher);
    expect(answer.outcome).toBe("temporarily_unavailable");
  });

  it("keeps the answer, with lower confidence, when only the changelog is down", async () => {
    const files = { ...PYPROJ_BASE, "https://api.github.com/repos/example/pyproj/releases?per_page=100&page=1": "github/werkzeug.releases.1.json" };
    const fetcher = failing(files, (url) => url.startsWith(RAW), 503);
    const { answer } = await ask("PyPI package pyproj 1.0 to 2.0", files, fetcher);
    expect(answer.outcome).not.toBe("temporarily_unavailable");
  });
});

describe("US2: a PyPI question never uses npm data", () => {
  it("does not fetch the npm registry and is not served npm's cached answer for the same name", async () => {
    const store = new MemoryStore();
    const npm = fixtureFetcher({ [registryUrl("zod")]: "npm/zod.json", ...OSV_NONE });
    const first = await answerQuestion("zod 3.23.8 to 4.9.99", { store, env: {}, fetcher: npm.fetcher, caller: null });
    expect(first.answer.request?.ecosystem).toBe("npm");

    const pypi = fixtureFetcher({ [registryUrl("zod")]: "npm/zod.json", ...OSV_NONE });
    const second = await answerQuestion("PyPI package zod 3.23.8 to 4.9.99", { store, env: {}, fetcher: pypi.fetcher, caller: null });
    expect(second.cacheHit).toBe(false);
    expect(pypi.urls.some((url) => url.startsWith("https://registry.npmjs.org/"))).toBe(false);
  });
});

describe("PyPI wording (002 T026)", () => {
  it("does not tell a PyPI asker that only npm is answered", async () => {
    const unknown = await ask("What changed in the PyPI package no-such-project-xyz from 1.0 to 2.0?", {});
    expect(unknown.answer.request).toMatchObject({ ecosystem: "PyPI", package: "no-such-project-xyz" });
    expect(unknown.answer.answer).toContain("for npm and PyPI");
    expect(unknown.answer.answer).not.toContain("npm package upgrades only");
  });
});

describe("US3: security advisories for PyPI upgrades (002 T027–T029)", () => {
  const osv = (version: string, file = `osv/pypi-werkzeug@${version}.json`) => ({ [`${OSV_QUERY_URL}#werkzeug@${version}`]: file });
  const withOsv = { ...WERKZEUG, ...osv("2.3.8"), ...osv("3.0.6") };

  it("reports advisories the upgrade fixes and ones the target still has, from OSV's PyPI records", async () => {
    const { answer } = await ask("What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?", withOsv);
    expect(answer.security.status).toBe("complete");
    const conclusion = (id: string) => answer.security.advisories.find((a) => a.id === id)?.conclusion;
    // GHSA-29vq-49wr-vm6x is fixed in 3.1.6; GHSA-2g68-c3qc-8985 affects 2.3.8 and not 3.0.6.
    expect(conclusion("GHSA-29vq-49wr-vm6x")).toBe("still_affected");
    expect(conclusion("GHSA-2g68-c3qc-8985")).toBe("fixed_by_upgrade");
  });

  it("evaluates an advisory that gives only a version list", async () => {
    const files = { ...WERKZEUG, ...osv("2.3.8", "osv/pypi-list-only.json"), ...osv("3.0.6", "osv/empty.json") };
    const { answer } = await ask("What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?", files);
    expect(answer.security.advisories.find((a) => a.id === "GHSA-29vq-49wr-vm6x")).toMatchObject({ fromAffected: "yes", targetAffected: "yes" });
  });
});

describe("US5: every Python tool form gives the same answer (002 T042, SC-006)", () => {
  const FORMS = [
    "What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?",
    'I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?',
    "poetry add werkzeug@~3.0.6 — we are on 2.3.8, what changes?",
    'pyproject.toml has "werkzeug>=2.3,<2.4"; what changes moving to werkzeug==3.0.6?',
    'pyproject.toml: werkzeug = "~2.3" → upgrading to 3.0.6, what breaks?',
    'uv.lock: name = "werkzeug" version = "2.3.8". What changes in 3.0.6?',
    "poetry.lock has werkzeug 2.3.8, target 3.0.6",
    'requirements.txt: werkzeug[watchdog]==2.3.8; python_version >= "3.8" → 3.0.6',
    'pip install "werkzeug~=3.0.0" from werkzeug==2.3.8',
    'Pipfile has werkzeug = "==2.3.8"; pipenv install werkzeug==3.0.6 — what breaks?',
    'Pipfile.lock: "werkzeug": {"version": "==2.3.8"} → 3.0.6',
    'pdm add "werkzeug>=3.0.6,<3.1" — pdm.lock has werkzeug 2.3.8',
    '[tool.hatch.envs.default] dependencies = ["werkzeug==2.3.8"]; moving to 3.0.6',
    'pylock.toml: name = "werkzeug" version = "2.3.8" → werkzeug==3.0.6',
  ];

  it("resolves all 14 forms to Werkzeug 2.3.8 → 3.0.6 with the same change list", async () => {
    const plain = (await ask(FORMS[0], WERKZEUG)).answer;
    const items = (a: typeof plain) => a.changes.map((c) => `${c.kind}@${c.version}:${c.excerpt}`);
    for (const question of FORMS) {
      const { answer } = await ask(question, WERKZEUG);
      expect(answer.outcome, question).toBe("found");
      expect(answer.request, question).toMatchObject({ ecosystem: "PyPI", package: "Werkzeug", fromResolved: "2.3.8", toResolved: "3.0.6" });
      expect(items(answer), question).toEqual(items(plain));
    }
  }, 30_000);

  it("names a range's result as a PyPI candidate, not as what a tool installs", async () => {
    const { answer } = await ask('I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?', WERKZEUG);
    expect(answer.answer).toContain("Requested 2.3.8 → >=3.0,<3.1; resolved 2.3.8 → 3.0.6 (a range resolves to the highest PyPI candidate satisfying it");
  });

  it("adds no range note when both versions were exact", async () => {
    const { answer } = await ask("requirements.txt: werkzeug==2.3.8 → 3.0.6", WERKZEUG);
    expect(answer.answer).toContain("Requested ==2.3.8 → 3.0.6; resolved 2.3.8 → 3.0.6.");
    expect(answer.answer).not.toContain("a range resolves");
  });

  it("serves every form of one upgrade from one cache entry, echoing each question's own versions", async () => {
    const store = new MemoryStore();
    const { fetcher } = fixtureFetcher(WERKZEUG);
    const run = (question: string) => answerQuestion(question, { store, env: {}, fetcher, caller: null });
    const first = await run(FORMS[0]);
    expect(first.cacheHit).toBe(false);
    const ranged = await run(FORMS[1]);
    expect(ranged.cacheHit).toBe(true);
    // What the ranged question gets when it is computed on its own, apart from retrieval times.
    const untimed = (json: string) => json.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T");
    expect(untimed(ranged.json)).toBe(untimed((await ask(FORMS[1], WERKZEUG)).json));
    expect(ranged.answer.request).toMatchObject({ fromRequested: "2.3.8", toRequested: ">=3.0,<3.1" });
    // The plain question is still served its own text, from its repeat pointer.
    const again = await run(FORMS[0]);
    expect(again.json).toBe(first.json);
  }, 15_000);

  it("answers not_found when no release satisfies the range", async () => {
    const { answer } = await ask('uv add "werkzeug>=9" — we have werkzeug 2.3.8', WERKZEUG);
    expect(answer.outcome).toBe("not_found");
    expect(answer.summary).toContain("no PyPI release satisfying >=9");
  });
});
