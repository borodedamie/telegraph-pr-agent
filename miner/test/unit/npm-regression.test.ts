// FR-010 / SC-003: npm answers and cache keys must stay byte-identical while PyPI support is added.
// The baseline in __snapshots__/npm-baseline.json was written before any PyPI code existed (002 T005).
import { describe, expect, it } from "vitest";
import { answerQuestion } from "../../src/answer.js";
import { MemoryStore } from "../../src/cache.js";
import type { ModelCaller } from "../../src/extract/model.js";
import { registryUrl } from "../../src/resolve.js";
import { GOT_MULTI, OSV_NONE, ZOD_GITHUB, ZOD_OSV, fixtureFetcher } from "../fixtures.js";

const FIXED_NOW = Date.parse("2026-12-01T00:00:00Z");

/** Records every key written, so cache identities are part of the baseline. */
class RecordingStore extends MemoryStore {
  readonly keys: string[] = [];
  constructor() {
    super(() => FIXED_NOW);
  }
  override async set(key: string, value: string, ttlSec?: number): Promise<void> {
    this.keys.push(key);
    return super.set(key, value, ttlSec);
  }
}

/** Deterministic model: quotes the first prose line of the first section as one breaking change. */
const stubModel: ModelCaller = async (_miner, prompt) => {
  const first = /<section id="(x\d+)">\n([\s\S]*?)\n<\/section>/.exec(prompt);
  const line = first?.[2].split("\n").find((l) => /^[A-Za-z][^`*_|]{20,}$/.test(l.trim()))?.trim();
  const items = first && line ? [{ id: "i1", sectionId: first[1], kind: "breaking", change: "Stub change", excerpt: line, migration: null, migrationExcerpt: null }] : [];
  return { text: JSON.stringify({ items }), costMicroUsdc: 10_000 };
};

const ZOD = { [registryUrl("zod")]: "npm/zod.json", ...ZOD_GITHUB, ...ZOD_OSV };
const NO_NOTES = {
  [registryUrl("no-notes")]: "negative/npm/no-notes.json",
  "https://api.github.com/repos/example/no-notes/releases?per_page=100&page=1": "negative/github/empty.releases.json",
  "https://api.github.com/repos/example/no-notes/git/trees/HEAD?recursive=1": "negative/github/empty.tree.json",
  ...OSV_NONE,
};
const MONO = {
  [registryUrl("@mono/a")]: "negative/npm/@mono__a.json",
  "https://api.github.com/repos/example/mono/releases?per_page=100&page=1": "negative/github/mono.releases.json",
  "https://api.github.com/repos/example/mono/git/trees/HEAD?recursive=1": "negative/github/empty.tree.json",
  ...OSV_NONE,
};

const CASES: { name: string; question: string; files: Record<string, string>; model: boolean }[] = [
  { name: "zod rules only", question: "What changed in zod from 3.23.8 to 4.0.0?", files: ZOD, model: false },
  { name: "zod with model", question: "What changed in zod from 3.23.8 to 4.0.0?", files: ZOD, model: true },
  { name: "got multi-release", question: "What changed in got from 8.0.2 to 11.0.0?", files: GOT_MULTI, model: false },
  { name: "no release notes", question: "no-notes 1.0.0 to 2.0.0", files: NO_NOTES, model: false },
  { name: "monorepo release for another package", question: "@mono/a 1.0.0 to 2.0.0", files: MONO, model: false },
  { name: "missing version", question: "zod 3.23.8 to 4.9.99", files: ZOD, model: false },
  { name: "not a package question", question: "What is the weather in Paris?", files: {}, model: false },
];

describe("npm answers stay byte-identical (FR-010)", () => {
  it("matches the baseline recorded before PyPI support", async () => {
    const results: Record<string, { keys: string[]; answer: string }> = {};
    for (const c of CASES) {
      const store = new RecordingStore();
      const { json } = await answerQuestion(c.question, {
        store,
        env: c.model ? { LLM_MINERS: "302:POST:/gen" } : {},
        fetcher: fixtureFetcher(c.files).fetcher,
        caller: c.model ? stubModel : null,
        now: () => FIXED_NOW,
      });
      // Retrieval stamps sources and the OSV check with the wall clock (sources/fetch.ts newRetrieval), not
      // deps.now. Only timestamps within an hour of the real clock are blanked; fixture dates (release times)
      // and everything else are compared byte for byte.
      const stable = json.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, (stamp) =>
        Math.abs(Date.parse(stamp) - Date.now()) < 3_600_000 ? "<wall clock>" : stamp
      );
      results[c.name] = { keys: [...new Set(store.keys)].sort(), answer: stable };
    }
    await expect(JSON.stringify(results, null, 2) + "\n").toMatchFileSnapshot("__snapshots__/npm-baseline.json");
  });
});
