import { dashboardLink, readModelProvenance } from "./config.js";
import * as core from "@actions/core";
import { recordMerge, fetchMergedPr } from "./accounting.js";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LEDGER_FILE } from "./ledger.js";
import { cutoffCandidates } from "./cutoff.js";
import type { Dependency } from "./scan.js";
import {
  openLedger,
  purchaseAssessment,
  markAssessmentResult,
  recordProposal,
} from "./purchase.js";
import { execFileSync } from "node:child_process";
import { scanRepository } from "./scan.js";
import { findMinerId, IntelligenceClient } from "./x402.js";
import {
  applyAssessment,
  applyFreeUpgrade,
  assessmentPrompt,
  InvalidAssessmentError,
  NotFoundAssessmentError,
} from "./assessment.js";
import { assertPublicRepository, checkedOutBranch } from "./pull-request.js";
import {
  checkReconciliation,
  reconcileAttempt,
  type ReconcileOutcome,
} from "./reconcile.js";
import { checkPackageManager, checkUpgradeInstallable, UpdatePreparationError } from "./updates.js";
import {
  MIGRATION_MINER_ID,
  MIGRATION_MINER_SLUG,
  MIGRATION_MINER_URL,
  pypiVersionSupported,
} from "./miner-assessment.js";

const INTENT_ID = "QUESTION_ANSWERING_GENERAL";

/** Execute merge accounting without wallet access, or assess eligible dependencies with durable payment evidence. */
const run = async (): Promise<void> => {
  let ledger: Awaited<ReturnType<typeof openLedger>> | undefined;
  try {
    const token = process.env.GITHUB_TOKEN ?? "";
    core.setSecret(token);
    if (!token) throw new Error("GITHUB_TOKEN is required");
    const repository = process.env.GITHUB_REPOSITORY ?? "";
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository))
      throw new Error("GITHUB_REPOSITORY must be owner/repo");
    const reconcileId = core.getInput("reconcile-attempt-id");
    if (reconcileId) {
      // Manual reconciliation: no wallet, no purchase; one row on the ledger.
      const txHash = core.getInput("reconcile-tx-hash");
      const amount = core.getInput("reconcile-amount-usdc");
      const reconciliation = {
        attemptId: reconcileId,
        outcome: core.getInput("reconcile-outcome") as ReconcileOutcome,
        note: core.getInput("reconcile-note"),
        actor: process.env.GITHUB_ACTOR ?? "",
        txHash: txHash || undefined,
        amountUsdc: amount ? Number(amount) : undefined,
      };
      checkReconciliation(reconciliation);
      await assertPublicRepository(repository, token);
      ledger = await openLedger(repository, token);
      await reconcileAttempt(ledger, reconciliation);
      core.setOutput("status", "success");
      return;
    }
    const mergePrNumber = core.getInput("merge-pr-number");
    if (
      process.env.GITHUB_EVENT_NAME === "pull_request_target" ||
      mergePrNumber
    ) {
      const number = mergePrNumber
        ? Number(mergePrNumber)
        : JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"))
            .pull_request.number;
      // Branches besides the default whose merges count, e.g. "release/*"; comma or newline separated.
      const mergeBranches = core
        .getInput("merge-branches")
        .split(/[,\n]/)
        .map((pattern) => pattern.trim())
        .filter(Boolean);
      if (mergeBranches.some((pattern) => !/^[\w./*-]+$/.test(pattern)))
        throw new Error(
          'merge-branches must be branch names or globs such as "release/*", separated by commas',
        );
      await assertPublicRepository(repository, token);
      ledger = await openLedger(repository, token);
      const merged = await fetchMergedPr(repository, number, token);
      const outcome = await recordMerge(
        ledger,
        repository,
        merged,
        mergeBranches,
      );
      if (outcome === "merged_outside_default_branch")
        core.notice(
          `PR #${number} merged into ${merged.base.ref}, not the default branch ${merged.base.repo.default_branch}${mergeBranches.length ? ` or merge-branches (${mergeBranches.join(", ")})` : ""}: recorded as closed, not counted in cost per merged PR`,
        );
      core.setOutput("status", "success");
      return;
    }
    const privateKey = process.env.TELEGRAPH_EVM_PRIVATE_KEY ?? "";
    core.setSecret(privateKey);
    if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey))
      throw new Error("Invalid TELEGRAPH_EVM_PRIVATE_KEY");
    const nodeUrl = core.getInput("node-url");
    if (new URL(nodeUrl).protocol !== "https:")
      throw new Error("node-url must use HTTPS");
    const maxPrice = Number(core.getInput("max-price-per-call-usdc"));
    const budget = Number(core.getInput("budget-cap-usdc"));
    if (
      ![maxPrice, budget].every(
        (amount) => Number.isFinite(amount) && amount > 0,
      )
    ) {
      throw new Error(
        "max-price-per-call-usdc and budget-cap-usdc must be positive finite numbers",
      );
    }
    // Off unless set: a cap on all purchases in the calendar month (UTC), across runs.
    const monthlyInput = core.getInput("monthly-budget-usdc");
    const monthlyCap = monthlyInput === "" ? null : Number(monthlyInput);
    if (
      monthlyCap !== null &&
      !(Number.isFinite(monthlyCap) && monthlyCap > 0)
    ) {
      throw new Error(
        "monthly-budget-usdc must be a positive finite number when set",
      );
    }
    // Off unless set: PRs open ready for review; "true" opens them as drafts instead.
    const draftInput = core.getInput("draft-prs");
    if (!["", "true", "false"].includes(draftInput)) {
      throw new Error('draft-prs must be "true" or "false" when set');
    }
    const draftPrs = draftInput === "true";
    // PRs per run for upgrades released on or before the cutoff: nothing is bought for them.
    const maxFreeInput = core.getInput("max-free-prs");
    const maxFreePrs = maxFreeInput === "" ? 5 : Number(maxFreeInput);
    if (!Number.isSafeInteger(maxFreePrs) || maxFreePrs < 0)
      throw new Error("max-free-prs must be a whole number, 0 to turn free PRs off");
    const preferredMinerId =
      core.getInput("preferred-miner-id") ||
      process.env.PREFERRED_MINER_ID ||
      null;
    if (preferredMinerId && !/^\d+$/.test(preferredMinerId))
      throw new Error("preferred-miner-id must be numeric");
    const chainId = Number(core.getInput("chain-id"));
    const usdcAddress = core.getInput("usdc-address");
    if (
      !Number.isSafeInteger(chainId) ||
      chainId <= 0 ||
      !/^0x[0-9a-fA-F]{40}$/.test(usdcAddress)
    ) {
      throw new Error("Invalid chain-id or usdc-address");
    }
    const cutoff = new Date(
      core.getInput("model-cutoff") || process.env.MODEL_CUTOFF || "",
    );
    if (!Number.isFinite(cutoff.getTime()))
      throw new Error("MODEL_CUTOFF or model-cutoff must be a valid date");
    await assertPublicRepository(repository, token);
    const scan = await scanRepository();
    const baseBranch = checkedOutBranch(scan.root);
    const baseSha = execFileSync(
      "git",
      ["-C", scan.root, "rev-parse", "HEAD"],
      { encoding: "utf8" },
    ).trim();
    for (const skipped of scan.skipped)
      core.warning(`${skipped.project}: ${skipped.package}: ${skipped.reason}`);
    core.setOutput("pull-requests", "[]");
    let registryFailures = 0;
    let skippedBeforeCutoff = 0;
    const freeUpgrades: {
      dependency: Dependency;
      targetVersion: string;
      releaseDate: string;
      notesUrl?: string;
    }[] = [];
    const cutoffDay = cutoff.toISOString().slice(0, 10);
    const candidates = await cutoffCandidates(
      scan.dependencies,
      cutoff,
      fetch,
      (dependency, error) => {
        registryFailures++;
        core.warning(
          `${dependency.package}: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
      (dependency, targetVersion, releaseDate, notesUrl) => {
        skippedBeforeCutoff++;
        core.info(
          `${dependency.package} ${dependency.currentVersion} → ${targetVersion}: released ${releaseDate?.slice(0, 10) ?? "on an unknown date"}, not after the model cutoff ${cutoffDay}; skipped, no purchase`,
        );
        // Only a known release date on or before the cutoff is within the model's knowledge.
        if (releaseDate && Date.parse(releaseDate) <= cutoff.getTime())
          freeUpgrades.push({ dependency, targetVersion, releaseDate, notesUrl });
      },
    );
    if (skippedBeforeCutoff)
      core.notice(
        `${skippedBeforeCutoff} newer release${skippedBeforeCutoff === 1 ? "" : "s"} not after the model cutoff ${cutoffDay}: skipped without purchase (listed in the log)`,
      );
    const urls = new Set<string>();
    const failures: string[] = [];
    core.setOutput("has-findings", "false");
    if (freeUpgrades.length && maxFreePrs > 0) {
      ledger = await openLedger(repository, token);
      const ledgerRows = readFileSync(join(ledger.directory, LEDGER_FILE), "utf8")
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line));
      let opened = 0;
      for (const free of freeUpgrades) {
        if (opened >= maxFreePrs) {
          core.info(`max-free-prs (${maxFreePrs}) reached; remaining pre-cutoff upgrades wait for a later run`);
          break;
        }
        const { dependency, targetVersion } = free;
        // An upgrade already proposed (open, merged or closed) is not proposed again, nor counted.
        if (
          ledgerRows.some(
            (row) =>
              row.kind === "proposal" &&
              row.repo === repository &&
              row.package === dependency.package &&
              row.source === dependency.source &&
              row.currentVersion === dependency.currentVersion &&
              row.targetVersion === targetVersion,
          )
        )
          continue;
        try {
          checkPackageManager(scan.root, dependency);
        } catch (error) {
          core.warning(
            `${dependency.package}: ${error instanceof Error ? error.message : String(error)}; skipped, no free PR opened`,
          );
          continue;
        }
        try {
          const { url, finding } = await applyFreeUpgrade({
            root: scan.root,
            repository,
            baseBranch,
            baseSha,
            token,
            ...free,
            cutoff: cutoffDay,
            draft: draftPrs,
            onWarning: (message) => core.warning(message),
          });
          opened++;
          urls.add(url);
          const prNumber = Number(/\/pull\/(\d+)$/.exec(url)?.[1]);
          if (!Number.isSafeInteger(prNumber) || prNumber <= 0)
            throw new Error(`Cannot read the PR number from ${url}`);
          await recordProposal(ledger, {
            repo: repository,
            prNumber,
            prUrl: url,
            free: true,
            ecosystem: finding.ecosystem,
            package: finding.package,
            source: finding.source,
            currentVersion: finding.currentVersion,
            targetVersion: finding.targetVersion,
          });
        } catch (error) {
          if (error instanceof UpdatePreparationError) {
            core.warning(`${dependency.package}: ${error.message}; no free PR opened`);
            continue;
          }
          failures.push(
            `${dependency.package}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      core.setOutput("has-findings", String(urls.size > 0));
      core.setOutput("pull-requests", JSON.stringify([...urls]));
    }
    core.setOutput(
      "message",
      registryFailures
        ? `${registryFailures} registry lookups failed; ${candidates.length} verified candidates remain`
        : "No eligible post-cutoff upgrades; no purchase made",
    );
    if (candidates.length) {
      core.setOutput("message", "Preparing eligible assessments");
      if (preferredMinerId === "0") {
        const message = `Skipped: preferred miner ${preferredMinerId} is a placeholder; no purchase made`;
        core.notice(message);
        core.setOutput("message", message);
        if (registryFailures)
          failures.push(
            `Registry lookups failed for ${registryFailures} dependencies`,
          );
        if (failures.length)
          throw new Error(`Assessment run failed: ${failures.join("; ")}`);
        core.setOutput("status", "success");
        return;
      }
      const provenance = readModelProvenance(process.env, cutoff);
      ledger ??= await openLedger(repository, token);
      // Telegraph renumbered every miner in Dec 2026 (our 7314 became 5083), so our miner is looked up by slug
      // and URL on each run; 7314, the default in every existing workflow, means "our miner" whatever its id now.
      let migrationMinerId: string | null = null;
      try {
        migrationMinerId = await findMinerId(nodeUrl, INTENT_ID, MIGRATION_MINER_SLUG, MIGRATION_MINER_URL);
        if (!migrationMinerId)
          core.warning(
            `Package Release Intelligence (${MIGRATION_MINER_SLUG}) is not listed as an active ${INTENT_ID} miner; buying from ranked miners instead`,
          );
      } catch (error) {
        core.warning(
          `Could not look up Package Release Intelligence (${error instanceof Error ? error.message : String(error)}); buying from ranked miners instead`,
        );
      }
      const preferredForRun =
        preferredMinerId === MIGRATION_MINER_ID && migrationMinerId ? migrationMinerId : preferredMinerId;
      const asksOurMinerFirst = migrationMinerId !== null && preferredForRun === migrationMinerId;
      const client = new IntelligenceClient({
        nodeUrl,
        evmPrivateKey: privateKey as `0x${string}`,
        chainId,
        usdcAddress,
        preferredMinerId: preferredForRun,
        maxPricePerCallUsdc: maxPrice,
        budgetCapUsdc: budget,
      });
      for (const dependency of candidates) {
        try {
          checkPackageManager(scan.root, dependency);
        } catch (error) {
          core.warning(
            `${dependency.package}: ${error instanceof Error ? error.message : String(error)}; skipped, no purchase made`,
          );
          continue;
        }
        // Our miner orders only a subset of PyPI versions (FR-003): outside it nothing is bought from it.
        if (
          asksOurMinerFirst &&
          dependency.ecosystem === "PyPI" &&
          ![dependency.currentVersion, dependency.targetVersion!].every(pypiVersionSupported)
        ) {
          core.warning(
            `${dependency.package}: ${dependency.currentVersion} → ${dependency.targetVersion} uses a PyPI version form our miner does not answer (epochs, post, dev and local releases, four or more release parts); skipped, no purchase made`,
          );
          continue;
        }
        // The target is known before paying, so an upgrade the package manager refuses (react-dom 19
        // while the repository is on react 18) is skipped for free instead of bought and then failed.
        try {
          await checkUpgradeInstallable(scan.root, dependency);
        } catch (error) {
          const message = `${dependency.package}: ${error instanceof Error ? error.message : String(error)}`;
          // Only a refusal by the package manager is a skip; an outage or a bug fails the run, unpaid.
          if (error instanceof UpdatePreparationError) core.warning(`${message}; skipped, no purchase made`);
          else failures.push(`${message}; no purchase made`);
          continue;
        }
        let purchase: Awaited<ReturnType<typeof purchaseAssessment>>;
        try {
          purchase = await purchaseAssessment({
            ledger,
            migrationMinerId,
            repository,
            baseSha,
            dependency,
            client,
            provenance,
            intent: INTENT_ID,
            query: assessmentPrompt([dependency]),
            monthlyBudget:
              monthlyCap === null
                ? undefined
                : { capUsdc: monthlyCap, worstCaseUsdc: maxPrice },
            onPurchase: (paid) => {
              core.setOutput("message", JSON.stringify(paid));
              if (
                !paid.receiptHash ||
                !paid.signalHash ||
                (paid.rail !== "escrow" && !paid.txHash)
              ) {
                core.warning(
                  `${dependency.package}: paid evidence is incomplete; reconcile missing hashes from the node or wallet`,
                );
              }
            },
          });
        } catch (error) {
          // A failed payment (an empty escrow balance, an ambiguous attempt) stops buying for this
          // run, but failures already collected, such as a PR GitHub refused to open, are still reported.
          failures.push(
            `${dependency.package}: ${error instanceof Error ? error.message : String(error)}`,
          );
          break;
        }
        // An earlier run already reported this saved answer as unusable; failing every later run on it again
        // only hides new problems. A newer target version is a new assessment and is bought again.
        if (purchase.savedResultStatus === "unusable") {
          core.warning(
            `${dependency.package}: the saved answer for ${dependency.targetVersion} was marked unusable in an earlier run; skipped, no purchase made`,
          );
          continue;
        }
        try {
          await applyAssessment({
            root: scan.root,
            migrationMinerId,
            repository,
            baseBranch,
            baseSha,
            token,
            dependencies: [dependency],
            purchase,
            draft: draftPrs,
            onPublished: (published) => {
              for (const url of published) urls.add(url);
              core.setOutput("has-findings", String(urls.size > 0));
              core.setOutput("pull-requests", JSON.stringify([...urls]));
            },
            onProposal: async (url, finding) => {
              const prNumber = Number(/\/pull\/(\d+)$/.exec(url)?.[1]);
              if (!Number.isSafeInteger(prNumber) || prNumber <= 0)
                throw new Error(`Cannot read the PR number from ${url}`);
              await recordProposal(ledger!, {
                repo: repository,
                prNumber,
                prUrl: url,
                assessmentId: purchase.assessmentId,
                attemptId: purchase.attemptId,
                receiptHash: purchase.receiptHash,
                ecosystem: finding.ecosystem,
                package: finding.package,
                source: finding.source,
                currentVersion: finding.currentVersion,
                targetVersion: finding.targetVersion,
              });
            },
          });
        } catch (error) {
          if (
            error instanceof InvalidAssessmentError ||
            error instanceof NotFoundAssessmentError
          ) {
            await markAssessmentResult(
              ledger,
              purchase.attemptId,
              error instanceof NotFoundAssessmentError
                ? "not_found"
                : "unusable",
              error.message,
            );
            if (error instanceof NotFoundAssessmentError) {
              core.notice(`${dependency.package}: ${error.message}`);
              continue;
            }
          }
          // The answer is fine; the upgrade just can't be made on its own yet. It is reused, not
          // bought again, once the repository's dependencies allow it.
          if (error instanceof UpdatePreparationError) {
            core.warning(`${dependency.package}: ${error.message}; the paid answer is kept for a later run`);
            continue;
          }
          failures.push(
            `${dependency.package}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      core.setOutput("has-findings", String(urls.size > 0));
      core.setOutput("pull-requests", JSON.stringify([...urls]));
    }
    for (const url of urls) core.info(`Dependency pull request: ${url}`);
    if (ledger) core.notice(`Spend dashboard: ${dashboardLink(repository)}`);
    if (registryFailures)
      failures.push(
        `Registry lookups failed for ${registryFailures} dependencies`,
      );
    if (failures.length)
      throw new Error(`Assessment run failed: ${failures.join("; ")}`);
    core.setOutput("status", "success");
  } catch (error: unknown) {
    core.setOutput("status", "failed");
    core.setFailed(error instanceof Error ? error.message : String(error));
  } finally {
    if (ledger) rmSync(ledger.directory, { recursive: true, force: true });
  }
};

void run();
