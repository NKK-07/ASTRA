// M3-04: audit redaction for applications that are still drafts (docs/plan.md 4.4, review A3). A facility sees nothing about an
// application before it is submitted, even if an entry were ever written with the facility in its scope.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { appendAudit } from "@/lib/domain/audit";
import type { ActorRef } from "@/lib/domain/stamp";
import type { Db } from "@/lib/domain/types";
import { visibleAudit } from "@/lib/domain/views/audit";
import { appWorld, draftOf, fillAndSubmit, line, newDraft, type AppWorld, type Who } from "./appWorld";
import { copyDb, injectApplication, line as policyLine, NOW, policyWorld } from "./policyFixtures";

afterEach(() => __resetLoaderForTests());

const actions = (db: Db, v: ActorRef | null) => visibleAudit(db, v).filter((e) => e.action.startsWith("application.") || e.action.startsWith("request.")).map((e) => e.action);

/** Writes an application entry for APP-0001 as `who` acts. */
function write(db: Db, who: ActorRef, action: Parameters<typeof appendAudit>[2], scope: { firmId: string; facilityId?: string }, id = "APP-0001") {
  appendAudit(db, { now: NOW, actor: who }, action, { kind: "application", id }, { app: id }, { ...scope, applicationId: id });
}

describe("visibleAudit hides draft-time application entries from the facility", () => {
  it("a facility viewer sees nothing for a draft, even when an entry wrongly carries the facility scope", async () => {
    const w = await policyWorld();
    const db = copyDb(w.db());
    injectApplication(db, { firmId: w.firmA.firmId, facilityId: w.facA.facilityId, accountId: w.firmA.accountId, status: "draft", lines: [policyLine("F-1", "apply")] });
    write(db, w.as.firmA, "application.drafted", { firmId: w.firmA.firmId });                                    // as the commands write it
    write(db, w.as.firmA, "application.waiver_requested", { firmId: w.firmA.firmId, facilityId: w.facA.facilityId }); // as a bug would
    expect(actions(db, w.as.firmA)).toEqual(["application.drafted", "application.waiver_requested"]);
    for (const v of [w.as.ownerA, w.as.operatorA, w.as.safetyA]) expect(actions(db, v)).toEqual([]);
    expect(actions(db, w.as.ownerB)).toEqual([]);
    expect(actions(db, w.as.firmB)).toEqual([]);
    expect(actions(db, w.as.admin)).toEqual(["application.drafted", "application.waiver_requested"]); // platform admin sees every entry
  });

  it("after submit the facility sees the submission and what follows, but still nothing written before it", async () => {
    const w = await policyWorld();
    const db = copyDb(w.db());
    const { app } = injectApplication(db, { firmId: w.firmA.firmId, facilityId: w.facA.facilityId, accountId: w.firmA.accountId, status: "draft", lines: [policyLine("F-1", "apply")] });
    write(db, w.as.firmA, "application.drafted", { firmId: w.firmA.firmId });
    write(db, w.as.firmA, "application.waiver_requested", { firmId: w.firmA.firmId, facilityId: w.facA.facilityId });
    app.status = "submitted";
    write(db, w.as.firmA, "application.submitted", { firmId: w.firmA.firmId, facilityId: w.facA.facilityId });
    write(db, w.as.operatorA, "application.review_started", { firmId: w.firmA.firmId, facilityId: w.facA.facilityId });
    expect(actions(db, w.as.operatorA)).toEqual(["application.submitted", "application.review_started"]);
    expect(actions(db, w.as.ownerA)).toEqual(["application.submitted", "application.review_started"]);
    expect(actions(db, w.as.firmA)).toEqual(["application.drafted", "application.waiver_requested", "application.submitted", "application.review_started"]);
    expect(actions(db, w.as.ownerB)).toEqual([]);
  });

  it("a deleted draft (no application any more) is never shown to the facility; entries without an application are untouched", async () => {
    const w = await policyWorld();
    const db = copyDb(w.db());
    write(db, w.as.firmA, "application.deleted", { firmId: w.firmA.firmId, facilityId: w.facA.facilityId }, "APP-0007");
    appendAudit(db, { now: NOW, actor: w.as.ownerA }, "facility.profile_updated", { kind: "org", id: w.facA.facilityId }, { org: "Proof Range A" }, { facilityId: w.facA.facilityId });
    expect(actions(db, w.as.ownerA)).toEqual([]);
    expect(visibleAudit(db, w.as.ownerA).map((e) => e.action)).toContain("facility.profile_updated");
  });
});

// The same rules through the real application commands.
describe("through the application commands", () => {
  const seen = (w: AppWorld, who: Who) => visibleAudit(w.db(), who).filter((e) => e.action.startsWith("application.")).map((e) => e.action);

  it("createDraft, requestWaiver and deleteDraft write entries with the firm scope only; no facility viewer ever sees them", async () => {
    const w = await appWorld();
    // a line the firm may ask to skip (the world's lines are all required)
    w.as(w.owner);
    const existing = w.db().checklistLayers.find((l) => l.id === w.facilityId)!.draft.lines.map((l) => ({ ...l }));
    await w.h.dispatch("editChecklistDraft", draftOf([...existing, line("Quality plan", { requirement: "waivable" })]));
    await w.h.dispatch("publishChecklist", undefined);
    const keep = await newDraft(w);
    const gone = await newDraft(w);
    w.as(w.firm);
    await w.h.dispatch("requestWaiver", { applicationId: keep, mergedKey: "facility:F-4", reason: "Covered by the trial plan" });
    await w.h.dispatch("deleteDraft", { applicationId: gone });

    const entries = w.db().audit.filter((e) => e.action.startsWith("application."));
    expect(entries.map((e) => e.action)).toEqual(["application.drafted", "application.drafted", "application.waiver_requested", "application.deleted"]);
    expect(entries.every((e) => e.scope.firmId === w.firmId && e.scope.facilityId === undefined)).toBe(true);
    for (const who of [w.owner, w.op, w.so, w.ro]) expect(seen(w, who)).toEqual([]);
    expect(seen(w, w.firm)).toEqual(entries.map((e) => e.action));
  });

  it("after submitApplication the first entry carries the facility: it sees the submission and what follows, never the drafted entry", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    expect(w.db().audit.find((e) => e.action === "application.submitted")!.scope).toEqual({ firmId: w.firmId, facilityId: w.facilityId, applicationId: id });
    expect(seen(w, w.op)).toEqual(["application.submitted"]);

    w.as(w.so);
    const { requestId } = await w.h.dispatch("raiseRequest", { applicationId: id, what: "MSDS", why: "Range safety review", dueDate: "2026-11-10", responseType: "file" });
    w.as(w.op);
    await w.h.dispatch("waiveRequest", { requestId, reason: "Not needed for this item" });
    await w.h.dispatch("approveApplication", { applicationId: id });
    expect(seen(w, w.op)).toEqual(["application.submitted", "application.review_started", "application.approved"]);
    expect(seen(w, w.owner)).not.toContain("application.drafted");
    expect(seen(w, w.firm)[0]).toBe("application.drafted");
    expect(visibleAudit(w.db(), w.op).map((e) => e.action)).toContain("request.raised");
  });
});
