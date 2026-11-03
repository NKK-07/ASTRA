// M3-04: the visibility policy for applications (docs/plan.md 4.2), file opens on application lines, requests and records
// recorded in the firm's access log (4.3, T-028), and the log view. People, firms and facilities come from the real commands;
// applications and requests are injected into a copy of the database (see policyFixtures.ts) until their commands exist.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import {
  applicationTier, canOpenLineFiles, canOpenRecordFiles, canOpenRequestFiles, canSeeApplication
} from "@/lib/domain/access";
import type { ActorRef } from "@/lib/domain/stamp";
import type { Db } from "@/lib/domain/types";
import { ACCESS_LOG_EMPTY, ACCESS_LOG_INTRO, accessLogView } from "@/lib/domain/views/accessLog";
import { applicationView } from "@/lib/domain/views/application";
import { visibleAudit } from "@/lib/domain/views/audit";
import { applicationInbox } from "@/lib/domain/views/inbox";
import { staffApplicationView } from "@/lib/domain/views/staffApplication";
import { fileInput } from "./helpers";
import { appWorld, fillAndSubmit, newDraft } from "./appWorld";
import { copyDb, injectApplication, injectRecord, injectRequest, line, NOW, policyWorld } from "./policyFixtures";

afterEach(() => __resetLoaderForTests());

const log = (db: Db, actor: ActorRef | null, input: Parameters<typeof COMMANDS.logFileAccess>[2], now = NOW) =>
  COMMANDS.logFileAccess(db, { now, actor }, input);

const DRAWING = line("F-3", "after_approval", [], "Drawing");
const TRIAL_PLAN = line("F-1", "apply", [], "Trial plan");
const SAFETY_CASE = line("F-4", "apply", ["safety_officer"], "Safety case");
const BEFORE_TRIAL = line("F-5", "before_trial", [], "Range clearance");
const AFTER_TRIAL = line("F-6", "after_trial", [], "Raw data");
const ALL_LINES = [TRIAL_PLAN, SAFETY_CASE, DRAWING, BEFORE_TRIAL, AFTER_TRIAL];

async function setup(status: "draft" | "submitted" | "approved" = "submitted") {
  const w = await policyWorld();
  const db = copyDb(w.db());
  const { app, files } = injectApplication(db, { firmId: w.firmA.firmId, facilityId: w.facA.facilityId, accountId: w.firmA.accountId, status, lines: ALL_LINES });
  return { ...w, db, app, files };
}

describe("applicationTier and canSeeApplication", () => {
  it("is 0 for a draft, 1 once submitted (also under review and rejected), 2 when approved or completed, 3 once a record exists", async () => {
    const { db, app, as } = await setup("draft");
    const tier = (status: typeof app.status) => applicationTier(db, { ...app, status });
    expect([tier("draft"), tier("submitted"), tier("under_review"), tier("rejected"), tier("approved"), tier("completed")]).toEqual([0, 1, 1, 1, 2, 2]);
    injectRecord(db, { ...app, status: "approved" }, as.ownerA.accountId);
    expect(applicationTier(db, { ...app, status: "approved" })).toBe(3);
  });

  it("a draft exists only for its firm; a submitted application also for its own facility, never for another facility or firm", async () => {
    const { db, app, as } = await setup("draft");
    expect(canSeeApplication(db, as.firmA, app)).toBe(true);
    for (const v of [as.ownerA, as.safetyA, as.operatorA, as.ownerB, as.firmB, as.admin]) expect(canSeeApplication(db, v, app)).toBe(false);

    const sub = { ...app, status: "submitted" as const };
    expect(canSeeApplication(db, as.firmA, sub)).toBe(true);
    for (const v of [as.ownerA, as.safetyA, as.operatorA, as.qaA]) expect(canSeeApplication(db, v, sub)).toBe(true);
    // T-028 acceptance 2: staff of facility B cannot see the firm's application to facility A
    for (const v of [as.ownerB, as.firmB, as.admin, null]) expect(canSeeApplication(db, v, sub)).toBe(false);
  });

  it("a member who changed to another organisation, or has no active role, sees nothing", async () => {
    const { db, app, as, facA } = await setup("submitted");
    expect(canSeeApplication(db, { accountId: as.safetyA.accountId, orgId: as.firmA.orgId }, app)).toBe(false); // not a member there
    const stripped = copyDb(db);
    stripped.memberships.find((m) => m.accountId === as.safetyA.accountId && m.orgId === facA.facilityId)!.grants.forEach((g) => { g.status = "revoked"; });
    expect(canSeeApplication(stripped, as.safetyA, app)).toBe(false);
  });
});

describe("canOpenLineFiles: tiers and line roles", () => {
  const line_ = (db: Db, app: Parameters<typeof canOpenLineFiles>[2], key: string) => app.bound!.lines.find((l) => l.key === key)!;

  it("T-028 acceptance 1: staff cannot open a drawing on an after-approval line before approval, and can after it", async () => {
    const { db, app, as } = await setup("submitted");
    const drawing = line_(db, app, "F-3");
    for (const v of [as.ownerA, as.operatorA, as.safetyA]) {
      expect(canOpenLineFiles(db, v, app, drawing)).toEqual({ ok: false, reason: "These files can be opened once the application is approved." });
    }
    expect(canOpenLineFiles(db, as.firmA, app, drawing)).toEqual({ ok: true }); // the firm's own file
    const approved = { ...app, status: "approved" as const };
    expect(canOpenLineFiles(db, as.operatorA, approved, drawing)).toEqual({ ok: true });
  });

  it("apply-stage files open from tier 1; before-trial files from tier 2; after-trial files only once a record exists", async () => {
    const { db, app, as } = await setup("submitted");
    const ok = (a: typeof app, key: string) => canOpenLineFiles(db, as.operatorA, a, line_(db, app, key)).ok;
    expect([ok(app, "F-1"), ok(app, "F-5"), ok(app, "F-6")]).toEqual([true, false, false]);
    const approved = { ...app, status: "approved" as const };
    expect([ok(approved, "F-1"), ok(approved, "F-5"), ok(approved, "F-6")]).toEqual([true, true, false]);
    injectRecord(db, approved, as.ownerA.accountId);
    expect([ok(approved, "F-1"), ok(approved, "F-5"), ok(approved, "F-6")]).toEqual([true, true, true]);
    expect(canOpenLineFiles(db, as.operatorA, approved, line_(db, app, "F-6"))).toEqual({ ok: true });
  });

  it("nothing opens on a draft for the facility, nor for another facility at any tier", async () => {
    const { db, app, as } = await setup("approved");
    const draft = { ...app, status: "draft" as const };
    expect(canOpenLineFiles(db, as.ownerA, draft, TRIAL_PLAN).ok).toBe(false);
    expect(canOpenLineFiles(db, as.ownerB, app, TRIAL_PLAN)).toEqual({ ok: false, reason: "You cannot open this file." });
    expect(canOpenLineFiles(db, as.firmB, app, TRIAL_PLAN).ok).toBe(false);
  });

  it("an operator without the line's role is refused with the roles named; the safety officer and the owner pass", async () => {
    const { db, app, as } = await setup("submitted");
    const safetyCase = line_(db, app, "F-4");
    expect(canOpenLineFiles(db, as.operatorA, app, safetyCase)).toEqual({ ok: false, reason: "Restricted to: Safety officer" });
    expect(canOpenLineFiles(db, as.qaA, app, safetyCase)).toEqual({ ok: false, reason: "Restricted to: Safety officer" });
    expect(canOpenLineFiles(db, as.safetyA, app, safetyCase)).toEqual({ ok: true });
    expect(canOpenLineFiles(db, as.ownerA, app, safetyCase)).toEqual({ ok: true });
    expect(canOpenLineFiles(db, as.firmA, app, safetyCase)).toEqual({ ok: true });
    const two = { ...safetyCase, visibleToRoles: ["safety_officer", "range_officer"] as typeof safetyCase.visibleToRoles };
    expect(canOpenLineFiles(db, as.operatorA, app, two)).toEqual({ ok: false, reason: "Restricted to: Safety officer, Range officer" });
  });
});

describe("canOpenRequestFiles and canOpenRecordFiles", () => {
  it("a request limited to the safety officer is closed to the operator, open to the safety officer, the owner and the firm", async () => {
    const { db, app, as } = await setup("submitted");
    const { req } = injectRequest(db, app, { raisedBy: as.safetyA.accountId, visibleToRoles: ["safety_officer"] });
    expect(canOpenRequestFiles(db, as.operatorA, req)).toEqual({ ok: false, reason: "Restricted to: Safety officer" });
    for (const v of [as.safetyA, as.ownerA, as.firmA]) expect(canOpenRequestFiles(db, v, req)).toEqual({ ok: true });
    for (const v of [as.ownerB, as.firmB]) expect(canOpenRequestFiles(db, v, req).ok).toBe(false);
    const open = injectRequest(db, app, { raisedBy: as.safetyA.accountId }).req;
    expect(canOpenRequestFiles(db, as.operatorA, open)).toEqual({ ok: true });
  });

  it("record files open for the record's firm and facility members only", async () => {
    const { db, app, as } = await setup("approved");
    const { rec } = injectRecord(db, app, as.ownerA.accountId);
    for (const v of [as.firmA, as.ownerA, as.operatorA, as.safetyA]) expect(canOpenRecordFiles(db, v, rec)).toBe(true);
    for (const v of [as.firmB, as.ownerB, as.admin, null]) expect(canOpenRecordFiles(db, v, rec)).toBe(false);
  });
});

describe("logFileAccess for application files", () => {
  it("T-028 acceptance 3: the safety officer opens the MSDS; the firm's log shows name, role, file and time", async () => {
    const { db, app, as, firmA } = await setup("submitted");
    const { req, file } = injectRequest(db, app, { raisedBy: as.safetyA.accountId, visibleToRoles: ["safety_officer"] });
    const r = log(db, as.safetyA, { context: { kind: "document_request", id: req.id }, sha256: file.sha256, action: "open" }, "2026-11-04T09:45:00.000Z");
    expect(r).toEqual({ logged: true, accessId: "ACX-0001" });
    expect(db.accessLog).toEqual([{
      id: "ACX-0001", at: "2026-11-04T09:45:00.000Z", viewerKind: "facility_staff", firmId: firmA.firmId, action: "open",
      viewer: { accountId: as.safetyA.accountId, name: "Safety One", orgId: as.safetyA.orgId, orgName: "Proof Range A", orgKind: "facility", roles: ["safety_officer"] },
      file: { sha256: file.sha256, name: "msds.pdf" },
      context: { kind: "document_request", id: req.id, label: "Request REQ-0001: MSDS for the propellant" }
    }]);
    const view = accessLogView(db, as.firmA)!;
    expect(view.days).toEqual([{ date: "2026-11-04", rows: [expect.objectContaining({ who: "Safety One", roles: "Safety officer", org: "Proof Range A", file: "msds.pdf", time: "15:15 IST", action: "Opened", applicationId: app.id })] }]);
  });

  it("an operator without the request's role is refused, and nothing is logged", async () => {
    const { db, app, as } = await setup("submitted");
    const { req, file } = injectRequest(db, app, { raisedBy: as.safetyA.accountId, visibleToRoles: ["safety_officer"] });
    expect(() => log(db, as.operatorA, { context: { kind: "document_request", id: req.id }, sha256: file.sha256, action: "open" })).toThrow("Restricted to: Safety officer");
    expect(db.accessLog).toEqual([]);
  });

  it("a facility cannot open an after-approval line's file before approval, and can afterwards; a restricted line is refused with its roles", async () => {
    const { db, app, files, as } = await setup("submitted");
    const open = (key: string, who: ActorRef) => log(db, who, { context: { kind: "application_line", id: app.id, lineKey: `platform:${key}` }, sha256: files[`platform:${key}`].sha256, action: "open" });
    expect(() => open("F-3", as.operatorA)).toThrow("These files can be opened once the application is approved.");
    expect(() => open("F-4", as.operatorA)).toThrow("Restricted to: Safety officer");
    expect(db.accessLog).toEqual([]);
    expect(open("F-1", as.operatorA)).toMatchObject({ logged: true });
    expect(open("F-4", as.safetyA)).toMatchObject({ logged: true });
    app.status = "approved";
    expect(open("F-3", as.operatorA)).toMatchObject({ logged: true });
    expect(db.accessLog.map((e) => [e.viewer.name, e.file.name, e.context.label])).toEqual([
      ["Operator One", "F-1.pdf", "Application APP-0001: Trial plan"], ["Safety One", "F-4.pdf", "Application APP-0001: Safety case"], ["Operator One", "F-3.pdf", "Application APP-0001: Drawing"]
    ]);
  });

  it("the firm opening its own files is allowed and not logged, drafts included", async () => {
    const { db, app, files, as } = await setup("draft");
    const r = log(db, as.firmA, { context: { kind: "application_line", id: app.id, lineKey: "platform:F-1" }, sha256: files["platform:F-1"].sha256, action: "open" });
    expect(r).toEqual({ logged: false });
    expect(db.accessLog).toEqual([]);
  });

  it("a draft, another facility's application and another firm's file all answer 'not found'", async () => {
    const { db, app, files, as } = await setup("draft");
    const input = { context: { kind: "application_line" as const, id: app.id, lineKey: "platform:F-1" }, sha256: files["platform:F-1"].sha256, action: "open" as const };
    expect(() => log(db, as.ownerA, input)).toThrowError(expect.objectContaining({ code: "not_found" }));
    app.status = "submitted";
    app.bound = { boundAt: NOW, versions: { platform: 1, owner: 0, facility: 1 }, facts: {}, lines: ALL_LINES };
    expect(() => log(db, as.ownerB, input)).toThrowError(expect.objectContaining({ code: "not_found" })); // T-028 acceptance 2
    expect(() => log(db, as.firmB, input)).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(() => log(db, as.admin, input)).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(() => log(db, null, input)).toThrowError(expect.objectContaining({ code: "forbidden" }));
    expect(() => log(db, as.operatorA, { ...input, sha256: "f".repeat(64) })).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(() => log(db, as.operatorA, { ...input, context: { ...input.context, lineKey: "request:REQ-0001" } })).toThrowError(expect.objectContaining({ code: "invalid" }));
    expect(db.accessLog).toEqual([]);
  });

  it("trial record files are logged for facility staff, refused for outsiders", async () => {
    const { db, app, as } = await setup("approved");
    const { rec, file } = injectRecord(db, app, as.ownerA.accountId);
    const input = { context: { kind: "trial_record" as const, id: rec.id }, sha256: file.sha256, action: "open" as const };
    expect(log(db, as.operatorA, input)).toMatchObject({ logged: true });
    expect(log(db, as.firmA, input)).toEqual({ logged: false });
    expect(() => log(db, as.ownerB, input)).toThrowError(expect.objectContaining({ code: "not_found" }));
    expect(db.accessLog.map((e) => e.context.label)).toEqual([`Trial record ${rec.id}`]);
  });
});

describe("accessLogView", () => {
  it("lists the firm's events newest first, grouped by India date, and filters by application", async () => {
    const { db, app, files, as, firmA, admin } = await setup("approved");
    const app2 = injectApplication(db, { firmId: firmA.firmId, facilityId: app.facilityId, accountId: firmA.accountId, lines: [TRIAL_PLAN] });
    const { req, file } = injectRequest(db, app, { raisedBy: as.safetyA.accountId });
    log(db, as.operatorA, { context: { kind: "application_line", id: app.id, lineKey: "platform:F-1" }, sha256: files["platform:F-1"].sha256, action: "open" }, "2026-11-03T20:00:00.000Z"); // 4 Nov 01:30 IST
    log(db, as.safetyA, { context: { kind: "document_request", id: req.id }, sha256: file.sha256, action: "download" }, "2026-11-03T05:00:00.000Z");
    log(db, as.operatorA, { context: { kind: "application_line", id: app2.app.id, lineKey: "platform:F-1" }, sha256: app2.files["platform:F-1"].sha256, action: "open" }, "2026-11-04T05:00:00.000Z");
    // a platform admin opening registration evidence belongs to no application
    const panDoc = db.firmDocuments.find((d) => d.firmId === firmA.firmId)!;
    log(db, as.admin, { context: { kind: "registration_evidence", id: panDoc.id }, sha256: panDoc.file.sha256, action: "open" }, "2026-11-04T06:00:00.000Z");
    void admin;

    const all = accessLogView(db, as.firmA)!;
    expect(all).toMatchObject({ total: 4, shown: 4, applicationId: null });
    expect(all.days.map((d) => [d.date, d.rows.map((r) => r.id)])).toEqual([["2026-11-04", ["ACX-0004", "ACX-0003", "ACX-0001"]], ["2026-11-03", ["ACX-0002"]]]);
    expect(all.days[1].rows[0]).toMatchObject({ action: "Downloaded", who: "Safety One" });
    expect(all.applications).toEqual([{ id: "APP-0001", label: "APP-0001 · Proof Range A" }, { id: "APP-0002", label: "APP-0002 · Proof Range A" }]);

    const one = accessLogView(db, as.firmA, "APP-0002")!;
    expect(one).toMatchObject({ total: 4, shown: 1, applicationId: "APP-0002" });
    expect(one.days.flatMap((d) => d.rows.map((r) => r.id))).toEqual(["ACX-0003"]);
    expect(accessLogView(db, as.firmA, "APP-0099")!.shown).toBe(4); // unknown filter is ignored
  });

  it("shows only the viewer's own firm's events, and only to firm members", async () => {
    const { db, app, files, as } = await setup("submitted");
    log(db, as.operatorA, { context: { kind: "application_line", id: app.id, lineKey: "platform:F-1" }, sha256: files["platform:F-1"].sha256, action: "open" });
    expect(accessLogView(db, as.firmA)!.total).toBe(1);
    expect(accessLogView(db, as.firmB)).toMatchObject({ total: 0, days: [], applications: [] });
    for (const v of [as.ownerA, as.operatorA, as.admin, null]) expect(accessLogView(db, v)).toBeNull();
  });

  it("has the plan's intro and empty text", () => {
    expect(ACCESS_LOG_INTRO).toBe("Recorded each time someone outside your firm opens or downloads one of your files.");
    expect(ACCESS_LOG_EMPTY).toBe("No one outside your firm has opened your files yet.");
  });
});

// The same rules through the real application commands: a full world (appWorld) and real drafts, submits, requests and approvals.
describe("through the application commands", () => {
  const tomorrow = "2026-11-10";

  it("T-028 acceptance 4: after submit the facility reads the product snapshot only; the firm's second product appears nowhere it can read", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    for (const who of [w.op, w.so, w.owner]) {
      w.as(who);
      const app = w.db().applications.find((a) => a.id === id)!;
      expect(app.productSnapshot).toMatchObject({ name: "Rocket motor demonstrator" });
      const everything = JSON.stringify([
        applicationView(w.db(), who, id), staffApplicationView(w.db(), who, id, NOW), applicationInbox(w.db(), who), visibleAudit(w.db(), who)
      ]);
      expect(everything).toContain("Rocket motor demonstrator");
      expect(everything).not.toContain("Ground sensor");
    }
  });

  it("T-028 acceptance 1: a before-trial file cannot be attached before approval; once the stage opens, only the role the line names can open it", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    w.as(w.firm);
    // a draft takes no file on a line of a stage that is not open yet
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("msds.pdf", "msds") }] })).rejects.toMatchObject({ code: "not_allowed_in_state", message: "That line opens later." });
    await fillAndSubmit(w, id);
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("msds.pdf", "msds") }] })).rejects.toMatchObject({ message: "That line opens later." });

    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    w.as(w.firm);
    const msds = await fileInput("msds.pdf", "msds");
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: msds }] });

    // F-3 is visible to safety officers only: the operator is refused with the reason, nothing is logged; the safety officer opens it
    const open = (who: typeof w.op) => { w.as(who); return w.h.dispatch("logFileAccess", { context: { kind: "application_line", id, lineKey: "facility:F-3" }, sha256: msds.sha256, action: "open" }); };
    await expect(open(w.op)).rejects.toMatchObject({ code: "forbidden", message: "Restricted to: Safety officer" });
    expect(w.db().accessLog).toEqual([]);
    await expect(open(w.so)).resolves.toMatchObject({ logged: true });
    expect(w.db().accessLog).toMatchObject([{ viewer: { name: "Safety One" }, file: { name: "msds.pdf" }, context: { kind: "application_line", id } }]);
  });

  it("T-028 acceptance 3: Safety One opens the MSDS reply; the firm's access log lists Safety One, Safety officer, the file and the time", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    w.as(w.so);
    const { requestId } = await w.h.dispatch("raiseRequest", { applicationId: id, what: "MSDS for the propellant", why: "Range safety review", dueDate: tomorrow, responseType: "file", visibleToRoles: ["safety_officer"] });
    w.as(w.firm);
    const msds = await fileInput("msds.pdf", "msds reply");
    await w.h.dispatch("respondToRequest", { requestId, files: [{ file: msds }] });

    w.as(w.op);
    await expect(w.h.dispatch("logFileAccess", { context: { kind: "document_request", id: requestId }, sha256: msds.sha256, action: "open" })).rejects.toMatchObject({ message: "Restricted to: Safety officer" });
    w.as(w.so);
    await w.h.dispatch("logFileAccess", { context: { kind: "document_request", id: requestId }, sha256: msds.sha256, action: "open" });

    const log = accessLogView(w.db(), w.firm)!;
    expect(log.total).toBe(1);
    expect(log.days[0].rows[0]).toMatchObject({ who: "Safety One", roles: "Safety officer", org: "Proof Range A", file: "msds.pdf", action: "Opened", applicationId: id });
    expect(log.days[0].rows[0].time).toMatch(/^\d\d:\d\d IST$/);
  });
});
