// What the rule page's preview shows (docs/plan.md M4-07). Pure. For each open or closed window of the facility, the
// queue under the rule in force and under the weights being edited, with the places each would get. Nothing is saved.
import { allocate, priorityOf, validateRule, type AllocRequestInput, type RuleInput } from "../../core/scheduler";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, Id, ISODate, ReservedWindow, WindowStatus } from "../types";
import { allocInputs, bumpedIds, ruleInput } from "./allocation";
import { ruleInForce } from "./rule";
import { positionChange, queueOrder, type PositionChange } from "./schedule";

/** Windows whose queue can still change with the rule: open for requests, or closed and waiting for a run. */
const PREVIEW_STATUSES: WindowStatus[] = ["open", "closed"];

export interface PreviewRow {
  requestId: Id;
  /** Place in the queue under the edited rule, 1-based. */
  position: number;
  pointsNow: number;
  pointsEdited: number;
  change: PositionChange;
  /** "Day 2", "Waitlist 1" under the rule in force and under the edited rule. */
  placeNow: string;
  placeEdited: string;
}

/**
 * Compares two rules on one window's requests. Bumped requests (`excluded`) are left out, as the allocation leaves them out.
 * Rows come in the order of the edited rule.
 */
export function previewRows(
  win: { days: ISODate[]; dayHours: number }, inputs: AllocRequestInput[], excluded: Id[], asOf: ISODate, current: RuleInput, edited: RuleInput
): PreviewRow[] {
  const skip = new Set(excluded);
  const pool = inputs.filter((r) => !skip.has(r.id));
  const before = queueOrder(pool, current, asOf);
  const after = queueOrder(pool, edited, asOf);
  const byId = new Map(pool.map((r) => [r.id, r]));
  const placeOf = (rule: RuleInput): Map<Id, string> => {
    const res = allocate(win, pool, rule, asOf);
    const out = new Map<Id, string>();
    for (const p of res.placements) out.set(p.requestId, `Day ${p.day + 1}`);
    res.waitlist.forEach((w, i) => out.set(w.requestId, `Waitlist ${i + 1}`));
    return out;
  };
  const now = placeOf(current);
  const next = placeOf(edited);
  return after.map((id, i) => {
    const r = byId.get(id) as AllocRequestInput;
    return {
      requestId: id, position: i + 1,
      pointsNow: priorityOf(r, current, asOf).total, pointsEdited: priorityOf(r, edited, asOf).total,
      change: positionChange(before, after, id),
      placeNow: now.get(id) ?? "", placeEdited: next.get(id) ?? ""
    };
  });
}

export interface PreviewWindow {
  windowId: Id;
  status: WindowStatus;
  days: ISODate[];
  closesOn: ISODate;
  rows: (PreviewRow & { item: string })[];
}
export interface RulePreview {
  /** The edited weights pass the same checks as saving; when false there is nothing to preview. */
  valid: boolean;
  /** The version in force, which the preview compares against. */
  currentVersion: number;
  windows: PreviewWindow[];
}

/** The preview for the facility the person acts for; null when they act for anything else or the facility has no rule. */
export function rulePreview(db: Db, actor: ActorRef | null, edited: RuleInput): RulePreview | null {
  if (!actor?.orgId) return null;
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === actor.orgId);
  const rule = facility ? ruleInForce(db, facility.id) : undefined;
  if (!facility || !rule) return null;
  if (validateRule(edited).length > 0) return { valid: false, currentVersion: rule.version, windows: [] };

  const current = ruleInput(rule);
  const name = (id: Id): string => db.orgs.find((o) => o.id === id)?.name ?? id;
  const windows = db.windows
    .filter((w: ReservedWindow) => w.facilityId === facility.id && PREVIEW_STATUSES.includes(w.status))
    .sort((a, b) => (a.days[0] ?? "").localeCompare(b.days[0] ?? "") || a.id.localeCompare(b.id))
    .map((win): PreviewWindow => {
      const rows = previewRows(win, allocInputs(db, win), bumpedIds(win), win.closesOn, current, edited).map((row) => {
        const sr = db.slotRequests.find((r) => r.id === row.requestId);
        const product = sr ? db.products.find((p) => p.id === sr.productId)?.name ?? "" : "";
        const test = sr ? db.facilityTests.find((t) => t.id === sr.testId)?.name ?? "" : "";
        return { ...row, item: [sr ? name(sr.firmId) : row.requestId, product, test, sr?.calibre ?? ""].filter(Boolean).join(" · ") };
      });
      return { windowId: win.id, status: win.status, days: win.days, closesOn: win.closesOn, rows };
    });
  return { valid: true, currentVersion: rule.version, windows };
}
