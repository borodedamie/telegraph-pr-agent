import { describe, expect, it } from "vitest";
import { canonicalName, comparePep440, isPypiName, placeUnordered, toSemver } from "../../src/pep440.js";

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
