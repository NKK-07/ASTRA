// M3-01: application commands from draft to submit, and the application view. Everything goes through the real dispatcher on
// fake-indexeddb (docs/plan.md 3.4, T-015, T-017).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { PENDING_FIRM_SUBMIT_MESSAGE } from "@/lib/domain/commands/application";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { visibleAudit } from "@/lib/domain/views/audit";
import { applicationView, blockersFor, displayStatus, factsFor, splitApplicationLines } from "@/lib/domain/views/application";
import { fact } from "@/lib/core/condition";
import { appWorld, draftOf, fillAndSubmit, line, newDraft, type AppWorld } from "./appWorld";
import { fileInput, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

const appOf = (w: AppWorld, id: string) => (w.db() as Db).applications.find((a) => a.id === id)!;
const viewer = (w: { accountId: string; orgId: string }) => ({ accountId: w.accountId, orgId: w.orgId });

describe("createDraft", () => {
  it("creates APP-0001 as a draft whose audit entry carries only the firm", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    expect(id).toBe("APP-0001");
    const app = appOf(w, id);
    expect(app).toMatchObject({ status: "draft", firmId: w.firmId, facilityId: w.facilityId, testIds: [w.testId], openedStages: ["apply"], responses: {} });
    expect(app.answers).toEqual({ energeticItem: true, custom: {} });
    const entry = w.db().audit[w.db().audit.length - 1];
    expect(entry).toMatchObject({ action: "application.drafted", scope: { firmId: w.firmId }, actor: { name: "Firm Admin A" } });
    expect(entry.scope.facilityId).toBeUndefined();
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("refuses zero tests, another firm's product, an unknown test and an unverified facility", async () => {
    const w = await appWorld();
    w.as(w.firm);
    const base = { facilityId: w.facilityId, productId: w.productId, testIds: [w.testId], schemeLinkId: null, energeticItem: null };
    await expect(w.h.dispatch("createDraft", { ...base, testIds: [] })).rejects.toMatchObject({ code: "invalid", message: "Choose at least one test." });
    await expect(w.h.dispatch("createDraft", { ...base, testIds: ["TST-0099"] })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("createDraft", { ...base, productId: "PRD-0099" })).rejects.toMatchObject({ code: "not_found" });
    const second = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "betaadmin@example.test" });
    const { productId: betaProduct } = (await w.h.dispatch("saveProduct", { name: "Beta thing", category: "Fuze", energetic: null })) as unknown as { productId: string };
    w.as({ accountId: w.firm.accountId, orgId: w.firm.orgId });
    await expect(w.h.dispatch("createDraft", { ...base, productId: betaProduct })).rejects.toMatchObject({ code: "not_found" });
    expect(second.firmId).not.toBe(w.firmId);

    const lab = await setupFacility(w.h, w.admin, { name: "Pending Lab", email: "pendinglab@example.test", kind: "lab", verify: false });
    w.as(w.firm);
    await expect(w.h.dispatch("createDraft", { ...base, facilityId: lab.facilityId })).rejects.toMatchObject({ code: "not_found" });
    expect(w.db().applications).toHaveLength(0);
  });

  it("only a firm admin may start one: the facility and the platform admin are refused", async () => {
    const w = await appWorld();
    const input = { facilityId: w.facilityId, productId: w.productId, testIds: [w.testId], schemeLinkId: null, energeticItem: null };
    for (const who of [w.owner, w.op, w.admin]) {
      w.as(who);
      await expect(w.h.dispatch("createDraft", input)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("defaults the energetic answer to the product's, and null means not stated", async () => {
    const w = await appWorld();
    w.as(w.firm);
    const a = await w.h.dispatch("createDraft", { facilityId: w.facilityId, productId: w.productId, testIds: [w.testId], schemeLinkId: null });
    const b = await w.h.dispatch("createDraft", { facilityId: w.facilityId, productId: w.productId, testIds: [w.testId], schemeLinkId: null, energeticItem: null });
    expect(appOf(w, a.applicationId).answers.energeticItem).toBe(true);
    expect(appOf(w, b.applicationId).answers.energeticItem).toBeNull();
  });
});

describe("the draft view", () => {
  it("lists P-1, F-1 and F-2 as needed now (with sources), F-3 as later, and names what blocks the submit", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    w.as(w.firm);
    const v = applicationView(w.db(), viewer(w.firm), id)!;
    expect(v.side).toBe("firm");
    expect(v.status).toBe("draft");
    expect(v.checklistLabel).toBe("Platform defaults v1 and Proof Range A v1");
    expect(v.schemeLabel).toBe("iDEX");
    expect(v.lines.neededNow.map((s) => [s.line.mergedKey, s.line.sourceLabel, s.status])).toEqual([
      ["platform:P-1", "Platform default", "missing"], ["facility:F-1", "Proof Range A", "missing"], ["facility:F-2", "Proof Range A", "missing"]
    ]);
    expect(v.lines.later.map((l) => [l.stage, l.lines.map((s) => s.line.mergedKey)])).toEqual([["before_trial", ["facility:F-3"]]]);
    expect(v.lines.neededNow[2].reason).toBe("Applies because the application is under a funded scheme.");
    expect(v.blockers.map((b) => b.mergedKey)).toEqual(["platform:P-1", "facility:F-1", "facility:F-2"]);
    expect(v.tests.map((t) => t.name)).toEqual(["Static firing"]);
  });

  it("with no scheme the sanction line does not apply, and says why", async () => {
    const w = await appWorld();
    const id = await newDraft(w, { schemeLinkId: null });
    const v = applicationView(w.db(), viewer(w.firm), id)!;
    expect(v.schemeLabel).toBe("Own initiative");
    expect(v.lines.notApplicable.map((n) => n.line.mergedKey)).toEqual(["facility:F-2"]);
    expect(v.lines.notApplicable[0].reason).toContain("Applies only if the application is under a funded scheme.");
    expect(v.blockers.map((b) => b.mergedKey)).toEqual(["platform:P-1", "facility:F-1"]);
  });

  it("facts: funded by scheme, energetic from the answer, first time here until a record is sealed", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    expect(factsFor(w.db(), appOf(w, id))).toMatchObject({ fundedScheme: true, energeticItem: true, firstTimeHere: true, testFamilies: ["rocket"], scheme: "idex", productCategory: "Rocket", firmType: "startup" });
    const own = await newDraft(w, { schemeLinkId: null, energeticItem: null });
    const facts = factsFor(w.db(), appOf(w, own));
    expect(facts.fundedScheme).toBe(false);
    expect(facts.scheme).toBe("own");
    expect("energeticItem" in facts).toBe(false);
  });

  it("an energetic answer that is not stated blocks with a blocker that points at the energetic input", async () => {
    const w = await appWorld();
    w.as(w.owner);
    const model = w.db().checklistLayers.find((l) => l.id === w.facilityId)!.draft;
    await w.h.dispatch("editChecklistDraft", draftOf([...model.lines.map((l) => ({ ...l })), line("Safety case", { condition: fact("energetic_item") })]));
    await w.h.dispatch("publishChecklist", undefined);
    const id = await newDraft(w, { energeticItem: null });
    const blockers = blockersFor(w.db(), appOf(w, id));
    const b = blockers.find((x) => x.mergedKey === "facility:F-4")!;
    expect(b.reason).toBe("Answer: Does the item contain energetic material?");
    expect(b.input).toEqual({ kind: "fact", fact: "energetic_item" });
    expect(applicationView(w.db(), viewer(w.firm), id)!.questions).toEqual([{ input: { kind: "fact", fact: "energetic_item" }, prompt: "Does the item contain energetic material?", answer: null }]);
    // answering clears it and makes the line needed
    w.as(w.firm);
    await w.h.dispatch("updateDraft", { applicationId: id, energeticItem: false });
    expect(blockersFor(w.db(), appOf(w, id)).some((x) => x.mergedKey === "facility:F-4")).toBe(false);
    expect(splitApplicationLines(w.db(), appOf(w, id)).notApplicable.map((n) => n.line.mergedKey)).toContain("facility:F-4");
  });
});

describe("updateDraft and deleteDraft", () => {
  it("changes the choices of a draft, refuses zero tests, and cannot touch a submitted application", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await w.h.dispatch("updateDraft", { applicationId: id, productId: w.otherProductId, energeticItem: false, schemeLinkId: null });
    expect(appOf(w, id)).toMatchObject({ productId: w.otherProductId, schemeLinkId: null });
    expect(appOf(w, id).answers.energeticItem).toBe(false);
    await expect(w.h.dispatch("updateDraft", { applicationId: id, testIds: [] })).rejects.toMatchObject({ message: "Choose at least one test." });
    await w.h.dispatch("updateDraft", { applicationId: id, schemeLinkId: w.schemeLinkId, productId: w.productId });
    await fillAndSubmit(w, id);
    await expect(w.h.dispatch("updateDraft", { applicationId: id, energeticItem: true })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("deleteDraft", { applicationId: id })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("deleting a draft removes it, audits it, and its id is never reused", async () => {
    const w = await appWorld();
    const first = await newDraft(w);
    await w.h.dispatch("deleteDraft", { applicationId: first });
    expect(w.db().applications).toHaveLength(0);
    const last = w.db().audit[w.db().audit.length - 1];
    expect(last).toMatchObject({ action: "application.deleted", params: { app: "APP-0001" }, scope: { firmId: w.firmId } });
    const second = await newDraft(w);
    expect(second).toBe("APP-0002");
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("another firm cannot see, change or delete a draft", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "betaadmin@example.test" });
    w.as({ accountId: beta.accountId, orgId: beta.firmId });
    await expect(w.h.dispatch("updateDraft", { applicationId: id, energeticItem: true })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("deleteDraft", { applicationId: id })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", declaration: true })).rejects.toMatchObject({ code: "not_found" });
    expect(applicationView(w.db(), { accountId: beta.accountId, orgId: beta.firmId }, id)).toBeNull();
  });
});

describe("respondToLine", () => {
  it("takes a declaration, a new file and a profile document, and checks the response matches the line type", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf", "plan") }] });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-2", addFiles: [{ fromDocId: w.sanctionDocId }] });
    const r = appOf(w, id).responses;
    expect(r["platform:P-1"].declaration).toMatchObject({ by: { name: "Firm Admin A", roles: ["firm_admin"] } });
    expect(r["facility:F-1"].files[0]).toMatchObject({ file: { name: "plan.pdf" }, attachedBy: { name: "Firm Admin A" } });
    expect(r["facility:F-1"].files[0].fromDocId).toBeUndefined();
    expect(r["facility:F-2"].files[0]).toMatchObject({ fromDocId: w.sanctionDocId, docMeta: { type: "sanction_letter", title: "Sanction letter" } });
    expect(blockersFor(w.db(), appOf(w, id))).toEqual([]);

    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", text: "words" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", addFiles: [{ file: await fileInput("x.pdf") }] })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-9", text: "x" })).rejects.toMatchObject({ code: "not_found" });
    // a file needs the unclassified tick
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("y.pdf", "y", { unclassified: false }) }] })).rejects.toMatchObject({ code: "invalid" });
    // later-stage lines are not open yet
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("m.pdf") }] })).rejects.toMatchObject({ message: "That line opens later." });
    // removing a file in a draft
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", removeFiles: [r["facility:F-1"].files[0].file.sha256] });
    expect(appOf(w, id).responses["facility:F-1"].files).toEqual([]);
  });
});

describe("requestWaiver", () => {
  it("is for lines that can be skipped; a required line cannot, and a pending request lets the draft be submitted", async () => {
    const w = await appWorld();
    w.as(w.owner);
    const lines = w.db().checklistLayers.find((l) => l.id === w.facilityId)!.draft.lines.map((l) => ({ ...l }));
    await w.h.dispatch("editChecklistDraft", draftOf([...lines, line("Quality plan", { requirement: "waivable" })]));
    await w.h.dispatch("publishChecklist", undefined);
    const id = await newDraft(w);
    w.as(w.firm);
    await expect(w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-1", reason: "We do not have one" })).rejects.toMatchObject({ message: "This line is required and cannot be skipped." });
    expect(blockersFor(w.db(), appOf(w, id)).find((b) => b.mergedKey === "facility:F-4")!.reason).toBe("Provide it or request a waiver with a reason");
    await expect(w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-4", reason: "no" })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-4", reason: "Covered by the trial plan" });
    expect(appOf(w, id).responses["facility:F-4"].waiver).toMatchObject({ reason: "Covered by the trial plan", requestedAt: "2026-11-03T05:00:00.000Z" });
    const entry = w.db().audit[w.db().audit.length - 1];
    expect(entry).toMatchObject({ action: "application.waiver_requested", scope: { firmId: w.firmId } });
    expect(entry.scope.facilityId).toBeUndefined();
    expect(blockersFor(w.db(), appOf(w, id)).some((b) => b.mergedKey === "facility:F-4")).toBe(false);
    await fillAndSubmit(w, id);
    expect(appOf(w, id).status).toBe("submitted");
    await expect(w.h.dispatch("requestWaiver", { applicationId: id, mergedKey: "facility:F-4", reason: "Again please" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });
});

describe("submitApplication", () => {
  it("is refused while required lines are empty, naming them, and later-stage lines never block", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await expect(w.h.dispatch("submitApplication", { applicationId: id })).rejects.toMatchObject({
      code: "invalid", message: "3 items are still needed: Unclassified data declaration, Trial plan, Sanction letter."
    });
    expect(appOf(w, id).status).toBe("draft");
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf") }] });
    await expect(w.h.dispatch("submitApplication", { applicationId: id })).rejects.toMatchObject({ message: "1 item is still needed: Sanction letter." });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-2", addFiles: [{ fromDocId: w.sanctionDocId }] });
    await w.h.dispatch("submitApplication", { applicationId: id }); // F-3 (before the trial) is empty and does not block
    expect(appOf(w, id).status).toBe("submitted");
  });

  it("binds the checklist and snapshots the firm, product, scheme and tests; the first entry carries the facility", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    const app = appOf(w, id);
    expect(app).toMatchObject({ status: "submitted", submittedAt: "2026-11-03T05:00:00.000Z" });
    expect(app.bound!.versions).toEqual({ platform: 1, owner: 0, facility: 1 });
    expect(app.bound!.lines.map((l) => l.mergedKey)).toEqual(["platform:P-1", "facility:F-1", "facility:F-2", "facility:F-3"]);
    expect(app.bound!.facts).toMatchObject({ fundedScheme: true, energeticItem: true });
    expect(app.firmSnapshot).toMatchObject({ name: "Alpha Defence Pvt Ltd", firmType: "startup", pan: "ABCDE1234F", verifiedNote: "Checked by a person" });
    expect(app.productSnapshot).toMatchObject({ name: "Rocket motor demonstrator", category: "Rocket" });
    expect(app.schemeSnapshot).toEqual({ scheme: "idex", reference: "IDX-1" });
    expect(app.testSnapshot).toEqual([{ id: w.testId, name: "Static firing", family: "rocket", standards: ["MIL-STD-810H"] }]);
    const entry = w.db().audit[w.db().audit.length - 1];
    expect(entry).toMatchObject({ action: "application.submitted", scope: { firmId: w.firmId, facilityId: w.facilityId }, actor: { name: "Firm Admin A" } });
    expect(JSON.parse(JSON.stringify(w.db()))).toEqual(w.db());
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
    await expect(w.h.dispatch("submitApplication", { applicationId: id })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("a firm still awaiting verification can prepare a draft but not submit", async () => {
    const w = await appWorld();
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "betaadmin@example.test", verify: false });
    const { productId } = (await w.h.dispatch("saveProduct", { name: "Beta thing", category: "Fuze", energetic: false })) as unknown as { productId: string };
    const { applicationId } = await w.h.dispatch("createDraft", { facilityId: w.facilityId, productId, testIds: [w.testId], schemeLinkId: null, energeticItem: false });
    await w.h.dispatch("respondToLine", { applicationId, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf") }] });
    await expect(w.h.dispatch("submitApplication", { applicationId })).rejects.toMatchObject({ code: "not_allowed_in_state", message: PENDING_FIRM_SUBMIT_MESSAGE });
    expect(PENDING_FIRM_SUBMIT_MESSAGE).toBe("Your firm is awaiting verification. You can prepare drafts but not submit.");
    expect(beta.firmId).toBeTruthy();
    expect(appOf(w, applicationId).status).toBe("draft");
  });

  it("after submit, replacing a profile document leaves the application's file fingerprint unchanged", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    const before = appOf(w, id).responses["facility:F-2"].files[0].file.sha256;
    w.as(w.firm);
    await w.h.dispatch("addFirmDocument", { type: "sanction_letter", file: await fileInput("sanction-v2.pdf", "different bytes"), replacesDocId: w.sanctionDocId });
    expect(w.db().firmDocuments.find((d) => d.id === w.sanctionDocId)!.archived).toBe(true);
    expect(appOf(w, id).responses["facility:F-2"].files[0].file.sha256).toBe(before);
    expect(appOf(w, id).responses["facility:F-2"].files[0].file.name).toBe("sanction.pdf");
  });

  it("apply-stage responses are frozen after submit; request lines are never answered through respondToLine", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    w.as(w.firm);
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("other.pdf", "o") }] })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "request:REQ-0001", text: "x" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    expect(appOf(w, id).responses["facility:F-1"].files).toHaveLength(1);
    const state = splitApplicationLines(w.db(), appOf(w, id)).neededNow;
    expect(state.every((s) => s.frozen)).toBe(true);
  });

  it("later facility versions do not touch a submitted application, and the next draft binds the newest version", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    w.as(w.owner);
    const lines = w.db().checklistLayers.find((l) => l.id === w.facilityId)!.draft.lines.map((l) => ({ ...l }));
    await w.h.dispatch("editChecklistDraft", draftOf([...lines, line("Range safety plan")]));
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(2);

    const submitted = appOf(w, id);
    expect(submitted.bound!.versions.facility).toBe(1);
    expect(blockersFor(w.db(), submitted)).toEqual([]);
    const v = applicationView(w.db(), viewer(w.firm), id)!;
    expect(v.checklistLabel).toBe("Platform defaults v1 and Proof Range A v1");
    expect(v.lines.neededNow.map((s) => s.line.name)).not.toContain("Range safety plan");

    const next = await newDraft(w);
    expect(appOf(w, next).bound).toBeUndefined();
    const nv = applicationView(w.db(), viewer(w.firm), next)!;
    expect(nv.checklistLabel).toBe("Platform defaults v1 and Proof Range A v2");
    expect(nv.blockers.map((b) => b.mergedKey)).toContain("facility:F-4");
  });
});

describe("who sees an application", () => {
  it("a facility never sees a draft; after submit only its own staff and the firm see it, and the display status follows the requests", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    expect(applicationView(w.db(), viewer(w.op), id)).toBeNull();
    expect(visibleAudit(w.db(), viewer(w.op)).some((e) => e.target.id === id)).toBe(false);
    expect(visibleAudit(w.db(), viewer(w.firm)).some((e) => e.action === "application.drafted")).toBe(true);

    await fillAndSubmit(w, id);
    expect(applicationView(w.db(), viewer(w.op), id)).toMatchObject({ side: "facility", firmName: "Alpha Defence Pvt Ltd", productName: "Rocket motor demonstrator", status: "submitted", blockers: [] });
    expect(applicationView(w.db(), viewer(w.so), id)?.side).toBe("facility");
    expect(visibleAudit(w.db(), viewer(w.op)).some((e) => e.action === "application.submitted")).toBe(true);

    const other = await setupFacility(w.h, w.admin, { name: "Proof Range B", email: "owner-b@example.test" });
    expect(applicationView(w.db(), { accountId: other.ownerId, orgId: other.facilityId }, id)).toBeNull();
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "betaadmin@example.test" });
    expect(applicationView(w.db(), { accountId: beta.accountId, orgId: beta.firmId }, id)).toBeNull();
    expect(applicationView(w.db(), null, id)).toBeNull();
    expect(displayStatus(w.db(), appOf(w, id))).toBe("submitted");
  });
});
