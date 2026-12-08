// Trial records (docs/plan.md 3.7, M4-08): create from a placement, add files, enter the result, sign off, seal.
// A record is sealed by the server's key over a canonical string the browser built; the command re-builds that string
// itself and refuses if the record changed in between. Once sealed, every command except recordVerification refuses.
// Every audit entry carries the firm, the facility and the application (record-related entries, plan 4.4).
import { isISODate } from "../../core/dates";
import { canonicalString, type Seal, type VerifyStatus } from "../../core/seal";
import { acting } from "../access";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput, type FileInput } from "../files";
import { nextId } from "../ids";
import { assertCan, assertFacilityCap, assertFirmCap, facilityOf, firmOf } from "../permissions";
import { actorStamp } from "../stamp";
import type { Application, Db, EvidenceFile, FacilityTest, Id, ISODate, Outcome, SignoffRole, TrialRecord } from "../types";
import { splitApplicationLines } from "../views/application";
import { buildCanonical, missingSignoffs, recordViewerKind, signoffLabel } from "../views/records";
import type { Command, Ctx } from "./types";

export const SEALED_MESSAGE = "This record is sealed and cannot change";
export const CHANGED_WHILE_SEALING_MESSAGE = "The record changed while it was being sealed. Seal it again.";
export const MAX_FILES_PER_RECORD = 50;
export const MAX_REMARKS = 2000;
export const MAX_KIND = 60;
export const OUTCOMES: Outcome[] = ["passed", "failed", "not_conducted", "partial"];
const VERIFY_STATUSES: VerifyStatus[] = ["valid", "tampered", "unknown_key", "revoked_key", "outside_validity", "bad_signature", "dev_key"];

const scopeOf = (r: Pick<TrialRecord, "firmId" | "facilityId" | "applicationId">) => ({ firmId: r.firmId, facilityId: r.facilityId, applicationId: r.applicationId });
const recTarget = (r: Pick<TrialRecord, "id">) => ({ kind: "record" as const, id: r.id });

/** Finds the record after the capability check, so someone who may not act learns nothing about whether it exists. */
function recordFor(db: Db, recordId: unknown): TrialRecord | undefined {
  return typeof recordId === "string" ? db.records.find((r) => r.id === recordId) : undefined;
}
const notFound = () => new DomainError("not_found", "That trial record does not exist.");
function assertOpen(rec: TrialRecord): void {
  if (rec.seal) throw new DomainError("not_allowed_in_state", SEALED_MESSAGE);
}

// ---------- createRecord ----------

export interface CreateRecordInput {
  applicationId: Id;
  testId: Id;
  /** Required at a proof range: the placement in a published window. The trial date is then that day. */
  slotRequestId?: Id;
  /** Other facility kinds: the trial date. Ignored at a proof range. */
  date?: ISODate;
}

/** The names of the before-trial lines that apply, are required and are neither answered nor waived. */
function beforeTrialOutstanding(db: Db, app: Application): string[] {
  return splitApplicationLines(db, app).neededNow
    .filter((s) => s.line.stage === "before_trial" && s.line.effectiveRequirement === "required" && s.line.applies === true && (s.status === "missing" || s.status === "waiver_pending"))
    .map((s) => s.line.name);
}

/** The day a request holds in a published window, or null. */
function placementDate(db: Db, slotRequestId: Id): ISODate | null {
  const sr = db.slotRequests.find((s) => s.id === slotRequestId);
  const win = sr && db.windows.find((w) => w.id === sr.windowId);
  if (!sr || !win || win.status !== "published") return null;
  const proposal = win.proposals.find((p) => p.no === win.publishedProposalNo);
  const placed = proposal?.result.placements.find((p) => p.requestId === sr.id);
  return placed ? (win.days[placed.day] ?? null) : null;
}

/** Opens the record for one test of an approved application. Returns its id. */
export const createRecord: Command<CreateRecordInput, { recordId: Id }> = (db, ctx, input) => {
  const app = typeof input?.applicationId === "string" ? db.applications.find((a) => a.id === input.applicationId) : undefined;
  if (!app) {
    assertCan(db, ctx.actor, "facility.create_record");
    throw new DomainError("not_found", "That application does not exist.");
  }
  assertFacilityCap(db, ctx.actor, app.facilityId, "facility.create_record");
  const facility = facilityOf(db, app.facilityId)!;
  if (app.status !== "approved") throw new DomainError("not_allowed_in_state", "A trial record can be opened only for an approved application.");

  const test: FacilityTest | undefined = db.facilityTests.find((t) => t.id === input.testId && t.facilityId === facility.id);
  if (!test || !app.testIds.includes(test.id)) throw new DomainError("invalid", "That test is not part of this application.");
  if (db.records.some((r) => r.applicationId === app.id && r.testId === test.id)) {
    throw new DomainError("conflict", "This test already has a trial record for this application.");
  }

  let date: ISODate;
  let slotRequestId: Id | undefined;
  let windowId: Id | undefined;
  if (facility.facilityKind === "proof_range") {
    if (typeof input.slotRequestId !== "string") throw new DomainError("invalid", "A trial record at a proof range starts from a placement in a published window.");
    const sr = db.slotRequests.find((s) => s.id === input.slotRequestId);
    if (!sr || sr.facilityId !== facility.id || sr.applicationId !== app.id || sr.testId !== test.id) {
      throw new DomainError("invalid", "That slot request does not belong to this application and test.");
    }
    const day = placementDate(db, sr.id);
    if (!day) throw new DomainError("not_allowed_in_state", "That request has no place in a published window.");
    date = day; slotRequestId = sr.id; windowId = sr.windowId;
  } else {
    if (typeof input.date !== "string" || !isISODate(input.date)) throw new DomainError("invalid", "Enter the trial date.");
    date = input.date;
  }

  const outstanding = beforeTrialOutstanding(db, app);
  if (outstanding.length) throw new DomainError("not_allowed_in_state", `Before-trial requirements outstanding: ${outstanding.join(", ")}`);

  const firm = firmOf(db, app.firmId);
  const product = db.products.find((p) => p.id === app.productId);
  const productName = product?.name ?? app.productSnapshot?.name;
  if (!firm || !productName) throw new DomainError("not_found", "The firm or product of this application no longer exists.");

  const stamp = actorStamp(db, ctx.actor!);
  const rec: TrialRecord = {
    id: nextId(db, "REC"), applicationId: app.id, firmId: app.firmId, facilityId: facility.id, productId: app.productId, testId: test.id,
    ...(slotRequestId ? { slotRequestId, windowId } : {}),
    date,
    names: { firm: firm.name, facility: facility.name, product: productName, test: test.name },
    requiredSignoffs: [...test.signoffRoles],
    ...(test.acceptanceCriterion ? { acceptanceCriterion: test.acceptanceCriterion } : {}),
    files: [], signoffs: [], verifications: [], createdAt: ctx.now, createdBy: stamp
  };
  db.records.push(rec);
  if (!app.openedStages.includes("after_trial")) app.openedStages.push("after_trial");
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "record.created", recTarget(rec), { record: rec.id, app: app.id }, scopeOf(rec));
  return { recordId: rec.id };
};

// ---------- addRecordFiles ----------

export interface AddRecordFilesInput {
  recordId: Id;
  /** `kind` is free text ("Instrument data", "Photo", ...). */
  files: { file: FileInput; kind: string }[];
}

/** Facility staff any time before sealing; the firm's admin when the facility allows it. Returns nothing. */
export const addRecordFiles: Command<AddRecordFilesInput> = (db, ctx, input) => {
  const rec = recordFor(db, input?.recordId);
  if (!rec) {
    assertCan(db, ctx.actor, "facility.add_record_files", "Your role in this organisation cannot do that.");
    throw notFound();
  }
  const actingOrg = db.orgs.find((o) => o.id === ctx.actor?.orgId);
  let side: EvidenceFile["side"];
  if (actingOrg?.kind === "firm") {
    assertFirmCap(db, ctx.actor, rec.firmId, "firm.add_record_files");
    if (!facilityOf(db, rec.facilityId)?.settings.firmMayAddRecordFiles) {
      throw new DomainError("forbidden", "This facility does not let firms add files to its trial records.");
    }
    side = "firm";
  } else {
    assertFacilityCap(db, ctx.actor, rec.facilityId, "facility.add_record_files");
    side = "facility";
  }
  assertOpen(rec);
  if (!Array.isArray(input.files) || input.files.length === 0) throw new DomainError("invalid", "Choose at least one file.");
  if (rec.files.length + input.files.length > MAX_FILES_PER_RECORD) throw new DomainError("invalid", `A record can hold at most ${MAX_FILES_PER_RECORD} files.`);

  const stamp = actorStamp(db, ctx.actor!);
  const added: EvidenceFile[] = input.files.map((f) => {
    const kind = typeof f?.kind === "string" ? f.kind.trim().replace(/\s+/g, " ") : "";
    if (!kind) throw new DomainError("invalid", "Say what kind of file each one is, for example Photo or Report.");
    if (kind.length > MAX_KIND) throw new DomainError("invalid", `The kind of a file can be at most ${MAX_KIND} characters.`);
    return { file: fileRefFromInput(f.file, ctx.actor!.accountId, ctx.now), kind, side, addedBy: stamp, addedAt: ctx.now };
  });
  rec.files.push(...added);
  appendAudit(db, ctx, "record.files_added", recTarget(rec), { record: rec.id, count: added.length }, scopeOf(rec));
};

// ---------- enterResult ----------

export interface EnterResultInput {
  recordId: Id;
  outcome: Outcome;
  remarks: string;
  /** Required when the outcome is not_conducted; dropped otherwise. */
  notConductedReason?: string;
}

/** Range officer or operator. Editable until sealed; each change is audited. Returns nothing. */
export const enterResult: Command<EnterResultInput> = (db, ctx, input) => {
  const rec = recordFor(db, input?.recordId);
  if (!rec) {
    assertCan(db, ctx.actor, "facility.enter_result");
    throw notFound();
  }
  assertFacilityCap(db, ctx.actor, rec.facilityId, "facility.enter_result");
  assertOpen(rec);
  if (!OUTCOMES.includes(input.outcome)) throw new DomainError("invalid", "Choose an outcome.");
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() : "";
  if (remarks.length > MAX_REMARKS) throw new DomainError("invalid", `Remarks can be at most ${MAX_REMARKS} characters.`);
  let reason: string | undefined;
  if (input.outcome === "not_conducted") {
    reason = typeof input.notConductedReason === "string" ? input.notConductedReason.trim() : "";
    if (reason.length < 3) throw new DomainError("invalid", "Say why the trial was not conducted.");
    if (reason.length > MAX_REMARKS) throw new DomainError("invalid", `The reason can be at most ${MAX_REMARKS} characters.`);
  }
  rec.result = {
    outcome: input.outcome, remarks, ...(reason ? { notConductedReason: reason } : {}),
    enteredBy: actorStamp(db, ctx.actor!), at: ctx.now
  };
  appendAudit(db, ctx, "record.result_entered", recTarget(rec), { record: rec.id, outcome: input.outcome }, scopeOf(rec));
};

// ---------- signRecord ----------

/**
 * Signs as one required role. The signer holds that role actively at the record's facility, or the role is
 * "firm_representative" and the signer is a firm admin of the record's firm. A person may sign several roles they hold.
 */
export const signRecord: Command<{ recordId: Id; role: SignoffRole }> = (db, ctx, input) => {
  const a = acting(db, ctx.actor);
  if (!a || !ctx.actor) throw new DomainError("forbidden", "Sign in first.");
  const rec = recordFor(db, input?.recordId);
  const kind = rec ? recordViewerKind(db, ctx.actor, rec) : null;
  if (!rec || (kind !== "facility" && kind !== "firm")) throw rec ? new DomainError("forbidden", "That record belongs to another organisation.") : notFound();
  assertOpen(rec);
  if (!rec.requiredSignoffs.includes(input.role)) {
    throw new DomainError("invalid", `This test does not need a sign-off as ${signoffLabel(db, rec.facilityId, input.role)}.`);
  }
  const label = signoffLabel(db, rec.facilityId, input.role);
  if (rec.signoffs.some((s) => s.role === input.role)) throw new DomainError("conflict", `${label} has already signed.`);
  const roles = db.memberships.find((m) => m.accountId === a.account.id && m.orgId === a.org.id)?.grants.filter((g) => g.status === "active").map((g) => g.role as string) ?? [];
  if (input.role === "firm_representative") {
    if (kind !== "firm" || !roles.includes("firm_admin")) throw new DomainError("forbidden", `Only a firm admin of ${rec.names.firm} can sign as firm representative.`);
  } else if (kind !== "facility" || !roles.includes(input.role)) {
    throw new DomainError("forbidden", `You do not hold the ${label} role at ${rec.names.facility}.`);
  }
  if (!rec.result) throw new DomainError("not_allowed_in_state", "Enter a result before signing.");
  rec.signoffs.push({ role: input.role, accountId: a.account.id, name: a.account.name, orgId: a.org.id, orgName: a.org.name, at: ctx.now });
  appendAudit(db, ctx, "record.signed", recTarget(rec), { record: rec.id, role: input.role }, scopeOf(rec));
};

// ---------- sealRecord ----------

export interface SealRecordInput {
  recordId: Id;
  /** The canonical string the browser sent to the sealing service. */
  canonical: string;
  seal: Seal;
}

/** The application is completed when every one of its tests has a sealed record. */
function completeIfDone(db: Db, ctx: Ctx, rec: TrialRecord): void {
  const app = db.applications.find((a) => a.id === rec.applicationId);
  if (!app || app.status !== "approved") return;
  if (!app.testIds.every((t) => db.records.some((r) => r.applicationId === app.id && r.testId === t && r.seal))) return;
  app.status = "completed";
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.completed", { kind: "application", id: app.id }, { app: app.id }, scopeOf(rec));
}

const HEX64 = /^[0-9a-f]{64}$/;

/** Stores the seal. Refuses unless a result, every required sign-off and a file exist, and the record is exactly what was sealed. Returns nothing. */
export const sealRecord: Command<SealRecordInput> = (db, ctx, input) => {
  const rec = recordFor(db, input?.recordId);
  if (!rec) {
    assertCan(db, ctx.actor, "facility.seal");
    throw notFound();
  }
  assertFacilityCap(db, ctx.actor, rec.facilityId, "facility.seal");
  assertOpen(rec);
  if (!rec.result) throw new DomainError("not_allowed_in_state", "Enter a result before sealing.");
  const missing = missingSignoffs(rec);
  if (missing.length) {
    throw new DomainError("not_allowed_in_state", `Every sign-off is needed before sealing. Waiting for: ${missing.map((r) => signoffLabel(db, rec.facilityId, r)).join(", ")}.`);
  }
  if (rec.files.length === 0) throw new DomainError("not_allowed_in_state", "Add at least one file before sealing.");

  if (typeof input.canonical !== "string" || input.canonical !== canonicalString(buildCanonical(rec, db.meta.instanceId))) {
    throw new DomainError("conflict", CHANGED_WHILE_SEALING_MESSAGE);
  }
  const s = input.seal as Partial<Seal> | undefined;
  const ok = !!s && typeof s === "object" && typeof s.digest === "string" && HEX64.test(s.digest) && typeof s.signature === "string" && s.signature !== "" &&
    typeof s.keyId === "string" && s.keyId !== "" && typeof s.signedAt === "string" && s.alg === "Ed25519" && s.payloadVersion === 2 && typeof s.dev === "boolean";
  if (!ok) throw new DomainError("invalid", "The sealing service sent back something that is not a seal. Nothing was sealed.");
  if (s!.instanceId !== db.meta.instanceId) throw new DomainError("invalid", "That seal was made for another copy of the prototype. Nothing was sealed.");

  rec.seal = { digest: s!.digest!, signature: s!.signature!, keyId: s!.keyId!, signedAt: s!.signedAt!, instanceId: s!.instanceId!, alg: "Ed25519", payloadVersion: 2, dev: s!.dev! };
  appendAudit(db, ctx, "record.sealed", recTarget(rec), { record: rec.id, key: rec.seal.keyId }, scopeOf(rec));
  completeIfDone(db, ctx, rec);
};

// ---------- recordVerification ----------

/** Remembers that someone verified a sealed record, and what the verdict was (append-only). Returns nothing. */
export const recordVerification: Command<{ recordId: Id; status: VerifyStatus }> = (db, ctx, input) => {
  if (!acting(db, ctx.actor)) throw new DomainError("forbidden", "Sign in first.");
  const rec = recordFor(db, input?.recordId);
  if (!rec || !recordViewerKind(db, ctx.actor, rec)) throw notFound();
  if (!rec.seal) throw new DomainError("not_allowed_in_state", "Only a sealed record can be verified.");
  if (!VERIFY_STATUSES.includes(input.status)) throw new DomainError("invalid", "That is not a verification result.");
  rec.verifications.push({ status: input.status, at: ctx.now, by: actorStamp(db, ctx.actor!) });
  appendAudit(db, ctx, "record.verified", recTarget(rec), { record: rec.id, status: input.status }, scopeOf(rec));
};

// ---------- Trial Passport ----------

/** The firm's own sealed record, for the firm's admin. Facility staff, other firms and signed-out callers get the same refusals as for any record. */
function ownSealedRecord(db: Db, ctx: Ctx, recordId: unknown): TrialRecord {
  if (!acting(db, ctx.actor)) throw new DomainError("forbidden", "Sign in first.");
  const rec = recordFor(db, recordId);
  if (!rec) throw notFound();
  if (recordViewerKind(db, ctx.actor, rec) !== "firm") throw new DomainError("forbidden", "Only the firm that was tested can publish its Trial Passport.");
  assertFirmCap(db, ctx.actor, rec.firmId, "firm.publish_passport");
  if (!rec.seal) throw new DomainError("not_allowed_in_state", "Only a sealed record can become a Trial Passport.");
  return rec;
}

/**
 * Makes a sealed record public as a Trial Passport: anyone with the link can see its sealed contents and check the seal.
 * Only the firm decides. The seal is unchanged: the passport flag is not part of the sealed record. Returns nothing.
 */
export const publishPassport: Command<{ recordId: Id }> = (db, ctx, input) => {
  const rec = ownSealedRecord(db, ctx, input?.recordId);
  if (rec.passport) throw new DomainError("conflict", "This Trial Passport is already published.");
  rec.passport = { publishedAt: ctx.now, by: actorStamp(db, ctx.actor!) };
  appendAudit(db, ctx, "record.passport_published", recTarget(rec), { record: rec.id }, scopeOf(rec));
};

/** Takes a published Trial Passport down again. Copies already downloaded still verify. Returns nothing. */
export const withdrawPassport: Command<{ recordId: Id }> = (db, ctx, input) => {
  const rec = ownSealedRecord(db, ctx, input?.recordId);
  if (!rec.passport) throw new DomainError("not_allowed_in_state", "This Trial Passport is not published.");
  delete rec.passport;
  appendAudit(db, ctx, "record.passport_withdrawn", recTarget(rec), { record: rec.id }, scopeOf(rec));
};
