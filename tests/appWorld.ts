// A reusable world for application tests (M3): a platform with a published platform line, a verified proof range with one test,
// a published facility checklist, an operator, a safety officer and a range officer, and a verified firm with documents, a scheme
// link and two products. Everything is built through the real commands; nothing is seeded.
import { answerIs, fact } from "@/lib/core/condition";
import { COMMANDS } from "@/lib/domain/commands";
import type { EditChecklistDraftInput, LineDraftInput } from "@/lib/domain/commands/checklist";
import type { Db } from "@/lib/domain/types";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, fileInput, newHarness, setupFacility, setupFirm, type Harness } from "./helpers";

export const line = (name: string, over: Partial<LineDraftInput> = {}): LineDraftInput => ({
  name, reason: `We need ${name} to ...`, type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over
});
export const draftOf = (lines: LineDraftInput[], over: Partial<EditChecklistDraftInput> = {}): EditChecklistDraftInput => ({ lines, questions: [], overrides: [], ...over });

export interface Who { accountId: string; orgId: string }

export async function appWorld() {
  const h: Harness<typeof COMMANDS> = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const db = () => h.state()!.db as Db;
  const as = (who: Who) => h.as(who.accountId, who.orgId);
  const adminWho: Who = { accountId: admin.accountId, orgId: admin.orgId };

  // platform checklist: one declaration (P-1)
  await h.dispatch("editChecklistDraft", draftOf([line("Unclassified data declaration", { type: "declaration", declarationText: "All information and files I provide are unclassified." })]));
  await h.dispatch("publishChecklist", undefined);

  // facility
  const fac = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
  const owner: Who = { accountId: fac.ownerId, orgId: fac.facilityId };
  await h.dispatch("saveBatchingLists", { calibres: ["122 mm"], instrumentation: ["Thrust stand"], safetyTemplates: ["RK-1"] });
  const { testId } = (await h.dispatch("saveTest", {
    name: "Static firing", family: "rocket", standards: ["MIL-STD-810H"], trialHours: 1.5, setupHours: 2,
    signoffRoles: ["range_officer", "safety_officer", "firm_representative"], acceptanceCriterion: "Thrust curve recorded for full burn",
    instrumentation: "Thrust stand", safetyTemplate: "RK-1"
  })) as unknown as { testId: string };
  await h.dispatch("editChecklistDraft", draftOf([
    line("Trial plan"),
    line("Sanction letter", { condition: fact("funded_scheme") }),
    line("MSDS for energetic material", { stage: "before_trial", condition: fact("energetic_item"), visibleToRoles: ["safety_officer"] })
  ]));
  await h.dispatch("publishChecklist", undefined);

  const operator = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
  const safety = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer"]);
  const rangeOfficer = await addStaff(h, "Range Officer One", "ro1@example.test", ["range_officer"]);
  for (const s of [operator, safety, rangeOfficer]) await chooseOwnPasscode(h, s.accountId, fac.facilityId);
  const op: Who = { accountId: operator.accountId, orgId: fac.facilityId };
  const so: Who = { accountId: safety.accountId, orgId: fac.facilityId };
  const ro: Who = { accountId: rangeOfficer.accountId, orgId: fac.facilityId };

  // firm
  const firmA = await setupFirm(h, admin, { name: "Alpha Defence Pvt Ltd", email: "firma@example.test" });
  const firm: Who = { accountId: firmA.accountId, orgId: firmA.firmId };
  const sanction = (await h.dispatch("addFirmDocument", { type: "sanction_letter", file: await fileInput("sanction.pdf", "sanction bytes") })) as unknown as { documentId: string };
  const { schemeLinkId } = (await h.dispatch("saveSchemeLink", { scheme: "idex", reference: "IDX-1", sanctionDocId: sanction.documentId })) as unknown as { schemeLinkId: string };
  const { productId } = (await h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket", energetic: true })) as unknown as { productId: string };
  const { productId: otherProductId } = (await h.dispatch("saveProduct", { name: "Ground sensor", category: "Electronic warfare", energetic: false })) as unknown as { productId: string };

  return {
    h, db, as, admin: adminWho, owner, op, so, ro, firm, facilityId: fac.facilityId, firmId: firmA.firmId,
    testId, productId, otherProductId, schemeLinkId, sanctionDocId: sanction.documentId
  };
}
export type AppWorld = Awaited<ReturnType<typeof appWorld>>;

/** Starts a draft as the firm: iDEX scheme, energetic yes, the one test. Returns the application id. */
export async function newDraft(w: AppWorld, over: Partial<{ productId: string; schemeLinkId: string | null; energeticItem: boolean | null; testIds: string[] }> = {}): Promise<string> {
  w.as(w.firm);
  const r = await w.h.dispatch("createDraft", {
    facilityId: w.facilityId, productId: over.productId ?? w.productId, testIds: over.testIds ?? [w.testId],
    schemeLinkId: over.schemeLinkId === undefined ? w.schemeLinkId : over.schemeLinkId,
    energeticItem: over.energeticItem === undefined ? true : over.energeticItem
  });
  return r.applicationId;
}

const mergedKeyOf = (w: AppWorld, appId: string, name: string): string =>
  (w.db().applications.find((a) => a.id === appId)!.bound?.lines ?? []).find((l) => l.name === name)?.mergedKey ?? "";
export { mergedKeyOf };

/** Fills every apply-stage line and submits, as the firm. */
export async function fillAndSubmit(w: AppWorld, appId: string): Promise<void> {
  w.as(w.firm);
  await w.h.dispatch("respondToLine", { applicationId: appId, mergedKey: "platform:P-1", declaration: true });
  await w.h.dispatch("respondToLine", { applicationId: appId, mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("trial-plan.pdf", "plan bytes") }] });
  const app = w.db().applications.find((a) => a.id === appId)!;
  if (app.schemeLinkId) await w.h.dispatch("respondToLine", { applicationId: appId, mergedKey: "facility:F-2", addFiles: [{ fromDocId: w.sanctionDocId }] });
  await w.h.dispatch("submitApplication", { applicationId: appId });
}

export { answerIs };
