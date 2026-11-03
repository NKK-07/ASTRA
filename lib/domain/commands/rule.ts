// The priority rule (docs/plan.md 3.6, M4-01). The range authority saves a new version; versions are append-only, so a
// past allocation run keeps the rule it used. Version 1 (the defaults) is made at facility registration.
import { validateRule, type PriorityWeights } from "../../core/scheduler";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { assertOwnFacilityCap } from "../permissions";
import { actorStamp } from "../stamp";
import type { PriorityRule } from "../types";
import type { Command } from "./types";

export const MAX_RULE_NOTE = 200;
export const RULE_UNCHANGED_MESSAGE = "Nothing changed from the rule in force. Change a weight, the cap or batching first.";

export interface SaveRuleVersionInput {
  weights: PriorityWeights;
  /** Most placements one firm can get in a window; null = no cap. */
  perFirmCap: number | null;
  batching: boolean;
  /** Optional words about why; shown in the version history. */
  note?: string;
}

/** The newest version of a facility's rule, or undefined when it has none. */
export function latestRule(rules: PriorityRule[], facilityId: string): PriorityRule | undefined {
  let best: PriorityRule | undefined;
  for (const r of rules) if (r.facilityId === facilityId && (!best || r.version > best.version)) best = r;
  return best;
}

/**
 * The range authority saves version n+1 of the facility's priority rule. Weights are whole numbers 0 to 100 (days per
 * waiting point 1 to 30), the cap is empty or 1 to 50. Saving the same values again is refused.
 */
export const saveRuleVersion: Command<SaveRuleVersionInput, { version: number }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_rule");
  const current = latestRule(db.priorityRules, facility.id);
  const version = (current?.version ?? 0) + 1;

  const w = (input?.weights ?? {}) as Partial<PriorityWeights>;
  const weights: PriorityWeights = {
    milestone: w.milestone as number, waitingMax: w.waitingMax as number, waitingDaysPerPoint: w.waitingDaysPerPoint as number,
    funded: w.funded as number, firstTime: w.firstTime as number, retest: w.retest as number
  };
  const perFirmCap = input?.perFirmCap === undefined ? null : input.perFirmCap;
  const batching = input?.batching as boolean;
  const problems = validateRule({ version, weights, perFirmCap, batching });
  if (problems.length) throw new DomainError("invalid", problems.join(". "));
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > MAX_RULE_NOTE) throw new DomainError("invalid", `The note can be at most ${MAX_RULE_NOTE} characters.`);

  if (current && JSON.stringify(current.weights) === JSON.stringify(weights) && current.perFirmCap === perFirmCap && current.batching === batching) {
    throw new DomainError("conflict", RULE_UNCHANGED_MESSAGE);
  }

  db.priorityRules.push({ facilityId: facility.id, version, weights, perFirmCap, batching, note, createdAt: ctx.now, createdBy: actorStamp(db, ctx.actor!) });
  appendAudit(db, ctx, "rule.versioned", { kind: "rule", id: facility.id }, { version }, { facilityId: facility.id });
  return { version };
};
