// The slot scheduler: pure, deterministic, no English strings in its result.
// The priority weights and the four-field batching key are AstraTest defaults, not SOP text;
// the range authority can change the weights (a PriorityRule version), see lib/domain.
import { daysBetween } from "./dates";

export type Id = string;
export type ISODate = string;
export type ISODateTime = string;

export interface PriorityWeights {
  milestone: number;              // points when the milestone claim was accepted
  waitingMax: number;             // cap on waiting points
  waitingDaysPerPoint: number;    // one waiting point per this many days
  funded: number;                 // funded scheme
  firstTime: number;              // first time at this facility
  retest: number;                 // re-test (not used in P0)
}

export interface AllocRequestInput {
  id: Id; firmId: Id;
  trialHours: number; setupHours: number;
  batch: { family: string; calibre: string; instrumentation: string; safetyTemplate: string };
  factors: { milestoneAccepted: boolean; funded: boolean; firstTime: boolean; retest: boolean; waitingSince: ISODate };
  createdAt: ISODateTime;
}
export interface PriorityBreakdown { total: number; milestone: number; waiting: number; funded: number; firstTime: number; retest: number; waitingDays: number }
export interface AllocationResult {
  placements: { requestId: Id; day: number; batchKey: string; batchLetter?: string; sharedSetup: boolean; priority: PriorityBreakdown }[];
  waitlist: { requestId: Id; priority: PriorityBreakdown; reason: "no_capacity" | "per_firm_cap" }[];
  withoutBatching: number; withBatching: number;
  ruleVersion: number; asOf: ISODate;
}

export const DEFAULT_WEIGHTS: PriorityWeights = { milestone: 40, waitingMax: 30, waitingDaysPerPoint: 3, funded: 20, firstTime: 10, retest: 0 };

export interface RuleInput { version: number; weights: PriorityWeights; perFirmCap: number | null; batching: boolean }

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Returns a list of problems; empty means the rule is valid. */
export function validateRule(r: RuleInput): string[] {
  const errors: string[] = [];
  if (!isInt(r.version) || r.version < 1) errors.push("Rule version must be a whole number from 1");
  const w = r.weights;
  const points: [keyof PriorityWeights, string][] = [
    ["milestone", "Milestone"], ["waitingMax", "Waiting (maximum)"], ["funded", "Funded scheme"], ["firstTime", "First time at this facility"], ["retest", "Re-test"]
  ];
  for (const [k, label] of points) {
    if (!isInt(w?.[k]) || w[k] < 0 || w[k] > 100) errors.push(`${label} must be a whole number from 0 to 100`);
  }
  if (!isInt(w?.waitingDaysPerPoint) || w.waitingDaysPerPoint < 1 || w.waitingDaysPerPoint > 30) errors.push("Days per waiting point must be a whole number from 1 to 30");
  if (r.perFirmCap !== null && (!isInt(r.perFirmCap) || r.perFirmCap < 1 || r.perFirmCap > 50)) errors.push("Per-firm cap must be empty or a whole number from 1 to 50");
  if (typeof r.batching !== "boolean") errors.push("Batching must be on or off");
  return errors;
}

export function priorityOf(r: AllocRequestInput, rule: RuleInput, asOf: ISODate): PriorityBreakdown {
  const w = rule.weights;
  const waitingDays = Math.max(0, daysBetween(r.factors.waitingSince, asOf));
  const waiting = Math.min(w.waitingMax, Math.floor(waitingDays / w.waitingDaysPerPoint));
  const milestone = r.factors.milestoneAccepted ? w.milestone : 0;
  const funded = r.factors.funded ? w.funded : 0;
  const firstTime = r.factors.firstTime ? w.firstTime : 0;
  const retest = r.factors.retest ? w.retest : 0;
  return { total: milestone + waiting + funded + firstTime + retest, milestone, waiting, funded, firstTime, retest, waitingDays };
}

/** Trials share a set-up only when all four batch fields match. With batching off every request is alone. */
export function batchKeyOf(r: AllocRequestInput, rule: RuleInput): string {
  if (!rule.batching) return `solo:${r.id}`;
  const b = r.batch;
  return JSON.stringify([b.family, b.calibre, b.instrumentation, b.safetyTemplate]); // not joined with a separator: ("a|b","c") and ("a","b|c") must differ
}

const minutes = (hours: number) => Math.round(hours * 60);

/**
 * Deterministic allocation for one reserved window. All arithmetic is in whole minutes.
 *
 *  1. Score each request with the rule and sort: total desc, waitingSince asc, createdAt asc, id asc.
 *  2. Group requests into batches by batch key; batches are ranked by their best member.
 *  3. Place requests batch by batch. A request goes on a day that already hosts its batch if
 *     the day has room for its trial plus any extra set-up (a day is charged the longest set-up
 *     among the batch's trials, once). Otherwise it opens a set-up on the day with the most
 *     time left that fits set-up plus trial. Otherwise it is waitlisted (no_capacity).
 *  4. The per-firm cap counts placements: a firm that already holds its cap is waitlisted
 *     (per_firm_cap) instead.
 */
export function allocate(
  w: { days: ISODate[]; dayHours: number },
  reqs: AllocRequestInput[],
  rule: RuleInput,
  asOf: ISODate,
  excluded: Id[] = []
): AllocationResult {
  const skip = new Set(excluded);
  const pool = reqs.filter((r) => !skip.has(r.id));
  const scored = pool.map((r) => ({ r, p: priorityOf(r, rule, asOf), key: batchKeyOf(r, rule) }));
  scored.sort((a, b) =>
    b.p.total - a.p.total ||
    cmp(a.r.factors.waitingSince, b.r.factors.waitingSince) ||
    cmp(a.r.createdAt, b.r.createdAt) ||
    cmp(a.r.id, b.r.id)
  );

  // batches, ranked by best member (first appearance in the sorted list)
  const batches = new Map<string, typeof scored>();
  for (const s of scored) {
    const list = batches.get(s.key);
    if (list) list.push(s);
    else batches.set(s.key, [s]);
  }

  const dayMinutes = minutes(w.dayHours);
  const left = w.days.map(() => dayMinutes);
  const daySetup = w.days.map(() => new Map<string, number>()); // batch key -> set-up minutes charged on that day
  const firmPlaced = new Map<Id, number>();
  const placements: AllocationResult["placements"] = [];
  const waitlist: AllocationResult["waitlist"] = [];

  for (const [key, members] of batches) {
    for (const { r, p } of members) {
      if (rule.perFirmCap !== null && (firmPlaced.get(r.firmId) ?? 0) >= rule.perFirmCap) {
        waitlist.push({ requestId: r.id, priority: p, reason: "per_firm_cap" });
        continue;
      }
      const trial = minutes(r.trialHours);
      const setup = minutes(r.setupHours);

      let day = -1;
      let shared = false;
      for (let i = 0; i < left.length; i++) {
        const charged = daySetup[i].get(key);
        if (charged !== undefined && left[i] >= trial + Math.max(0, setup - charged)) { day = i; shared = true; break; }
      }
      if (day < 0) {
        for (let i = 0; i < left.length; i++) {
          if (left[i] >= setup + trial && (day < 0 || left[i] > left[day])) day = i;
        }
      }
      if (day < 0) {
        waitlist.push({ requestId: r.id, priority: p, reason: "no_capacity" });
        continue;
      }
      if (shared) {
        const charged = daySetup[day].get(key) as number;
        left[day] -= trial + Math.max(0, setup - charged);
        daySetup[day].set(key, Math.max(charged, setup));
      } else {
        left[day] -= setup + trial;
        daySetup[day].set(key, setup);
      }
      firmPlaced.set(r.firmId, (firmPlaced.get(r.firmId) ?? 0) + 1);
      placements.push({ requestId: r.id, day, batchKey: key, sharedSetup: shared, priority: p });
    }
  }

  // letters A, B, ... for batches with more than one placed member, in the order batches were processed
  const placedPerBatch = new Map<string, number>();
  for (const p of placements) placedPerBatch.set(p.batchKey, (placedPerBatch.get(p.batchKey) ?? 0) + 1);
  const letters = new Map<string, string>();
  for (const key of batches.keys()) {
    if ((placedPerBatch.get(key) ?? 0) > 1) letters.set(key, String.fromCharCode(65 + letters.size));
  }
  for (const p of placements) {
    const letter = letters.get(p.batchKey);
    if (letter) p.batchLetter = letter;
  }

  // waitlist in global priority order
  const rank = new Map(scored.map((s, i) => [s.r.id, i]));
  waitlist.sort((a, b) => (rank.get(a.requestId) as number) - (rank.get(b.requestId) as number));

  return {
    placements,
    waitlist,
    withoutBatching: countWithoutBatching(scored.map((s) => s.r), w.days.length, dayMinutes, rule.perFirmCap),
    withBatching: placements.length,
    ruleVersion: rule.version,
    asOf
  };
}

function cmp(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Trials that fit if every trial needed its own set-up (today's practice), in the same priority order. */
function countWithoutBatching(sorted: AllocRequestInput[], dayCount: number, dayMinutes: number, cap: number | null): number {
  const left = Array.from({ length: dayCount }, () => dayMinutes);
  const firmPlaced = new Map<Id, number>();
  let n = 0;
  for (const r of sorted) {
    if (cap !== null && (firmPlaced.get(r.firmId) ?? 0) >= cap) continue;
    const need = minutes(r.setupHours) + minutes(r.trialHours);
    let day = -1;
    for (let i = 0; i < left.length; i++) if (left[i] >= need && (day < 0 || left[i] > left[day])) day = i;
    if (day < 0) continue;
    left[day] -= need;
    firmPlaced.set(r.firmId, (firmPlaced.get(r.firmId) ?? 0) + 1);
    n++;
  }
  return n;
}
