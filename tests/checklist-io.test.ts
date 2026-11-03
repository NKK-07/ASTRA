// M2-10: checklist definition files. Export, parse and import through the real dispatcher; the file format, its limits and
// hostile input; the browser half that verifies template bytes (docs/plan.md M2-10, hostile-input limits).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { buildDefinitionBlob, prepareImport, storeTemplates, TEMPLATE_MISMATCH_MESSAGE } from "@/lib/client/definition";
import { putBytes } from "@/lib/client/blobs";
import { base64Pieces } from "@/lib/client/backup";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { sha256Hex } from "@/lib/core/sha256";
import { all, answerIs, fact, isIn, not } from "@/lib/core/condition";
import {
  DEFINITION_FORMAT, MAX_BASE64_CHARS, MAX_DEFINITION_CHARS, parseDefinition, parseDefinitionText, stripBase64, type DefinitionFile
} from "@/lib/domain/checklistFile";
import { COMMANDS } from "@/lib/domain/commands";
import type { EditChecklistDraftInput, LineDraftInput } from "@/lib/domain/commands/checklist";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { definitionFileName, draftToInput, exportDefinition, checklistModel } from "@/lib/domain/views/checklist";
import { bootstrapAdmin, fileInput, newHarness, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

const line = (name: string, over: Partial<LineDraftInput> = {}): LineDraftInput => ({
  name, reason: `We need ${name} to ...`, type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over
});
const draft = (lines: LineDraftInput[], over: Partial<EditChecklistDraftInput> = {}): EditChecklistDraftInput => ({ lines, questions: [], overrides: [], ...over });

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const a = await setupFacility(h, admin, { name: "Proof Range A", email: "owner-a@example.test" });
  const b = await setupFacility(h, admin, { name: "Lab B", email: "owner-b@example.test", kind: "lab" });
  const db = () => h.state()!.db as Db;
  const as = (who: { ownerId: string; facilityId: string } | { accountId: string; orgId: string }) =>
    "ownerId" in who ? h.as(who.ownerId, who.facilityId) : h.as(who.accountId, who.orgId);
  const viewer = (f: { ownerId: string; facilityId: string }) => ({ accountId: f.ownerId, orgId: f.facilityId });
  return { h, db, as, admin, a, b, viewer };
}
type World = Awaited<ReturnType<typeof world>>;

/** Owner A writes a checklist that uses everything a definition has to carry. */
async function authorA(w: World) {
  w.as(w.a);
  const tpl = await fileInput("trial-plan-form.pdf", "template bytes");
  await w.h.dispatch("editChecklistDraft", draft([], { questions: [{ text: "Has the item been fired before?" }, { text: "Is it a live round?", retired: true }] }));
  const qid = `${w.a.facilityId}:Q-1`;
  await w.h.dispatch("editChecklistDraft", draft([
    line("Sanction letter", { condition: fact("funded_scheme"), reason: "Shows the project is funded" }),
    line("Fired-before report", { stage: "before_trial", condition: all(answerIs(qid, true), not(fact("energetic_item"))), requirement: "waivable", type: "text" }),
    line("Trial plan", { templateFile: tpl, stage: "after_approval", condition: isIn("test_family", ["rocket", "fuze"]) }),
    line("Safety declaration", { type: "declaration", declarationText: "The item is safe to fire.", visibleToRoles: ["safety_officer"], requirement: "optional" })
  ], { questions: [{ key: "Q-1", text: "Has the item been fired before?" }, { key: "Q-2", text: "Is it a live round?", retired: true }] }));
  return { tpl };
}

const fileText = (def: DefinitionFile) => JSON.stringify(def);

describe("exportDefinition and import: a round trip", () => {
  it("exports the draft with the documented fields and layer-neutral question references", async () => {
    const w = await world();
    const { tpl } = await authorA(w);
    const def = exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z");
    expect(def).toMatchObject({ format: "astratest-checklist", formatVersion: 1, layerKind: "facility", exportedAt: "2026-11-03T05:00:00.000Z", title: "Proof Range A checklist (draft)" });
    expect(Object.keys(def).sort()).toEqual(["exportedAt", "format", "formatVersion", "layerKind", "lines", "overrides", "questions", "templates", "title"]);
    expect(def.lines).toHaveLength(4);
    expect(def.lines[1].condition).toEqual(all(answerIs("self:Q-1", true), not(fact("energetic_item"))));
    expect(def.questions).toEqual([{ key: "Q-1", text: "Has the item been fired before?" }, { key: "Q-2", text: "Is it a live round?", retired: true }]);
    expect(def.templates).toEqual([{ sha256: tpl.sha256, mime: "application/pdf" }]);
    expect(JSON.stringify(def)).not.toContain("ORG-"); // nothing ties the file to this browser's ids
    expect(JSON.stringify(def)).not.toContain("declaredUnclassified");
    expect(definitionFileName({ label: "Proof Range A", kind: "facility" })).toBe("checklist-proof-range-a-draft.json");
  });

  it("another facility imports it into its draft: same lines and conditions, new keys, questions remapped, nothing published", async () => {
    const w = await world();
    await authorA(w);
    const def = parseDefinitionText(fileText(exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z")));

    w.as(w.b);
    const r = await w.h.dispatch("importChecklistDraft", { definition: stripBase64(def), unclassified: true });
    expect(r).toEqual({ lines: 4, questions: 2, templates: 1 });
    const layer = w.db().checklistLayers.find((l) => l.id === w.b.facilityId)!;
    expect(layer.versions).toEqual([]); // never publishes
    expect(layer.draft.lines.map((l) => l.key)).toEqual(["F-1", "F-2", "F-3", "F-4"]);
    expect(layer.draft.questions).toEqual([{ key: "Q-1", text: "Has the item been fired before?" }, { key: "Q-2", text: "Is it a live round?", retired: true }]);
    expect(layer.draft.lines[1].condition).toEqual(all(answerIs(`${w.b.facilityId}:Q-1`, true), not(fact("energetic_item"))));
    expect(layer.draft.lines[0]).toMatchObject({ name: "Sanction letter", reason: "Shows the project is funded", condition: fact("funded_scheme") });
    expect(layer.draft.lines[2].templateFile).toMatchObject({ name: "trial-plan-form.pdf", declaredUnclassified: { accountId: w.b.ownerId } });
    expect(layer.draft.lines[3]).toMatchObject({ type: "declaration", declarationText: "The item is safe to fire.", visibleToRoles: ["safety_officer"], requirement: "optional" });
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);

    // facility A is unchanged
    expect(w.db().checklistLayers.find((l) => l.id === w.a.facilityId)!.draft.lines).toHaveLength(4);
    // and a second export from B equals the first apart from its title
    const again = exportDefinition(w.db(), w.viewer(w.b), "2026-11-03T05:00:00.000Z");
    const strip = (d: DefinitionFile) => ({ ...d, title: "", lines: d.lines.map((l) => { const copy = { ...l }; delete copy.key; return copy; }) });
    expect(strip(again)).toEqual(strip(exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z")));
  });

  it("importing into the same facility reuses a question with the same wording and assigns fresh line keys", async () => {
    const w = await world();
    await authorA(w);
    const def = parseDefinitionText(fileText(exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z")));
    const r = await w.h.dispatch("importChecklistDraft", { definition: stripBase64(def), unclassified: true });
    expect(r).toEqual({ lines: 4, questions: 1, templates: 1 }); // the retired question is kept as a new retired one; the live one is reused
    const layer = w.db().checklistLayers.find((l) => l.id === w.a.facilityId)!;
    expect(layer.draft.lines.map((l) => l.key)).toEqual(["F-5", "F-6", "F-7", "F-8"]);
    expect(layer.draft.questions.map((q) => q.key)).toEqual(["Q-1", "Q-2", "Q-3"]);
    expect(layer.draft.lines[1].condition).toEqual(all(answerIs(`${w.a.facilityId}:Q-1`, true), not(fact("energetic_item"))));
  });

  it("the platform admin exports and imports the platform layer, and a facility file does not fit it", async () => {
    const w = await world();
    w.as(w.admin);
    await w.h.dispatch("editChecklistDraft", draft([line("Unclassified data declaration", { type: "declaration", declarationText: "This is unclassified." })], { questions: [{ text: "Is it sold abroad?" }] }));
    const def = exportDefinition(w.db(), { accountId: w.admin.accountId, orgId: w.admin.orgId }, "2026-11-03T05:00:00.000Z");
    expect(def.layerKind).toBe("platform");
    expect(def.title).toBe("Platform default checklist (draft)");
    await w.h.dispatch("importChecklistDraft", { definition: def });
    expect(w.db().checklistLayers.find((l) => l.id === "platform")!.draft.lines.map((l) => l.key)).toEqual(["P-2"]);

    await authorA(w);
    const facilityFile = exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z");
    w.as(w.admin);
    await expect(w.h.dispatch("importChecklistDraft", { definition: facilityFile, unclassified: true })).rejects.toMatchObject({ message: expect.stringMatching(/facility checklist/) });
    w.as(w.a);
    await expect(w.h.dispatch("importChecklistDraft", { definition: def })).rejects.toMatchObject({ message: expect.stringMatching(/platform checklist/) });
  });

  it("only people who can edit the checklist can export it", async () => {
    const w = await world();
    await authorA(w);
    expect(() => exportDefinition(w.db(), w.viewer(w.b), "2026-11-03T05:00:00.000Z")).not.toThrow(); // B exports its own (empty) layer
    expect(() => exportDefinition(w.db(), null, "x")).toThrow(/cannot export/);
    expect(() => exportDefinition(w.db(), { accountId: "ACC-0099", orgId: w.a.facilityId }, "x")).toThrow(/cannot export/);
  });
});

describe("importChecklistDraft: what it refuses", () => {
  async function exported(w: World) {
    await authorA(w);
    return exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z");
  }

  it("leaves published versions untouched and changes only the draft", async () => {
    const w = await world();
    const def = await exported(w);
    w.as(w.b);
    await w.h.dispatch("editChecklistDraft", draft([line("Lab B own line")]));
    await w.h.dispatch("publishChecklist", undefined);
    const before = w.db().checklistLayers.find((l) => l.id === w.b.facilityId)!.versions;
    await w.h.dispatch("importChecklistDraft", { definition: def, unclassified: true });
    const layer = w.db().checklistLayers.find((l) => l.id === w.b.facilityId)!;
    expect(layer.versions).toEqual(before);
    expect(layer.versions[0].lines.map((l) => l.name)).toEqual(["Lab B own line"]);
    expect(layer.draft.lines.map((l) => l.name)).toEqual(["Sanction letter", "Fired-before report", "Trial plan", "Safety declaration"]);
    await w.h.dispatch("discardChecklistDraft", undefined); // and the import can be undone
    expect(layer.versions).toHaveLength(1);
    expect(w.db().checklistLayers.find((l) => l.id === w.b.facilityId)!.draft.lines.map((l) => l.name)).toEqual(["Lab B own line"]);
  });

  it("refuses an invalid condition and changes nothing", async () => {
    const w = await world();
    const def = await exported(w);
    w.as(w.b);
    const before = w.h.state()!;
    const broken = (c: unknown) => ({ ...def, lines: [{ ...def.lines[0], condition: c }] });
    await expect(w.h.dispatch("importChecklistDraft", { definition: broken({ op: "in", fact: "test_family", values: [] }) })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("importChecklistDraft", { definition: broken({ op: "launch" }) })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("importChecklistDraft", { definition: broken({ op: "fact", fact: "nonsense" }) })).rejects.toMatchObject({ message: expect.stringMatching(/Unknown fact/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: broken({ op: "answer", question: "self:Q-9", equals: true }) })).rejects.toMatchObject({ message: expect.stringMatching(/question that does not exist/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: broken({ op: "answer", question: "ORG-0002:Q-1", equals: true }) })).rejects.toMatchObject({ message: expect.stringMatching(/question that does not exist/) });
    expect(w.h.state()!.db).toBe(before.db);
  });

  it("refuses depth 5, 26 parts, a long list, and a line, name or reason the checklist rules refuse", async () => {
    const w = await world();
    const def = await exported(w);
    w.as(w.b);
    let deep: unknown = { op: "always" };
    for (let i = 0; i < 5; i++) deep = { op: "not", arg: deep };
    const wide = { op: "all", args: Array.from({ length: 10 }, () => ({ op: "all", args: Array.from({ length: 3 }, () => ({ op: "always" })) })) };
    const lines = (over: object) => ({ ...def, lines: [{ ...def.lines[0], ...over }] });
    for (const bad of [lines({ condition: deep }), lines({ condition: wide }), lines({ name: "" }), lines({ name: "n".repeat(81) }), lines({ reason: "" }), lines({ type: "video" }), lines({ requirement: "mandatory" }), lines({ stage: "someday" })]) {
      await expect(w.h.dispatch("importChecklistDraft", { definition: bad })).rejects.toMatchObject({ code: "invalid" });
    }
    await expect(w.h.dispatch("importChecklistDraft", { definition: { ...def, lines: Array.from({ length: 101 }, () => def.lines[0]) } })).rejects.toMatchObject({ message: expect.stringMatching(/at most 100 lines/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: { ...def, questions: Array.from({ length: 51 }, (_, i) => ({ key: `Q-${i}`, text: "x" })) } })).rejects.toMatchObject({ message: expect.stringMatching(/at most 50 questions/) });
  });

  it("refuses a role this facility does not have, rather than widening who can open the line", async () => {
    const w = await world();
    const def = await exported(w);
    w.as(w.b);
    await expect(w.h.dispatch("importChecklistDraft", { definition: { ...def, lines: [{ ...def.lines[0], visibleToRoles: ["custom:welder"] }] } })).rejects.toMatchObject({ message: expect.stringMatching(/custom:welder.*not a role at this facility/) });
  });

  it("needs the unclassified tick when the file carries templates, and every template a line uses to be in the file", async () => {
    const w = await world();
    const def = await exported(w);
    w.as(w.b);
    await expect(w.h.dispatch("importChecklistDraft", { definition: def })).rejects.toMatchObject({ message: expect.stringMatching(/unclassified/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: { ...def, templates: [] }, unclassified: true })).rejects.toMatchObject({ message: expect.stringMatching(/not in the definition file/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: def, unclassified: "yes" as never })).rejects.toMatchObject({ message: expect.stringMatching(/unclassified/) });
  });

  it("refuses overrides in a platform file and unknown formats", async () => {
    const w = await world();
    w.as(w.admin);
    const platformFile: DefinitionFile = { format: DEFINITION_FORMAT, formatVersion: 1, layerKind: "platform", lines: [], questions: [], overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }], templates: [] };
    await expect(w.h.dispatch("importChecklistDraft", { definition: platformFile })).rejects.toMatchObject({ message: expect.stringMatching(/cannot override/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: { ...platformFile, overrides: [], formatVersion: 2 } })).rejects.toMatchObject({ message: expect.stringMatching(/version this app does not read/) });
    await expect(w.h.dispatch("importChecklistDraft", { definition: undefined })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("parseDefinitionText: hostile input", () => {
  const good = (over: object = {}) => ({ format: DEFINITION_FORMAT, formatVersion: 1, layerKind: "facility", lines: [], questions: [], overrides: [], templates: [], ...over });
  const refused = (v: unknown, pattern: RegExp) => expect(() => parseDefinition(v)).toThrow(pattern);

  it("accepts a minimal file and copies only the fields it knows", () => {
    const parsed = parseDefinition(good({ evil: "x", exportedAt: "2026-11-03T05:00:00.000Z", lines: [{ name: "A", reason: "B", type: "file", requirement: "required", stage: "apply", condition: { op: "always", extra: 1 }, visibleToRoles: [], sneaky: true }] }));
    expect(parsed.lines[0]).toEqual({ name: "A", reason: "B", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [] });
    expect(Object.keys(parsed)).not.toContain("evil");
  });

  it("refuses an empty file, text that is not JSON, and text over the size limit", () => {
    expect(() => parseDefinitionText("")).toThrow(/empty/);
    expect(() => parseDefinitionText("not json {")).toThrow(/could not be read/);
    expect(() => parseDefinitionText("x".repeat(MAX_DEFINITION_CHARS + 1))).toThrow(/too large/);
    expect(() => parseDefinitionText("[".repeat(500_000))).toThrow(/could not be read/); // absurd nesting is a parse failure, not a crash
    expect(() => parseDefinitionText("123")).toThrow(/not a checklist definition/);
    expect(() => parseDefinitionText("null")).toThrow(/not a checklist definition/);
  });

  it("refuses the wrong format, version and layer kind", () => {
    refused({ ...good(), format: "astratest-backup" }, /not an AstraTest checklist definition/);
    refused({ ...good(), formatVersion: 2 }, /version this app does not read/);
    refused({ ...good(), formatVersion: "1" }, /version this app does not read/);
    refused({ ...good(), layerKind: "owner" }, /checklist kind/);
  });

  it("refuses non-text fields, wrong enum values and oversized text", () => {
    const l = (over: object) => good({ lines: [{ name: "A", reason: "B", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over }] });
    refused(l({ name: { toString: "x" } }), /name must be text/);
    refused(l({ name: 5 }), /name must be text/);
    refused(l({ reason: "r".repeat(5000) }), /reason is too long/);
    refused(l({ type: ["file"] }), /type is not one of/);
    refused(l({ visibleToRoles: "operator" }), /roles is not valid/);
    refused(l({ visibleToRoles: Array.from({ length: 40 }, () => "operator") }), /roles is not valid/);
    refused(l({ visibleToRoles: [1] }), /role is not valid/);
    refused(l({ templateFile: { sha256: "abc", name: "t.pdf", size: 10, mime: "application/pdf" } }), /fingerprint is not valid/);
    refused(l({ templateFile: { sha256: "a".repeat(64), name: "t.pdf", size: -1, mime: "application/pdf" } }), /between 1 byte and 25 MB/);
    refused(l({ templateFile: { sha256: "a".repeat(64), name: "t.pdf", size: 26 * 1024 * 1024, mime: "application/pdf" } }), /between 1 byte and 25 MB/);
    refused(l({ templateFile: "t.pdf" }), /template file is not valid/);
    refused(l({ condition: "always" }), /condition is not valid/);
    refused(l({ condition: { op: "all", args: "x" } }), /group is not valid/);
    refused(l({ condition: { op: "answer", question: "q", equals: "yes" } }), /yes or no/);
    refused(good({ lines: [null] }), /Line 1 is not valid/);
    refused(good({ lines: {} }), /at most 100 lines/);
    refused(good({ questions: [{ key: 1, text: "x" }] }), /key must be text/);
    refused(good({ questions: [{ key: "Q-1", text: "x", retired: "yes" }] }), /retired must be yes or no/);
    refused(good({ overrides: [{ target: { layer: "facility", key: "F-1" } }] }), /the layer is not one of/);
    refused(good({ overrides: [{}] }), /not valid/);
    refused(good({ templates: [{ sha256: "nope", mime: "application/pdf" }] }), /fingerprint is not valid/);
    refused(good({ templates: [{ sha256: "a".repeat(64), mime: "application/pdf", base64: "A".repeat(MAX_BASE64_CHARS + 1) }] }), /contents is too long/);
  });

  it("limits how many lines, questions, changes and templates a file may hold", () => {
    refused(good({ lines: Array.from({ length: 101 }, () => ({})) }), /at most 100 lines/);
    refused(good({ questions: Array.from({ length: 51 }, () => ({})) }), /at most 50 questions/);
    refused(good({ overrides: Array.from({ length: 201 }, () => ({})) }), /too many changes/);
    refused(good({ templates: Array.from({ length: 101 }, () => ({})) }), /too many template files/);
  });

  it("is not fooled by __proto__, constructor or prototype keys, and pollutes nothing", () => {
    const text = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"format":"astratest-checklist","formatVersion":1,"layerKind":"facility","lines":[{"__proto__":{"polluted":true},"name":"A","reason":"B","type":"file","requirement":"required","stage":"apply","condition":{"op":"always","__proto__":{"polluted":true}},"visibleToRoles":[]}],"questions":[],"overrides":[],"templates":[]}';
    const parsed = parseDefinitionText(text);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(parsed, "__proto__")).toBe(false);
    expect(Object.keys(parsed.lines[0])).not.toContain("__proto__");
    expect(parsed.lines[0].condition).toEqual({ op: "always" });
  });

  it("keeps hostile text as text (it is only ever rendered by React, which escapes it)", () => {
    const parsed = parseDefinition(good({ lines: [{ name: "<img src=x onerror=alert(1)>", reason: "<script>alert(1)</script>", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [] }] }));
    expect(parsed.lines[0].name).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("the browser half: template bytes", () => {
  const bytes = new TextEncoder().encode("a template form");

  async function fileWith(template: { sha256: string; size: number; base64: string }): Promise<{ size: number; text(): Promise<string> }> {
    const def = {
      format: DEFINITION_FORMAT, formatVersion: 1, layerKind: "facility",
      lines: [{ name: "Form", reason: "Needed", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], templateFile: { sha256: template.sha256, name: "form.pdf", size: template.size, mime: "application/pdf" } }],
      questions: [], overrides: [], templates: [{ sha256: template.sha256, mime: "application/pdf", base64: template.base64 }]
    };
    const text = JSON.stringify(def);
    return { size: text.length, text: async () => text };
  }

  it("builds a download from the stored template bytes and reads it back, verified", async () => {
    const w = await world();
    w.as(w.a);
    const stored = await putBytes(bytes, "application/pdf", { name: w.h.name });
    await w.h.dispatch("editChecklistDraft", draft([line("Form", { templateFile: { sha256: stored.sha256, name: "form.pdf", size: stored.size, mime: "application/pdf", unclassified: true } })]));

    const def = exportDefinition(w.db(), w.viewer(w.a), "2026-11-03T05:00:00.000Z");
    const blob = await buildDefinitionBlob(def, { name: w.h.name });
    expect(blob.type).toBe("application/json");
    const prepared = await prepareImport(blob);
    expect(prepared).toMatchObject({ lines: 1, questions: 0, templates: 1 });
    expect(prepared.blobs[0].sha256).toBe(stored.sha256);
    expect(new TextDecoder().decode(prepared.blobs[0].bytes)).toBe("a template form");
    expect(prepared.definition.templates).toEqual([{ sha256: stored.sha256, mime: "application/pdf" }]); // no bytes go to the command
    expect(JSON.stringify(prepared.definition)).not.toContain("base64");

    // another facility imports it: store the bytes, then the command
    w.as(w.b);
    await storeTemplates(prepared, { name: w.h.name });
    await w.h.dispatch("importChecklistDraft", { definition: prepared.definition, unclassified: true });
    expect(w.db().checklistLayers.find((l) => l.id === w.b.facilityId)!.draft.lines[0].templateFile?.sha256).toBe(stored.sha256);
  });

  it("refuses a template whose bytes do not match the fingerprint it claims, and one that is not base64", async () => {
    const real = await sha256Hex(bytes);
    const goodB64 = base64Pieces(bytes).join("");
    await expect(prepareImport(await fileWith({ sha256: real, size: bytes.length, base64: goodB64 }))).resolves.toMatchObject({ templates: 1 });
    const other = base64Pieces(new TextEncoder().encode("a different form!")).join("");
    await expect(prepareImport(await fileWith({ sha256: real, size: bytes.length, base64: other }))).rejects.toMatchObject({ message: TEMPLATE_MISMATCH_MESSAGE });
    await expect(prepareImport(await fileWith({ sha256: real, size: bytes.length, base64: "not base64!!" }))).rejects.toMatchObject({ message: TEMPLATE_MISMATCH_MESSAGE });
    await expect(prepareImport(await fileWith({ sha256: real, size: bytes.length, base64: "" }))).rejects.toMatchObject({ message: expect.stringMatching(/no contents/) });
    // the line claims a different size than the bytes have
    await expect(prepareImport(await fileWith({ sha256: real, size: bytes.length + 1, base64: goodB64 }))).rejects.toMatchObject({ message: expect.stringMatching(/not the size/) });
  });

  it("refuses a file that is far too large before reading it, and a missing stored template on export", async () => {
    await expect(prepareImport({ size: MAX_DEFINITION_CHARS * 2 + 1, text: async () => { throw new Error("must not be read"); } })).rejects.toMatchObject({ message: expect.stringMatching(/too large/) });
    const def: DefinitionFile = { format: DEFINITION_FORMAT, formatVersion: 1, layerKind: "facility", lines: [], questions: [], overrides: [], templates: [{ sha256: "a".repeat(64), mime: "application/pdf" }] };
    const w = await world();
    await expect(buildDefinitionBlob(def, { name: w.h.name })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("the page model for an empty checklist", () => {
  it("an empty checklist layer is a valid state: nothing prefilled, nothing published, no unpublished changes", async () => {
    const w = await world();
    w.as(w.a);
    const m = checklistModel(w.db(), w.viewer(w.a))!;
    expect(m).toMatchObject({ kind: "facility", version: 0, published: null, hasUnpublishedChanges: false, canEdit: true, platformLines: [], questions: [] });
    expect(m.draft).toEqual({ lines: [], questions: [], overrides: [] });
    w.as(w.admin);
    const p = checklistModel(w.db(), { accountId: w.admin.accountId, orgId: w.admin.orgId })!;
    expect(p).toMatchObject({ kind: "platform", label: "Platform default", version: 0, canEdit: true });
    expect(draftToInput(p.draft)).toEqual({ lines: [], questions: [], overrides: [] });
  });
});
