// M2-10: checklist commands through the real dispatcher on fake-indexeddb: editing the draft, key assignment, publishing and
// versions, discarding, who may do what, and the rules between layers (docs/plan.md 3.2, M2-10).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { answerIs, fact, not } from "@/lib/core/condition";
import { COMMANDS } from "@/lib/domain/commands";
import type { EditChecklistDraftInput, LineDraftInput } from "@/lib/domain/commands/checklist";
import { NO_CHANGES_MESSAGE, NOTHING_TO_DISCARD_MESSAGE } from "@/lib/domain/commands/checklist";
import { activeTestsOf } from "@/lib/domain/views/facility";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { visibleAudit } from "@/lib/domain/views/audit";
import { checklistModel, draftToInput, mergedPublished, previewMerge, publishedVersions } from "@/lib/domain/views/checklist";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, fileInput, newHarness, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

const line = (name: string, over: Partial<LineDraftInput> = {}): LineDraftInput => ({
  name, reason: `We need ${name} to ...`, type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over
});
const draft = (lines: LineDraftInput[], over: Partial<EditChecklistDraftInput> = {}): EditChecklistDraftInput => ({ lines, questions: [], overrides: [], ...over });

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const a = await setupFacility(h, admin, { name: "Proof Range A", email: "owner-a@example.test" });
  const ownerA = { accountId: a.ownerId, orgId: a.facilityId };
  const b = await setupFacility(h, admin, { name: "Lab B", email: "owner-b@example.test", kind: "lab" });
  const ownerB = { accountId: b.ownerId, orgId: b.facilityId };
  const db = () => h.state()!.db as Db;
  const as = (who: { accountId: string; orgId: string }) => h.as(who.accountId, who.orgId);
  const adminActor = { accountId: admin.accountId, orgId: admin.orgId };
  return { h, db, as, admin: adminActor, a, b, ownerA, ownerB };
}
type World = Awaited<ReturnType<typeof world>>;
const layerOf = (w: World, id: string) => w.db().checklistLayers.find((l) => l.id === id)!;

describe("editChecklistDraft: keys", () => {
  it("assigns F-1, F-2 to new lines and Q-1 to a new question, and keeps them on every later save", async () => {
    const w = await world();
    w.as(w.ownerA);
    const r = await w.h.dispatch("editChecklistDraft", draft([line("Trial plan"), line("Sanction letter")], { questions: [{ text: "Is the item sold abroad?" }] }));
    expect(r).toEqual({ lineKeys: ["F-1", "F-2"], questionKeys: ["Q-1"] });
    expect(layerOf(w, w.a.facilityId).draft.lines.map((l) => l.key)).toEqual(["F-1", "F-2"]);
    expect(layerOf(w, w.a.facilityId)).toMatchObject({ nextLineNo: 3, nextQuestionNo: 2 });

    // the editor sends the whole draft back with one more line: the old ones keep their keys
    const again = await w.h.dispatch("editChecklistDraft", draft([...draftToInput(layerOf(w, w.a.facilityId).draft).lines, line("MSDS")], { questions: draftToInput(layerOf(w, w.a.facilityId).draft).questions }));
    expect(again.lineKeys).toEqual(["F-1", "F-2", "F-3"]);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("never gives a removed line's key to a new line, even after a version without it was published", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("One"), line("Two")]));
    await w.h.dispatch("publishChecklist", undefined);
    const keep = draftToInput(layerOf(w, w.a.facilityId).draft).lines.filter((l) => l.key === "F-1");
    await w.h.dispatch("editChecklistDraft", draft(keep));
    await w.h.dispatch("publishChecklist", undefined);
    const r = await w.h.dispatch("editChecklistDraft", draft([...keep, line("Three")]));
    expect(r.lineKeys).toEqual(["F-1", "F-3"]);
  });

  it("refuses a key the layer never had (invented) and a key used by two lines (reuse)", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("One")]));
    await expect(w.h.dispatch("editChecklistDraft", draft([line("Invented", { key: "F-99" })]))).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/F-99 does not exist/) });
    await expect(w.h.dispatch("editChecklistDraft", draft([line("One", { key: "F-1" }), line("Copy", { key: "F-1" })]))).rejects.toMatchObject({ message: expect.stringMatching(/F-1 is used by two lines/) });
    // another facility's key is just as invented here
    await expect(w.h.dispatch("editChecklistDraft", draft([line("Other", { key: "P-1" })]))).rejects.toMatchObject({ code: "invalid" });
    expect(layerOf(w, w.a.facilityId).draft.lines.map((l) => l.key)).toEqual(["F-1"]);
  });

  it("platform lines are P-n", async () => {
    const w = await world();
    w.as(w.admin);
    const r = await w.h.dispatch("editChecklistDraft", draft([line("Unclassified data declaration", { type: "declaration", declarationText: "This is unclassified." })]));
    expect(r.lineKeys).toEqual(["P-1"]);
    expect(layerOf(w, "platform").draft.lines[0].declarationText).toBe("This is unclassified.");
  });
});

describe("editChecklistDraft: questions are retired, never removed", () => {
  it("refuses a draft that leaves a question out, accepts retiring it, and keeps its text", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([], { questions: [{ text: "Has the item been fired before?" }] }));
    await expect(w.h.dispatch("editChecklistDraft", draft([]))).rejects.toMatchObject({ message: expect.stringMatching(/retired, not removed.*fired before/) });
    await w.h.dispatch("editChecklistDraft", draft([], { questions: [{ key: "Q-1", text: "Has the item been fired before?", retired: true }] }));
    expect(layerOf(w, w.a.facilityId).draft.questions).toEqual([{ key: "Q-1", text: "Has the item been fired before?", retired: true }]);
    await expect(w.h.dispatch("editChecklistDraft", draft([], { questions: [{ key: "Q-7", text: "Invented" }] }))).rejects.toMatchObject({ code: "invalid" });
  });

  it("a condition may use a question of the layer; an unknown one is refused", async () => {
    const w = await world();
    w.as(w.ownerA);
    const q = [{ text: "Is it a live round?" }];
    await w.h.dispatch("editChecklistDraft", draft([], { questions: q }));
    await w.h.dispatch("editChecklistDraft", draft([line("Live round permit", { condition: answerIs(`${w.a.facilityId}:Q-1`, true) })], { questions: [{ key: "Q-1", text: "Is it a live round?" }] }));
    await expect(w.h.dispatch("editChecklistDraft", draft([line("Bad", { condition: answerIs(`${w.a.facilityId}:Q-9`, true) })], { questions: [{ key: "Q-1", text: "Is it a live round?" }] })))
      .rejects.toMatchObject({ message: expect.stringMatching(/question that does not exist/) });
  });
});

describe("editChecklistDraft: line checks", () => {
  it("refuses an empty name, a long reason, a declaration without text, an invalid condition and an unknown role, changing nothing", async () => {
    const w = await world();
    w.as(w.ownerA);
    const before = w.h.state()!.rev;
    for (const [bad, pattern] of [
      [line(""), /name must be 1 to 80/],
      [line("X", { reason: "r".repeat(301) }), /reason must be 1 to 300/],
      [line("X", { type: "declaration" }), /declaration needs its text/],
      [line("X", { condition: { op: "frobnicate" } as never }), /condition is not valid/],
      [line("X", { condition: { op: "in", fact: "test_family", values: [] } }), /1 to 20 values/],
      [line("X", { visibleToRoles: ["custom:ghost"] }), /not a role at this facility/],
      [line("X", { stage: "later" as never }), /not one of the allowed values/]
    ] as [LineDraftInput, RegExp][]) {
      await expect(w.h.dispatch("editChecklistDraft", draft([bad])), pattern.source).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(pattern) });
    }
    expect(w.h.state()!.rev).toBe(before);
    expect(layerOf(w, w.a.facilityId).draft.lines).toEqual([]);
  });

  it("accepts a role this facility defines and one of the standard roles", async () => {
    const w = await world();
    w.as(w.ownerA);
    const { role } = await w.h.dispatch("addCustomRole", { label: "Instrumentation engineer" });
    await w.h.dispatch("editChecklistDraft", draft([line("Trial plan", { visibleToRoles: ["safety_officer", role] })]));
    expect(layerOf(w, w.a.facilityId).draft.lines[0].visibleToRoles).toEqual(["safety_officer", role]);
  });

  it("a template needs the unclassified tick; an unchanged template is kept as it was (same declaration, same time)", async () => {
    const w = await world();
    w.as(w.ownerA);
    const f = await fileInput("trial-plan-form.pdf", "form bytes");
    await expect(w.h.dispatch("editChecklistDraft", draft([line("Trial plan", { templateFile: { ...f, unclassified: false } })]))).rejects.toMatchObject({ message: expect.stringMatching(/unclassified/) });
    await w.h.dispatch("editChecklistDraft", draft([line("Trial plan", { templateFile: f })]));
    const first = layerOf(w, w.a.facilityId).draft.lines[0].templateFile!;
    expect(first).toMatchObject({ sha256: f.sha256, name: "trial-plan-form.pdf", declaredUnclassified: { accountId: w.a.ownerId, at: "2026-11-03T05:00:00.000Z" } });

    w.h.setNow("2026-11-04T05:00:00.000Z");
    const resend = draftToInput(layerOf(w, w.a.facilityId).draft); // the editor sends the same template back without a tick
    await w.h.dispatch("editChecklistDraft", resend);
    expect(layerOf(w, w.a.facilityId).draft.lines[0].templateFile).toEqual(first);
  });

  it("the platform layer cannot carry changes to other layers", async () => {
    const w = await world();
    w.as(w.admin);
    await expect(w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }] }))).rejects.toMatchObject({ message: expect.stringMatching(/cannot override/) });
  });
});

describe("publishChecklist: versions", () => {
  it("unpublished edits are not merged into what firms see; publishing makes them appear with their source", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("Trial plan")]));
    expect(mergedPublished(w.db(), w.a.facilityId, {})).toEqual([]);
    expect(previewMerge(w.db(), layerOf(w, w.a.facilityId), {}).lines.map((l) => l.mergedKey)).toEqual(["facility:F-1"]); // the preview does show the draft
    expect(checklistModel(w.db(), w.ownerA)).toMatchObject({ version: 0, hasUnpublishedChanges: true });

    const r = await w.h.dispatch("publishChecklist", undefined);
    expect(r).toEqual({ version: 1, summary: { added: 1, changed: 0, removed: 0 } });
    const merged = mergedPublished(w.db(), w.a.facilityId, {});
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ mergedKey: "facility:F-1", source: "facility", sourceLabel: "Proof Range A", sourceVersion: 1 });
    expect(checklistModel(w.db(), w.ownerA)).toMatchObject({ version: 1, hasUnpublishedChanges: false, publishedByName: "Owner One" });

    // another edit stays out of the merged list until it is published
    await w.h.dispatch("editChecklistDraft", draft([...draftToInput(layerOf(w, w.a.facilityId).draft).lines, line("Second")]));
    expect(mergedPublished(w.db(), w.a.facilityId, {}).map((m) => m.mergedKey)).toEqual(["facility:F-1"]);
    expect(checklistModel(w.db(), w.ownerA)).toMatchObject({ version: 1, hasUnpublishedChanges: true });
  });

  it("numbers versions from 1, summarises the change, refuses a publish with no change, and keeps old versions", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("One"), line("Two"), line("Three")]));
    expect((await w.h.dispatch("publishChecklist", undefined)).summary).toEqual({ added: 3, changed: 0, removed: 0 });
    await expect(w.h.dispatch("publishChecklist", undefined)).rejects.toMatchObject({ code: "not_allowed_in_state", message: NO_CHANGES_MESSAGE(1) });

    const lines = draftToInput(layerOf(w, w.a.facilityId).draft).lines;
    await w.h.dispatch("editChecklistDraft", draft([{ ...lines[0], reason: "A changed reason" }, line("Four")])); // One changed, Two and Three removed, Four added
    const r = await w.h.dispatch("publishChecklist", undefined);
    expect(r).toEqual({ version: 2, summary: { added: 1, changed: 1, removed: 2 } });

    const layer = layerOf(w, w.a.facilityId);
    expect(layer.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(layer.versions[0].lines.map((l) => l.key)).toEqual(["F-1", "F-2", "F-3"]); // version 1 is untouched
    expect(layer.versions[1].lines.map((l) => l.key)).toEqual(["F-1", "F-4"]);
    expect(layer.versions[1].publishedBy).toMatchObject({ name: "Owner One", orgId: w.a.facilityId });
  });

  it("an empty first publish is allowed (a facility with no lines of its own), and a changed question alone is a change", async () => {
    const w = await world();
    w.as(w.ownerA);
    expect(await w.h.dispatch("publishChecklist", undefined)).toEqual({ version: 1, summary: { added: 0, changed: 0, removed: 0 } });
    await w.h.dispatch("editChecklistDraft", draft([], { questions: [{ text: "A new question?" }] }));
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(2);
  });

  it("writes an audit entry by the real actor, scoped to the facility (platform publishes are unscoped)", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("One")]));
    await w.h.dispatch("publishChecklist", undefined);
    w.as(w.admin);
    await w.h.dispatch("editChecklistDraft", draft([line("Platform line")]));
    await w.h.dispatch("publishChecklist", undefined);

    const entries = w.db().audit.filter((e) => e.action === "checklist.published");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ actor: { name: "Owner One", orgName: "Proof Range A", roles: ["facility_owner"] }, params: { version: 1 }, scope: { facilityId: w.a.facilityId } });
    expect(entries[1]).toMatchObject({ actor: { name: "Admin One" }, params: { version: 1, layer: "Platform default" }, scope: {} });
    // facility B cannot see facility A's entry; A can
    expect(visibleAudit(w.db(), w.ownerB).some((e) => e.action === "checklist.published")).toBe(false);
    expect(visibleAudit(w.db(), w.ownerA).some((e) => e.action === "checklist.published")).toBe(true);
  });
});

describe("discardChecklistDraft", () => {
  it("puts the draft back to the last published version, or to empty before the first", async () => {
    const w = await world();
    w.as(w.ownerA);
    await expect(w.h.dispatch("discardChecklistDraft", undefined)).rejects.toMatchObject({ code: "not_allowed_in_state", message: NOTHING_TO_DISCARD_MESSAGE });
    await w.h.dispatch("editChecklistDraft", draft([line("One")]));
    await w.h.dispatch("discardChecklistDraft", undefined);
    expect(layerOf(w, w.a.facilityId).draft).toEqual({ lines: [], questions: [], overrides: [] });

    await w.h.dispatch("editChecklistDraft", draft([line("Two")])); // F-2: the counter did not go back
    await w.h.dispatch("publishChecklist", undefined);
    await w.h.dispatch("editChecklistDraft", draft([...draftToInput(layerOf(w, w.a.facilityId).draft).lines, line("Three")]));
    await w.h.dispatch("discardChecklistDraft", undefined);
    expect(layerOf(w, w.a.facilityId).draft.lines.map((l) => l.key)).toEqual(["F-2"]);
    expect(layerOf(w, w.a.facilityId).versions).toHaveLength(1);
    await expect(w.h.dispatch("discardChecklistDraft", undefined)).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });
});

describe("layers: platform lines reach every facility and cannot be loosened", () => {
  async function withPlatformLines(w: World) {
    w.as(w.admin);
    await w.h.dispatch("editChecklistDraft", draft([
      line("Unclassified data declaration", { type: "declaration", declarationText: "This is unclassified.", requirement: "required" }),
      line("Trial plan", { requirement: "waivable" })
    ], { questions: [{ text: "Is the item sold abroad?" }] }));
    return w.h.dispatch("publishChecklist", undefined);
  }

  it("a published platform line appears in every facility's list, tagged Platform default", async () => {
    const w = await world();
    expect((await withPlatformLines(w)).version).toBe(1);
    for (const f of [w.a, w.b]) {
      const merged = mergedPublished(w.db(), f.facilityId, {});
      expect(merged.map((m) => [m.mergedKey, m.sourceLabel, m.sourceVersion])).toEqual([["platform:P-1", "Platform default", 1], ["platform:P-2", "Platform default", 1]]);
    }
    expect(publishedVersions(w.db(), w.a.facilityId)).toEqual({ platform: 1, facility: 0 });
    // a facility with its own published lines gets both, the platform lines first at the same stage
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([line("Range safety plan")]));
    await w.h.dispatch("publishChecklist", undefined);
    expect(mergedPublished(w.db(), w.a.facilityId, {}).map((m) => m.mergedKey)).toEqual(["platform:P-1", "platform:P-2", "facility:F-1"]);
    expect(mergedPublished(w.db(), w.b.facilityId, {}).map((m) => m.mergedKey)).toEqual(["platform:P-1", "platform:P-2"]);
  });

  it("a facility can make a platform line stricter, and the merged line says so", async () => {
    const w = await world();
    await withPlatformLines(w);
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-2" }, requirement: "required" }] }));
    await w.h.dispatch("publishChecklist", undefined);
    const tightened = mergedPublished(w.db(), w.a.facilityId, {}).find((m) => m.mergedKey === "platform:P-2")!;
    expect(tightened).toMatchObject({ requirement: "waivable", effectiveRequirement: "required", overriddenBy: "Tightened by Proof Range A v1" });
    expect(mergedPublished(w.db(), w.b.facilityId, {}).find((m) => m.mergedKey === "platform:P-2")!.effectiveRequirement).toBe("waivable");
  });

  it("refuses to make a platform line optional, with the reason, at edit and at publish", async () => {
    const w = await world();
    await withPlatformLines(w);
    w.as(w.ownerA);
    await expect(w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "optional" }] })))
      .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("‘Unclassified data declaration’ is a platform default and cannot be made optional") });
    await expect(w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "waivable" }] })))
      .rejects.toMatchObject({ message: expect.stringMatching(/cannot be relaxed/) });

    // a change that was fine when it was written but became looser later is caught at publish
    await w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-2" }, requirement: "waivable" }] })); // same as the line: allowed
    w.as(w.admin);
    await w.h.dispatch("editChecklistDraft", draft([
      line("Unclassified data declaration", { key: "P-1", type: "declaration", declarationText: "This is unclassified." }),
      line("Trial plan", { key: "P-2", requirement: "required" })
    ], { questions: [{ key: "Q-1", text: "Is the item sold abroad?" }] }));
    await w.h.dispatch("publishChecklist", undefined);
    w.as(w.ownerA);
    await expect(w.h.dispatch("publishChecklist", undefined)).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("cannot be relaxed") });
    await w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-2" }, requirement: "required" }] })); // fine: equal to the line
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(1);
  });

  it("an override of a platform line that no longer exists is only a warning", async () => {
    const w = await world();
    await withPlatformLines(w);
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([], { overrides: [{ target: { layer: "platform", key: "P-77" }, requirement: "required" }] }));
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(1);
  });

  it("a retired platform question still resolves in a facility condition; one that never existed does not", async () => {
    const w = await world();
    await withPlatformLines(w);
    w.as(w.ownerA);
    const cond = answerIs("platform:Q-1", true);
    await w.h.dispatch("editChecklistDraft", draft([line("Export licence", { condition: cond })]));
    await w.h.dispatch("publishChecklist", undefined);

    w.as(w.admin); // the platform retires the question
    const pl = draftToInput(layerOf(w, "platform").draft);
    await w.h.dispatch("editChecklistDraft", { ...pl, questions: [{ key: "Q-1", text: "Is the item sold abroad?", retired: true }] });
    await w.h.dispatch("publishChecklist", undefined);

    w.as(w.ownerA);
    const mine = draftToInput(layerOf(w, w.a.facilityId).draft);
    await w.h.dispatch("editChecklistDraft", { ...mine, lines: [...mine.lines, line("Second export line", { condition: not(answerIs("platform:Q-1", false)) })] });
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(2);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
    await expect(w.h.dispatch("editChecklistDraft", { ...mine, lines: [line("Bad", { condition: answerIs("platform:Q-9", true) })] })).rejects.toMatchObject({ message: expect.stringMatching(/does not exist/) });
  });

  it("the platform question is not usable by a facility until the platform has published it", async () => {
    const w = await world();
    w.as(w.admin);
    await w.h.dispatch("editChecklistDraft", draft([], { questions: [{ text: "Only a draft question?" }] }));
    w.as(w.ownerA);
    await expect(w.h.dispatch("editChecklistDraft", draft([line("X", { condition: answerIs("platform:Q-1", true) })]))).rejects.toMatchObject({ message: expect.stringMatching(/does not exist/) });
  });
});

describe("who may edit which checklist", () => {
  it("an operator edits and publishes the facility checklist; a safety officer, a firm and a foreign owner cannot", async () => {
    const w = await world();
    w.as(w.ownerA);
    const op = await addStaff(w.h, "Operator One", "op1@example.test", ["operator"]);
    const so = await addStaff(w.h, "Safety One", "so1@example.test", ["safety_officer"]);
    await chooseOwnPasscode(w.h, op.accountId, w.a.facilityId);
    await chooseOwnPasscode(w.h, so.accountId, w.a.facilityId);

    w.h.as(op.accountId, w.a.facilityId);
    await w.h.dispatch("editChecklistDraft", draft([line("By the operator")]));
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(1);
    expect(layerOf(w, w.a.facilityId).versions[0].publishedBy).toMatchObject({ name: "Operator One", roles: ["operator"] });

    w.h.as(so.accountId, w.a.facilityId);
    for (const [name, input] of [["editChecklistDraft", draft([])], ["publishChecklist", undefined], ["discardChecklistDraft", undefined], ["importChecklistDraft", { definition: {} }]] as const) {
      await expect(w.h.dispatch(name as never, input as never), name).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(checklistModel(w.db(), { accountId: so.accountId, orgId: w.a.facilityId })).toMatchObject({ canEdit: false }); // can read, cannot edit
  });

  it("each owner edits only their own facility's layer, and an admin only the platform layer", async () => {
    const w = await world();
    w.as(w.ownerB);
    await w.h.dispatch("editChecklistDraft", draft([line("Lab B line")]));
    expect(layerOf(w, w.b.facilityId).draft.lines).toHaveLength(1);
    expect(layerOf(w, w.a.facilityId).draft.lines).toHaveLength(0);
    expect(layerOf(w, "platform").draft.lines).toHaveLength(0);
    w.as(w.admin);
    await expect(w.h.dispatch("editChecklistDraft", draft([line("X")]))).resolves.toMatchObject({ lineKeys: ["P-1"] });
    expect(layerOf(w, w.b.facilityId).draft.lines).toHaveLength(1);
    // the admin acting for a facility they do not belong to is refused
    w.h.as(w.admin.accountId, w.a.facilityId);
    await expect(w.h.dispatch("publishChecklist", undefined)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a pending (unverified) facility can still write and publish its checklist", async () => {
    const w = await world();
    const admin = { accountId: w.admin.accountId, orgId: w.admin.orgId };
    const p = await setupFacility(w.h, admin, { name: "Pending Range", email: "pending@example.test", verify: false });
    w.h.as(p.ownerId, p.facilityId);
    await w.h.dispatch("editChecklistDraft", draft([line("Early line")]));
    expect((await w.h.dispatch("publishChecklist", undefined)).version).toBe(1);
    expect(activeTestsOf(w.db(), p.facilityId)).toEqual([]);
  });
});

describe("conditions built by the editor", () => {
  it("round-trips through the command and the merge: a funded-scheme line applies only when the fact is true", async () => {
    const w = await world();
    w.as(w.ownerA);
    await w.h.dispatch("editChecklistDraft", draft([
      line("Sanction letter", { condition: fact("funded_scheme") }),
      line("MSDS", { stage: "before_trial", condition: fact("energetic_item") })
    ]));
    await w.h.dispatch("publishChecklist", undefined);
    const applies = (facts: object) => mergedPublished(w.db(), w.a.facilityId, facts).map((m) => [m.name, m.applies]);
    expect(applies({ fundedScheme: true, energeticItem: false })).toEqual([["Sanction letter", true], ["MSDS", false]]);
    expect(applies({ fundedScheme: false, energeticItem: true })).toEqual([["Sanction letter", false], ["MSDS", true]]);
    expect(applies({})).toEqual([["Sanction letter", "unknown"], ["MSDS", "unknown"]]);
  });
});
