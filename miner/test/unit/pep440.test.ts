import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canonicalName, comparePep440, highestSatisfying, isPypiName, parseConstraint, placeUnordered, toSemver } from "../../src/pep440.js";

describe("toSemver: the supported PEP 440 subset (002 research R1)", () => {
  it.each([
    ["3", "3.0.0"],
    ["3.1", "3.1.0"],
    ["v3.1", "3.1.0"],
    ["01.02", "1.2.0"],
    ["2.0.0", "2.0.0"],
    ["2.0.0rc1", "2.0.0-rc.1"],
    ["2.0.0c1", "2.0.0-rc.1"],
    ["1.0pre2", "1.0.0-rc.2"],
    ["1.0preview2", "1.0.0-rc.2"],
    ["1.0b2", "1.0.0-beta.2"],
    ["1.0-beta.2", "1.0.0-beta.2"],
    ["1.0.0_alpha3", "1.0.0-alpha.3"],
    ["1.0a", "1.0.0-alpha.0"],
    ["9007199254740991.0", "9007199254740991.0.0"],
  ])("%s → %s", (version, mapped) => {
    expect(toSemver(version)).toBe(mapped);
  });

  it.each([
    // epochs
    "1!2.0",
    // post releases in every spelling
    "1.0.post1", "1.0post1", "1.0.post", "1.0post2", "1.0-post2", "1.0_post2", "1.0.post-2", "1.0-1", "1.0r1", "1.0-r", "1.0rev1",
    // dev releases
    "1.0.dev3", "1.0dev", "1.0-dev2", "1.0_dev2", "1.0.dev",
    // combinations with a supported suffix
    "1.0rc1.post1", "1.0a1.dev1",
    // local versions, four release parts, numbers past semver's limit
    "1.0+local", "1.2.3.4", "9007199254740992.0",
  ])("%s is outside the subset", (version) => {
    expect(toSemver(version)).toBeNull();
  });

  it("rejects a mapped string longer than semver accepts", () => {
    expect(toSemver(`1.0.${"0".repeat(300)}1`)).toBeNull();
  });
});

describe("comparePep440", () => {
  it("orders pre-releases before their release and equates 3.0 with 3.0.0", () => {
    expect(comparePep440("2.0.0rc1", "2.0")).toBeLessThan(0);
    expect(comparePep440("1.9", "2.0.0rc1")).toBeLessThan(0);
    expect(comparePep440("3.0", "3.0.0")).toBe(0);
  });

  it("refuses a version outside the subset instead of guessing", () => {
    expect(() => comparePep440("1.0.post1", "1.0")).toThrow(/1\.0\.post1/);
  });
});

describe("placeUnordered: published versions the miner cannot order (research R1)", () => {
  it.each([
    ["1!2.0", "1.0", "2.0", "outside"],
    ["1.5.post1", "1.0", "2.0", "inside"],
    ["1.0.post1", "1.0", "2.0", "maybe"],
    ["2.0.dev1", "1.0", "2.0", "maybe"],
    ["0.9.post1", "1.0", "2.0", "outside"],
    ["2.1.dev1", "1.0", "2.0", "outside"],
    ["1.5.0.1", "1.0", "2.0", "inside"],
    ["2.0.5.post1", "1.4.54", "2.0.36", "inside"],
  ] as const)("%s with %s → %s is %s", (version, from, to, place) => {
    expect(placeUnordered(version, from, to)).toBe(place);
  });
});

describe("names (research R3, R6)", () => {
  it("normalises PyPI names per PEP 503", () => {
    expect(canonicalName("Flask_SQLAlchemy")).toBe("flask-sqlalchemy");
    expect(canonicalName("flask.sqlalchemy")).toBe("flask-sqlalchemy");
    expect(canonicalName("Flask--_SQLAlchemy")).toBe("flask-sqlalchemy");
  });

  it("accepts only names that start and end with a letter or digit", () => {
    expect(isPypiName("Flask-SQLAlchemy")).toBe(true);
    expect(isPypiName("a")).toBe(true);
    expect(isPypiName("-flask")).toBe(false);
    expect(isPypiName("flask-")).toBe(false);
    expect(isPypiName("@scope/pkg")).toBe(false);
  });
});

describe("constraints and candidates (002 US5, research R11)", () => {
  const werkzeug = JSON.parse(readFileSync(new URL("../fixtures/pypi/werkzeug.json", import.meta.url), "utf8")) as { releases: Record<string, unknown[]> };
  const published = Object.keys(werkzeug.releases).map(toSemver).filter((v): v is string => v !== null);
  const pick = (text: string, versions = published, skip: string[] = []) => {
    const constraint = parseConstraint(text);
    if (constraint === null) throw new Error(`not a constraint: ${text}`);
    return highestSatisfying(constraint, versions, new Set(skip));
  };

  it.each([
    ["==2.3.8", "2.3.8"],
    ["==2.3.*", "2.3.8"],
    ["!=3.1.9", "3.1.8"],
    [">=2.3,<3", "2.3.8"],
    [">2.3.7, <=3.0.1", "3.0.1"],
    ["~=2.3", "2.3.8"],
    ["~=3.0.0", "3.0.6"],
    ["~=2.0", "2.3.8"],
    ["===2.3.8", "2.3.8"],
    ["^3.0", "3.1.9"],
    ["^2.3.1", "2.3.8"],
    ["~2.3", "2.3.8"],
    ["~3.0.6", "3.0.6"],
    ["~2", "2.3.8"],
    ["2.3.*", "2.3.8"],
    ["*", "3.1.9"],
    [">=2.3,<3.1, !=3.0.6", "3.0.5"],
  ])("%s → %s on werkzeug's release list", (text, expected) => {
    expect(pick(text)).toBe(expected);
  });

  it("applies Poetry caret to 0.x versions", () => {
    const versions = ["0.2.3", "0.2.9", "0.3.0", "0.0.3", "0.0.4", "1.0.0"];
    expect(pick("^0.2.3", versions)).toBe("0.2.9");
    expect(pick("^0.0.3", versions)).toBe("0.0.3");
  });

  it("excludes pre-releases unless named, or unless only a pre-release satisfies (PEP 440)", () => {
    const versions = ["1.0.0", "2.0.0-rc.1", "2.0.0"];
    expect(pick(">=1.0", versions)).toBe("2.0.0");
    expect(pick(">=1.0,<2.0", versions)).toBe("1.0.0");
    expect(pick(">=2.0rc1", ["1.0.0", "2.0.0-rc.1"])).toBe("2.0.0-rc.1");
    // Only a pre-release satisfies and none is named: PEP 440 accepts it.
    expect(pick(">1.0", ["1.0.0", "2.0.0-rc.1"])).toBe("2.0.0-rc.1");
    // `<2.0` excludes 2.0's own pre-releases even then.
    expect(pick("<2.0", ["2.0.0-rc.1"])).toBeNull();
  });

  it("skips yanked and file-less releases, and answers null when nothing satisfies", () => {
    expect(pick(">=3.1", published, ["3.1.9"])).toBe("3.1.8");
    expect(pick(">=9")).toBeNull();
  });

  it("refuses text that is not a constraint", () => {
    expect(parseConstraint(">=banana")).toBeNull();
    expect(parseConstraint("2.3.8 or 3.0")).toBeNull();
  });
});
