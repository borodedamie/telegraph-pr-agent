import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pypiUrl, reducePypiProject, repositoryFromLinks } from "../../src/pypi.js";
import { Packument } from "../../src/resolve.js";
import { matchPypiRelease, splitPypiChangelog } from "../../src/sources/match.js";

const fixture = (path: string) => readFileSync(new URL(`../fixtures/${path}`, import.meta.url), "utf8");
const reduced = (path: string) => Packument.parse(JSON.parse(reducePypiProject(fixture(path))));

describe("reducePypiProject (002 T013, research R2)", () => {
  it("keeps the three file states apart and maps versions to semver", () => {
    const pyproj = reduced("pypi/synthetic-pyproj.json");
    expect(pyproj).toMatchObject({ name: "PyProj", ecosystem: "PyPI", "dist-tags": { latest: "3.0.0" } });
    expect(pyproj.versions).toEqual(["1.0.0", "2.0.0", "2.1.0", "2.2.0", "3.0.0-rc.1", "3.0.0"]);
    expect(pyproj.spelling).toMatchObject({ "2.0.0": "2.0", "3.0.0-rc.1": "3.0rc1" });
    // 2.2 has no files: not yanked, no time. 2.1 has one file, yanked.
    expect(pyproj.noFiles).toEqual(["2.2.0"]);
    expect(pyproj.yanked).toEqual(["2.1.0"]);
    expect(pyproj.time["2.2.0"]).toBeUndefined();
    expect(pyproj.time["2.0.0"]).toBe("2021-01-01T00:00:00.000000Z");
    expect(pyproj.unordered).toEqual(["0.9.post1", "1!0.5", "1.0.post1", "1.5.post1", "2.0.dev1"]);
  });

  it("reads real data: urllib3's yanked 2.0.0 and its releases with no files", () => {
    const urllib3 = reduced("pypi/urllib3.json");
    expect(urllib3.yanked).toContain("2.0.0");
    expect(urllib3.noFiles).toContain("0.3.0");
    expect(urllib3.repository).toEqual({ type: "git", url: "https://github.com/urllib3/urllib3" });
  });

  it("looks the project up by its PEP 503 name", () => {
    expect(pypiUrl("Flask_SQLAlchemy")).toBe("https://pypi.org/pypi/flask-sqlalchemy/json");
  });
});

describe("repositoryFromLinks (research R4)", () => {
  it("prefers source links, accepts only a repository, and reads a changelog link inside one", () => {
    expect(repositoryFromLinks({ Funding: "https://github.com/sponsors/someone", Source: "https://github.com/example/pyproj/" }, null)).toBe(
      "https://github.com/example/pyproj"
    );
    expect(repositoryFromLinks({ Homepage: "https://github.com/pallets" }, null)).toBeNull();
    expect(repositoryFromLinks({ Changelog: "https://github.com/urllib3/urllib3/blob/main/CHANGES.rst" }, null)).toBe(
      "https://github.com/urllib3/urllib3"
    );
    expect(repositoryFromLinks(null, "https://github.com/owner/name")).toBe("https://github.com/owner/name");
    expect(repositoryFromLinks(null, null)).toBeNull();
  });
});

describe("PyPI changelogs and tags (002 T015, research R5)", () => {
  it("splits reStructuredText changelogs by their real headings", () => {
    const werkzeug = splitPypiChangelog(fixture("github/werkzeug.CHANGES.rst"));
    expect(werkzeug.find((s) => s.version === "3.0.0")?.text).toMatch(/^Version 3\.0\.0\n-+\n/);
    const urllib3 = splitPypiChangelog(fixture("github/urllib3.CHANGES.rst"));
    expect(urllib3.find((s) => s.version === "2.0.0")?.text).toMatch(/^2\.0\.0 \(2023-04-26\)\n=+\n/);
  });

  it("accepts ~ and ^ underlines and markdown headings, and skips versions outside the subset", () => {
    const text = "Version 2.0\n~~~~~~~~~~~\n\n- a\n\n1.5.post1\n^^^^^^^^^\n\n- b\n\n## v1.0 (2020-01-01)\n\n- c\n";
    expect(splitPypiChangelog(text).map((s) => s.version)).toEqual(["2.0.0", "1.0.0"]);
  });

  it("matches PyPI tag forms", () => {
    expect(matchPypiRelease("3.0.0", "", "Werkzeug", false)).toBe("3.0.0");
    expect(matchPypiRelease("v3.1", "", "Werkzeug", false)).toBe("3.1.0");
    expect(matchPypiRelease("2.0.0rc1", "", "x", false)).toBe("2.0.0-rc.1");
    expect(matchPypiRelease("werkzeug-3.0.0", "", "Werkzeug", false)).toBe("3.0.0");
    expect(matchPypiRelease("other@3.0.0", "", "Werkzeug", false)).toBeNull();
    expect(matchPypiRelease("2.0.5.post1", "", "SQLAlchemy", false)).toBeNull();
  });
});
