// What the allocation screens show (docs/plan.md 3.6, 6.5, M4-05, M4-07). Pure: no react, no clock, no storage.
// The scheduler result has no English in it; the words are made here. Review S8: batching can place fewer trials than
// no batching in rare cases, so this file never produces a "batching gain" trial count. It reports set-up hours saved
// (the set-ups avoided by sharing) and the trials fitted.
import {
  priorityOf, type AllocationResult, type AllocRequestInput, type PriorityBreakdown, type RuleInput
} from "../../core/scheduler";
import type { ActorRef } from "../stamp";
import type { AllocationProposal, BumpEntry, Db, Id, ISODate, ISODateTime, ReservedWindow, SlotRequest } from "../types";
import { ruleVersion } from "./rule";
import { windowPage, type WindowViewer } from "./windows";

const minutes = (hours: number): number => Math.round(hours * 60);
const hoursOf = (min: number): number => min / 60;

/** "6.5", "8", "0.25": at most two decimals, no trailing zeros. */
export function fmtHours(hours: number): string {
  return String(Math.round(hours * 100) / 100);
}
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

// ---------- hours ----------

export interface PlacedHours {
  requestId: Id;
  day: number;
  trialHours: number;
  /** Set-up time this trial adds to its day: the full set-up for the first of a batch, the extra for a later one, 0 when shared fully. */
  setupHours: number;
  /** Set-up time avoided because the trial shares a set-up with an earlier one in its batch on the same day. */
  savedHours: number;
}

/**
 * Walks the placements in the order the scheduler made them and charges set-up the way the scheduler does: a day is
 * charged the longest set-up among a batch's trials, once. Returns one entry per placement, in placement order.
 */
export function placedHours(result: AllocationResult, inputs: AllocRequestInput[]): PlacedHours[] {
  const byId = new Map(inputs.map((r) => [r.id, r]));
  const charged = new Map<string, number>(); // "day|batchKey" -> minutes charged so far
  const out: PlacedHours[] = [];
  for (const p of result.placements) {
    const r = byId.get(p.requestId);
    const setup = r ? minutes(r.setupHours) : 0;
    const trial = r ? minutes(r.trialHours) : 0;
    const k = `${p.day}|${p.batchKey}`;
    const have = charged.get(k);
    let add: number;
    if (p.sharedSetup && have !== undefined) {
      add = Math.max(0, setup - have);
      charged.set(k, Math.max(have, setup));
    } else {
      add = setup;
      charged.set(k, setup);
    }
    out.push({ requestId: p.requestId, day: p.day, trialHours: hoursOf(trial), setupHours: hoursOf(add), savedHours: hoursOf(setup - add) });
  }
  return out;
}

/** Set-up hours saved by sharing: the sum of the set-ups avoided. Never negative. */
export function setupHoursSaved(result: AllocationResult, inputs: AllocRequestInput[]): number {
  return hoursOf(placedHours(result, inputs).reduce((sum, h) => sum + minutes(h.savedHours), 0));
}

/** "6.5 of 8 h used". */
export function hoursUsedText(usedHours: number, dayHours: number): string {
  return `${fmtHours(usedHours)} of ${fmtHours(dayHours)} h used`;
}

// ---------- priority and order ----------

/** "85 (milestone 40 + waiting 0 + funded 35 + first time 10)". Re-test shows only when it scored. */
export function priorityText(p: PriorityBreakdown): string {
  const retest = p.retest > 0 ? ` + re-test ${p.retest}` : "";
  return `${p.total} (milestone ${p.milestone} + waiting ${p.waiting} + funded ${p.funded} + first time ${p.firstTime}${retest})`;
}

/** The queue order the scheduler uses: total desc, waiting-since asc, created asc, id asc. Returns request ids. */
export function queueOrder(inputs: AllocRequestInput[], rule: RuleInput, asOf: ISODate): Id[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return inputs
    .map((r) => ({ r, total: priorityOf(r, rule, asOf).total }))
    .sort((a, b) => b.total - a.total || cmp(a.r.factors.waitingSince, b.r.factors.waitingSince) || cmp(a.r.createdAt, b.r.createdAt) || cmp(a.r.id, b.r.id))
    .map((s) => s.r.id);
}

export interface PositionChange {
  /** 1-based places, or null when the request is not in that order. */
  before: number | null;
  after: number | null;
  /** Places gained (positive: moved up the queue). null when it cannot be compared. */
  delta: number | null;
  /** "↑2", "↓1", "No change" or "New". */
  label: string;
  /** For screen readers: "Up 2 places". */
  words: string;
}

/** Compares two orders of request ids (best first). */
export function positionChange(before: Id[], after: Id[], id: Id): PositionChange {
  const b = before.indexOf(id);
  const a = after.indexOf(id);
  if (a < 0) return { before: b < 0 ? null : b + 1, after: null, delta: null, label: "Not in the queue", words: "Not in the queue" };
  if (b < 0) return { before: null, after: a + 1, delta: null, label: "New", words: "New in the queue" };
  const delta = b - a;
  if (delta > 0) return { before: b + 1, after: a + 1, delta, label: `↑${delta}`, words: `Up ${plural(delta, "place")}` };
  if (delta < 0) return { before: b + 1, after: a + 1, delta, label: `↓${-delta}`, words: `Down ${plural(-delta, "place")}` };
  return { before: b + 1, after: a + 1, delta: 0, label: "No change", words: "No change" };
}

// ---------- words for the waitlist ----------

/** "No day has 4 h left after higher-priority set-ups" / "Per-firm cap of 1 reached". */
export function waitlistReason(reason: "no_capacity" | "per_firm_cap", ctx: { needHours: number; cap: number | null }): string {
  return reason === "per_firm_cap"
    ? `Per-firm cap of ${ctx.cap ?? "the rule"} reached`
    : `No day has ${fmtHours(ctx.needHours)} h left after higher-priority set-ups`;
}

/** The bump state of every request: the latest entry decides. Returns the entries of requests that are bumped now. */
export function currentBumps(bumps: BumpEntry[]): Map<Id, BumpEntry> {
  const latest = new Map<Id, BumpEntry>();
  for (const b of [...bumps].sort((x, y) => x.seq - y.seq)) latest.set(b.requestId, b);
  for (const [id, e] of latest) if (e.action !== "bump") latest.delete(id);
  return latest;
}
export const highestBumpSeq = (bumps: BumpEntry[]): number => bumps.reduce((m, b) => Math.max(m, b.seq), 0);

// ---------- the schedule on screen ----------

export interface ScheduleRow {
  requestId: Id;
  /** 1, 2, 3 within the day. */
  order: number;
  item: string;
  own: boolean;
  /** "A", "B" or "-" for a trial that shares nothing. */
  batch: string;
  setupHours: number;
  trialHours: number;
  priority: string;
  total: number;
  notes: string[];
  /** Set when the request has been bumped since this run. */
  bumped: boolean;
  recordId?: Id;
}
export interface DayView {
  day: ISODate;
  /** 1-based, for "Day 2". */
  dayNo: number;
  rows: ScheduleRow[];
  usedHours: number;
  dayHours: number;
  usedText: string;
}
export interface WaitRow {
  position: number;
  requestId: Id;
  item: string;
  own: boolean;
  priority: string;
  reason: string;
  bumped: boolean;
}
export interface BumpedRow { requestId: Id; item: string; own: boolean; reason: string; seq: number }
export interface BumpRow { seq: number; requestId: Id; item: string; own: boolean; action: "bump" | "reinstate"; reason: string; by: string; at: ISODateTime }

export interface RunView {
  no: number;
  ruleVersion: number;
  asOf: ISODate;
  at: ISODateTime;
  by: string;
  placed: number;
  waitlisted: number;
  setupHoursSaved: number;
  days: DayView[];
  waitlist: WaitRow[];
  /** Requests left out of this run because they were bumped before it. */
  bumpedAtRun: BumpedRow[];
  published: boolean;
}

export interface ScheduleView {
  windowId: Id;
  status: ReservedWindow["status"];
  viewer: WindowViewer;
  /** The viewer can run, bump, reinstate and publish. */
  canManage: boolean;
  /** Firms see a schedule only once it is published. */
  hidden: boolean;
  /** Newest first. Firms: only the published run. */
  runs: RunView[];
  /** The run the page leads with: the published one, else the newest. */
  current: RunView | null;
  /** Bump changes made after the newest run ("Out of date: N bump changes since this proposal. Re-run the allocation."). */
  staleChanges: number;
  /** Requests bumped now, with the reason. */
  bumpedNow: BumpedRow[];
  bumpHistory: BumpRow[];
}

export const outOfDateText = (n: number): string => `Out of date: ${plural(n, "bump change")} since this proposal. Re-run the allocation.`;

/** The words that name a request. Staff and oversight see names; a firm sees its own as "You" and others as "Firm n". */
function labeller(db: Db, win: ReservedWindow, viewer: WindowViewer, viewerOrgId: Id | undefined) {
  const requests = db.slotRequests.filter((r) => r.windowId === win.id);
  const byId = new Map(requests.map((r) => [r.id, r]));
  // One global pseudonym per firm in this window: by the firm's first request, so every viewer sees the same number.
  const first = new Map<Id, SlotRequest>();
  for (const r of requests) {
    const f = first.get(r.firmId);
    if (!f || r.createdAt < f.createdAt || (r.createdAt === f.createdAt && r.id < f.id)) first.set(r.firmId, r);
  }
  const firmNo = new Map([...first.entries()].sort(([, a], [, b]) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1)).map(([firmId], i) => [firmId, i + 1]));
  const testName = (id: Id) => db.facilityTests.find((t) => t.id === id)?.name ?? id;
  const productName = (id: Id) => db.products.find((p) => p.id === id)?.name ?? id;
  const firmName = (id: Id) => db.orgs.find((o) => o.id === id)?.name ?? id;

  return (requestId: Id, input?: AllocRequestInput): { text: string; own: boolean } => {
    const r = byId.get(requestId);
    if (!r) return { text: requestId, own: false };
    const own = viewer === "firm" && r.firmId === viewerOrgId;
    const calibre = input?.batch.calibre ?? r.calibre;
    if (viewer !== "firm") return { text: `${firmName(r.firmId)} · ${productName(r.productId)} · ${testName(r.testId)} · ${calibre}`, own: false };
    if (own) return { text: `You · ${productName(r.productId)} · ${testName(r.testId)} · ${calibre}`, own: true };
    return { text: `Firm ${firmNo.get(r.firmId) ?? "?"} · ${input?.batch.family ?? testName(r.testId)} · ${calibre}`, own: false };
  };
}

const stampText = (by: { name: string; orgName: string }): string => `${by.name}, ${by.orgName}`;

function runView(
  db: Db, win: ReservedWindow, proposal: AllocationProposal, label: ReturnType<typeof labeller>,
  bumpedNow: Map<Id, BumpEntry>, viewer: WindowViewer
): RunView {
  const inputs = new Map(proposal.inputs.map((r) => [r.id, r]));
  const placed = placedHours(proposal.result, proposal.inputs);
  const rule = ruleVersion(db, win.facilityId, proposal.ruleVersion);
  const published = win.publishedProposalNo === proposal.no;

  const days: DayView[] = win.days.map((day, i) => {
    const rows: ScheduleRow[] = [];
    let used = 0;
    proposal.result.placements.forEach((p, k) => {
      if (p.day !== i) return;
      const h = placed[k];
      const l = label(p.requestId, inputs.get(p.requestId));
      used += minutes(h.trialHours) + minutes(h.setupHours);
      const notes: string[] = [];
      if (p.sharedSetup && p.batchLetter) notes.push(`Shares set-up with batch ${p.batchLetter}`);
      if (bumpedNow.has(p.requestId)) notes.push("Bumped since this run");
      const record = viewer === "staff" ? db.records.find((r) => r.slotRequestId === p.requestId) : undefined;
      rows.push({
        requestId: p.requestId, order: rows.length + 1, item: l.text, own: l.own, batch: p.batchLetter ?? "-",
        setupHours: h.setupHours, trialHours: h.trialHours, priority: priorityText(p.priority), total: p.priority.total, notes,
        bumped: bumpedNow.has(p.requestId), recordId: record?.id
      });
    });
    return { day, dayNo: i + 1, rows, usedHours: hoursOf(used), dayHours: win.dayHours, usedText: hoursUsedText(hoursOf(used), win.dayHours) };
  });

  const waitlist: WaitRow[] = proposal.result.waitlist.map((w, i) => {
    const input = inputs.get(w.requestId);
    const l = label(w.requestId, input);
    const bump = bumpedNow.get(w.requestId);
    return {
      position: i + 1, requestId: w.requestId, item: l.text, own: l.own, priority: priorityText(w.priority), bumped: !!bump,
      reason: bump ? `Bumped: ${bump.reason}` : waitlistReason(w.reason, { needHours: input ? input.setupHours + input.trialHours : 0, cap: rule?.perFirmCap ?? null })
    };
  });

  const bumpedAtRun: BumpedRow[] = proposal.excluded.map((id) => {
    const l = label(id);
    const entry = [...win.bumps].filter((b) => b.requestId === id && b.action === "bump" && b.seq <= proposal.bumpSeqAtRun).pop();
    return { requestId: id, item: l.text, own: l.own, reason: entry?.reason ?? "", seq: entry?.seq ?? 0 };
  });

  return {
    no: proposal.no, ruleVersion: proposal.ruleVersion, asOf: proposal.asOf, at: proposal.at, by: stampText(proposal.by),
    placed: proposal.result.placements.length, waitlisted: proposal.result.waitlist.length,
    setupHoursSaved: setupHoursSaved(proposal.result, proposal.inputs),
    days, waitlist, bumpedAtRun, published
  };
}

/** The allocation part of /windows/[id]; null when the window does not exist or the viewer may not see it. */
export function scheduleView(db: Db, actor: ActorRef | null, windowId: Id, today: ISODate): ScheduleView | null {
  const page = windowPage(db, actor, windowId, today);
  if (!page) return null;
  const win = page.window;
  const viewer = page.viewer;
  const label = labeller(db, win, viewer, actor?.orgId ?? undefined);
  const bumpedNow = currentBumps(win.bumps);

  const hidden = viewer === "firm" && win.status !== "published";
  const visibleProposals = [...win.proposals]
    .filter((p) => viewer !== "firm" || win.publishedProposalNo === p.no)
    .sort((a, b) => b.no - a.no);
  const runs = hidden ? [] : visibleProposals.map((p) => runView(db, win, p, label, bumpedNow, viewer));
  const current = runs.find((r) => r.published) ?? runs[0] ?? null;

  const latest = win.proposals.length ? win.proposals[win.proposals.length - 1] : null;
  const staleChanges = latest ? win.bumps.filter((b) => b.seq > latest.bumpSeqAtRun).length : 0;

  const bumpRows = (entries: BumpEntry[]): BumpRow[] =>
    entries.map((b) => {
      const l = label(b.requestId);
      return { seq: b.seq, requestId: b.requestId, item: l.text, own: l.own, action: b.action, reason: b.reason, by: stampText(b.by), at: b.at };
    }).filter((r) => viewer !== "firm" || r.own);

  const bumpedRows: BumpedRow[] = [...bumpedNow.values()]
    .map((e) => ({ requestId: e.requestId, item: label(e.requestId).text, own: label(e.requestId).own, reason: e.reason, seq: e.seq }))
    .filter((r) => viewer !== "firm" || r.own);

  return {
    windowId: win.id, status: win.status, viewer, canManage: page.canManage, hidden,
    runs, current, staleChanges,
    bumpedNow: bumpedRows,
    bumpHistory: bumpRows([...win.bumps].sort((a, b) => a.seq - b.seq))
  };
}

// ---------- re-check ----------

export interface RecheckOutcome { matches: boolean; message: string }

const first = (a: unknown, b: unknown, path: string): string | null => {
  if (Object.is(a, b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path} has ${a.length} entries in the stored run but ${b.length} when recomputed`;
    for (let i = 0; i < a.length; i++) { const d = first(a[i], b[i], `${path}[${i}]`); if (d) return d; }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const k of keys) { const d = first((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`); if (d) return d; }
    return null;
  }
  return `${path} is ${JSON.stringify(a)} in the stored run but ${JSON.stringify(b)} when recomputed`;
};

/** Compares a stored result with a recomputed one. "Matches the published rule v{n}" or the first difference. */
export function compareResults(stored: AllocationResult, recomputed: AllocationResult, ruleVersionNo: number): RecheckOutcome {
  const diff = first(stored, recomputed, "result");
  return diff ? { matches: false, message: `Does not match: ${diff}.` } : { matches: true, message: `Matches the published rule v${ruleVersionNo}` };
}

// ---------- rule preview (M4-07) ----------

export interface PreviewRow {
  requestId: Id;
  item: string;
  pointsNow: number;
  pointsEdited: number;
  /** Position under the edited weights. */
  position: number;
  change: PositionChange;
}
export interface PreviewWindow { windowId: Id; quarter: string; status: ReservedWindow["status"]; days: ISODate[]; rows: PreviewRow[] }

/**
 * For the facility's open and closed windows: the queue under the rule in force against the queue under the edited
 * rule. `inputsFor` supplies the allocation inputs of a window (allocInputs); it is a parameter so this stays pure.
 */
export function rulePreview(
  db: Db, facilityId: Id, current: RuleInput, edited: RuleInput, inputsFor: (win: ReservedWindow) => AllocRequestInput[]
): PreviewWindow[] {
  const out: PreviewWindow[] = [];
  const wins = db.windows.filter((w) => w.facilityId === facilityId && (w.status === "open" || w.status === "closed"))
    .sort((a, b) => (a.days[0] ?? "").localeCompare(b.days[0] ?? "") || a.id.localeCompare(b.id));
  for (const win of wins) {
    const inputs = inputsFor(win);
    const label = labeller(db, win, "staff", facilityId);
    const before = queueOrder(inputs, current, win.closesOn);
    const after = queueOrder(inputs, edited, win.closesOn);
    const rows: PreviewRow[] = after.map((id, i) => {
      const r = inputs.find((x) => x.id === id) as AllocRequestInput;
      return {
        requestId: id, item: label(id, r).text,
        pointsNow: priorityOf(r, current, win.closesOn).total, pointsEdited: priorityOf(r, edited, win.closesOn).total,
        position: i + 1, change: positionChange(before, after, id)
      };
    });
    out.push({ windowId: win.id, quarter: win.quarter, status: win.status, days: win.days, rows });
  }
  return out;
}
