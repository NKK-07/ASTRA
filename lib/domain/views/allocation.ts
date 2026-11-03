// Slot requests and allocation as the pages and commands read them (docs/plan.md 3.6, 4.4; M4-03 and M4-04). Pure.
// allocInputs lives here, not in views/windows.ts: the window views belong to another task and the allocation commands
// and the screens import these names from one place. Nothing here reads the clock; callers pass `today`.
import { daysBetween, istDate } from "../../core/dates";
import { SCHEMES } from "../../core/reference";
import { allocate, priorityOf, type AllocRequestInput, type AllocationResult, type PriorityWeights, type RuleInput } from "../../core/scheduler";
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import { isFirstTimeAt } from "../firstTime";
import type { AllocationProposal, Application, Db, FacilityOrg, FileRef, Id, ISODate, PriorityRule, ReservedWindow, SlotRequest } from "../types";
import { ruleInForce, ruleVersion } from "./rule";
import { windowViewerKind, type WindowViewer } from "./windows";

// ---------- inputs ----------

/** Nothing for an empty instrumentation or safety template: the scheduler batches on a plain dash. */
const orDash = (s: string | undefined): string => (s && s.trim() ? s : "-");

/** The scheme link of an application counts as funded when it points at a funded scheme. */
export function isFunded(db: Db, app: Application): boolean {
  if (!app.schemeLinkId) return false;
  const link = db.schemeLinks.find((l) => l.id === app.schemeLinkId);
  return !!link && SCHEMES[link.scheme]?.funded === true;
}

/** The IST calendar date an application was approved on. */
export const approvedOn = (app: Application): ISODate => istDate(app.approvedAt ?? app.updatedAt);

/**
 * The allocation inputs of one window, one entry per slot request, in the order the requests were made.
 * `firstTime` is read as of the closing date, so a record sealed later never changes a run.
 */
export function allocInputs(db: Db, win: ReservedWindow): AllocRequestInput[] {
  const out: AllocRequestInput[] = [];
  for (const r of db.slotRequests) {
    if (r.windowId !== win.id) continue;
    const test = db.facilityTests.find((t) => t.id === r.testId);
    const app = db.applications.find((a) => a.id === r.applicationId);
    if (!test || !app) continue;
    out.push({
      id: r.id, firmId: r.firmId,
      trialHours: test.trialHours, setupHours: test.setupHours,
      batch: { family: test.family, calibre: r.calibre, instrumentation: orDash(test.instrumentation), safetyTemplate: orDash(test.safetyTemplate) },
      factors: {
        milestoneAccepted: r.milestone.status === "accepted",
        funded: isFunded(db, app),
        firstTime: isFirstTimeAt(db, r.firmId, win.facilityId, win.closesOn),
        retest: false,
        waitingSince: approvedOn(app)
      },
      createdAt: r.createdAt
    });
  }
  return out;
}

// ---------- bumps ----------

export const highestBumpSeq = (win: ReservedWindow): number => win.bumps.reduce((m, b) => Math.max(m, b.seq), 0);

/** Requests whose latest bump entry is a bump, sorted by id. Nothing is ever removed: a reinstate is a later entry. */
export function bumpedIds(win: ReservedWindow): Id[] {
  const latest = new Map<Id, "bump" | "reinstate">();
  for (const b of [...win.bumps].sort((a, c) => a.seq - c.seq)) latest.set(b.requestId, b.action);
  return [...latest].filter(([, a]) => a === "bump").map(([id]) => id).sort();
}

export const isBumped = (win: ReservedWindow, requestId: Id): boolean => bumpedIds(win).includes(requestId);

// ---------- runs ----------

/** Key-sorted JSON, so two values with the same content compare equal whatever their key order. */
export function canonical(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])]));
    return v;
  };
  return JSON.stringify(sort(value));
}

export const ruleInput = (r: PriorityRule): RuleInput => ({ version: r.version, weights: r.weights, perFirmCap: r.perFirmCap, batching: r.batching });

export interface AllocationRun {
  rule: PriorityRule;
  asOf: ISODate;
  inputs: AllocRequestInput[];
  excluded: Id[];
  bumpSeq: number;
  result: AllocationResult;
}

/**
 * What running the allocation now would store: the inputs, the bumped set, the rule in force and the schedule. The browser
 * shows this; the command computes it again from the stored data before it saves anything. Null when the facility has no rule.
 */
export function allocationRun(db: Db, win: ReservedWindow): AllocationRun | null {
  const rule = ruleInForce(db, win.facilityId);
  if (!rule) return null;
  const inputs = allocInputs(db, win);
  const excluded = bumpedIds(win);
  const asOf = win.closesOn;
  return { rule, asOf, inputs, excluded, bumpSeq: highestBumpSeq(win), result: allocate(win, inputs, ruleInput(rule), asOf, excluded) };
}

export interface ProposalState {
  latest: AllocationProposal | null;
  /** Bump entries made after the latest run. */
  bumpChangesSince: number;
  /** The latest run is newer than every bump entry. */
  upToDate: boolean;
  /** The words under the proposal when it is out of date, else null. */
  warning: string | null;
}

export const outOfDateMessage = (n: number): string => `Out of date: ${n} bump ${n === 1 ? "change" : "changes"} since this proposal. Re-run the allocation.`;

export function proposalState(win: ReservedWindow): ProposalState {
  const latest = win.proposals.length ? win.proposals[win.proposals.length - 1] : null;
  const n = latest ? win.bumps.filter((b) => b.seq > latest.bumpSeqAtRun).length : 0;
  return { latest, bumpChangesSince: n, upToDate: !!latest && n === 0, warning: latest && n > 0 ? outOfDateMessage(n) : null };
}

/** The first place two JSON values differ, as a path and both values; null when they are equal. */
export function firstDifference(stored: unknown, again: unknown, path = "result"): string | null {
  if (canonical(stored) === canonical(again)) return null;
  if (Array.isArray(stored) && Array.isArray(again)) {
    for (let i = 0; i < Math.max(stored.length, again.length); i++) {
      const d = firstDifference(stored[i], again[i], `${path}[${i}]`);
      if (d) return d;
    }
  } else if (stored && again && typeof stored === "object" && typeof again === "object" && !Array.isArray(stored) && !Array.isArray(again)) {
    const keys = [...new Set([...Object.keys(stored), ...Object.keys(again)])].sort();
    for (const k of keys) {
      const d = firstDifference((stored as Record<string, unknown>)[k], (again as Record<string, unknown>)[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  const show = (v: unknown): string => (v === undefined ? "nothing" : JSON.stringify(v));
  return `${path}: stored ${show(stored)}, recomputed ${show(again)}`;
}

export interface RecheckResult { matches: boolean; ruleVersion: number; message: string; difference: string | null }

/**
 * "Re-check this schedule": runs the allocation again from the inputs stored with the proposal, under the rule version it
 * recorded, and compares with the stored result. Anyone who can see a published window may do it.
 */
export function recheck(db: Db, win: ReservedWindow, proposal: AllocationProposal): RecheckResult {
  const rule = ruleVersion(db, win.facilityId, proposal.ruleVersion);
  if (!rule) return { matches: false, ruleVersion: proposal.ruleVersion, message: `Rule v${proposal.ruleVersion} is missing, so this schedule cannot be re-checked.`, difference: "rule" };
  const again = allocate(win, proposal.inputs, ruleInput(rule), proposal.asOf, proposal.excluded);
  const difference = firstDifference(proposal.result, again);
  return difference === null
    ? { matches: true, ruleVersion: rule.version, message: `Matches the published rule v${rule.version}`, difference: null }
    : { matches: false, ruleVersion: rule.version, message: `Does not match the rule v${rule.version}. First difference: ${difference}`, difference };
}

// ---------- what counts toward priority (the firm's slot request form) ----------

const pts = (n: number): string => `+${n}`;

export interface PriorityLine { key: "milestone" | "firstTime" | "funded" | "waiting"; text: string }

/**
 * Each factor with its points under the rule in force, for one application in one window. `claimed` says whether the firm
 * is claiming a milestone. Waiting is counted to the closing date, which is the date the allocation uses.
 */
export function priorityLines(
  db: Db, app: Application, win: ReservedWindow, rule: Pick<PriorityRule, "weights">, claimed: boolean, fmtDate: (d: ISODate) => string = (d) => d
): PriorityLine[] {
  const w: PriorityWeights = rule.weights;
  const factors = {
    milestoneAccepted: false, funded: isFunded(db, app), firstTime: isFirstTimeAt(db, app.firmId, win.facilityId, win.closesOn),
    retest: false, waitingSince: approvedOn(app)
  };
  const p = priorityOf({ id: "", firmId: app.firmId, trialHours: 0, setupHours: 0, batch: { family: "", calibre: "", instrumentation: "", safetyTemplate: "" }, factors, createdAt: "" }, { version: 0, weights: w, perFirmCap: null, batching: true }, win.closesOn);
  const link = app.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId) : undefined;
  const scheme = link && SCHEMES[link.scheme]?.funded ? SCHEMES[link.scheme].name : null;
  const days = Math.max(0, daysBetween(factors.waitingSince, win.closesOn));
  return [
    {
      key: "milestone",
      text: claimed
        ? `Milestone: pending review, 0 points until accepted (${w.milestone} if accepted)`
        : `Milestone: none claimed, 0 points (${w.milestone} if you claim one and the range accepts it)`
    },
    { key: "firstTime", text: `First time at this facility: ${factors.firstTime ? "yes" : "no"} (${pts(p.firstTime)})` },
    { key: "funded", text: `Funded scheme: ${scheme ?? "none"} (${pts(p.funded)})` },
    {
      key: "waiting",
      text: `Waiting counted from approval on ${fmtDate(factors.waitingSince)}: ${days} ${days === 1 ? "day" : "days"} by the closing date (${pts(p.waiting)}, one point per ${w.waitingDaysPerPoint} ${w.waitingDaysPerPoint === 1 ? "day" : "days"}, up to ${w.waitingMax})`
    }
  ];
}

// ---------- the requests panel of a window page ----------

export interface SlotRow {
  id: Id; applicationId: Id; testId: Id; testName: string; productName: string; calibre: string;
  /** Staff and oversight only; firms never get another firm's name here. */
  firmName: string;
  milestone: SlotRequest["milestone"]["status"];
  createdAt: string;
}
export interface ClaimRow {
  requestId: Id; firmName: string; productName: string; testName: string; calibre: string; applicationId: Id;
  evidence: Pick<FileRef, "sha256" | "name" | "size" | "mime">;
  status: "pending" | "accepted" | "rejected";
  reviewNote?: string; reviewedBy?: string;
}
export interface SlotFormApplication {
  applicationId: Id; productName: string;
  /** Tests of this application with no request in this window yet. */
  tests: { id: Id; name: string }[];
}
export interface SlotForm {
  /** The rule these points come from (the version in force at the facility). */
  rule: PriorityRule;
  calibres: string[];
  applications: SlotFormApplication[];
}
export interface RequestsPage {
  viewer: WindowViewer;
  window: ReservedWindow;
  facility: FacilityOrg;
  /** Firms: new requests are accepted (window open and today is on or before the closing date). */
  accepting: boolean;
  /** Why not, in words, when `accepting` is false for a firm. */
  notAccepting: string | null;
  /** The firm form; null unless the viewer is a firm admin with something to request. */
  form: SlotForm | null;
  /** A firm admin who has no approved application left to request for. */
  nothingToRequest: boolean;
  /** Firms: their own requests. Staff and oversight: all requests of the window. */
  rows: SlotRow[];
  /** Milestone claims: all for staff and oversight, the firm's own for a firm. Pending first. */
  claims: ClaimRow[];
  /** The viewer may accept or reject pending claims now. */
  canReview: boolean;
}

/** The slot-request section of /windows/[id]; null when the window does not exist or the viewer may not see it. */
export function requestsPage(db: Db, actor: ActorRef | null, windowId: Id, today: ISODate): RequestsPage | null {
  const win = db.windows.find((w) => w.id === windowId);
  if (!win) return null;
  const viewer = windowViewerKind(db, actor, win);
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === win.facilityId);
  if (!viewer || !facility) return null;

  const firmId = viewer === "firm" ? actor!.orgId : null;
  const firmName = (id: Id): string => db.orgs.find((o) => o.id === id)?.name ?? "";
  const productName = (r: SlotRequest): string => db.products.find((p) => p.id === r.productId)?.name ?? "";
  const testName = (r: SlotRequest): string => db.facilityTests.find((t) => t.id === r.testId)?.name ?? "";
  const mine = db.slotRequests.filter((r) => r.windowId === win.id && (firmId === null || r.firmId === firmId));

  const rows: SlotRow[] = mine.map((r) => ({
    id: r.id, applicationId: r.applicationId, testId: r.testId, testName: testName(r), productName: productName(r), calibre: r.calibre,
    firmName: firmId === null ? firmName(r.firmId) : "", milestone: r.milestone.status, createdAt: r.createdAt
  }));
  const rank = { pending: 0, accepted: 1, rejected: 2 } as const;
  const claims: ClaimRow[] = mine
    .filter((r) => r.milestone.claimed && r.milestone.evidence)
    .map((r) => ({
      requestId: r.id, firmName: firmId === null ? firmName(r.firmId) : "", productName: productName(r), testName: testName(r), calibre: r.calibre,
      applicationId: r.applicationId, evidence: r.milestone.evidence!.file,
      status: r.milestone.status as ClaimRow["status"],
      ...(r.milestone.reviewNote ? { reviewNote: r.milestone.reviewNote } : {}),
      ...(r.milestone.reviewedBy ? { reviewedBy: r.milestone.reviewedBy.name } : {})
    }))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.requestId.localeCompare(b.requestId));

  let notAccepting: string | null = null;
  if (win.status !== "open") notAccepting = win.status === "draft" ? "This window is not open for requests yet." : "This window is no longer taking requests.";
  else if (today > win.closesOn) notAccepting = `Requests for this window closed on ${win.closesOn}.`;
  const accepting = notAccepting === null;

  let form: SlotForm | null = null;
  let nothingToRequest = false;
  if (viewer === "firm" && accepting && firmId) {
    const requested = new Set(db.slotRequests.filter((r) => r.windowId === win.id).map((r) => `${r.applicationId}|${r.testId}`));
    const applications: SlotFormApplication[] = db.applications
      .filter((a) => a.firmId === firmId && a.facilityId === win.facilityId && a.status === "approved")
      .map((a) => ({
        applicationId: a.id,
        productName: a.productSnapshot?.name ?? db.products.find((p) => p.id === a.productId)?.name ?? "",
        tests: a.testIds
          .filter((id) => !requested.has(`${a.id}|${id}`))
          .map((id) => ({ id, name: db.facilityTests.find((t) => t.id === id)?.name ?? id }))
      }))
      .filter((a) => a.tests.length > 0);
    const rule = ruleInForce(db, win.facilityId);
    if (applications.length > 0 && rule) form = { rule, calibres: facility.batching.calibres, applications };
    else nothingToRequest = true;
  }

  const canReview = viewer === "staff" && win.status !== "published" && can(db, actor, "facility.review_milestone");
  return { viewer, window: win, facility, accepting, notAccepting, form, nothingToRequest, rows, claims, canReview };
}

/** priorityLines for an application given by id (components read views, never db collections); [] when it does not exist. */
export function priorityLinesFor(
  db: Db, applicationId: Id, win: ReservedWindow, rule: Pick<PriorityRule, "weights">, claimed: boolean, fmtDate: (d: ISODate) => string = (d) => d
): PriorityLine[] {
  const app = db.applications.find((a) => a.id === applicationId);
  return app ? priorityLines(db, app, win, rule, claimed, fmtDate) : [];
}
