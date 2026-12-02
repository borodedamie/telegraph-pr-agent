import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { purchaseAssessment, markAssessmentResult, recordProposal } from "../src/purchase.js";
import { LEDGER_FILE, type AttemptRow } from "../src/ledger.js";
import { BudgetCapError, type OnAttempt, type Purchase } from "../src/x402.js";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), "assessment-test-"));
  directories.push(directory);
  const path = join(directory, LEDGER_FILE);
  writeFileSync(path, "");
  let remote = "";
  const runGit = vi.fn(async (args: string[]) => {
    if (args[0] === "checkout") writeFileSync(path, remote);
    if (args[0] === "push") remote = readFileSync(path, "utf8");
  });
  let payments = 0;
  const purchase: Purchase = { intent: "qa", minerId: "302", minerName: "Preferred", minerRank: null,
    minerScore: null, selectedBy: "our_choice", amountUsdc: 0.01, answer: '{"findings":[]}',
    status: "settled", txHash: "tx", receiptHash: "receipt", signalHash: "signal", network: "eip155:11155111",
    chainId: 11155111, usdcContract: `0x${"b".repeat(40)}`, explorerBaseUrl: "https://sepolia.etherscan.io" };
  const buy = vi.fn(async (_intent: string, _query: string | ((minerId: string) => string), onAttempt?: OnAttempt) => {
    await onAttempt!({ state: "reserved", minerId: "302" });
    await onAttempt!({ state: "request_sent", minerId: "302", quotedAmountUsdc: 0.01 });
    payments++;
    return { ...purchase, receiptHash: `receipt-${payments}` };
  });
  const options = { provenance: { provider: "assumed-provider", model: "assumed-model", cutoff: "2025-01-01T00:00:00.000Z",
    sourceUrl: "https://example.org/model-assumption", status: "team-assumed" as const, configuredAt: "2026-11-08T00:00:00.000Z" }, ledger: { directory, runGit }, client: { buy }, repository: "team/repo", baseSha: "sha1",
    dependency: { ecosystem: "npm" as const, package: "foo", source: "package.json", declared: "^1.0.0",
      currentVersion: "1.0.0", targetVersion: "2.0.0" }, intent: "qa", query: "assess foo 1 to 2", onPurchase: vi.fn() };
  return { options, buy, runGit, path, purchase, rows: () => remote.trim().split("\n").map((line) => JSON.parse(line)),
    setRemote: (contents: string) => { remote = contents; }, payments: () => payments };
};

it("persists payment stages and one dashboard-compatible purchase before returning", async () => {
  const f = fixture();
  const purchase = await purchaseAssessment(f.options);
  expect(f.rows().map((r) => r.state ?? "purchase")).toEqual(["reserved", "request_sent", "purchase", "delivered"]);
  expect(f.rows()[2]).toMatchObject({ repo: "team/repo", package: "foo", currentVersion: "1.0.0", targetVersion: "2.0.0",
    amountUsdc: 0.01, selectedBy: "our_choice", resultStatus: "unchecked", receiptHash: purchase!.receiptHash });
  expect(f.rows()[2].prNumber).toBeUndefined();
  expect(f.rows()[0].model).toEqual(f.options.provenance);
  expect(f.rows()[2].model).toEqual(f.options.provenance);
  expect(f.options.onPurchase).toHaveBeenCalledWith(purchase);
});

it("skips the same assessment across reruns and different base SHAs, allowing a new version", async () => {
  const f = fixture();
  await purchaseAssessment(f.options);
  expect(await purchaseAssessment({ ...f.options, baseSha: "sha2" })).toMatchObject({
    answer: '{"findings":[]}', receiptHash: "receipt-1",
  });
  expect(f.buy).toHaveBeenCalledTimes(1);
  await purchaseAssessment({ ...f.options, dependency: { ...f.options.dependency, targetVersion: "3.0.0" }, query: "assess foo 1 to 3" });
  expect(f.payments()).toBe(2);
});

it("reports the saved answer's latest quality when reusing it", async () => {
  const f = fixture();
  const first = await purchaseAssessment(f.options);
  expect(first.savedResultStatus).toBeUndefined();
  expect((await purchaseAssessment(f.options)).savedResultStatus).toBeUndefined();
  await markAssessmentResult(f.options.ledger, first.attemptId, "unusable", "Expected object, received array");
  expect((await purchaseAssessment(f.options)).savedResultStatus).toBe("unusable");
  expect(f.payments()).toBe(1);
});

it("blocks another purchase when the prior paid request has an uncertain outcome", async () => {
  const f = fixture();
  f.buy.mockImplementationOnce(async (_intent, _query, onAttempt) => {
    await onAttempt!({ state: "reserved", minerId: "302" });
    await onAttempt!({ state: "request_sent", minerId: "302" });
    await onAttempt!({ state: "unknown_needs_reconciliation", minerId: "302" });
    throw new Error("Uncertain payment");
  });
  await expect(purchaseAssessment(f.options)).rejects.toThrow("Uncertain payment");
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/outcome unknown/);
  expect(f.buy).toHaveBeenCalledTimes(1);
});

it("rechecks the fresh ledger on a push conflict before allowing payment", async () => {
  const f = fixture();
  const original = f.runGit.getMockImplementation()!;
  let pushes = 0;
  f.runGit.mockImplementation(async (args) => {
    if (args[0] === "push" && ++pushes === 2) {
      const reserved: AttemptRow = f.rows()[0];
      f.setRemote(`${JSON.stringify(reserved)}\n${JSON.stringify({ ...reserved, attemptId: "competitor", attempt: 2, state: "request_sent" })}\n`);
      throw new Error("non-fast-forward");
    }
    await original(args);
  });
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/another run is paying/);
  expect(f.payments()).toBe(0);
});

it("preserves paid output and blocks retries after recording the purchase fails", async () => {
  const f = fixture();
  const original = f.runGit.getMockImplementation()!;
  let pushes = 0;
  f.runGit.mockImplementation(async (args) => {
    if (args[0] === "push" && ++pushes >= 3) throw new Error("push unavailable");
    await original(args);
  });
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/ledger push failed/);
  expect(f.options.onPurchase).toHaveBeenCalledOnce();
  expect(f.payments()).toBe(1);
  f.runGit.mockImplementation(original);
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/outcome unknown/);
  expect(f.payments()).toBe(1);
});

it("fails closed on malformed ledger contents", async () => {
  const f = fixture();
  f.setRemote("not-json\n");
  await expect(purchaseAssessment(f.options)).rejects.toThrow();
  expect(f.buy).not.toHaveBeenCalled();
});

it("makes no paid request if reserving the attempt cannot be persisted", async () => {
  const f = fixture();
  const original = f.runGit.getMockImplementation()!;
  f.runGit.mockImplementation(async (args) => {
    if (args[0] === "push") throw new Error("write permission denied");
    await original(args);
  });
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/ledger push failed/);
  expect(f.payments()).toBe(0);
  expect(f.options.onPurchase).not.toHaveBeenCalled();
});

it("reuses paid answers with missing evidence without paying twice", async () => {
  const f = fixture();
  const original = f.buy.getMockImplementation()!;
  f.buy.mockImplementation(async (intent, query, onAttempt) => ({
    ...await original(intent, query, onAttempt), receiptHash: "", signalHash: "", txHash: "",
  }));
  await purchaseAssessment(f.options);
  expect(await purchaseAssessment(f.options)).toMatchObject({ answer: '{"findings":[]}', receiptHash: "", signalHash: "", txHash: "" });
  expect(f.rows().find((row) => !row.kind).evidenceIncomplete).toBe(true);
  expect(f.payments()).toBe(1);
});

it("sends a Python dependency's PyPI question to our miner and keeps its answer", async () => {
  const f = fixture();
  const options = { ...f.options, migrationMinerId: "5083", dependency: { ...f.options.dependency, ecosystem: "PyPI" as const, package: "werkzeug",
    source: "requirements.txt", declared: "==2.3.8", currentVersion: "2.3.8", targetVersion: "3.0.6" } };
  f.buy.mockImplementationOnce(async (_intent, query, onAttempt) => {
    if (typeof query !== "function") throw new Error("Expected miner-specific query");
    expect(query("5083")).toBe("What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?");
    expect(query("302")).toBe(f.options.query);
    await onAttempt!({ state: "reserved", minerId: "5083" });
    await onAttempt!({ state: "request_sent", minerId: "5083", quotedAmountUsdc: 0.02 });
    return { ...f.purchase, minerId: "5083", receiptHash: "receipt-pypi" };
  });
  expect(await purchaseAssessment(options)).toMatchObject({ minerId: "5083", receiptHash: "receipt-pypi" });
  expect(f.rows().filter((row) => row.minerId).every((row) => row.minerId === "5083")).toBe(true);
});

it("sends our miner's question only to its current id, not to 7314, which another miner may hold after a renumbering", async () => {
  const f = fixture();
  const buy = f.buy.getMockImplementation()!;
  f.buy.mockImplementationOnce(async (intent, query, onAttempt) => {
    if (typeof query !== "function") throw new Error("Expected miner-specific query");
    expect(query("5083")).toBe("What changed in foo from 1.0.0 to 2.0.0?");
    expect(query("7314")).toBe(f.options.query);
    expect(query("5028")).toBe(f.options.query);
    return buy(intent, query, onAttempt);
  });
  await purchaseAssessment({ ...f.options, migrationMinerId: "5083" });
});

it("appends unusable quality once without changing payment evidence or buying again", async () => {
  const f = fixture();
  const purchase = await purchaseAssessment(f.options);
  await markAssessmentResult(f.options.ledger, purchase.attemptId, "unusable", "Invalid JSON");
  await markAssessmentResult(f.options.ledger, purchase.attemptId, "unusable", "Invalid JSON");
  expect(f.rows()).toHaveLength(5);
  expect(f.rows()[4]).toMatchObject({ kind: "attempt", state: "delivered", resultStatus: "unusable", reason: "Invalid JSON" });
  expect(f.rows()[2]).toMatchObject({ resultStatus: "unchecked", receiptHash: purchase.receiptHash });
  await purchaseAssessment(f.options);
  expect(f.payments()).toBe(1);
});

it("records a published PR once per PR number and marks its paid answer useful", async () => {
  const f = fixture();
  const purchase = await purchaseAssessment(f.options);
  const proposal = { repo: "team/repo", prNumber: 51, prUrl: "https://github.com/team/repo/pull/51",
    assessmentId: purchase.assessmentId, attemptId: purchase.attemptId, receiptHash: purchase.receiptHash,
    ecosystem: "npm", package: "zod", source: "package.json", currentVersion: "3.25.0", targetVersion: "4.6.7" };
  await recordProposal(f.options.ledger, proposal);
  await recordProposal(f.options.ledger, proposal); // a rerun finds the PR already open
  const proposals = f.rows().filter((row) => row.kind === "proposal");
  expect(proposals).toHaveLength(1);
  expect(proposals[0]).toMatchObject({ prNumber: 51, receiptHash: purchase.receiptHash, attemptId: purchase.attemptId });
  const quality = f.rows().filter((row) => row.kind === "attempt" && row.resultStatus === "useful");
  expect(quality).toHaveLength(1);
  expect(quality[0]).toMatchObject({ attemptId: purchase.attemptId, state: "delivered" });
  expect(f.payments()).toBe(1);
});

it("records a free proposal without touching any paid answer", async () => {
  const f = fixture();
  await recordProposal(f.options.ledger, { repo: "team/repo", prNumber: 52, prUrl: "https://github.com/team/repo/pull/52",
    free: true, ecosystem: "npm", package: "zod", source: "package.json", currentVersion: "3.25.0", targetVersion: "3.25.76" });
  expect(f.rows()).toEqual([expect.objectContaining({ kind: "proposal", prNumber: 52, free: true })]);
  expect(f.payments()).toBe(0);
});

// A settled purchase from another assessment, dated now so it falls in this month.
const priorSpend = (amountUsdc: number) => `${JSON.stringify({ repo: "team/repo", status: "settled", amountUsdc,
  receiptHash: "earlier", timestamp: new Date().toISOString() })}\n`;

it("refuses before reserving when this month's spend plus one worst-case call would exceed the monthly budget", async () => {
  const f = fixture();
  f.setRemote(priorSpend(0.95));
  await expect(purchaseAssessment({ ...f.options, monthlyBudget: { capUsdc: 1, worstCaseUsdc: 0.1 } }))
    .rejects.toThrow(BudgetCapError);
  expect(f.payments()).toBe(0);
  expect(f.rows()).toHaveLength(1); // nothing recorded: no reserved row
});

it("buys when the monthly budget still covers a worst-case call, and ignores it when unset", async () => {
  const under = fixture();
  under.setRemote(priorSpend(0.9));
  await purchaseAssessment({ ...under.options, monthlyBudget: { capUsdc: 1, worstCaseUsdc: 0.1 } });
  expect(under.payments()).toBe(1);

  const off = fixture();
  off.setRemote(priorSpend(1000));
  await purchaseAssessment(off.options);
  expect(off.payments()).toBe(1);
});

it("counts another run's in-flight payment against the monthly budget", async () => {
  const f = fixture();
  const inFlight: AttemptRow = { kind: "attempt", repo: "team/repo", headSha: "sha0", step: "other", attemptId: "other:1",
    attempt: 1, state: "request_sent", minerId: "302", timestamp: new Date().toISOString() };
  f.setRemote(`${JSON.stringify(inFlight)}\n`);
  await expect(purchaseAssessment({ ...f.options, monthlyBudget: { capUsdc: 0.15, worstCaseUsdc: 0.1 } }))
    .rejects.toThrow(/monthly budget/);
  expect(f.payments()).toBe(0);
});

it("sends the miner-specific migration question and retains structured answers on reuse", async () => {
  const f = fixture();
  const result = { outcome: "found", changes: [{ kind: "breaking" }], security: { advisories: [] } };
  const buy = f.buy.getMockImplementation()!;
  f.buy.mockImplementationOnce(async (intent, query, onAttempt) => {
    expect(typeof query).toBe("function");
    if (typeof query !== "function") throw new Error("Expected miner-specific query");
    expect(query("5083")).toBe("What changed in foo from 1.0.0 to 2.0.0?");
    expect(query("302")).toBe(f.options.query);
    return { ...await buy(intent, query, onAttempt), result };
  });
  expect(await purchaseAssessment({ ...f.options, migrationMinerId: "5083" })).toMatchObject({ result });
  expect(await purchaseAssessment({ ...f.options, migrationMinerId: "5083" })).toMatchObject({ result });
  expect(f.payments()).toBe(1);
});

it("uses a distinct migration request after a settled legacy prose answer and reuses the new answer", async () => {
  const f = fixture();
  const originalBuy = f.buy.getMockImplementation()!;
  f.buy.mockImplementationOnce(async (...args) => ({ ...await originalBuy(...args), minerId: "7314", minerName: "Package Release Intelligence", answer: "Legacy prose" }));
  const legacy = await purchaseAssessment(f.options);
  const migrated = await purchaseAssessment(f.options);
  expect(migrated.assessmentId).not.toBe(legacy.assessmentId);
  expect(await purchaseAssessment(f.options)).toMatchObject({ assessmentId: migrated.assessmentId });
  expect(f.payments()).toBe(2);
});

it("halts migration when a legacy payment becomes uncertain during reservation", async () => {
  const f = fixture();
  const originalBuy = f.buy.getMockImplementation()!;
  f.buy.mockImplementationOnce(async (...args) => ({ ...await originalBuy(...args), minerId: "7314", minerName: "Package Release Intelligence", answer: "Legacy prose" }));
  await purchaseAssessment(f.options);
  const originalGit = f.runGit.getMockImplementation()!;
  let checkouts = 0;
  f.runGit.mockImplementation(async (args) => {
    if (args[0] === "checkout" && ++checkouts === 2) {
      const reserved = f.rows()[0];
      f.setRemote(readFileSync(f.path, "utf8") + JSON.stringify({ ...reserved, attemptId: "unsettled-legacy", attempt: 2, state: "request_sent" }) + "\n");
    }
    await originalGit(args);
  });
  await expect(purchaseAssessment(f.options)).rejects.toThrow(/outcome unknown/);
  expect(f.payments()).toBe(1);
});
