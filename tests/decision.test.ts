// M3-02: decisions on a submitted application: skip requests, opening stages, approve and reject (docs/plan.md 3.4, 3.8, T-019).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { addDaysISO, istDate } from "@/lib/core/dates";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { applicationView, displayStatus, splitApplicationLines } from "@/lib/domain/views/application";
import { appWorld, draftOf, fillAndSubmit, line, newDraft, type AppWorld } from "./appWorld";
import { FIXED_NOW, fileInput, firmInput } from "./helpers";

afterEach(() => __resetLoaderForTests());

const appOf = (w: AppWorld, id: string) => (w.db() as Db).applications.find((a) => a.id === id)!;
const DUE = addDaysISO(istDate(FIXED_NOW), 7);

async function submitted(w: AppWorld): Promise<string> {
  const id = await newDraft(w);
  await fillAndSubmit(w, id);
  return id;
}
const raise = (w: AppWorld, applicationId: string, over: Record<string, unknown> = {}) =>
  w.h.dispatch("raiseRequest", { applicationId, what: "MSDS for the propellant", why: "Range safety review", dueDate: DUE, responseType: "file", ...over });

describe("approveApplication", () => {
  it("needs an override reason while a required request is open, and keeps the reason", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.so);
    await raise(w, id);
    w.as(w.op);
    await expect(w.h.dispatch("approveApplication", { applicationId: id })).rejects.toMatchObject({ code: "not_allowed_in_state", message: expect.stringContaining("1 required request is still open. Approve anyway?") });
    expect(appOf(w, id).status).toBe("under_review");
    await w.h.dispatch("approveApplication", { applicationId: id, overrideReason: "Safety officer will check on site" });
    expect(appOf(w, id)).toMatchObject({ status: "approved", approvedAt: FIXED_NOW, decision: { kind: "approved", overrideReason: "Safety officer will check on site", by: { name: "Operator One", roles: ["operator"] } } });
  });

  it("a request that is not required, or already answered, does not block", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await raise(w, id, { required: false, responseType: "text", what: "Mass in kg" });
    await w.h.dispatch("approveApplication", { applicationId: id });
    expect(appOf(w, id).decision!.overrideReason).toBeUndefined();
    expect(appOf(w, id).status).toBe("approved");
  });

  it("opens the after-approval and before-trial stages: the MSDS line becomes needed now and can be answered", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    expect(appOf(w, id).openedStages).toEqual(["apply"]);
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    expect(appOf(w, id).openedStages).toEqual(["apply", "after_approval", "before_trial"]);
    const split = splitApplicationLines(w.db(), appOf(w, id));
    expect(split.neededNow.map((s) => s.line.mergedKey)).toContain("facility:F-3");
    expect(split.later).toEqual([]);
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("msds.pdf", "msds") }] });
    expect(appOf(w, id).responses["facility:F-3"].files).toHaveLength(1);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("moves submitted to under review on the first reviewer action and writes the audit entries with real actors", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    const actions = w.db().audit.slice(-2).map((e) => [e.action, e.actor!.name, e.scope.firmId, e.scope.facilityId]);
    expect(actions).toEqual([["application.review_started", "Operator One", w.firmId, w.facilityId], ["application.approved", "Operator One", w.firmId, w.facilityId]]);
  });

  it("only an owner or operator, of that facility, and not twice", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    for (const who of [w.so, w.ro, w.firm, w.admin]) {
      w.as(who);
      await expect(w.h.dispatch("approveApplication", { applicationId: id })).rejects.toMatchObject({ code: "forbidden" });
    }
    w.as(w.owner);
    await w.h.dispatch("approveApplication", { applicationId: id });
    await expect(w.h.dispatch("approveApplication", { applicationId: id })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("rejectApplication", { applicationId: id, category: "other", note: "Too late for this one" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("a draft does not exist for the facility", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    w.as(w.op);
    await expect(w.h.dispatch("approveApplication", { applicationId: id })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("openStage", { applicationId: id, stage: "before_trial" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("a member of the applicant firm cannot decide, and the message names the firm", async () => {
    const w = await appWorld();
    // the operator also registers a firm of their own and applies with it
    w.as({ accountId: w.op.accountId, orgId: w.op.orgId });
    const reg = await w.h.dispatch("registerFirm", await firmInput({ name: "Operator's Own Firm", registrant: { mode: "existing" } }));
    w.as(w.admin);
    await w.h.dispatch("decideVerification", { orgId: reg.firmId, decision: "verify", note: "Checked" });
    const asFirm = { accountId: w.op.accountId, orgId: reg.firmId };
    w.as(asFirm);
    const { productId } = (await w.h.dispatch("saveProduct", { name: "Own thing", category: "Fuze", energetic: false })) as unknown as { productId: string };
    const { applicationId } = await w.h.dispatch("createDraft", { facilityId: w.facilityId, productId, testIds: [w.testId], schemeLinkId: null, energeticItem: false });
    await w.h.dispatch("respondToLine", { applicationId, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf") }] });
    await w.h.dispatch("submitApplication", { applicationId });

    w.as(w.op);
    const expected = { code: "forbidden", message: "You are also a member of Operator's Own Firm, so another person must decide." };
    await expect(w.h.dispatch("approveApplication", { applicationId })).rejects.toMatchObject(expected);
    await expect(w.h.dispatch("rejectApplication", { applicationId, category: "other", note: "Not appropriate to decide" })).rejects.toMatchObject(expected);
    expect(appOf(w, applicationId).status).toBe("submitted");
    // the owner (not a member of that firm) can
    w.as(w.owner);
    await w.h.dispatch("approveApplication", { applicationId });
    expect(appOf(w, applicationId).status).toBe("approved");
  });
});

describe("rejectApplication", () => {
  it("takes a category and a note of at least 10 characters, and the firm reads both", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.owner);
    await expect(w.h.dispatch("rejectApplication", { applicationId: id, category: "safety", note: "too short" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("rejectApplication", { applicationId: id, category: "nonsense" as never, note: "A long enough note" })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("rejectApplication", { applicationId: id, category: "outside_capability", note: "We cannot test this item size" });
    expect(appOf(w, id)).toMatchObject({ status: "rejected", decision: { kind: "rejected", category: "outside_capability", note: "We cannot test this item size", by: { name: "Owner One" } } });
    expect(w.db().audit[w.db().audit.length - 1]).toMatchObject({ action: "application.rejected", actor: { name: "Owner One" } });
    const v = applicationView(w.db(), { accountId: w.firm.accountId, orgId: w.firm.orgId }, id)!;
    expect(v.application.decision).toMatchObject({ category: "outside_capability", note: "We cannot test this item size" });
    expect(v.status).toBe("rejected");
    w.as(w.firm);
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("m.pdf") }] })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });
});

describe("openStage", () => {
  it("opens a later stage early for owner and operator only, once, keeping the stage order", async () => {
    const w = await appWorld();
    const id = await submitted(w);
    w.as(w.so);
    await expect(w.h.dispatch("openStage", { applicationId: id, stage: "before_trial" })).rejects.toMatchObject({ code: "forbidden" });
    w.as(w.op);
    await expect(w.h.dispatch("openStage", { applicationId: id, stage: "apply" })).rejects.toMatchObject({ code: "conflict" });
    await expect(w.h.dispatch("openStage", { applicationId: id, stage: "whenever" as never })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("openStage", { applicationId: id, stage: "before_trial" });
    expect(appOf(w, id)).toMatchObject({ openedStages: ["apply", "before_trial"], status: "under_review" });
    await w.h.dispatch("openStage", { applicationId: id, stage: "after_approval" });
    expect(appOf(w, id).openedStages).toEqual(["apply", "after_approval", "before_trial"]);
    await expect(w.h.dispatch("openStage", { applicationId: id, stage: "after_approval" })).rejects.toMatchObject({ code: "conflict" });
    expect(w.db().audit.filter((e) => e.action === "application.stage_opened").map((e) => e.params.stage)).toEqual(["Before the trial", "After approval"]);
  });
});

describe("decideWaiver", () => {
  async function withWaivers() {
    const w = await appWorld();
    w.as(w.owner);
    const lines = w.db().checklistLayers.find((l) => l.id === w.facilityId)!.draft.lines.map((l) => ({ ...l }));
    await w.h.dispatch("editChecklistDraft", draftOf([...lines, line("Quality plan", { requirement: "waivable" }), line("Risk assessment", { requirement: "waivable" })]));
    await w.h.dispatch("publishChecklist", undefined);
    const id = await newDraft(w);
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf") }] });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-2", addFiles: [{ fromDocId: w.sanctionDocId }] });
    await w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-4", reason: "Covered by the trial plan" });
    await w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-5", reason: "Not applicable to this item" });
    await w.h.dispatch("submitApplication", { applicationId: id });
    return { w, id };
  }

  it("accepting marks the line waived; declining re-opens exactly that one line for the firm", async () => {
    const { w, id } = await withWaivers();
    w.as(w.op);
    await w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: true, note: "Agreed" });
    await w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-5", accepted: false, note: "Please provide it" });

    const r = appOf(w, id).responses;
    expect(r["facility:F-4"].waiver!.decision).toMatchObject({ accepted: true, note: "Agreed", by: { name: "Operator One" } });
    expect(r["facility:F-4"].reopenedAt).toBeUndefined();
    expect(r["facility:F-5"].waiver!.decision).toMatchObject({ accepted: false, note: "Please provide it" });
    expect(r["facility:F-5"].reopenedAt).toBe(FIXED_NOW);
    expect(Object.values(r).filter((x) => x.reopenedAt).map((x) => x.mergedKey)).toEqual(["facility:F-5"]);
    expect(appOf(w, id).status).toBe("under_review");

    const states = splitApplicationLines(w.db(), appOf(w, id)).neededNow;
    expect(states.find((s) => s.line.mergedKey === "facility:F-4")).toMatchObject({ status: "waived", frozen: true });
    expect(states.find((s) => s.line.mergedKey === "facility:F-5")).toMatchObject({ status: "missing", frozen: false, reopened: true });

    // the firm can now provide the re-opened line, and only that one
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-5", addFiles: [{ file: await fileInput("risk.pdf", "risk") }] });
    expect(appOf(w, id).responses["facility:F-5"].files).toHaveLength(1);
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-4", addFiles: [{ file: await fileInput("qp.pdf", "qp") }] })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("p2.pdf", "p2") }] })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("is for owner and operator, needs a note, a pending request, and cannot be decided twice", async () => {
    const { w, id } = await withWaivers();
    w.as(w.so);
    await expect(w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: true, note: "ok" })).rejects.toMatchObject({ code: "forbidden" });
    w.as(w.firm);
    await expect(w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: true, note: "ok" })).rejects.toMatchObject({ code: "forbidden" });
    w.as(w.op);
    await expect(w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: true, note: "  " })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-1", accepted: true, note: "ok" })).rejects.toMatchObject({ code: "not_found" });
    await w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: true, note: "ok" });
    await expect(w.h.dispatch("decideWaiver", { applicationId: id, mergedKey: "facility:F-4", accepted: false, note: "changed my mind" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    const last = w.db().audit[w.db().audit.length - 1];
    expect(last).toMatchObject({ action: "application.waiver_decided", actor: { name: "Operator One" }, params: { decision: "agreed" } });
    expect(displayStatus(w.db(), appOf(w, id))).toBe("under_review");
  });
});

