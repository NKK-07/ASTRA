// What the priority-rule page shows (docs/plan.md M4-01, 3.6). Pure.
import { DEFAULT_WEIGHTS, type PriorityWeights } from "../../core/scheduler";
import { activeRoles } from "../permissions";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, Id, PriorityRule } from "../types";

export const DEFAULTS_TAG = "AstraTest defaults, not SOP";

/** One factor of the rule in words, with its points. `points` is the number the plan's sentences show. */
export interface RuleLine { key: "milestone" | "waiting" | "funded" | "firstTime"; label: string; sentence: string }

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The factors of a rule, each with what it means ("Milestone accepted by the range: +40 points"). */
export function ruleLines(w: PriorityWeights): RuleLine[] {
  return [
    { key: "milestone", label: "Milestone accepted by the range", sentence: `Milestone accepted by the range: +${plural(w.milestone, "point")}` },
    {
      key: "waiting", label: "Waiting since approval",
      sentence: `Waiting since approval: +1 point per ${plural(w.waitingDaysPerPoint, "day")}, up to ${w.waitingMax}`
    },
    { key: "funded", label: "Funded scheme", sentence: `Funded scheme: +${plural(w.funded, "point")}` },
    { key: "firstTime", label: "First time at this facility", sentence: `First time at this facility: +${plural(w.firstTime, "point")}` }
  ];
}

/** Rule text for the cap and batching, shown with the weights. */
export function ruleExtras(rule: Pick<PriorityRule, "perFirmCap" | "batching">): string[] {
  return [
    rule.perFirmCap === null ? "No cap on placements per firm" : `At most ${plural(rule.perFirmCap, "placement")} per firm in a window`,
    rule.batching ? "Trials that match share one set-up" : "Every trial has its own set-up"
  ];
}

/** True when a rule equals the shipped defaults (so the “AstraTest defaults, not SOP” tag applies). */
export function isDefaultRule(rule: Pick<PriorityRule, "weights" | "perFirmCap" | "batching">): boolean {
  const keys = Object.keys(DEFAULT_WEIGHTS) as (keyof PriorityWeights)[];
  return keys.every((k) => rule.weights[k] === DEFAULT_WEIGHTS[k]) && rule.perFirmCap === null && rule.batching === true;
}

/** All versions of a facility's rule, newest first. */
export function ruleVersions(db: Db, facilityId: Id): PriorityRule[] {
  return db.priorityRules.filter((r) => r.facilityId === facilityId).sort((a, b) => b.version - a.version);
}
export const ruleInForce = (db: Db, facilityId: Id): PriorityRule | undefined => ruleVersions(db, facilityId)[0];
export const ruleVersion = (db: Db, facilityId: Id, version: number): PriorityRule | undefined =>
  db.priorityRules.find((r) => r.facilityId === facilityId && r.version === version);

export interface RuleVersionRow {
  version: number; rule: PriorityRule; inForce: boolean; isDefault: boolean;
  /** Who saved it; null for version 1, made by the platform at registration. */
  by: string | null;
  lines: string[];
}
export interface RulePage {
  facility: FacilityOrg;
  /** The person can save a new version (confirmed range authority at this facility). */
  canEdit: boolean;
  pendingRangeAuthority: boolean;
  current: RuleVersionRow;
  history: RuleVersionRow[];
}

/** The /facility/rule page for the person acting for a facility; null when they act for anything else. */
export function rulePage(db: Db, actor: ActorRef | null): RulePage | null {
  if (!actor?.orgId) return null;
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === actor.orgId);
  if (!facility) return null;
  const versions = ruleVersions(db, facility.id);
  if (versions.length === 0) return null;
  const roles = activeRoles(db, actor.accountId, facility.id);
  const member = db.memberships.find((m) => m.accountId === actor.accountId && m.orgId === facility.id);
  const row = (rule: PriorityRule, i: number): RuleVersionRow => ({
    version: rule.version, rule, inForce: i === 0, isDefault: isDefaultRule(rule), by: rule.createdBy ? rule.createdBy.name : null,
    lines: [...ruleLines(rule.weights).map((l) => l.sentence), ...ruleExtras(rule)]
  });
  const history = versions.map(row);
  return {
    facility,
    canEdit: facility.facilityKind === "proof_range" && roles.includes("range_authority"),
    pendingRangeAuthority: !!member?.grants.some((g) => g.role === "range_authority" && g.status === "pending_confirmation") && !roles.includes("range_authority"),
    current: history[0], history
  };
}
