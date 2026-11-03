// Helpers for the firm's application workspace (docs/plan.md 6.5, M3-07). Pure. They sit beside views/application.ts (which
// builds the whole ApplicationView) and add only what the firm workspace needs on top: the attention line, the "items still
// needed" links of the submit bar, the documents a firm can attach to a line, the facility contact and the inputs of the rulings.
import type { Blocker, LineType, MergedLine, Requirement } from "../../core/checklist";
import type { ConditionInput } from "../../core/condition";
import { daysToExpiry, documentStatus, type DocStatus } from "../../core/docStatus";
import type { RulingsInput } from "../../core/eligibility";
import { FIRM_DOC_TYPES, SCHEMES } from "../../core/reference";
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { AttachedFile, Db, FacilityOrg, FileRef, FirmDocType, FirmOrg, Id, ISODate } from "../types";
import type { ApplicationView, LineState } from "./application";
import { publishedVersions } from "./checklist";

// ---------- dom ids (so the submit bar can move focus to a line or a question) ----------

const safe = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, "_");
/** The id of a checklist line's heading. */
export const lineDomId = (mergedKey: string): string => `ws-line-${safe(mergedKey)}`;
/** The id of the field that answers one input of the checklist. */
export const inputKey = (input: ConditionInput): string => (input.kind === "question" ? `q:${input.qid}` : `f:${input.fact}`);
export const inputDomId = (input: ConditionInput): string => `ws-q-${safe(inputKey(input))}`;

// ---------- progress, attention, blockers ----------

/** "Needed now: 2 of 4 done" counts the lines that must be dealt with; optional lines are listed but not counted. */
export function neededProgress(lines: LineState[]): { done: number; total: number; text: string } {
  const counted = lines.filter((l) => l.line.effectiveRequirement !== "optional");
  const done = counted.filter((l) => l.status === "satisfied" || l.status === "waived").length;
  const total = counted.length;
  return { done, total, text: total === 0 ? "Needed now: nothing is required" : `Needed now: ${done} of ${total} done` };
}

export interface BlockerLink {
  key: string;
  /** Words for the link: the line's name, or the question to answer. */
  label: string;
  target: { kind: "line"; id: string } | { kind: "question"; id: string };
}

const allStateLines = (view: ApplicationView): LineState[] => [
  ...view.lines.neededNow, ...view.lines.undecided, ...view.lines.later.flatMap((s) => s.lines)
];

/** The submit bar's list: one link per blocker, a shared question only once. */
export function blockerLinks(view: ApplicationView): BlockerLink[] {
  const out: BlockerLink[] = [];
  const seen = new Set<string>();
  const byKey = new Map(allStateLines(view).map((s) => [s.line.mergedKey, s.line]));
  for (const b of view.blockers as Blocker[]) {
    if (b.input) {
      const key = inputKey(b.input);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, label: b.reason, target: { kind: "question", id: inputDomId(b.input) } });
    } else {
      if (seen.has(b.mergedKey)) continue;
      seen.add(b.mergedKey);
      out.push({ key: b.mergedKey, label: byKey.get(b.mergedKey)?.name ?? b.reason, target: { kind: "line", id: lineDomId(b.mergedKey) } });
    }
  }
  return out;
}

export interface Attention { count: number; headline: string; parts: string[] }

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The attention line: "2 things need you now" or "Nothing needed from you. Proof Range A is reviewing." */
export function attentionSummary(view: ApplicationView): Attention {
  const draft = view.application.status === "draft";
  // "open" holds requests waiting for the firm and replies the facility has not checked yet; only the first need the firm.
  const openRequests = view.requests.open.filter((r) => r.status === "open").length;
  const parts: string[] = [];
  let count: number;
  if (draft) {
    const links = blockerLinks(view);
    const questions = links.filter((l) => l.target.kind === "question").length;
    const lines = links.length - questions;
    count = links.length;
    if (questions) parts.push(plural(questions, "question to answer", "questions to answer"));
    if (lines) parts.push(plural(lines, "line to complete", "lines to complete"));
  } else {
    const lines = view.lines.neededNow.filter((l) => l.status === "missing" && l.line.effectiveRequirement !== "optional").length;
    count = lines + openRequests;
    if (lines) parts.push(plural(lines, "line to complete", "lines to complete"));
    if (openRequests) parts.push(plural(openRequests, "request from the facility", "requests from the facility"));
  }
  if (count > 0) return { count, headline: `${count} ${count === 1 ? "thing needs" : "things need"} you now`, parts };
  const who = view.facilityName;
  switch (view.application.status) {
    case "draft": return { count, headline: "Nothing more is needed. You can submit your application.", parts };
    case "approved": return { count, headline: `Nothing needed from you. ${who} approved your application.`, parts };
    case "rejected": return { count, headline: `Nothing needed from you. ${who} did not approve your application.`, parts };
    case "completed": return { count, headline: "Nothing needed from you. This application is completed.", parts };
    case "withdrawn": return { count, headline: "Nothing needed from you. This application was withdrawn.", parts };
    default: return { count, headline: `Nothing needed from you. ${who} is reviewing.`, parts };
  }
}

// ---------- line words ----------

export type LineTone = "a" | "i" | "ok" | "s";
/** The tag next to a line: what state it is in, in words. */
export function lineStatusTag(state: Pick<LineState, "status" | "reopened">, requirement: Requirement): { label: string; tone: LineTone } {
  switch (state.status) {
    case "satisfied": return { label: "Done", tone: "ok" };
    case "waiver_pending": return { label: "Skip requested", tone: "i" };
    case "waived": return { label: "Skipped", tone: "s" };
    default:
      if (state.reopened) return { label: "Needed again", tone: "a" };
      return requirement === "optional" ? { label: "Optional", tone: "s" } : { label: "Needed", tone: "a" };
  }
}

/** "Made required by Proof Range A" from the merge engine's "Tightened by Proof Range A v2". */
export function overrideNote(line: Pick<MergedLine, "overriddenBy" | "effectiveRequirement">): string | null {
  if (!line.overriddenBy) return null;
  const by = line.overriddenBy.replace(/^Tightened by\s+/, "").replace(/\s+v\d+$/, "");
  return line.effectiveRequirement === "required" ? `Made required by ${by}` : `Made stricter by ${by}`;
}

/** Shown under an attached file whose document has passed its expiry date. */
export function expiredNote(att: Pick<AttachedFile, "docMeta">, today: ISODate): { expiryDate: ISODate } | null {
  const expiry = att.docMeta?.expiryDate;
  return expiry && expiry < today ? { expiryDate: expiry } : null;
}

export const ASK_TO_SKIP_LABEL = "Ask to skip this";

/** Whether a line asks for a file (files, or proof of payment) rather than text or a declaration. */
export const takesFiles = (type: LineType): boolean => type === "file" || type === "payment";

// ---------- documents to attach ----------

const STOP = new Set(["document", "documents", "other", "certificate", "registration", "letter", "form", "details", "copy", "proof", "your", "the", "and", "for", "from"]);
const SYNONYMS: [RegExp, FirmDocType[]][] = [
  [/sanction/i, ["sanction_letter"]], [/milestone/i, ["milestone_schedule"]], [/financ/i, ["financials"]],
  [/draw/i, ["drawing"]], [/spec/i, ["spec_sheet"]], [/safety data|msds/i, ["msds"]],
  [/licen[cs]e|explosive/i, ["peso_licence"]], [/recogni|startup|dpiit/i, ["dpiit", "udyam"]],
  [/vendor|quality/i, ["dgqa_vendor", "dgaqa_vendor", "iso9001"]], [/incorporat/i, ["incorporation", "cin"]]
];
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5));

/** The document types a line is most likely asking for, judged by its words. Only used to put likely documents first. */
export function likelyDocTypes(text: string): FirmDocType[] {
  const wanted = new Set(words(text));
  const out = new Set<FirmDocType>();
  for (const [type, label] of Object.entries(FIRM_DOC_TYPES)) {
    if (words(label).some((w) => wanted.has(w))) out.add(type as FirmDocType);
  }
  for (const [re, types] of SYNONYMS) if (re.test(text)) for (const t of types) out.add(t);
  return [...out];
}

export interface AttachableDoc {
  id: Id; type: FirmDocType; typeLabel: string; title: string;
  number: string | null; issuer: string | null; expiryDate: ISODate | null;
  status: DocStatus; days: number | null;
  file: FileRef;
  /** Its type looks like what the line asks for. */
  likely: boolean;
  /** Already attached to this line. */
  attached: boolean;
}

/** The firm's current (not archived) documents that could be attached to one line; likely types first. Nothing for another firm's viewer. */
export function attachableDocuments(
  db: Db, viewer: ActorRef | null | undefined, applicationId: Id, line: Pick<MergedLine, "name" | "reason" | "mergedKey">, today: ISODate
): AttachableDoc[] {
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app || !viewer?.orgId || viewer.orgId !== app.firmId || !can(db, viewer, "firm.apply")) return [];
  const likely = new Set(likelyDocTypes(`${line.name} ${line.reason}`));
  const attachedDocs = new Set((app.responses[line.mergedKey]?.files ?? []).flatMap((f) => [f.fromDocId ?? "", f.file.sha256]));
  return db.firmDocuments
    .filter((d) => d.firmId === app.firmId && !d.archived)
    .map((d): AttachableDoc => ({
      id: d.id, type: d.type, typeLabel: FIRM_DOC_TYPES[d.type] ?? d.type, title: d.title,
      number: d.number ?? null, issuer: d.issuer ?? null, expiryDate: d.expiryDate ?? null,
      status: documentStatus(d, today), days: daysToExpiry(d, today), file: d.file,
      likely: likely.has(d.type), attached: attachedDocs.has(d.id) || attachedDocs.has(d.file.sha256)
    }))
    .sort((a, b) => Number(a.attached) - Number(b.attached) || Number(b.likely) - Number(a.likely) || a.id.localeCompare(b.id));
}

// ---------- the right column and the submit bar ----------

export interface WorkspaceExtras {
  facilityId: Id;
  /** The facility's nodal officer, for "Facility contact". */
  contact: FacilityOrg["nodalOfficer"] & { facilityName: string };
  customRoles: FacilityOrg["customRoles"];
  /** The firm is verified; an unverified firm can fill a draft but not submit it. */
  firmVerified: boolean;
  rulings: RulingsInput;
}

/** What the workspace needs besides the ApplicationView, or null when the viewer is not the application's firm. */
export function workspaceExtras(db: Db, viewer: ActorRef | null | undefined, applicationId: Id): WorkspaceExtras | null {
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app || !viewer?.orgId || viewer.orgId !== app.firmId) return null;
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === app.facilityId);
  const firm = db.orgs.find((o): o is FirmOrg => o.kind === "firm" && o.id === app.firmId);
  if (!facility || !firm) return null;
  const published = publishedVersions(db, facility.id);
  const link = app.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId) : undefined;
  return {
    facilityId: facility.id,
    contact: { ...facility.nodalOfficer, facilityName: facility.name },
    customRoles: facility.customRoles,
    firmVerified: firm.verification.status === "verified",
    rulings: {
      facilityKind: facility.facilityKind, facilityName: facility.name,
      checklistVersion: app.bound?.versions.facility || published.facility || app.bound?.versions.platform || published.platform,
      funded: link ? SCHEMES[link.scheme]?.funded ?? null : false,
      testsKnown: app.testIds.length > 0, excludedItems: facility.excludedItems
    }
  };
}
