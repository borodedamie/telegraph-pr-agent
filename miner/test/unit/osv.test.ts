import { describe, expect, it } from "vitest";
import { Budget, limitsFromEnv } from "../../src/budget.js";
import { MemoryStore } from "../../src/cache.js";
import type { SafeResponse } from "../../src/safeFetch.js";
import { newRetrieval } from "../../src/sources/fetch.js";
import { OSV_QUERY_URL, advisoriesFor } from "../../src/sources/osv.js";

const vuln = (id: string) => ({ id, affected: [{ package: { name: "pkg", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }] }] });

/** Answers each query page from `pages`, keyed by version and page token. */
function pagedOsv(pages: Record<string, { vulns: object[]; next_page_token?: string }>) {
  const bodies: string[] = [];
  const fetcher = async (url: string, options: { body?: string } = {}): Promise<SafeResponse> => {
    bodies.push(options.body ?? "");
    const query = JSON.parse(options.body ?? "{}") as { version: string; page_token?: string };
    const page = pages[`${query.version}:${query.page_token ?? ""}`];
    return page === undefined
      ? { status: 503, url, headers: {}, body: "", notModified: false }
      : { status: 200, url, headers: {}, body: JSON.stringify(page), notModified: false };
  };
  return { fetcher, bodies };
}

function retrieval(fetcher: ReturnType<typeof pagedOsv>["fetcher"]) {
  return newRetrieval(new MemoryStore(), new Budget(limitsFromEnv({})), fetcher);
}

describe("advisoriesFor", () => {
  it("follows page tokens and keeps each record once across both queries", async () => {
    const { fetcher, bodies } = pagedOsv({
      "1.0.0:": { vulns: [vuln("GHSA-b"), vuln("GHSA-a")], next_page_token: "t1" },
      "1.0.0:t1": { vulns: [vuln("GHSA-c")] },
      "2.0.0:": { vulns: [vuln("GHSA-a")] },
    });
    const result = await advisoriesFor(retrieval(fetcher), "pkg", ["1.0.0", "2.0.0"]);
    expect(result.status).toBe("complete");
    expect(result.vulns.map((v) => v.vuln.id)).toEqual(["GHSA-a", "GHSA-b", "GHSA-c"]);
    expect(result.documents).toHaveLength(3);
    expect(JSON.parse(bodies[1])).toMatchObject({ page_token: "t1", version: "1.0.0" });
  });

  it("is partial when a query has more pages than it reads", async () => {
    const { fetcher } = pagedOsv({
      "1.0.0:": { vulns: [vuln("GHSA-a")], next_page_token: "t1" },
      "1.0.0:t1": { vulns: [vuln("GHSA-b")], next_page_token: "t2" },
      "1.0.0:t2": { vulns: [vuln("GHSA-c")], next_page_token: "t3" },
      "2.0.0:": { vulns: [] },
    });
    expect((await advisoriesFor(retrieval(fetcher), "pkg", ["1.0.0", "2.0.0"])).status).toBe("partial");
  });

  it("is unavailable when both queries fail, with no check time", async () => {
    const { fetcher } = pagedOsv({});
    expect(await advisoriesFor(retrieval(fetcher), "pkg", ["1.0.0", "2.0.0"])).toMatchObject({ status: "unavailable", checkedAt: null, vulns: [] });
  });

  it("asks OSV for the npm package by name, on the query path only", async () => {
    const { fetcher, bodies } = pagedOsv({ "1.0.0:": { vulns: [] }, "2.0.0:": { vulns: [] } });
    const r = retrieval(fetcher);
    await advisoriesFor(r, "pkg", ["1.0.0", "2.0.0"]);
    expect(JSON.parse(bodies[0])).toEqual({ package: { ecosystem: "npm", name: "pkg" }, version: "1.0.0" });
    expect(r.documents.every((d) => d.url === OSV_QUERY_URL)).toBe(true);
  });
});

describe("PyPI advisories (002 T027, research R8)", () => {
  const pypi = (id: string, affected: object) => ({ id, affected: [{ package: { name: "pyproj", ecosystem: "PyPI" }, ...affected }] });

  it("queries the PyPI ecosystem and maps versions and range events to the pipeline's form", async () => {
    const { fetcher, bodies } = pagedOsv({
      "2.0:": { vulns: [pypi("LIST", { versions: ["1.0", "2.0", "2.0.post1"] }), pypi("RANGE", { ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "2.1" }] }] })] },
      "3.0:": { vulns: [] },
    });
    const result = await advisoriesFor(retrieval(fetcher), "pyproj", ["2.0", "3.0"], "PyPI");
    expect(JSON.parse(bodies[0])).toMatchObject({ package: { ecosystem: "PyPI", name: "pyproj" }, version: "2.0" });
    const byId = Object.fromEntries(result.vulns.map(({ vuln }) => [vuln.id, vuln]));
    // An entry outside the subset can never equal a supported version, so it is dropped from the list.
    expect(byId.LIST.versions).toEqual(["1.0.0", "2.0.0"]);
    expect(byId.RANGE.ranges[0].events).toEqual([{ introduced: "0" }, { fixed: "2.1.0" }]);
  });

  it("ignores npm entries in a PyPI query and PyPI entries in an npm query", async () => {
    const mixed = { id: "MIXED", affected: [{ package: { name: "pyproj", ecosystem: "npm" }, versions: ["2.0.0"] }] };
    const { fetcher } = pagedOsv({ "2.0:": { vulns: [mixed] }, "3.0:": { vulns: [] } });
    const result = await advisoriesFor(retrieval(fetcher), "pyproj", ["2.0", "3.0"], "PyPI");
    expect(result.vulns[0].vuln.versions).toEqual([]);
  });
});
