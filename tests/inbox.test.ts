// M3-06 and the print pack of M3-11: application lists, the new-application choices, who may open an application page, and the
// printable pack. Everything is built through the real commands on fake-indexeddb.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import type { Db } from "@/lib/domain/types";
import { applicationInbox, applicationRoute, newApplicationModel, parseInboxFilter } from "@/lib/domain/views/inbox";
import { applicationPack, type PackView } from "@/lib/domain/views/pack";
import { appWorld, fillAndSubmit, newDraft, type AppWorld, type Who } from "./appWorld";
import { fileInput, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

const view = (w: Who) => ({ accountId: w.accountId, orgId: w.orgId });
const DUE = "2026-11-20";

/** Raises one required request on the application as the operator. */
async function raise(w: AppWorld, appId: string, what = "Test house certificate") {
  w.as(w.op);
  return (await w.h.dispatch("raiseRequest", { applicationId: appId, what, why: "We need to see it before we approve", dueDate: DUE, responseType: "file" })) as unknown as { requestId: string };
}

describe("applicationInbox: the firm's list", () => {
  it("says there is nothing yet, with the way to start", async () => {
    const w = await appWorld();
    const inbox = applicationInbox(w.db(), view(w.firm))!;
    expect(inbox).toMatchObject({ side: "firm", rows: [], total: 0 });
    expect(inbox.empty).toMatchObject({ title: "No applications yet", action: { label: "Find a facility", href: "/facilities" } });
  });

  it("lists drafts and submitted applications, newest first, with product, tests and open requests", async () => {
    const w = await appWorld();
    const first = await newDraft(w);
    await fillAndSubmit(w, first);
    const second = await newDraft(w, { productId: w.otherProductId, schemeLinkId: null, energeticItem: false });
    await raise(w, first);

    const inbox = applicationInbox(w.db(), view(w.firm))!;
    expect(inbox.rows.map((r) => r.id)).toEqual([second, first]);
    expect(inbox.rows[0]).toMatchObject({ counterparty: "Proof Range A", productName: "Ground sensor", tests: ["Static firing"], submittedAt: null, status: "draft", openRequests: 0, href: `/applications/${second}` });
    expect(inbox.rows[1]).toMatchObject({ productName: "Rocket motor demonstrator", status: "awaiting_firm", openRequests: 1 });
    expect(inbox.rows[1].submittedAt).toBe("2026-11-03T05:00:00.000Z");
    expect(inbox.chips).toEqual([]);
    expect(inbox.empty).toBeNull();
  });

  it("never shows another firm's applications", async () => {
    const w = await appWorld();
    await newDraft(w);
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "beta@example.test" });
    expect(applicationInbox(w.db(), { accountId: beta.accountId, orgId: beta.firmId })!.rows).toEqual([]);
  });
});

describe("applicationInbox: the facility's inbox", () => {
  it("is empty for a verified facility with a test, and says so in the plan's words", async () => {
    const w = await appWorld();
    const inbox = applicationInbox(w.db(), view(w.owner))!;
    expect(inbox).toMatchObject({ side: "facility", rows: [], total: 0 });
    expect(inbox.empty!.body).toBe("Firms can now find your facility. Make sure your checklist is published.");
  });

  it("explains the empty inbox of an unverified facility and of one without a test", async () => {
    const w = await appWorld();
    const pending = await setupFacility(w.h, w.admin, { name: "Pending Range", email: "pending@example.test", verify: false });
    expect(applicationInbox(w.db(), { accountId: pending.ownerId, orgId: pending.facilityId })!.empty!.body)
      .toBe("Your facility is awaiting verification; firms cannot apply until a platform admin verifies it.");
    const noTests = await setupFacility(w.h, w.admin, { name: "Bare Range", email: "bare@example.test" });
    expect(applicationInbox(w.db(), { accountId: noTests.ownerId, orgId: noTests.facilityId })!.empty!.body).toBe("Add at least one test so firms can apply.");
  });

  it("never lists a draft, lists oldest submitted first from the snapshots, and counts open requests", async () => {
    const w = await appWorld();
    const a = await newDraft(w);
    const draftOnly = await newDraft(w, { productId: w.otherProductId, schemeLinkId: null, energeticItem: false });
    expect(applicationInbox(w.db(), view(w.owner))!.rows).toEqual([]);

    await fillAndSubmit(w, a);
    w.h.setNow("2026-11-04T05:00:00.000Z");
    const b = await newDraft(w, { schemeLinkId: null, energeticItem: false });
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: b, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: b, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan-b.pdf", "plan b") }] });
    await w.h.dispatch("submitApplication", { applicationId: b });
    await raise(w, a);

    const inbox = applicationInbox(w.db(), view(w.owner))!;
    expect(inbox.rows.map((r) => r.id)).toEqual([a, b]);
    expect(inbox.rows.map((r) => r.id)).not.toContain(draftOnly);
    expect(inbox.rows[0]).toMatchObject({ counterparty: "Alpha Defence Pvt Ltd", productName: "Rocket motor demonstrator", tests: ["Static firing"], status: "awaiting_firm", openRequests: 1 });
    expect(inbox.rows[1]).toMatchObject({ status: "submitted", openRequests: 0 });
  });

  it("filters by the facility's status and counts each chip", async () => {
    const w = await appWorld();
    const a = await newDraft(w);
    await fillAndSubmit(w, a);
    const b = await newDraft(w, { schemeLinkId: null, energeticItem: false });
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: b, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: b, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan-b.pdf", "plan b") }] });
    await w.h.dispatch("submitApplication", { applicationId: b });
    w.as(w.op);
    await w.h.dispatch("rejectApplication", { applicationId: b, category: "incomplete", note: "Plan is missing the safety case" });

    const all = applicationInbox(w.db(), view(w.op))!;
    expect(all.chips.map((c) => [c.label, c.count])).toEqual([
      ["All", 2], ["New", 1], ["Under review", 0], ["Waiting for firm", 0], ["Approved", 0], ["Rejected", 1], ["Completed", 0]
    ]);
    expect(applicationInbox(w.db(), view(w.op), "rejected")!.rows.map((r) => r.id)).toEqual([b]);
    const none = applicationInbox(w.db(), view(w.op), "approved")!;
    expect(none.rows).toEqual([]);
    expect(none.empty).toMatchObject({ title: "Nothing is approved" });
    expect(parseInboxFilter("rejected")).toBe("rejected");
    expect(parseInboxFilter("draft")).toBe("all");
    expect(parseInboxFilter(undefined)).toBe("all");
  });

  it("shows only its own facility's applications and gives platform accounts no list", async () => {
    const w = await appWorld();
    await fillAndSubmit(w, await newDraft(w));
    const other = await setupFacility(w.h, w.admin, { name: "Other Range", email: "other@example.test" });
    const inbox = applicationInbox(w.db(), { accountId: other.ownerId, orgId: other.facilityId })!;
    expect(inbox.rows).toEqual([]);
    expect(applicationInbox(w.db(), view(w.admin))).toBeNull();
    expect(applicationInbox(w.db(), null)).toBeNull();
    // any reviewing role sees the inbox
    expect(applicationInbox(w.db(), view(w.so))!.rows).toHaveLength(1);
  });
});

describe("newApplicationModel", () => {
  it("needs a facility in the address", async () => {
    const w = await appWorld();
    expect(newApplicationModel(w.db(), view(w.firm), undefined)).toEqual({ status: "no_facility" });
  });

  it("offers the firm's current products, the facility's active tests and the firm's schemes", async () => {
    const w = await appWorld();
    const m = newApplicationModel(w.db(), view(w.firm), w.facilityId);
    expect(m.status).toBe("ok");
    if (m.status !== "ok") return;
    expect(m.choices.facility).toEqual({ id: w.facilityId, name: "Proof Range A" });
    expect(m.choices.products.map((p) => [p.name, p.energetic])).toEqual([["Rocket motor demonstrator", true], ["Ground sensor", false]]);
    expect(m.choices.tests).toEqual([{ id: w.testId, name: "Static firing", family: "rocket" }]);
    expect(m.choices.schemes).toHaveLength(1);
    expect(m.choices.schemes[0]).toMatchObject({ id: w.schemeLinkId, funded: true });
    expect(m.choices.schemes[0].label).toContain("iDEX");
  });

  it("hides an archived product, and says a firm without a product must add one first", async () => {
    const w = await appWorld();
    w.as(w.firm);
    await w.h.dispatch("saveProduct", { id: w.otherProductId, name: "Ground sensor", category: "Electronic warfare", energetic: false, archived: true });
    const m = newApplicationModel(w.db(), view(w.firm), w.facilityId);
    expect(m.status === "ok" && m.choices.products.map((p) => p.name)).toEqual(["Rocket motor demonstrator"]);

    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "beta@example.test" });
    expect(newApplicationModel(w.db(), { accountId: beta.accountId, orgId: beta.firmId }, w.facilityId)).toEqual({ status: "no_products", facility: { id: w.facilityId, name: "Proof Range A" } });
  });

  it("is unavailable for an unknown, unverified or test-less facility, and for people who cannot apply", async () => {
    const w = await appWorld();
    const pending = await setupFacility(w.h, w.admin, { name: "Pending Range", email: "pending@example.test", verify: false });
    const bare = await setupFacility(w.h, w.admin, { name: "Bare Range", email: "bare@example.test" });
    for (const id of ["ORG-0099", pending.facilityId, bare.facilityId]) {
      expect(newApplicationModel(w.db(), view(w.firm), id)).toEqual({ status: "unavailable" });
    }
    expect(newApplicationModel(w.db(), view(w.owner), w.facilityId)).toEqual({ status: "no_facility" });
  });
});

describe("applicationRoute", () => {
  it("opens for the firm (draft or not) and for reviewing staff once submitted", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    expect(applicationRoute(w.db(), view(w.firm), id)).toMatchObject({ status: "ok", side: "firm" });
    // the facility has no draft
    expect(applicationRoute(w.db(), view(w.owner), id)).toEqual({ status: "not_found" });
    await fillAndSubmit(w, id);
    for (const who of [w.owner, w.op, w.so, w.ro]) expect(applicationRoute(w.db(), view(who), id)).toMatchObject({ status: "ok", side: "facility" });
  });

  it("an unknown id is not found; anyone else has no access", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    expect(applicationRoute(w.db(), view(w.firm), "APP-0099")).toEqual({ status: "not_found" });
    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "beta@example.test" });
    const other = await setupFacility(w.h, w.admin, { name: "Other Range", email: "other@example.test" });
    expect(applicationRoute(w.db(), { accountId: beta.accountId, orgId: beta.firmId }, id)).toEqual({ status: "no_access" });
    expect(applicationRoute(w.db(), { accountId: other.ownerId, orgId: other.facilityId }, id)).toEqual({ status: "no_access" });
    expect(applicationRoute(w.db(), view(w.admin), id)).toEqual({ status: "no_access" });
    expect(applicationRoute(w.db(), null, id)).toEqual({ status: "no_access" });
  });
});

describe("applicationPack", () => {
  it("is not available while the application is a draft, and not found / no access like the page", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    expect(applicationPack(w.db(), view(w.firm), id)).toEqual({ status: "draft", id });
    expect(applicationPack(w.db(), view(w.firm), "APP-0099")).toEqual({ status: "not_found" });
    expect(applicationPack(w.db(), view(w.admin), id)).toEqual({ status: "no_access" });
  });

  it("lists bound versions, snapshots, each answer with file name, size and the full 64-character fingerprint, requests and the decision", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    const { requestId } = await raise(w, id);
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId, text: "Attached", files: [{ file: await fileInput("certificate.pdf", "certificate bytes") }] });
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id, note: "Looks complete" });

    const pack = applicationPack(w.db(), view(w.firm), id) as PackView;
    expect(pack.status).toBe("ok");
    expect(pack.id).toBe(id);
    expect(pack.instanceId).toBe((w.db() as Db).meta.instanceId);
    expect(pack.facilityName).toBe("Proof Range A");
    expect(pack.versions).toEqual([{ label: "Platform defaults", version: 1 }, { label: "Proof Range A", version: 1 }]);
    expect(pack.firm).toMatchObject({ name: "Alpha Defence Pvt Ltd", pan: "ABCDE1234F" });
    expect(pack.product).toMatchObject({ name: "Rocket motor demonstrator", category: "Rocket" });
    expect(pack.scheme).toMatchObject({ name: "iDEX", funded: true, reference: "IDX-1" });
    expect(pack.tests.map((t) => t.name)).toEqual(["Static firing"]);

    const apply = pack.stages.find((s) => s.stage === "apply")!;
    expect(apply.label).toBe("When they apply");
    expect(apply.lines.map((l) => l.name)).toEqual(["Unclassified data declaration", "Trial plan", "Sanction letter"]);
    const plan = apply.lines.find((l) => l.name === "Trial plan")!;
    expect(plan.files).toHaveLength(1);
    expect(plan.files[0]).toMatchObject({ name: "trial-plan.pdf", size: "plan bytes".length });
    expect(plan.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(apply.lines[0].declaration).toMatchObject({ by: "Firm Admin A" });
    expect(pack.stages.find((s) => s.stage === "before_trial")!.lines.map((l) => l.name)).toEqual(["MSDS for energetic material"]);

    expect(pack.requests).toHaveLength(1);
    expect(pack.requests[0]).toMatchObject({ id: requestId, what: "Test house certificate", status: "supplied", required: true, dueDate: DUE });
    expect(pack.requests[0].messages.some((m) => m.files.some((f) => f.name === "certificate.pdf"))).toBe(true);
    expect(pack.decision).toMatchObject({ kind: "approved", note: "Looks complete", by: "Operator One" });
    expect(pack.applicationStatus).toBe("approved");
  });

  it("names the lines that did not apply, and keeps a role-limited answer out of a copy printed by someone else", async () => {
    const w = await appWorld();
    const id = await newDraft(w, { schemeLinkId: null, energeticItem: false });
    w.as(w.firm);
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "platform:P-1", declaration: true });
    await w.h.dispatch("respondToLine", { applicationId: id, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("plan.pdf", "plan") }] });
    await w.h.dispatch("submitApplication", { applicationId: id });

    const pack = applicationPack(w.db(), view(w.op), id) as PackView;
    expect(pack.side).toBe("facility");
    expect(pack.notApplicable.sort()).toEqual(["MSDS for energetic material", "Sanction letter"]);
    expect(pack.stages.flatMap((s) => s.lines).map((l) => l.name)).toEqual(["Unclassified data declaration", "Trial plan"]);
    expect(pack.decision).toBeNull();
  });

  it("hides a restricted request reply from staff who may not open it", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    w.as(w.op);
    const { requestId } = (await w.h.dispatch("raiseRequest", { applicationId: id, what: "Safety case", why: "Needed", dueDate: DUE, responseType: "file", visibleToRoles: ["safety_officer"] })) as unknown as { requestId: string };
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId, files: [{ file: await fileInput("safety-case.pdf", "safety case bytes") }] });

    const asRange = applicationPack(w.db(), view(w.ro), id) as PackView;
    const restricted = asRange.requests[0].messages.filter((m) => m.restricted);
    expect(restricted.length).toBeGreaterThan(0);
    expect(asRange.requests[0].messages.flatMap((m) => m.files)).toEqual([]);
    const asSafety = applicationPack(w.db(), view(w.so), id) as PackView;
    expect(asSafety.requests[0].messages.flatMap((m) => m.files).map((f) => f.name)).toEqual(["safety-case.pdf"]);
  });
});
