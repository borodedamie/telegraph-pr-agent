// Outcome and confidence (data-model.md): decided from what happened, never hardcoded.
import type { Answer, ChangeItem, Coverage, Outcome, Security } from "./types.js";

export type OutcomeState =
  | { stage: "parse"; kind: "needs_clarification" | "out_of_scope" }
  | { stage: "resolve"; kind: "unknown_package" | "needs_clarification" | "version_missing" | "unsupported_version" }
  | { stage: "upstream_unavailable" }
  /** `materialRead`: some release text was read, even if a release was later uncovered because the model could not fit it. */
  | { stage: "retrieved"; coverage: Coverage; optionalSourceFailed: boolean; materialRead: boolean };

export function selectOutcome(state: OutcomeState): Outcome {
  switch (state.stage) {
    case "parse":
      return state.kind;
    case "resolve":
      if (state.kind === "unknown_package" || state.kind === "unsupported_version") return "out_of_scope";
      if (state.kind === "version_missing") return "not_found";
      return "needs_clarification";
    case "upstream_unavailable":
      return "temporarily_unavailable";
    case "retrieved":
      // Found means at least one release between A and B had material to read. A release the model could not fit
      // is listed as not covered (budget), but its material was read: vite 6.0.0's notes on 5 Nov.
      return state.coverage.covered.length > 0 || state.materialRead ? "found" : "not_found";
  }
}

export function confidence(
  answer: Pick<Answer, "outcome" | "coverage"> & { changes: ChangeItem[]; security: Pick<Security, "status"> },
  optionalSourceFailed = false,
  /** Some release text was not read: the model pass did not run, or a release only points to a guide. */
  textUnread = false
): number {
  let value: number;
  switch (answer.outcome) {
    case "found": {
      if (!answer.coverage?.complete) value = 0.5;
      else if (answer.changes.every((c) => c.evidenceType === "documented")) value = 0.9;
      else value = 0.7;
      // With release text left unread, an empty or short list proves little.
      if (textUnread) value = Math.min(value, 0.5);
      break;
    }
    case "not_found":
      value = optionalSourceFailed ? 0.6 : 0.8;
      break;
    case "needs_clarification":
    case "out_of_scope":
      return 0.9;
    case "temporarily_unavailable":
      return 0;
  }
  // not_checked: both versions were never resolved, so there was nothing to check; only a failed check costs confidence.
  if (answer.security.status !== "complete" && answer.security.status !== "not_checked") value -= 0.1;
  return Math.round(value * 100) / 100;
}
