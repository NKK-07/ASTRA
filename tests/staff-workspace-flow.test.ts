// M3-09/M3-10 with the real application commands: the facility's workspace after submit, a request, opening a stage and
// approval. The injected-data cases are in staff-workspace.test.ts.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { addDaysISO, istDate } from "@/lib/core/dates";
import { staffApplicationView } from "@/lib/domain/views/staffApplication";
import { appWorld, fillAndSubmit, newDraft } from "./appWorld";
import { FIXED_NOW } from "./helpers";

afterEach(() => __resetLoaderForTests());

describe("staffApplicationView after real submit, request and decision", () => {
  it("shows the fixed checklist, the snapshots, the request and the timeline; the decision and opened stages follow the commands", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);

    w.as(w.op);
    const v0 = staffApplicationView(w.db(), w.op, id, FIXED_NOW)!;
    expect(v0.firmName).toBe("Alpha Defence Pvt Ltd");
    expect(v0.productName).toBe("Rocket motor demonstrator");
    expect(v0.tests).toEqual(["Static firing"]);
    expect(v0.schemeLabel).toBe("iDEX");
    expect(v0.checklistLabel).toBe("Platform defaults v1 and Proof Range A v1");
    expect(v0.status).toBe("submitted");
    const apply = v0.stages.find((s) => s.stage === "apply")!;
    expect(apply.lines.map((l) => l.name)).toEqual(["Unclassified data declaration", "Trial plan", "Sanction letter"]);
    expect(apply.lines.every((l) => l.status === "satisfied")).toBe(true);
    expect(apply.lines.find((l) => l.name === "Trial plan")!.files.map((f) => f.name)).toEqual(["trial-plan.pdf"]);
    expect(v0.timeline.map((r) => r.action)).toEqual([`Submitted application ${id}`]);

    const before = v0.stages.find((s) => s.stage === "before_trial")!;
    expect(before.opened).toBe(false);
    expect(before.lines.map((l) => l.name)).toEqual(["MSDS for energetic material"]);

    const due = addDaysISO(istDate(FIXED_NOW), 7);
    w.as(w.so);
    const { requestId } = await w.h.dispatch("raiseRequest", { applicationId: id, what: "MSDS for the propellant", why: "Range safety review", dueDate: due, responseType: "file" });
    w.as(w.op);
    const v1 = staffApplicationView(w.db(), w.op, id, FIXED_NOW)!;
    expect(v1.status).toBe("under_review");
    expect(v1.awaitingFirm).toBe(true);
    expect(v1.requests.open).toEqual([{ id: requestId, what: "MSDS for the propellant", status: "open", required: true, dueDate: due, overdue: false }]);
    expect(v1.decision.openRequiredCount).toBe(1);
    expect(v1.decision.canAct).toBe(true);

    await w.h.dispatch("openStage", { applicationId: id, stage: "before_trial" });
    const v2 = staffApplicationView(w.db(), w.op, id, FIXED_NOW)!;
    expect(v2.stages.find((s) => s.stage === "before_trial")!.opened).toBe(true);
    expect(v2.decision.openableStages).toEqual(["after_approval", "after_trial"]);

    await w.h.dispatch("approveApplication", { applicationId: id, overrideReason: "Safety officer will check on site" });
    const v3 = staffApplicationView(w.db(), w.op, id, FIXED_NOW)!;
    expect(v3.status).toBe("approved");
    expect(v3.decision.decided).toMatchObject({ kind: "approved", overrideReason: "Safety officer will check on site", byName: "Operator One" });
    expect(v3.decision.canAct).toBe(false);
    expect(v3.timeline[0].action).toBe(`Approved application ${id}`);
    expect(v3.timeline.some((r) => r.action.startsWith("Raised request"))).toBe(true);

    // the firm's own people get nothing from the facility view
    expect(staffApplicationView(w.db(), w.firm, id, FIXED_NOW)).toBeNull();
  });
});
