// Fixtures for the visibility policy tests (M3-04). The people, firms and facilities are built through the real commands.
// Applications, requests and records do not have commands yet in this lane, so `inject*` puts a minimal one into a copy of
// the database; the policy functions and `logFileAccess` are pure over a Db, so the copy is enough for them. The command-driven
// versions of these tests are `it.todo` lines in the test files, to be filled in once createDraft and submitApplication exist.
import { COMMANDS } from "@/lib/domain/commands";
import type { MergedLine, Stage } from "@/lib/core/checklist";
import { actorStamp } from "@/lib/domain/stamp";
import type { Application, AttachedFile, Db, DocumentRequest, FacilityRole, FileRef, TrialRecord } from "@/lib/domain/types";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility, setupFirm } from "./helpers";

export async function policyWorld() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const firmA = await setupFirm(h, admin, { name: "Alpha Defence Pvt Ltd", email: "firma@example.test" });
  const firmB = await setupFirm(h, admin, { name: "Beta Systems", email: "firmb@example.test" });
  const facA = await setupFacility(h, admin, { name: "Proof Range A", email: "ownera@example.test" });
  const staff: Record<string, { accountId: string }> = {};
  for (const [key, name, role] of [["safety", "Safety One", "safety_officer"], ["operator", "Operator One", "operator"], ["qa", "QA One", "qa_liaison"]] as const) {
    h.as(facA.ownerId, facA.facilityId);
    const s = await addStaff(h, name, `${key}@example.test`, [role as FacilityRole]);
    await chooseOwnPasscode(h, s.accountId, facA.facilityId);
    staff[key] = { accountId: s.accountId };
  }
  const facB = await setupFacility(h, admin, { name: "Proof Range B", email: "ownerb@example.test" });
  const db = () => h.state()!.db as Db;
  const as = {
    firmA: { accountId: firmA.accountId, orgId: firmA.firmId },
    firmB: { accountId: firmB.accountId, orgId: firmB.firmId },
    ownerA: { accountId: facA.ownerId, orgId: facA.facilityId },
    safetyA: { accountId: staff.safety.accountId, orgId: facA.facilityId },
    operatorA: { accountId: staff.operator.accountId, orgId: facA.facilityId },
    qaA: { accountId: staff.qa.accountId, orgId: facA.facilityId },
    ownerB: { accountId: facB.ownerId, orgId: facB.facilityId },
    admin: { accountId: admin.accountId, orgId: admin.orgId }
  };
  return { h, db, admin, firmA, firmB, facA, facB, as };
}

export const NOW = "2026-11-03T05:00:00.000Z";

/** A copy of the database that tests may add to and hand to the pure functions. */
export const copyDb = (db: Db): Db => structuredClone(db) as Db;

let fileCounter = 0;
/** A stored-file reference with a unique made-up fingerprint (these tests never read bytes). */
export function ref(name: string): FileRef {
  return { sha256: (++fileCounter).toString(16).padStart(64, "0"), name, size: 100, mime: "application/pdf", declaredUnclassified: { accountId: "ACC-0001", at: NOW } };
}

export function line(key: string, stage: Stage, visibleToRoles: MergedLine["visibleToRoles"] = [], name = key): MergedLine {
  return {
    key, name, reason: "r", type: "file", requirement: "required", stage, condition: { op: "always" }, visibleToRoles,
    mergedKey: `platform:${key}`, source: "platform", sourceLabel: "Platform default", sourceVersion: 1, effectiveRequirement: "required",
    applies: true, inputs: []
  };
}

export interface InjectedApp { app: Application; files: Record<string, FileRef> }

/** Adds an application of `firmId` to `facilityId` with one attached file on each given line. */
export function injectApplication(
  db: Db, over: { id?: string; firmId: string; facilityId: string; accountId: string; status?: Application["status"]; lines?: MergedLine[] }
): InjectedApp {
  const lines = over.lines ?? [];
  const stamp = actorStamp(db, { accountId: over.accountId, orgId: over.firmId });
  const files: Record<string, FileRef> = {};
  const responses: Application["responses"] = {};
  for (const l of lines) {
    files[l.mergedKey] = ref(`${l.key}.pdf`);
    const attached: AttachedFile = { file: files[l.mergedKey], attachedBy: stamp, attachedAt: NOW };
    responses[l.mergedKey] = { mergedKey: l.mergedKey, files: [attached], updatedAt: NOW };
  }
  const status = over.status ?? "submitted";
  const app: Application = {
    id: over.id ?? `APP-${String(db.applications.length + 1).padStart(4, "0")}`, firmId: over.firmId, facilityId: over.facilityId,
    productId: "PRD-0001", testIds: [], schemeLinkId: null, answers: { energeticItem: null, custom: {} },
    status, openedStages: ["apply"], responses,
    ...(status === "draft" ? {} : { bound: { boundAt: NOW, versions: { platform: 1, owner: 0, facility: 1 }, facts: {}, lines }, submittedAt: NOW }),
    createdAt: NOW, createdBy: stamp, updatedAt: NOW
  };
  db.applications.push(app);
  return { app, files };
}

export function injectRequest(
  db: Db, app: Application, over: { id?: string; visibleToRoles?: FacilityRole[]; raisedBy: string; fileName?: string }
): { req: DocumentRequest; file: FileRef } {
  const file = ref(over.fileName ?? "msds.pdf");
  const firmStamp = actorStamp(db, { accountId: app.createdBy.accountId, orgId: app.firmId });
  const req: DocumentRequest = {
    id: over.id ?? `REQ-${String(db.docRequests.length + 1).padStart(4, "0")}`, applicationId: app.id, firmId: app.firmId, facilityId: app.facilityId,
    what: "MSDS for the propellant", why: "Range safety review", dueDate: "2026-11-10", responseType: "file", required: true,
    visibleToRoles: over.visibleToRoles ?? [], status: "supplied",
    raisedBy: actorStamp(db, { accountId: over.raisedBy, orgId: app.facilityId }),
    thread: [{ id: "m2", by: firmStamp, at: NOW, kind: "response", text: "", files: [{ file, attachedBy: firmStamp, attachedAt: NOW }] }],
    createdAt: NOW, updatedAt: NOW
  };
  db.docRequests.push(req);
  return { req, file };
}

export function injectRecord(db: Db, app: Application, accountId: string): { rec: TrialRecord; file: FileRef } {
  const file = ref("raw-data.pdf");
  const stamp = actorStamp(db, { accountId, orgId: app.facilityId });
  const rec = {
    id: `REC-${String(db.records.length + 1).padStart(4, "0")}`, applicationId: app.id, firmId: app.firmId, facilityId: app.facilityId,
    productId: app.productId, testId: "TST-0001", date: "2026-12-01",
    names: { firm: "Alpha", facility: "Proof Range A", product: "P", test: "T" }, requiredSignoffs: [],
    files: [{ file, kind: "raw", side: "facility", addedBy: stamp, addedAt: NOW }], signoffs: [], verifications: [], createdAt: NOW, createdBy: stamp
  } as TrialRecord;
  db.records.push(rec);
  return { rec, file };
}
