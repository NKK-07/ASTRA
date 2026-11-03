// A window's queue as each viewer may see it (docs/plan.md 4.4, M4-06). Pure. Staff, platform and oversight see names;
// a firm sees its own requests in full and every other firm as "Firm n · family · calibre" with no ids, no product and
// no firm name. Before the allocation is published the order is provisional (priority only); after, each row also says
// where it was placed or its waitlist position. The queue is kept out of views/windows.ts, which another task owns.
import { priorityOf, type PriorityBreakdown } from "../../core/scheduler";
import { firmPseudonyms, isOwnFirm, mayNameFirmsAt } from "../redact";
import type { ActorRef } from "../stamp";
import type { Db, Id, ISODate, PriorityRule, ReservedWindow } from "../types";
import { allocInputs, bumpedIds, ruleInput } from "./allocation";
import { ruleInForce, ruleVersion } from "./rule";
import { windowViewerKind, type WindowViewer } from "./windows";

export interface QueueRow {
  /** A key that exists only in this view, so no request id reaches another firm. */
  key: string;
  own: boolean;
  position: number;
  /** "You", "Firm 2", or the firm's name for staff. */
  who: string;
  /** Own rows and staff: "Product · Test · calibre". Other firms: "family · calibre". */
  what: string;
  priority: PriorityBreakdown;
  /** "Provisional", "Day 2 (13 Jan) · batch A", "Waitlist 1", "Bumped". */
  status: string;
  /** Why: waitlist reason, shared set-up, or the bump reason (own rows and staff only). */
  reason: string;
  /** The request id; set only for staff, oversight and the firm's own rows. */
  requestId?: Id;
}
export interface QueueConfirmation { requestKey: string; text: string; waitlisted: boolean }
export interface QueueView {
  window: ReservedWindow;
  viewer: WindowViewer;
  /** "provisional" until the allocation is published. */
  mode: "provisional" | "final";
  rule: PriorityRule | undefined;
  rows: QueueRow[];
  /** Firms only, once published: one line per own request. */
  confirmations: QueueConfirmation[];
  /** The firm is looking at pseudonyms (show the "Firm 1, Firm 2 …" note). */
  pseudonymised: boolean;
}

export const PROVISIONAL_NOTE = "Provisional order. Final places are set when the range authority publishes the allocation.";
export const PSEUDONYM_NOTE = "Other firms are shown as Firm 1, Firm 2 … to protect their identity.";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** "13 Jan 2027" without the client formatter, which domain code may not import. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDate = (d: ISODate): string => {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

const hours = (n: number): string => `${Math.round(n * 100) / 100}`;

/** The waitlist reason in words. */
function waitReason(reason: "no_capacity" | "per_firm_cap", need: number, cap: number | null): string {
  return reason === "per_firm_cap" ? `Per-firm cap of ${cap ?? "?"} reached` : `No day has ${hours(need)} h left after higher-priority set-ups`;
}

/** The queue of one window for the person looking; null when the window does not exist or they may not see it. */
export function queueView(db: Db, viewer: ActorRef | null, windowId: Id): QueueView | null {
  const win = db.windows.find((w) => w.id === windowId);
  if (!win) return null;
  const kind = windowViewerKind(db, viewer, win);
  if (!kind) return null;
  const names = mayNameFirmsAt(db, viewer, win.facilityId);
  const published = win.publishedProposalNo !== undefined ? win.proposals.find((p) => p.no === win.publishedProposalNo) : undefined;
  const rule = (published ? ruleVersion(db, win.facilityId, published.ruleVersion) : undefined) ?? ruleInForce(db, win.facilityId);

  // Published: the frozen inputs. Otherwise the inputs as they stand now.
  const inputs = published ? published.inputs : allocInputs(db, win);
  const asOf = published ? published.asOf : win.closesOn;
  const excluded = new Set(published ? published.excluded : bumpedIds(win));
  const ruleIn = published ? ruleVersion(db, win.facilityId, published.ruleVersion) : rule;
  const scored = inputs.map((r) => ({ r, p: ruleIn ? priorityOf(r, ruleInput(ruleIn), asOf) : { total: 0, milestone: 0, waiting: 0, funded: 0, firstTime: 0, retest: 0, waitingDays: 0 } }));
  scored.sort((a, b) => b.p.total - a.p.total || cmp(a.r.factors.waitingSince, b.r.factors.waitingSince) || cmp(a.r.createdAt, b.r.createdAt) || cmp(a.r.id, b.r.id));

  const pseudo = firmPseudonyms(db, win.id);
  const placement = new Map((published?.result.placements ?? []).map((p) => [p.requestId, p]));
  const waitIndex = new Map((published?.result.waitlist ?? []).map((w, i) => [w.requestId, { w, n: i + 1 }]));
  const lastBump = (id: Id) => [...win.bumps].filter((b) => b.requestId === id).sort((a, b) => b.seq - a.seq)[0];

  const rows: QueueRow[] = [];
  const confirmations: QueueConfirmation[] = [];
  scored.forEach(({ r, p }, i) => {
    const sr = db.slotRequests.find((s) => s.id === r.id);
    const own = isOwnFirm(db, viewer, r.firmId);
    const full = own || names;
    const test = sr ? db.facilityTests.find((t) => t.id === sr.testId) : undefined;
    const product = sr ? db.products.find((x) => x.id === sr.productId)?.name ?? "" : "";
    const key = `q${i + 1}`;

    let status = "Provisional";
    let reason = "";
    let confirmation: QueueConfirmation | null = null;
    if (published) {
      const pl = placement.get(r.id);
      const wl = waitIndex.get(r.id);
      if (pl) {
        const day = win.days[pl.day];
        status = `Day ${pl.day + 1} (${shortDate(day)})${pl.batchLetter ? ` · batch ${pl.batchLetter}` : ""}`;
        reason = pl.sharedSetup ? `Shares set-up${pl.batchLetter ? ` with batch ${pl.batchLetter}` : ""}` : "Has its own set-up";
        confirmation = { requestKey: key, waitlisted: false, text: `Confirmed on ${shortDate(day)}: ${test?.name ?? "test"}, ${pl.batchLetter ? `batch ${pl.batchLetter}` : "own set-up"}. ${reason}.` };
      } else if (wl) {
        status = `Waitlist ${wl.n}`;
        const rl = ruleIn?.perFirmCap ?? null;
        reason = waitReason(wl.w.reason, r.trialHours + r.setupHours, rl);
        confirmation = { requestKey: key, waitlisted: true, text: `Waitlist position ${wl.n}: ${reason}.` };
      } else if (excluded.has(r.id)) {
        status = "Bumped";
        reason = full ? lastBump(r.id)?.reason ?? "" : "";
        confirmation = { requestKey: key, waitlisted: true, text: `Bumped from this allocation${reason ? `: ${reason}` : ""}.` };
      }
    } else if (excluded.has(r.id)) {
      status = "Bumped";
      reason = full ? lastBump(r.id)?.reason ?? "" : "";
    }

    const n = pseudo.get(r.firmId);
    const firmName = db.orgs.find((o) => o.id === r.firmId)?.name ?? "";
    rows.push({
      key, own, position: i + 1,
      who: own ? "You" : names ? firmName : `Firm ${n ?? "?"}`,
      what: full ? [product, test?.name ?? "", r.batch.calibre].filter(Boolean).join(" · ") : [r.batch.family, r.batch.calibre].join(" · "),
      priority: p, status, reason,
      ...(full ? { requestId: r.id } : {})
    });
    if (own && confirmation) confirmations.push(confirmation);
  });

  return { window: win, viewer: kind, mode: published ? "final" : "provisional", rule, rows, confirmations, pseudonymised: kind === "firm" };
}
