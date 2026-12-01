import { describe, expect, it } from "vitest";
import { answerQuestion } from "../../src/answer.js";
import { MemoryStore } from "../../src/cache.js";
import { registryUrl } from "../../src/resolve.js";
import { OSV_NONE, fixtureFetcher } from "../fixtures.js";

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
