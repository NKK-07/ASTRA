// Trial Passports: sealed records a firm chose to publish. The public passport page and the buyer dashboard read them
// here (docs/architecture.md, pipeline: firm, test range, QA, buyer). Pure.
import type { CanonicalRecordV2, Seal } from "../../core/seal";
import { can } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Db, Id, ISODate, ISODateTime, Outcome, SignoffRole, TrialRecord } from "../types";
import { OUTCOME_LABELS, signoffLabel } from "./records";

/** The roles that count as quality assurance in the pipeline. A facility's own QA liaison today; outside certifiers are phase 2. */
const QA_ROLES: SignoffRole[] = ["qa_liaison"];

export type StationKey = "firm" | "range" | "qa" | "buyer";
export interface Station {
  key: StationKey;
  title: string;
  /** done: this step is in the sealed trail. phase2: the pipeline reaches here in a later phase. */
  state: "done" | "phase2";
  lines: string[];
}

export interface PassportSigner { role: string; org: string; at: ISODateTime }

export interface PassportPage {
  id: Id;
  record: TrialRecord;
  firm: string; facility: string; product: string; test: string; family: string;
  date: ISODate;
  outcome: Outcome; outcomeLabel: string; remarks: string;
  acceptanceCriterion: string | null;
  signers: PassportSigner[];
  qaSigned: boolean;
  sealedAt: ISODateTime;
  publishedAt: ISODateTime;
  devKey: boolean;
  fileCount: number;
  stations: Station[];
}

const published = (r: TrialRecord): r is TrialRecord & Required<Pick<TrialRecord, "seal" | "passport" | "result">> => !!r.seal && !!r.passport && !!r.result;

function familyOf(db: Db, r: TrialRecord): string {
  return db.facilityTests.find((t) => t.id === r.testId)?.family ?? "";
}

/** One published Trial Passport, for anyone with the link; null when the record does not exist or is not published. */
export function passportPage(db: Db, recordId: Id): PassportPage | null {
  const r = db.records.find((x) => x.id === recordId);
  if (!r || !published(r)) return null;
  const signers: PassportSigner[] = r.signoffs.map((s) => ({ role: signoffLabel(db, r.facilityId, s.role), org: s.orgName, at: s.at }));
  const qa = r.signoffs.filter((s) => QA_ROLES.includes(s.role));
  const range = r.signoffs.filter((s) => s.role !== "firm_representative" && !QA_ROLES.includes(s.role));
  const stations: Station[] = [
    { key: "firm", title: "Firm", state: "done", lines: [r.names.firm, r.names.product] },
    { key: "range", title: "Test range", state: "done", lines: [r.names.facility, `${r.names.test}, ${r.date}`, ...(range.length ? [`Signed by ${range.map((s) => signoffLabel(db, r.facilityId, s.role)).join(", ")}`] : [])] },
    qa.length
      ? { key: "qa", title: "Quality assurance", state: "done", lines: [`Signed inside the record by ${qa.map((s) => signoffLabel(db, r.facilityId, s.role)).join(", ")}`] }
      : { key: "qa", title: "Quality assurance", state: "phase2", lines: ["No QA sign-off on this record. Outside certifiers join in phase 2."] },
    { key: "buyer", title: "Buyer", state: "done", lines: [`Published for buyers on ${r.passport.publishedAt.slice(0, 10)}`] }
  ];
  return {
    id: r.id, record: r,
    firm: r.names.firm, facility: r.names.facility, product: r.names.product, test: r.names.test, family: familyOf(db, r),
    date: r.date,
    outcome: r.result.outcome, outcomeLabel: OUTCOME_LABELS[r.result.outcome], remarks: r.result.remarks,
    acceptanceCriterion: r.acceptanceCriterion ?? null,
    signers, qaSigned: qa.length > 0,
    sealedAt: r.seal.signedAt, publishedAt: r.passport.publishedAt, devKey: r.seal.dev,
    fileCount: r.files.length,
    stations
  };
}

/** What the passport page shows, without the stored record: the same for a stored passport and for a link. */
export type PassportShown = Omit<PassportPage, "record">;

/**
 * The passport for a sealed record that travelled in a link (lib/core/passportLink.ts). Everything shown comes from the
 * sealed record itself, so the seal check covers it; only the publication time travels outside the seal, as it does for
 * a stored passport. Organisations are shown by side: the firm representative for the firm, every other role for the range.
 */
export function passportFromSealed(c: CanonicalRecordV2, seal: Seal, publishedAt: ISODateTime): PassportShown {
  const label = (role: string) => (role === "firm_representative" ? "Firm representative" : roleLabel(role as never) ?? role);
  const signers: PassportSigner[] = c.signoffs.map((s) => ({ role: label(s.role), org: s.role === "firm_representative" ? c.names.firm : c.names.facility, at: s.at }));
  const qa = c.signoffs.filter((s) => QA_ROLES.includes(s.role as SignoffRole));
  const range = c.signoffs.filter((s) => s.role !== "firm_representative" && !QA_ROLES.includes(s.role as SignoffRole));
  const outcome = c.result.outcome as Outcome;
  return {
    id: c.id, firm: c.names.firm, facility: c.names.facility, product: c.names.product, test: c.names.test, family: "",
    date: c.date, outcome, outcomeLabel: OUTCOME_LABELS[outcome], remarks: c.result.remarks, acceptanceCriterion: c.acceptanceCriterion,
    signers, qaSigned: qa.length > 0, sealedAt: seal.signedAt, publishedAt, devKey: seal.dev, fileCount: c.files.length,
    stations: [
      { key: "firm", title: "Firm", state: "done", lines: [c.names.firm, c.names.product] },
      { key: "range", title: "Test range", state: "done", lines: [c.names.facility, `${c.names.test}, ${c.date}`, ...(range.length ? [`Signed by ${range.map((s) => label(s.role)).join(", ")}`] : [])] },
      qa.length
        ? { key: "qa", title: "Quality assurance", state: "done", lines: [`Signed inside the record by ${qa.map((s) => label(s.role)).join(", ")}`] }
        : { key: "qa", title: "Quality assurance", state: "phase2", lines: ["No QA sign-off on this record. Outside certifiers join in phase 2."] },
      { key: "buyer", title: "Buyer", state: "done", lines: [`Published for buyers on ${publishedAt.slice(0, 10)}`] }
    ]
  };
}

export interface BuyerRow {
  id: Id;
  product: string; firm: string; facility: string; test: string; family: string;
  date: ISODate; outcome: Outcome; outcomeLabel: string;
  qaSigned: boolean; devKey: boolean;
  publishedAt: ISODateTime;
}

export interface BuyerDashboard {
  rows: BuyerRow[];
  totals: { passports: number; products: number; firms: number; facilities: number; passed: number; qaSigned: number };
  families: string[];
}

/**
 * Published Trial Passports for the people who buy: MoD oversight and platform admins in phase 1. Newest trial first,
 * never ranked or scored: the dashboard shows evidence and leaves the choice to the buyer. Null when the person may not see it.
 */
export function buyerDashboard(db: Db, viewer: ActorRef | null | undefined): BuyerDashboard | null {
  if (!can(db, viewer, "oversight.view")) return null;
  const rows: BuyerRow[] = db.records.filter(published)
    .map((r) => ({
      id: r.id, product: r.names.product, firm: r.names.firm, facility: r.names.facility, test: r.names.test, family: familyOf(db, r),
      date: r.date, outcome: r.result.outcome, outcomeLabel: OUTCOME_LABELS[r.result.outcome],
      qaSigned: r.signoffs.some((s) => QA_ROLES.includes(s.role)), devKey: r.seal.dev, publishedAt: r.passport.publishedAt
    }))
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? 1 : -1));
  const uniq = (xs: string[]) => new Set(xs).size;
  return {
    rows,
    totals: {
      passports: rows.length,
      products: uniq(rows.map((r) => `${r.firm}\u0000${r.product}`)),
      firms: uniq(rows.map((r) => r.firm)),
      facilities: uniq(rows.map((r) => r.facility)),
      passed: rows.filter((r) => r.outcome === "passed").length,
      qaSigned: rows.filter((r) => r.qaSigned).length
    },
    families: [...new Set(rows.map((r) => r.family).filter(Boolean))].sort()
  };
}

export interface BuyerFilter { q: string; family: string; outcome: Outcome | ""; qaOnly: boolean }

/** Narrows the rows by free text (product, firm, facility, test), test family, outcome and QA sign-off. */
export function filterBuyerRows(rows: BuyerRow[], f: BuyerFilter): BuyerRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) =>
    (!q || [r.product, r.firm, r.facility, r.test].some((x) => x.toLowerCase().includes(q))) &&
    (!f.family || r.family === f.family) &&
    (!f.outcome || r.outcome === f.outcome) &&
    (!f.qaOnly || r.qaSigned));
}
