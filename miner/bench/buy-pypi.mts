// T036: two paid purchases from miner 7314 only (no fallback to other miners), 0.04 test USDC cap.
// Prints receipts, never the key. Run from miner/ (tsx lives there; bot/src resolves its own packages):
//   cd /home/dl/_prog/telegraph-pr-agent/miner && npx tsx --env-file=../bot/.env bench/buy-pypi.mts
import { writeFileSync } from "node:fs";
import { IntelligenceClient } from "../../bot/src/x402.js";

const key = process.env.TELEGRAPH_EVM_PRIVATE_KEY;
if (!key) throw new Error("TELEGRAPH_EVM_PRIVATE_KEY missing");

class Only7314 extends IntelligenceClient {
  override async rankedMiners(intent: string) {
    const own = (await super.rankedMiners(intent)).filter((m) => m.id === "7314");
    if (own.length !== 1) throw new Error("miner 7314 is not listed for the intent");
    return own;
  }
}

const client = new Only7314({
  nodeUrl: "https://devnode.telegraphprotocol.com",
  evmPrivateKey: key as `0x${string}`,
  chainId: 11155111,
  usdcAddress: "0xcc194e1a843B658526D0D5C431f670028582Ae17",
  maxPricePerCallUsdc: 0.02,
  budgetCapUsdc: 0.04,
  preferredMinerId: "7314",
});

// As pinned in borodedamie/content-place-api requirements.txt, to the latest PyPI release on 1 Dec 2026.
const QUERIES = [
  "What changed in the PyPI package urllib3 from 1.26.16 to 2.8.0?",
  "What changed in the PyPI package Werkzeug from 2.3.6 to 3.1.9?",
];

const receipts = [];
for (const query of QUERIES) {
  const purchase = await client.buy("QUESTION_ANSWERING_GENERAL", query, async (event) => console.log("attempt", JSON.stringify(event)));
  const answer = purchase.result as { outcome?: string; summary?: string; processingVersion?: string } | undefined;
  const receipt = {
    query,
    at: new Date().toISOString(),
    minerId: purchase.minerId,
    amountUsdc: purchase.amountUsdc,
    status: purchase.status,
    rail: purchase.rail ?? "exact",
    epochId: purchase.epochId ?? null,
    txHash: purchase.txHash,
    receiptHash: purchase.receiptHash,
    signalHash: purchase.signalHash,
    network: purchase.network,
    outcome: answer?.outcome,
    summary: answer?.summary,
    processingVersion: answer?.processingVersion,
  };
  receipts.push(receipt);
  console.log(JSON.stringify(receipt));
}
console.log("spent USDC", client.spentUsdc);
writeFileSync(new URL("./pypi-purchases-2026-12-01.json", import.meta.url), JSON.stringify(receipts, null, 1));
