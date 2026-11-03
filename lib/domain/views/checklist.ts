// What the checklist pages show (docs/plan.md M2-10 to M2-12). Pure. The checklist of a layer is data its owner edits;
// firms see only published versions, merged with the layers above. This file builds the merged list for a facility,
// the preview of a draft, the labels conditions are read with, and the definition file for export.
import {
  summariseChange, type ChecklistContent, type ChecklistQuestion, type LayerInput, type LayerKind, type MergedLine, type ChangeSummary
} from "../../core/checklist";
import { mergeChecklist } from "../../core/checklist";
import type { ConditionFacts, DescribeLabels, SetFact } from "../../core/condition";
import { FIRM_TYPES, SCHEMES } from "../../core/reference";
import { buildDefinition, type DefinitionFile } from "../checklistFile";
import type { EditChecklistDraftInput, LineDraftInput } from "../commands/checklist";
import { DomainError } from "../errors";
import { can } from "../permissions";
import { ROLE_LABELS, STD_FACILITY_ROLES } from "../roles";
import type { ActorRef } from "../stamp";
import type { ChecklistLayer, ChecklistVersion, Db, FacilityOrg, Id, ISODateTime } from "../types";

export const PLATFORM_LABEL = "Platform default";
export const AUDIENCE_BODY = "The real SOP forms are not public, so nothing here is copied from them: every line is typed in by whoever owns this checklist.";
export const AUDIENCE_NOTE = `AstraTest defaults, not SOP. ${AUDIENCE_BODY}`;

const lastVersion = (layer: ChecklistLayer | undefined): ChecklistVersion | undefined => layer?.versions[layer.versions.length - 1];
const platformLayerOf = (db: Db) => db.checklistLayers.find((l) => l.kind === "platform");
const facilityLayerOf = (db: Db, facilityId: Id) => db.checklistLayers.find((l) => l.kind === "facility" && l.facilityId === facilityId);
const facilityOf = (db: Db, id: Id | null | undefined) => db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);
const asContent = (c: ChecklistContent): ChecklistContent => ({ lines: c.lines, questions: c.questions, overrides: c.overrides ?? [] });

// ---------- what firms see: published versions, merged ----------

/** The published layers that apply to a facility, as merge inputs. A layer with no published version is left out. */
export function publishedLayers(db: Db, facilityId: Id): { platform?: LayerInput; facility?: LayerInput } {
  const out: { platform?: LayerInput; facility?: LayerInput } = {};
  const platform = lastVersion(platformLayerOf(db));
  if (platform) out.platform = { kind: "platform", id: "platform", label: PLATFORM_LABEL, version: platform.version, content: asContent(platform) };
  const facility = facilityOf(db, facilityId);
  const own = lastVersion(facilityLayerOf(db, facilityId));
  if (facility && own) out.facility = { kind: "facility", id: facility.id, label: facility.name, version: own.version, content: asContent(own) };
  return out;
}

/** The list a firm applying to this facility sees now (published content only; drafts are never merged). */
export function mergedPublished(db: Db, facilityId: Id, facts: ConditionFacts): MergedLine[] {
  return mergeChecklist({ ...publishedLayers(db, facilityId), facts });
}

/** The version numbers a firm applying now would be bound to; 0 means nothing published in that layer. */
export function publishedVersions(db: Db, facilityId: Id): { platform: number; facility: number } {
  return { platform: lastVersion(platformLayerOf(db))?.version ?? 0, facility: lastVersion(facilityLayerOf(db, facilityId))?.version ?? 0 };
}

// ---------- words for conditions ----------

/** Text of each question of a layer, newest wording (the draft), falling back to published ones; platform questions too. */
export function questionTexts(db: Db, layerId: Id | null): Map<string, string> {
  const out = new Map<string, string>();
  const add = (layer: ChecklistLayer | undefined) => {
    if (!layer) return;
    for (const v of layer.versions) for (const q of v.questions) out.set(`${layer.id}:${q.key}`, q.text);
    for (const q of layer.draft.questions) out.set(`${layer.id}:${q.key}`, q.text);
  };
  add(platformLayerOf(db));
  if (layerId && layerId !== "platform") add(db.checklistLayers.find((l) => l.id === layerId));
  return out;
}

const SCHEME_BY_NORM = new Map<string, string>(Object.entries(SCHEMES).map(([id, s]) => [id, s.name]));
const FIRM_TYPE_BY_ID = new Map<string, string>(FIRM_TYPES.map((t) => [t.id, t.label]));

export function conditionLabels(db: Db, layerId: Id | null): DescribeLabels {
  const texts = questionTexts(db, layerId);
  return {
    question: (qid) => texts.get(qid) ?? "a question that no longer exists",
    value: (fact: SetFact, v: string) => (fact === "scheme" ? SCHEME_BY_NORM.get(v) : fact === "firm_type" ? FIRM_TYPE_BY_ID.get(v) : undefined) ?? v
  };
}

// ---------- the page model ----------

export interface QuestionChoice { qid: string; key: string; text: string; retired: boolean; own: boolean }
export interface PlatformLineRow { key: string; name: string; requirement: ChecklistContent["lines"][number]["requirement"]; override: ChecklistContent["overrides"][number] | null; line: ChecklistContent["lines"][number] }

export interface ChecklistModel {
  kind: "platform" | "facility";
  layerId: Id;
  /** “Platform default” or the facility's name: the label firms see on its lines. */
  label: string;
  facilityId: Id | null;
  facilityKind: FacilityOrg["facilityKind"] | null;
  canEdit: boolean;
  draft: ChecklistContent;
  published: ChecklistVersion | null;
  /** Latest published version number; 0 when nothing is published. */
  version: number;
  publishedAt: ISODateTime | null;
  publishedByName: string | null;
  hasUnpublishedChanges: boolean;
  summary: ChangeSummary;
  /** Facility only: the platform lines currently published, with this facility's change to each. Locked in the editor. */
  platformLines: PlatformLineRow[];
  platformVersion: number;
  /** Questions a condition in this layer may use (own questions, then published platform questions). */
  questions: QuestionChoice[];
  /** Test families the facility runs (suggestions for “test family is …”). */
  families: string[];
  /** Roles a line can be restricted to (the facility owner can always open every line). */
  roleChoices: { role: string; label: string }[];
}

export function layerOfViewer(db: Db, viewer: ActorRef | null | undefined): ChecklistLayer | null {
  if (!viewer?.orgId) return null;
  const org = db.orgs.find((o) => o.id === viewer.orgId);
  if (org?.kind === "platform") return platformLayerOf(db) ?? null;
  if (org?.kind === "facility") return facilityLayerOf(db, org.id) ?? null;
  return null;
}

/** The checklist page for whoever is signed in: the platform layer for a platform org, the facility's own otherwise. */
export function checklistModel(db: Db, viewer: ActorRef | null | undefined): ChecklistModel | null {
  const layer = layerOfViewer(db, viewer);
  if (!layer || !viewer) return null;
  const facility = layer.kind === "facility" ? facilityOf(db, layer.facilityId) : undefined;
  if (layer.kind === "facility" && !facility) return null;
  const published = lastVersion(layer) ?? null;
  const summary = summariseChange(published ?? { lines: [], questions: [], overrides: [] }, layer.draft);
  const platform = platformLayerOf(db);
  const platformPublished = lastVersion(platform);

  const own: QuestionChoice[] = layer.draft.questions.map((q) => ({ qid: `${layer.id}:${q.key}`, key: q.key, text: q.text, retired: !!q.retired, own: true }));
  const upper: QuestionChoice[] = layer.kind === "facility" && platformPublished
    ? platformPublished.questions.map((q: ChecklistQuestion) => ({ qid: `platform:${q.key}`, key: q.key, text: q.text, retired: !!q.retired, own: false }))
    : [];

  const families = facility
    ? Array.from(new Set(db.facilityTests.filter((t) => t.facilityId === facility.id && t.active).map((t) => t.family))).sort()
    : [];
  const roleChoices = [
    ...STD_FACILITY_ROLES.filter((r) => r !== "facility_owner" && (r !== "range_authority" || !facility || facility.facilityKind === "proof_range")).map((r) => ({ role: r as string, label: ROLE_LABELS[r] })),
    ...(facility?.customRoles.map((r) => ({ role: r.key as string, label: r.label })) ?? [])
  ];

  const platformLines: PlatformLineRow[] = layer.kind === "facility" && platformPublished
    ? platformPublished.lines.map((line) => ({
        key: line.key, name: line.name, requirement: line.requirement, line,
        override: layer.draft.overrides.find((o) => o.target.layer === "platform" && o.target.key === line.key) ?? null
      }))
    : [];

  return {
    kind: layer.kind === "platform" ? "platform" : "facility",
    layerId: layer.id,
    label: facility ? facility.name : PLATFORM_LABEL,
    facilityId: facility?.id ?? null,
    facilityKind: facility?.facilityKind ?? null,
    canEdit: can(db, viewer, layer.kind === "platform" ? "platform.edit_checklist" : "facility.edit_checklist"),
    draft: layer.draft,
    published,
    version: published?.version ?? 0,
    publishedAt: published?.publishedAt ?? null,
    publishedByName: published?.publishedBy.name ?? null,
    hasUnpublishedChanges: published ? !summary.identical : layer.draft.lines.length > 0 || layer.draft.questions.length > 0,
    summary,
    platformLines,
    platformVersion: platformPublished?.version ?? 0,
    questions: [...own, ...upper],
    families,
    roleChoices
  };
}

// ---------- preview: the draft of the edited layer over the published layers above it ----------

export function previewMerge(db: Db, layer: ChecklistLayer, facts: ConditionFacts): { lines: MergedLine[]; draftKinds: LayerKind[] } {
  const label = layer.kind === "platform" ? PLATFORM_LABEL : facilityOf(db, layer.facilityId)?.name ?? "Facility";
  const version = (lastVersion(layer)?.version ?? 0) + 1;
  const draft: LayerInput = { kind: layer.kind, id: layer.id, label, version, content: asContent(layer.draft) };
  if (layer.kind === "platform") return { lines: mergeChecklist({ platform: draft, facts }), draftKinds: ["platform"] };
  const platform = publishedLayers(db, layer.facilityId ?? "").platform;
  return { lines: mergeChecklist({ platform, facility: draft, facts }), draftKinds: ["facility"] };
}

// ---------- editor input and export ----------

/** The draft in the shape editChecklistDraft takes, so the editor can send the whole thing back with one change. */
export function draftToInput(content: ChecklistContent): EditChecklistDraftInput {
  return {
    lines: content.lines.map((l): LineDraftInput => ({
      key: l.key, name: l.name, reason: l.reason, type: l.type, ...(l.declarationText !== undefined ? { declarationText: l.declarationText } : {}),
      requirement: l.requirement, stage: l.stage, condition: l.condition,
      ...(l.templateFile ? { templateFile: { sha256: l.templateFile.sha256, name: l.templateFile.name, size: l.templateFile.size, mime: l.templateFile.mime } } : {}),
      ...(l.validityCheckStage ? { validityCheckStage: l.validityCheckStage } : {}), visibleToRoles: [...l.visibleToRoles]
    })),
    questions: content.questions.map((q) => ({ key: q.key, text: q.text, ...(q.retired ? { retired: true } : {}) })),
    overrides: content.overrides.map((o) => ({ ...o }))
  };
}

/** The definition file for the viewer's own layer, without template bytes. Only people who can edit the checklist may export it. */
export function exportDefinition(db: Db, viewer: ActorRef | null | undefined, now: ISODateTime): DefinitionFile {
  const model = checklistModel(db, viewer);
  const layer = layerOfViewer(db, viewer);
  if (!model || !layer || !model.canEdit) throw new DomainError("forbidden", "Your role in this organisation cannot export this checklist.");
  return buildDefinition(layer, `${model.label} checklist (draft)`, now);
}

/** A file name for the exported definition, safe on any file system. */
export function definitionFileName(model: Pick<ChecklistModel, "label" | "kind">): string {
  const slug = model.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || model.kind;
  return `checklist-${slug}-draft.json`;
}
