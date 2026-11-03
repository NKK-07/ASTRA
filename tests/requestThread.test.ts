// M3-08 / M3-10: the request thread and activity views. The firm, facility and staff accounts are made through the real commands;
// the application, its requests and a few audit rows are written straight into a copy of the database, so these tests do not
// depend on the M3 command lane (its own tests cover the commands).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { ActorRef } from "@/lib/domain/stamp";
import { actorStamp } from "@/lib/domain/stamp";
import type { Application, AuditEntry, Db, DocumentRequest, FileRef, RequestMessage } from "@/lib/domain/types";
import { applicationActivity, applicationRequests, requestThreadView, visibilitySentence } from "@/lib/domain/views/requestThread";
import { addDaysISO, istDate } from "@/lib/core/dates";
import { appWorld, fillAndSubmit, newDraft } from "./appWorld";
import { FIXED_NOW, addStaff, fileInput, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

const NOW = "2026-11-03T05:00:00.000Z";
const TODAY = "2026-11-03";
const file = (name: string): FileRef => ({ sha256: "a".repeat(64), name, size: 100, mime: "application/pdf", declaredUnclassified: { accountId: "ACC-0001", at: NOW } });

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const facility = await setupFacility(h, admin, { name: "Proof Range A" });
  const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
  const so = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer"], "p-so-1");
  const ro = await addStaff(h, "Range Officer", "ro1@example.test", ["range_officer"], "p-ro-1");
  await chooseOwnPasscode(h, op.accountId, facility.facilityId);
  await chooseOwnPasscode(h, so.accountId, facility.facilityId);
  await chooseOwnPasscode(h, ro.accountId, facility.facilityId);
  const firm = await setupFirm(h, admin, { name: "Alpha Defence" });
  const other = await setupFirm(h, admin, { name: "Beta Systems", email: "betafirm@example.test" });

  const db = structuredClone(h.state()!.db) as Db;
  const as = (accountId: string, orgId: string): ActorRef => ({ accountId, orgId });
  const owner = as(facility.ownerId, facility.facilityId);
  const operator = as(op.accountId, facility.facilityId);
  const safety = as(so.accountId, facility.facilityId);
  const range = as(ro.accountId, facility.facilityId);
  const firmAdmin = as(firm.accountId, firm.firmId);
  const otherFirmAdmin = as(other.accountId, other.firmId);

  const stamp = (a: ActorRef) => actorStamp(db, a);
  const app = (id: string, status: Application["status"]): Application => ({
    id, firmId: firm.firmId, facilityId: facility.facilityId, productId: "PRD-0001", testIds: [], schemeLinkId: null,
    answers: { energeticItem: null, custom: {} }, status, openedStages: ["apply"], responses: {},
    createdAt: NOW, createdBy: stamp(firmAdmin), updatedAt: NOW
  });
  db.applications.push(app("APP-0001", "submitted"), app("APP-0002", "draft"));

  const msg = (id: string, kind: RequestMessage["kind"], by: ActorRef, at: string, text: string, files: FileRef[] = []): RequestMessage => ({
    id, kind, by: stamp(by), at, text, files: files.map((f) => ({ file: f, attachedBy: stamp(by), attachedAt: at }))
  });
  const request = (over: Partial<DocumentRequest> & Pick<DocumentRequest, "id" | "status">): DocumentRequest => ({
    applicationId: "APP-0001", firmId: firm.firmId, facilityId: facility.facilityId,
    what: "Calibration certificate", why: "We need the latest certificate for the load cell.", dueDate: "2026-11-10",
    responseType: "file", required: true, visibleToRoles: [], raisedBy: stamp(operator),
    thread: [msg("m1", "raise", operator, "2026-11-01T05:00:00.000Z", "Please send it.")],
    createdAt: "2026-11-01T05:00:00.000Z", updatedAt: "2026-11-01T05:00:00.000Z", ...over
  });

  return { db, owner, operator, safety, range, firmAdmin, otherFirmAdmin, facility, firm, request, msg, stamp };
}

describe("requestThreadView", () => {
  it("shows the firm the full thread: header facts, why, oldest first, the reopen reason highlighted, and a reply form", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({
      id: "REQ-0001", status: "open", visibleToRoles: ["safety_officer"],
      thread: [
        w.msg("m1", "raise", w.operator, "2026-11-01T05:00:00.000Z", "Please send it."),
        w.msg("m2", "response", w.firmAdmin, "2026-11-02T05:00:00.000Z", "", [file("cert.pdf")]),
        w.msg("m3", "reopen", w.operator, "2026-11-02T06:00:00.000Z", "Not readable, please resend.")
      ]
    }));
    const t = requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0001", TODAY)!;
    expect(t).toMatchObject({
      what: "Calibration certificate", why: "We need the latest certificate for the load cell.", required: true, status: "open",
      dueDate: "2026-11-10", dueInDays: 7, overdue: false, visibleTo: ["Safety officer"],
      visibilitySentence: "Only Safety officer and the facility owner can see your reply."
    });
    expect(t.raisedBy).toMatchObject({ name: "Operator One", roles: "Operator" });
    expect(t.messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(t.messages.map((m) => m.highlight)).toEqual([false, false, true]);
    expect(t.messages[2]).toMatchObject({ label: "Sent back", text: "Not readable, please resend." });
    expect(t.messages[1].files.map((f) => f.name)).toEqual(["cert.pdf"]);
    expect(t.can).toEqual({ reply: true, reopen: false, waive: false, withdraw: false });
  });

  it("tags an open request past its due date as overdue, and not a supplied one", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({ id: "REQ-0001", status: "open", dueDate: "2026-11-01" }), w.request({ id: "REQ-0002", status: "supplied", dueDate: "2026-11-01" }));
    expect(requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0001", TODAY)).toMatchObject({ overdue: true, dueInDays: -2 });
    expect(requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0002", TODAY)).toMatchObject({ overdue: false });
  });

  it("says everyone at the facility can see the reply when no role is listed", async () => {
    expect(visibilitySentence([], "Proof Range A")).toBe("Everyone at Proof Range A can see your reply.");
    expect(visibilitySentence(["Safety officer", "Range officer"], "X")).toBe("Only Safety officer and Range officer and the facility owner can see your reply.");
    expect(visibilitySentence(["Operator"], "X", "the reply")).toBe("Only Operator and the facility owner can see the reply.");
  });

  it("lets only the firm reply, and only while the request is open", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({ id: "REQ-0001", status: "open" }), w.request({ id: "REQ-0002", status: "supplied" }));
    expect(requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0001", TODAY)!.can.reply).toBe(true);
    expect(requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0002", TODAY)!.can.reply).toBe(false);
    expect(requestThreadView(w.db, w.owner, "APP-0001", "REQ-0001", TODAY)!.can.reply).toBe(false);
  });

  it("gives staff reopen for a supplied request, skip for open or supplied, and withdraw to the raiser alone", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({ id: "REQ-0001", status: "open" }), w.request({ id: "REQ-0002", status: "supplied" }), w.request({ id: "REQ-0003", status: "waived" }));
    const view = (who: ActorRef, id: string) => requestThreadView(w.db, who, "APP-0001", id, TODAY)!.can;
    // the raiser is the operator
    expect(view(w.operator, "REQ-0001")).toEqual({ reply: false, reopen: false, waive: true, withdraw: true });
    expect(view(w.operator, "REQ-0002")).toEqual({ reply: false, reopen: true, waive: true, withdraw: false });
    expect(view(w.operator, "REQ-0003")).toEqual({ reply: false, reopen: false, waive: false, withdraw: false });
    // the owner may reopen and skip but is not the raiser
    expect(view(w.owner, "REQ-0001")).toEqual({ reply: false, reopen: false, waive: true, withdraw: false });
    expect(view(w.owner, "REQ-0002")).toEqual({ reply: false, reopen: true, waive: true, withdraw: false });
    // a range officer is neither the raiser, an operator nor the owner
    expect(view(w.range, "REQ-0002")).toEqual({ reply: false, reopen: false, waive: false, withdraw: false });
  });

  it("hides a restricted reply from staff without the role and shows 'Restricted to'; the owner and the role holder see it", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({
      id: "REQ-0001", status: "supplied", visibleToRoles: ["safety_officer"],
      thread: [
        w.msg("m1", "raise", w.operator, "2026-11-01T05:00:00.000Z", "Please send it."),
        w.msg("m2", "response", w.firmAdmin, "2026-11-02T05:00:00.000Z", "see file", [file("secret.pdf")])
      ]
    }));
    const blocked = requestThreadView(w.db, w.range, "APP-0001", "REQ-0001", TODAY)!;
    expect(blocked.restrictedReason).toBe("Restricted to: Safety officer");
    expect(blocked.messages[1]).toMatchObject({ restricted: true, text: "", files: [] });
    expect(blocked.messages[0]).toMatchObject({ restricted: false, text: "Please send it." });
    expect(blocked.visibilitySentence).toBe("Only Safety officer and the facility owner can see the reply.");
    for (const who of [w.safety, w.owner, w.firmAdmin]) {
      const ok = requestThreadView(w.db, who, "APP-0001", "REQ-0001", TODAY)!;
      expect(ok.restrictedReason).toBeNull();
      expect(ok.messages[1].files.map((f) => f.name)).toEqual(["secret.pdf"]);
    }
  });

  it("returns null for another firm, for a draft seen by the facility, and for a request of another application", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({ id: "REQ-0001", status: "open" }), w.request({ id: "REQ-0002", status: "open", applicationId: "APP-0002" }));
    expect(requestThreadView(w.db, w.otherFirmAdmin, "APP-0001", "REQ-0001", TODAY)).toBeNull();
    expect(requestThreadView(w.db, w.owner, "APP-0002", "REQ-0002", TODAY)).toBeNull();
    expect(requestThreadView(w.db, w.firmAdmin, "APP-0001", "REQ-0002", TODAY)).toBeNull();
    expect(requestThreadView(w.db, null, "APP-0001", "REQ-0001", TODAY)).toBeNull();
  });
});

describe("applicationRequests", () => {
  it("keeps open then answered requests together (oldest due first), closes skipped and withdrawn (newest first), and hides them from other firms", async () => {
    const w = await world();
    w.db.docRequests.push(
      w.request({ id: "REQ-0001", status: "open", dueDate: "2026-11-20" }),
      w.request({ id: "REQ-0002", status: "open", dueDate: "2026-11-08" }),
      w.request({ id: "REQ-0003", status: "supplied", updatedAt: "2026-11-02T00:00:00.000Z" }),
      w.request({ id: "REQ-0004", status: "waived", updatedAt: "2026-11-03T00:00:00.000Z" }),
      w.request({ id: "REQ-0005", status: "open", applicationId: "APP-0002" })
    );
    expect(applicationRequests(w.db, w.firmAdmin, "APP-0001")).toEqual({ open: ["REQ-0002", "REQ-0001", "REQ-0003"], waiting: 2, closed: ["REQ-0004"] });
    expect(applicationRequests(w.db, w.otherFirmAdmin, "APP-0001")).toBeNull();
    expect(applicationRequests(w.db, w.owner, "APP-0002")).toBeNull();
  });
});

describe("with the real commands", () => {
  it("follows a request through ask, reply, send back, reply, skip: the firm and the facility see the same thread", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    const firm = { accountId: w.firm.accountId, orgId: w.firm.orgId };
    const op = { accountId: w.op.accountId, orgId: w.op.orgId };
    const dueDate = addDaysISO(istDate(FIXED_NOW), 3);

    w.as(w.op);
    await w.h.dispatch("raiseRequest", { applicationId: id, what: "Load cell certificate", why: "Needed for the range safety file", dueDate, responseType: "file", visibleToRoles: ["safety_officer"] });
    let t = requestThreadView(w.db(), firm, id, "REQ-0001", istDate(FIXED_NOW))!;
    expect(t).toMatchObject({ status: "open", dueInDays: 3, can: { reply: true } });
    expect(t.messages).toEqual([]); // the first message repeats the reason shown as the quote

    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("cert.pdf", "cert bytes") }] });
    t = requestThreadView(w.db(), op, id, "REQ-0001", istDate(FIXED_NOW))!;
    expect(t).toMatchObject({ status: "supplied", can: { reply: false, reopen: true, waive: true, withdraw: false }, restrictedReason: "Restricted to: Safety officer" });
    expect(t.messages.map((m) => [m.kind, m.restricted])).toEqual([["response", true]]);

    w.as(w.op);
    await w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "Not readable, please resend" });
    await w.h.dispatch("waiveRequest", { requestId: "REQ-0001", reason: "Seen on site instead" });
    t = requestThreadView(w.db(), firm, id, "REQ-0001", istDate(FIXED_NOW))!;
    expect(t.messages.map((m) => [m.kind, m.highlight, m.text])).toEqual([
      ["response", false, ""], ["reopen", true, "Not readable, please resend"], ["waive", false, "Seen on site instead"]
    ]);
    expect(applicationRequests(w.db(), firm, id)).toEqual({ open: [], waiting: 0, closed: ["REQ-0001"] });
    const activity = applicationActivity(w.db(), firm, id).map((r) => r.action);
    expect(activity.some((a) => a.includes("REQ-0001"))).toBe(true);
    expect(applicationActivity(w.db(), op, id).length).toBeGreaterThan(0);
  });
});

describe("applicationActivity", () => {
  const entry = (seq: number, action: string, target: AuditEntry["target"], scope: AuditEntry["scope"], actor: ActorRef, db: Db): AuditEntry => ({
    seq, at: `2026-11-0${seq}T05:00:00.000Z`, actor: actorStamp(db, actor), action, target, params: { app: "APP-0001", request: "REQ-0001" }, scope
  });

  it("lists only this application's entries the viewer may see, newest first, and none written while it was a draft for the facility", async () => {
    const w = await world();
    w.db.docRequests.push(w.request({ id: "REQ-0001", status: "open" }));
    const f = w.facility.facilityId;
    const m = w.firm.firmId;
    w.db.audit.push(
      entry(1, "application.drafted", { kind: "application", id: "APP-0001" }, { firmId: m, applicationId: "APP-0001" }, w.firmAdmin, w.db),
      entry(2, "application.submitted", { kind: "application", id: "APP-0001" }, { firmId: m, facilityId: f, applicationId: "APP-0001" }, w.firmAdmin, w.db),
      entry(3, "request.raised", { kind: "request", id: "REQ-0001" }, { firmId: m, facilityId: f, applicationId: "APP-0001" }, w.operator, w.db),
      entry(4, "application.drafted", { kind: "application", id: "APP-0002" }, { firmId: m, applicationId: "APP-0002" }, w.firmAdmin, w.db)
    );
    const firmRows = applicationActivity(w.db, w.firmAdmin, "APP-0001");
    expect(firmRows.map((r) => r.seq)).toEqual([3, 2, 1]);
    const staffRows = applicationActivity(w.db, w.owner, "APP-0001");
    expect(staffRows.map((r) => r.seq)).toEqual([3, 2]);
    expect(applicationActivity(w.db, w.otherFirmAdmin, "APP-0001")).toEqual([]);
    expect(applicationActivity(w.db, w.owner, "APP-0002")).toEqual([]);
  });
});
