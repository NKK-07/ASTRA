// Trial records as the signed-in person sees them (docs/plan.md 3.7, 6.5; M4-08). Pure.
// `buildCanonical` is the one place a stored record becomes the sealed shape; the browser and the sealRecord command both call it.
import { SEAL_ISSUER, type CanonicalRecordV2 } from "../../core/seal";
import { acting } from "../access";
import { DomainError } from "../errors";
import { activeRoles, can } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, Id, ISODate, ISODateTime, Outcome, SignoffRole, TrialRecord } from "../types";

/** The record in the exact shape that is hashed and signed (plan 2.6). Throws when no result has been entered yet. */
export function buildCanonical(record: TrialRecord, instanceId: string): CanonicalRecordV2 {
  if (!record.result) throw new DomainError("not_allowed_in_state", "Enter a result first.");
  return {
    v: 2,
    issuer: SEAL_ISSUER,
    instanceId,
    id: record.id,
    applicationId: record.applicationId,
    firmId: record.firmId,
    facilityId: record.facilityId,
    productId: record.productId,
    testId: record.testId,
    date: record.date,
    names: { firm: record.names.firm, facility: record.names.facility, product: record.names.product, test: record.names.test },
    acceptanceCriterion: record.acceptanceCriterion ?? null,
    result: { outcome: record.result.outcome, remarks: record.result.remarks, notConductedReason: record.result.notConductedReason ?? null },
    files: record.files.map((f) => ({ name: f.file.name, size: f.file.size, sha256: f.file.sha256, kind: f.kind, side: f.side })),
    signoffs: record.signoffs.map((s) => ({ role: s.role, accountId: s.accountId, name: s.name, at: s.at }))
  };
}

export const OUTCOME_LABELS: Record<Outcome, string> = { passed: "Passed", failed: "Failed", not_conducted: "Not conducted", partial: "Partial" };
export const FILE_KIND_SUGGESTIONS = ["Instrument data", "Photo", "Video", "Report", "Calibration certificate"];

/** Which side is looking at a record. */
export type RecordViewer = "facility" | "firm" | "oversight";

/** Which side the person is on for this record; null when they may not see it. */
export function recordViewerKind(db: Db, viewer: ActorRef | null | undefined, rec: Pick<TrialRecord, "firmId" | "facilityId">): RecordViewer | null {
  const a = acting(db, viewer);
  if (!a) return null;
  if (a.org.kind === "firm") return a.org.id === rec.firmId ? "firm" : null;
  if (a.org.kind === "facility") return a.org.id === rec.facilityId ? "facility" : null;
  return can(db, viewer, "oversight.view") ? "oversight" : null;
}

const facilityOf = (db: Db, id: Id): FacilityOrg | undefined => db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);

/** The label of a sign-off role, using the facility's own name for a custom role. */
export function signoffLabel(db: Db, facilityId: Id, role: SignoffRole): string {
  if (role === "firm_representative") return "Firm representative";
  return roleLabel(role, facilityOf(db, facilityId)?.customRoles ?? []);
}

/** The required roles nobody has signed for yet, in the test's order. */
export const missingSignoffs = (rec: Pick<TrialRecord, "requiredSignoffs" | "signoffs">): SignoffRole[] =>
  rec.requiredSignoffs.filter((r) => !rec.signoffs.some((s) => s.role === r));

/** Whether the person holds this sign-off role for this record: an active facility role at the record's facility, or firm admin of its firm. */
export function holdsSignoffRole(db: Db, viewer: ActorRef | null | undefined, rec: Pick<TrialRecord, "firmId" | "facilityId">, role: SignoffRole): boolean {
  const a = acting(db, viewer);
  if (!a) return false;
  const roles = activeRoles(db, a.account.id, a.org.id) as string[];
  if (role === "firm_representative") return a.org.kind === "firm" && a.org.id === rec.firmId && roles.includes("firm_admin");
  return a.org.kind === "facility" && a.org.id === rec.facilityId && roles.includes(role);
}

export interface RecordRow {
  id: Id; label: string;
  firm: string; facility: string; product: string; test: string; date: ISODate;
  sealed: boolean; sealedAt: ISODateTime | null;
  outcome: Outcome | null;
  signed: number; required: number;
}

/** The records this person may see, newest first: their firm's, their facility's, or (platform admin, MoD) all. */
export function recordsList(db: Db, viewer: ActorRef | null | undefined): RecordRow[] {
  const mine = db.records.filter((r) => recordViewerKind(db, viewer, r));
  return [...mine].reverse().map((r) => ({
    id: r.id, label: `${r.id} · ${db.meta.instanceId.slice(0, 8)}`,
    firm: r.names.firm, facility: r.names.facility, product: r.names.product, test: r.names.test, date: r.date,
    sealed: !!r.seal, sealedAt: r.seal?.signedAt ?? null, outcome: r.result?.outcome ?? null,
    signed: r.requiredSignoffs.length - missingSignoffs(r).length, required: r.requiredSignoffs.length
  }));
}

export interface SignoffRow {
  role: SignoffRole; label: string;
  /** Who signed and when; undefined while waiting. */
  signed?: { name: string; at: ISODateTime };
  /** The person can sign as this role right now. */
  canSign: boolean;
  /** "Waiting for a Safety officer" when unsigned and the person cannot sign. */
  waitingText: string | null;
}
export interface ReadyItem { key: "result" | "signoffs" | "file"; label: string; ok: boolean }

export interface RecordPage {
  record: TrialRecord;
  viewer: RecordViewer;
  /** "REC-0001 · 3f9a2c1b" */
  label: string;
  sealed: boolean;
  /** "Open: result entered, 2 of 3 sign-offs. Waiting for: Firm representative." For a sealed record the page writes "Sealed on {date-time}" from `sealedAt`. */
  statusLine: string;
  sealedAt: ISODateTime | null;
  /** The trial date is after `today`. */
  dateInFuture: boolean;
  signoffs: SignoffRow[];
  ready: ReadyItem[];
  readyToSeal: boolean;
  /** Facility staff (or, if the facility allows, the firm) may add files while the record is open. */
  canAddFiles: boolean;
  canEnterResult: boolean;
  canSeal: boolean;
  /** Anyone who can see the record may verify it. */
  canVerify: boolean;
  /** The firm's admin may publish or withdraw the sealed record as a public Trial Passport. */
  canManagePassport: boolean;
  /** When the record was published as a Trial Passport; null while private. */
  passportPublishedAt: ISODateTime | null;
}

/** Everything the record page needs; null when the record does not exist or the person may not see it. */
export function recordPage(db: Db, viewer: ActorRef | null | undefined, recordId: Id, today: ISODate): RecordPage | null {
  const record = db.records.find((r) => r.id === recordId);
  if (!record) return null;
  const kind = recordViewerKind(db, viewer, record);
  if (!kind) return null;
  const facility = facilityOf(db, record.facilityId);
  const open = !record.seal;
  const missing = missingSignoffs(record);
  const required = record.requiredSignoffs.length;

  const signoffs: SignoffRow[] = record.requiredSignoffs.map((role) => {
    const s = record.signoffs.find((x) => x.role === role);
    const label = signoffLabel(db, record.facilityId, role);
    const canSign = open && !!record.result && !s && holdsSignoffRole(db, viewer, record, role);
    return {
      role, label,
      ...(s ? { signed: { name: s.name, at: s.at } } : {}),
      canSign,
      waitingText: s || canSign ? null : `Waiting for ${/^[AEIOU]/i.test(label) ? "an" : "a"} ${label}`
    };
  });
  const ready: ReadyItem[] = [
    { key: "result", label: "A result is entered", ok: !!record.result },
    { key: "signoffs", label: required === 0 ? "No sign-offs are required" : `All sign-offs are done (${required - missing.length} of ${required})`, ok: missing.length === 0 },
    { key: "file", label: "At least one file is attached", ok: record.files.length > 0 }
  ];
  const readyToSeal = open && ready.every((x) => x.ok);

  const statusLine = open
    ? `Open: ${record.result ? "result entered" : "no result yet"}, ${required - missing.length} of ${required} sign-offs.` +
      (missing.length ? ` Waiting for: ${missing.map((r) => signoffLabel(db, record.facilityId, r)).join(", ")}.` : "")
    : `Sealed on ${record.seal!.signedAt}`;

  const staff = kind === "facility";
  return {
    record, viewer: kind, label: `${record.id} · ${db.meta.instanceId.slice(0, 8)}`, sealed: !open,
    statusLine, sealedAt: record.seal?.signedAt ?? null, dateInFuture: record.date > today,
    signoffs, ready, readyToSeal,
    canAddFiles: open && ((staff && can(db, viewer, "facility.add_record_files")) || (kind === "firm" && can(db, viewer, "firm.add_record_files") && !!facility?.settings.firmMayAddRecordFiles)),
    canEnterResult: open && staff && can(db, viewer, "facility.enter_result"),
    canSeal: open && staff && can(db, viewer, "facility.seal"),
    canVerify: true,
    canManagePassport: !open && kind === "firm" && can(db, viewer, "firm.publish_passport"),
    passportPublishedAt: record.passport?.publishedAt ?? null
  };
}
