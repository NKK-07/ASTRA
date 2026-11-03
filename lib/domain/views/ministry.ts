// What the Ministry of Defence view shows (docs/plan.md 6.1, 6.5, M4-11, T-030). Pure. Every figure is computed from the
// records in this browser; nothing is projected, sampled or illustrative.
//
// Review S8: batching can place fewer trials than no batching in about 1.7% of random cases, so a "batching gain" trial
// count can be negative. This view shows the set-up hours saved by trials sharing a set-up, and the trials fitted by the
// run that applies. It never shows a gain count or "{withoutBatching} would fit".
import { daysBetween, istDate } from "../../core/dates";
import { FIRM_TYPES, SCHEMES } from "../../core/reference";
import { quarterLabel } from "../../core/quarter";
import type { AllocationProposal, ApplicationStatus, Db, FacilityOrg, FirmOrg, Id, ISODate, ISODateTime, ReservedWindow } from "../types";

export const OWN_INITIATIVE = "Own initiative";
export const FIRM_NAMES_NOTE = "Firm names are visible to MoD oversight only.";

// ---------- quarters ----------

const QUARTER_RE = /^Q([1-4]) FY(\d{4})-\d{2}$/;

/** First day of a quarter label such as "Q4 FY2026-27" (2027-01-01); null for text that is not a quarter label. */
export function quarterStartOf(label: string): ISODate | null {
  const m = QUARTER_RE.exec(label);
  if (!m) return null;
  const q = Number(m[1]);
  const fy = Number(m[2]);
  return q === 1 ? `${fy}-04-01` : q === 2 ? `${fy}-07-01` : q === 3 ? `${fy}-10-01` : `${fy + 1}-01-01`;
}

export interface QuarterChoices {
  /** Oldest first. */
  options: string[];
  current: string;
  /** The current quarter if it has windows, else the latest quarter that has some, else the current one. */
  selected: string;
}

/** The quarters of all windows plus the current one. */
export function ministryQuarters(db: Db, now: ISODateTime): QuarterChoices {
  const current = quarterLabel(istDate(now));
  const withWindows = new Set(db.windows.map((w) => w.quarter));
  const all = new Set([...withWindows, current]);
  const options = [...all].sort((a, b) => (quarterStartOf(a) ?? "").localeCompare(quarterStartOf(b) ?? ""));
  const latestWithWindows = [...withWindows].sort((a, b) => (quarterStartOf(b) ?? "").localeCompare(quarterStartOf(a) ?? ""))[0];
  const selected = withWindows.has(current) ? current : latestWithWindows ?? current;
  return { options, current, selected };
}

// ---------- small pure helpers ----------

/** The middle value; with an even count, the mean of the two middle values (one decimal). Null for no values. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (s.length % 2 === 1) return s[mid];
  return Math.round(((s[mid - 1] + s[mid]) / 2) * 10) / 10;
}

const minutes = (hours: number): number => Math.round(hours * 60);
const round2 = (n: number): number => Math.round(n * 100) / 100;

export type RunState = "published" | "proposed" | "not_allocated";
export const RUN_STATE_LABELS: Record<RunState | "mixed", string> = { published: "Published", proposed: "Proposed", not_allocated: "Not allocated", mixed: "Mixed" };

/** The run that applies to a window: the published one, else the latest, else none. */
export function appliedRun(w: ReservedWindow): { state: RunState; run: AllocationProposal | null } {
  if (w.publishedProposalNo !== undefined) {
    const run = w.proposals.find((p) => p.no === w.publishedProposalNo);
    if (run) return { state: "published", run };
  }
  const latest = w.proposals[w.proposals.length - 1];
  return latest ? { state: "proposed", run: latest } : { state: "not_allocated", run: null };
}

export interface RunStats { placed: number; waitlisted: number; hoursUsed: number; setupHoursSaved: number }

/**
 * Counts for one run. Set-up hours saved is the sum, over trials that shared a set-up already done for their batch that
 * day, of the set-up they did not need: the lesser of their own set-up and the set-up already charged that day. It
 * follows the scheduler's own charging (lib/core/scheduler.ts), replayed from the run's stored placements and inputs.
 */
export function runStats(run: AllocationProposal): RunStats {
  const byId = new Map(run.inputs.map((i) => [i.id, i]));
  const charged = new Map<string, number>();
  let used = 0;
  let saved = 0;
  for (const p of run.result.placements) {
    const r = byId.get(p.requestId);
    if (!r) continue;
    const trial = minutes(r.trialHours);
    const setup = minutes(r.setupHours);
    const key = `${p.day}|${p.batchKey}`;
    const before = charged.get(key);
    if (p.sharedSetup && before !== undefined) {
      const extra = Math.max(0, setup - before);
      used += trial + extra;
      saved += setup - extra;
      charged.set(key, Math.max(before, setup));
    } else {
      used += trial + setup;
      charged.set(key, setup);
    }
  }
  return { placed: run.result.placements.length, waitlisted: run.result.waitlist.length, hoursUsed: round2(used / 60), setupHoursSaved: round2(saved / 60) };
}

// ---------- the aggregates ----------

export interface DemandRow {
  facilityId: Id; facility: string;
  windows: number; reservedHours: number;
  requests: number;
  /** "mixed" when the range's windows are in different states. */
  allocation: RunState | "mixed";
  /** Counts from the applied run of each allocated window; null when no window of the range is allocated. */
  placed: number | null; waitlisted: number | null; unmet: number | null;
  hoursUsed: number | null; setupHoursSaved: number | null;
}
export interface CountRow { label: string; count: number }
export interface BumpRow { seq: number; windowId: Id; facility: string; requestId: Id; firm: string; action: "bump" | "reinstate"; reason: string; by: string; at: ISODateTime }
export interface RequestsAfterSubmission {
  total: number;
  byFacilityStage: { facility: string; stage: string; count: number }[];
  applicationsWithOne: number; applicationsSubmitted: number;
  /** Whole percent of applications submitted in the quarter that have at least one request; null with no applications. */
  sharePercent: number | null;
}
export interface Turnaround { count: number; medianDays: number | null; maxDays: number | null }

export interface MinistryAggregates {
  quarter: string;
  options: string[];
  /** False until a verified proof range exists: the page then shows one page-level "No data yet" state. */
  hasProofRange: boolean;
  computedAt: ISODateTime;
  demand: { rows: DemandRow[]; totals: Omit<DemandRow, "facilityId" | "facility"> | null };
  requestsByScheme: CountRow[];
  requestsByFirmType: CountRow[];
  slotRequestTotal: number;
  applicationsByStatus: CountRow[];
  applicationsTotal: number;
  bumps: BumpRow[];
  sealed: { total: number; byFacility: CountRow[] };
  rangesWithoutWindow: { facilityId: Id; facility: string }[];
  afterSubmission: RequestsAfterSubmission;
  timeToDecision: Turnaround;
  approvalToTrial: Turnaround;
}

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: "Draft", submitted: "Submitted", under_review: "Under review", approved: "Approved", rejected: "Rejected", completed: "Completed", withdrawn: "Withdrawn"
};
const STATUS_ORDER: ApplicationStatus[] = ["submitted", "under_review", "approved", "rejected", "completed", "withdrawn"];

const byCountThenLabel = (a: CountRow, b: CountRow): number => b.count - a.count || a.label.localeCompare(b.label);
function tally(labels: string[]): CountRow[] {
  const m = new Map<string, number>();
  for (const l of labels) m.set(l, (m.get(l) ?? 0) + 1);
  return [...m].map(([label, count]) => ({ label, count })).sort(byCountThenLabel);
}

const isVerifiedProofRange = (o: Db["orgs"][number]): o is FacilityOrg => o.kind === "facility" && o.facilityKind === "proof_range" && o.verification.status === "verified";
const orgName = (db: Db, id: Id): string => db.orgs.find((o) => o.id === id)?.name ?? "Unknown";

function turnaround(days: number[]): Turnaround {
  return { count: days.length, medianDays: median(days), maxDays: days.length ? Math.max(...days) : null };
}

function sum(rows: DemandRow[], pick: (r: DemandRow) => number | null): number | null {
  const present = rows.map(pick).filter((v): v is number => v !== null);
  return present.length ? round2(present.reduce((a, b) => a + b, 0)) : null;
}

/** All figures of /ministry for one quarter (a label such as "Q4 FY2026-27"). `now` stamps "Computed at". */
export function ministryAggregates(db: Db, quarter: string, now: ISODateTime): MinistryAggregates {
  const { options } = ministryQuarters(db, now);
  const inQuarter = (iso: string | undefined | null): boolean => !!iso && quarterLabel(iso.length > 10 ? istDate(iso) : iso) === quarter;
  const proofRanges = db.orgs.filter(isVerifiedProofRange);
  const windows = db.windows.filter((w) => w.quarter === quarter);
  const windowIds = new Set(windows.map((w) => w.id));
  const requests = db.slotRequests.filter((s) => windowIds.has(s.windowId));

  // (1) demand against reserved capacity, per verified proof range that has a window this quarter
  const rows: DemandRow[] = [];
  for (const f of proofRanges) {
    const mine = windows.filter((w) => w.facilityId === f.id);
    if (mine.length === 0) continue;
    const states = mine.map(appliedRun);
    const allocated = states.filter((s) => s.run);
    const allocatedIds = new Set(mine.filter((w) => appliedRun(w).run).map((w) => w.id));
    const stats = allocated.map((s) => runStats(s.run as AllocationProposal));
    const distinct = new Set(states.map((s) => s.state));
    const reqCount = requests.filter((r) => r.facilityId === f.id).length;
    const placed = stats.reduce((n, s) => n + s.placed, 0);
    rows.push({
      facilityId: f.id, facility: f.name,
      windows: mine.length, reservedHours: round2(mine.reduce((n, w) => n + w.days.length * w.dayHours, 0)),
      requests: reqCount,
      allocation: distinct.size === 1 ? states[0].state : "mixed",
      placed: allocated.length ? placed : null,
      waitlisted: allocated.length ? stats.reduce((n, s) => n + s.waitlisted, 0) : null,
      // Requests of windows without an allocation are not counted as unmet: they are simply not decided yet.
      unmet: allocated.length ? Math.max(0, requests.filter((r) => allocatedIds.has(r.windowId)).length - placed) : null,
      hoursUsed: allocated.length ? round2(stats.reduce((n, s) => n + s.hoursUsed, 0)) : null,
      setupHoursSaved: allocated.length ? round2(stats.reduce((n, s) => n + s.setupHoursSaved, 0)) : null
    });
  }
  rows.sort((a, b) => a.facility.localeCompare(b.facility));
  const totals = rows.length === 0 ? null : {
    windows: rows.reduce((n, r) => n + r.windows, 0), reservedHours: round2(rows.reduce((n, r) => n + r.reservedHours, 0)),
    requests: rows.reduce((n, r) => n + r.requests, 0),
    allocation: (new Set(rows.map((r) => r.allocation)).size === 1 ? rows[0].allocation : "mixed") as RunState | "mixed",
    placed: sum(rows, (r) => r.placed), waitlisted: sum(rows, (r) => r.waitlisted), unmet: sum(rows, (r) => r.unmet),
    hoursUsed: sum(rows, (r) => r.hoursUsed), setupHoursSaved: sum(rows, (r) => r.setupHoursSaved)
  };

  // (2) slot requests by scheme and by firm type
  const appOf = (id: Id) => db.applications.find((a) => a.id === id);
  const schemeOf = (applicationId: Id): string => {
    const app = appOf(applicationId);
    const scheme = app?.schemeSnapshot !== undefined ? app.schemeSnapshot?.scheme : app?.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId)?.scheme : undefined;
    return scheme && scheme !== "own" ? SCHEMES[scheme]?.name ?? scheme : OWN_INITIATIVE;
  };
  const firmTypeLabel = (firmId: Id): string => {
    const firm = db.orgs.find((o): o is FirmOrg => o.kind === "firm" && o.id === firmId);
    return firm ? FIRM_TYPES.find((t) => t.id === firm.firmType)?.label ?? firm.firmType : "Unknown";
  };

  // (3) applications submitted in the quarter, by their status now
  const submitted = db.applications.filter((a) => a.submittedAt && inQuarter(a.submittedAt));
  const statusCounts = new Map<ApplicationStatus, number>();
  for (const a of submitted) statusCounts.set(a.status, (statusCounts.get(a.status) ?? 0) + 1);

  // (4) bumps and reinstatements in the quarter's windows
  const bumps: BumpRow[] = windows.flatMap((w) => w.bumps.map((b): BumpRow => {
    const req = db.slotRequests.find((s) => s.id === b.requestId);
    return { seq: b.seq, windowId: w.id, facility: orgName(db, w.facilityId), requestId: b.requestId, firm: req ? orgName(db, req.firmId) : "Unknown", action: b.action, reason: b.reason, by: b.by.name, at: b.at };
  })).sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);

  // (5) sealed records, in the quarter of the trial date (the placement's day at a proof range), not the day they were sealed
  const sealedRecords = db.records.filter((r) => r.seal && inQuarter(r.date));

  // (6) verified proof ranges with no window this quarter
  const rangesWithoutWindow = proofRanges.filter((f) => !windows.some((w) => w.facilityId === f.id)).map((f) => ({ facilityId: f.id, facility: f.name }))
    .sort((a, b) => a.facility.localeCompare(b.facility));

  // (7) requests raised after submission
  const raised = db.docRequests.filter((r) => inQuarter(r.createdAt));
  const stageOf = (r: (typeof raised)[number]): string => {
    const approvedAt = appOf(r.applicationId)?.approvedAt;
    return approvedAt && r.createdAt >= approvedAt ? "After approval" : "While under review";
  };
  const stageCounts = new Map<string, { facility: string; stage: string; count: number }>();
  for (const r of raised) {
    const facility = orgName(db, r.facilityId);
    const stage = stageOf(r);
    const key = `${facility}\u0000${stage}`;
    const cur = stageCounts.get(key);
    if (cur) cur.count++; else stageCounts.set(key, { facility, stage, count: 1 });
  }
  const withRequest = new Set(db.docRequests.map((r) => r.applicationId));
  const withOne = submitted.filter((a) => withRequest.has(a.id)).length;

  // (8) time to decision (submit to decision, for decisions made in the quarter) and approval to trial (record dates in the quarter)
  const decided = db.applications.filter((a) => a.submittedAt && a.decision && inQuarter(a.decision.at));
  const decisionDays = decided.map((a) => Math.max(0, daysBetween(istDate(a.submittedAt as string), istDate(a.decision!.at))));
  const trialDays = db.records.filter((r) => inQuarter(r.date)).flatMap((r) => {
    const approved = appOf(r.applicationId)?.approvedAt;
    return approved ? [Math.max(0, daysBetween(istDate(approved), r.date))] : [];
  });

  return {
    quarter, options,
    hasProofRange: proofRanges.length > 0,
    computedAt: now,
    demand: { rows, totals },
    requestsByScheme: tally(requests.map((r) => schemeOf(r.applicationId))),
    requestsByFirmType: tally(requests.map((r) => firmTypeLabel(r.firmId))),
    slotRequestTotal: requests.length,
    applicationsByStatus: STATUS_ORDER.filter((s) => statusCounts.has(s)).map((s) => ({ label: STATUS_LABELS[s], count: statusCounts.get(s) as number })),
    applicationsTotal: submitted.length,
    bumps,
    sealed: { total: sealedRecords.length, byFacility: tally(sealedRecords.map((r) => r.names.facility)) },
    rangesWithoutWindow,
    afterSubmission: {
      total: raised.length,
      byFacilityStage: [...stageCounts.values()].sort((a, b) => a.facility.localeCompare(b.facility) || a.stage.localeCompare(b.stage)),
      applicationsWithOne: withOne, applicationsSubmitted: submitted.length,
      sharePercent: submitted.length ? Math.round((withOne / submitted.length) * 100) : null
    },
    timeToDecision: turnaround(decisionDays),
    approvalToTrial: turnaround(trialDays)
  };
}
