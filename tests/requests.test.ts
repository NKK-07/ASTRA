// M3-03: document requests and their threads (docs/plan.md 3.5, T-018 acceptance 1 to 4).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { addDaysISO, istDate } from "@/lib/core/dates";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { visibleAudit } from "@/lib/domain/views/audit";
import { applicationLines, applicationView, displayStatus } from "@/lib/domain/views/application";
import { appWorld, fillAndSubmit, newDraft, type AppWorld } from "./appWorld";
import { FIXED_NOW, fileInput, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

const appOf = (w: AppWorld, id: string) => (w.db() as Db).applications.find((a) => a.id === id)!;
const reqOf = (w: AppWorld, id: string) => (w.db() as Db).docRequests.find((r) => r.id === id)!;
const DUE = addDaysISO(istDate(FIXED_NOW), 7);
const raise = (w: AppWorld, applicationId: string, over: Record<string, unknown> = {}) =>
  w.h.dispatch("raiseRequest", { applicationId, what: "MSDS for the propellant", why: "Range safety review", dueDate: DUE, responseType: "file", ...over });

async function submitted(w: AppWorld): Promise<string> {
  const id = await newDraft(w);
  await fillAndSubmit(w, id);
  return id;
}

describe("T-018 acceptance", () => {
  it("1 to 4: two requests open at once, a file answer, a waiver with a reason, and four audit actions with real actors", async () => {
    const w = await appWorld();
    const id = await submitted(w);

    // 1. a safety officer raises a file request restricted to safety officers; the operator raises a text request
    w.as(w.so);
    const first = await raise(w, id, { visibleToRoles: ["safety_officer"] });
    w.as(w.op);
    const second = await raise(w, id, { what: "Confirm the item's mass in kg", why: "For the load calculation", responseType: "text", required: false });
    expect(first).toEqual({ requestId: "REQ-0001" });
    expect(second).toEqual({ requestId: "REQ-0002" });
    expect(reqOf(w, "REQ-0001")).toMatchObject({ status: "open", required: true, dueDate: DUE, visibleToRoles: ["safety_officer"], raisedBy: { name: "Safety One", roles: ["safety_officer"] } });
    expect(reqOf(w, "REQ-0002")).toMatchObject({ status: "open", required: false, visibleToRoles: [] });
    expect(appOf(w, id).status).toBe("under_review");
    expect(displayStatus(w.db(), appOf(w, id))).toBe("awaiting_firm");

    // 2. the firm answers the first with a file; the second is unchanged
    w.as(w.firm);
    const before = JSON.stringify(reqOf(w, "REQ-0002"));
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("msds.pdf", "msds bytes") }] });
    expect(reqOf(w, "REQ-0001")).toMatchObject({ status: "supplied" });
    expect(reqOf(w, "REQ-0001").thread.map((m) => [m.id, m.kind, m.by.name])).toEqual([["m1", "raise", "Safety One"], ["m2", "response", "Firm Admin A"]]);
    expect(reqOf(w, "REQ-0001").thread[1].files[0].file.name).toBe("msds.pdf");
    expect(JSON.stringify(reqOf(w, "REQ-0002"))).toBe(before);

    // 3. the operator waives the second with a reason; the firm sees the reason
    w.as(w.op);
    await w.h.dispatch("waiveRequest", { requestId: "REQ-0002", reason: "Mass is in the trial plan" });
    expect(reqOf(w, "REQ-0002").status).toBe("waived");
    const v = applicationView(w.db(), { accountId: w.firm.accountId, orgId: w.firm.orgId }, id)!;
    expect(v.requests.closed.map((r) => r.id)).toEqual(["REQ-0002"]);
    expect(v.requests.closed[0].thread[1]).toMatchObject({ kind: "waive", text: "Mass is in the trial plan", by: { name: "Operator One" } });
    expect(v.requests.open.map((r) => r.id)).toEqual(["REQ-0001"]);

    // 4. all four actions are in the audit log with real actors
    const log = w.db().audit.filter((e) => e.action.startsWith("request."));
    expect(log.map((e) => [e.action, e.actor!.name, e.actor!.orgName, e.target.id])).toEqual([
      ["request.raised", "Safety One", "Proof Range A", "REQ-0001"],
      ["request.raised", "Operator One", "Proof Range A", "REQ-0002"],
      ["request.responded", "Firm Admin A", "Alpha Defence Pvt Ltd", "REQ-0001"],
      ["request.waived", "Operator One", "Proof Range A", "REQ-0002"]
    ]);
    for (const e of log) expect(e.scope).toEqual({ firmId: w.firmId, facilityId: w.facilityId, applicationId: id });
    expect(visibleAudit(w.db(), { accountId: w.firm.accountId, orgId: w.firm.orgId }).filter((e) => e.action.startsWith("request.")).length).toBe(4);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });
});

describe("raiseRequest", () => {
  it("any facility role may ask, the firm and other facilities may not, and a draft does not exist for them", async () => {
    const w = await appWorld();
    const draft = await newDraft(w);
    w.as(w.op);
    await expect(raise(w, draft)).rejects.toMatchObject({ code: "not_found" });
    await fillAndSubmit(w, draft);
    for (const who of [w.owner, w.op, w.so, w.ro]) {
      w.as(who);
      await raise(w, draft, { what: `Item from ${who.accountId}` });
    }
    expect(w.db().docRequests).toHaveLength(4);
    for (const who of [w.firm, w.admin]) {
      w.as(who);
      await expect(raise(w, draft)).rejects.toMatchObject({ code: "forbidden" });
    }
    const other = await (await import("./helpers")).setupFacility(w.h, w.admin, { name: "Proof Range B", email: "owner-b@example.test" });
    w.as({ accountId: other.ownerId, orgId: other.facilityId });
    await expect(raise(w, draft)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("checks what, why, the due date, the response type and the roles", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await expect(raise(w, id, { what: " " })).rejects.toMatchObject({ code: "invalid", message: "Say what you need." });
    await expect(raise(w, id, { why: "" })).rejects.toMatchObject({ code: "invalid" });
    await expect(raise(w, id, { dueDate: "2026-11-02" })).rejects.toMatchObject({ message: "The due date cannot be in the past." });
    await expect(raise(w, id, { dueDate: "tomorrow" })).rejects.toMatchObject({ code: "invalid" });
    await expect(raise(w, id, { responseType: "video" })).rejects.toMatchObject({ code: "invalid" });
    await expect(raise(w, id, { visibleToRoles: ["pilot"] })).rejects.toMatchObject({ code: "invalid" });
    await raise(w, id, { dueDate: "2026-11-03" }); // today is allowed
    expect(w.db().docRequests).toHaveLength(1);
  });

  it("is refused on a rejected application", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.owner);
    await w.h.dispatch("rejectApplication", { applicationId: id, category: "incomplete", note: "Missing important parts" });
    await expect(raise(w, id)).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });
});

describe("respondToRequest", () => {
  it("needs a file for a file request and writing for a text request, and only once", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await raise(w, id);
    await raise(w, id, { what: "Mass", responseType: "text" });
    w.as(w.firm);
    await expect(w.h.dispatch("respondToRequest", { requestId: "REQ-0001", text: "see attached" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("respondToRequest", { requestId: "REQ-0002", files: [{ file: await fileInput("m.pdf") }] })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0002", text: "12.5 kg" });
    expect(reqOf(w, "REQ-0002")).toMatchObject({ status: "supplied" });
    expect(reqOf(w, "REQ-0002").thread[1]).toMatchObject({ kind: "response", text: "12.5 kg", files: [] });
    await expect(w.h.dispatch("respondToRequest", { requestId: "REQ-0002", text: "again" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("can attach a document from the firm profile, and another firm cannot answer", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await raise(w, id);
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "betaadmin@example.test" });
    w.as({ accountId: beta.accountId, orgId: beta.firmId });
    await expect(w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("x.pdf") }] })).rejects.toMatchObject({ code: "not_found" });
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ fromDocId: w.sanctionDocId }] });
    expect(reqOf(w, "REQ-0001").thread[1].files[0]).toMatchObject({ fromDocId: w.sanctionDocId });
    // facility staff cannot answer for the firm
    w.as(w.op);
    await expect(w.h.dispatch("respondToRequest", { requestId: "REQ-0001", text: "x" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("is how a request is answered after submit: it shows as a request line, and respondToLine refuses it", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.so);
    await raise(w, id);
    const line = applicationLines(w.db(), appOf(w, id)).find((l) => l.mergedKey === "request:REQ-0001")!;
    expect(line).toMatchObject({ source: "request", sourceLabel: "Request from Safety officer", effectiveRequirement: "required", stage: "apply", name: "MSDS for the propellant" });
    // the bound checklist itself is untouched
    expect(appOf(w, id).bound!.lines.some((l) => l.source === "request")).toBe(false);
    w.as(w.firm);
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "request:REQ-0001", addFiles: [{ file: await fileInput("m.pdf") }] })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("m.pdf") }] });
    expect(reqOf(w, "REQ-0001").status).toBe("supplied");
  });
});

describe("reopen, waive, withdraw: who may act", () => {
  async function twoRequests() {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.so);
    await raise(w, id); // REQ-0001 by Safety One
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("m.pdf") }] });
    return { w, id };
  }

  it("the raiser, an operator and an owner can reopen or waive; another role cannot", async () => {
    const { w } = await twoRequests();
    w.as(w.ro);
    await expect(w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "not readable" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(w.h.dispatch("waiveRequest", { requestId: "REQ-0001", reason: "not needed" })).rejects.toMatchObject({ code: "forbidden" });
    w.as(w.firm);
    await expect(w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "x" })).rejects.toMatchObject({ code: "forbidden" });
    w.as(w.op); // operator, not the raiser
    await expect(w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "" })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "Not readable, please resend" });
    expect(reqOf(w, "REQ-0001")).toMatchObject({ status: "open" });
    expect(reqOf(w, "REQ-0001").thread.map((m) => m.kind)).toEqual(["raise", "response", "reopen"]);
    expect(reqOf(w, "REQ-0001").thread[2]).toMatchObject({ text: "Not readable, please resend", by: { name: "Operator One" } });

    // it can be answered again, and the raiser (a safety officer) can reopen their own
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("m2.pdf", "second") }] });
    w.as(w.so);
    await w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "Still blurred" });
    expect(reqOf(w, "REQ-0001").thread.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    w.as(w.owner);
    await w.h.dispatch("waiveRequest", { requestId: "REQ-0001", reason: "We will check on site" });
    expect(reqOf(w, "REQ-0001").status).toBe("waived");
  });

  it("only an answered request can be reopened; only an open or answered one can be skipped; waived is final", async () => {
    const { w } = await twoRequests();
    w.as(w.op);
    await raise(w, "APP-0001", { what: "Second thing", responseType: "text" }); // REQ-0002, open
    await expect(w.h.dispatch("reopenRequest", { requestId: "REQ-0002", text: "x" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await w.h.dispatch("waiveRequest", { requestId: "REQ-0002", reason: "Not needed after all" });
    await expect(w.h.dispatch("waiveRequest", { requestId: "REQ-0002", reason: "again" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("reopenRequest", { requestId: "REQ-0002", text: "x" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("waiveRequest", { requestId: "REQ-0099", reason: "x" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("only the raiser withdraws, and only while open", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.so);
    await raise(w, id);
    for (const who of [w.op, w.owner]) {
      w.as(who);
      await expect(w.h.dispatch("withdrawRequest", { requestId: "REQ-0001" })).rejects.toMatchObject({ code: "forbidden" });
    }
    w.as(w.so);
    await w.h.dispatch("withdrawRequest", { requestId: "REQ-0001", text: "Raised by mistake" });
    expect(reqOf(w, "REQ-0001")).toMatchObject({ status: "withdrawn" });
    expect(reqOf(w, "REQ-0001").thread[1]).toMatchObject({ kind: "withdraw", text: "Raised by mistake" });
    await expect(w.h.dispatch("withdrawRequest", { requestId: "REQ-0001" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    // a withdrawn request no longer shows as a checklist line
    expect(applicationLines(w.db(), appOf(w, id)).some((l) => l.source === "request")).toBe(false);
    expect(w.db().audit[w.db().audit.length - 1]).toMatchObject({ action: "request.withdrawn", actor: { name: "Safety One" } });
  });

  it("threads are append-only: every earlier message is identical after later actions", async () => {
    const { w } = await twoRequests();
    const snapshot = JSON.stringify(reqOf(w, "REQ-0001").thread);
    w.as(w.op);
    await w.h.dispatch("reopenRequest", { requestId: "REQ-0001", text: "Please resend" });
    await w.h.dispatch("waiveRequest", { requestId: "REQ-0001", reason: "Skipping it" });
    const thread = reqOf(w, "REQ-0001").thread;
    expect(JSON.stringify(thread.slice(0, 2))).toBe(snapshot);
    expect(thread).toHaveLength(4);
  });
});

describe("required requests and approval", () => {
  it("an answered required request no longer blocks approval; an open one does", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await raise(w, id);
    await expect(w.h.dispatch("approveApplication", { applicationId: id })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("m.pdf") }] });
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    expect(appOf(w, id).status).toBe("approved");
    // requests can still be answered after approval
    await raise(w, id, { what: "Another thing", responseType: "text" });
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId: "REQ-0002", text: "done" });
    expect(reqOf(w, "REQ-0002").status).toBe("supplied");
  });
});
