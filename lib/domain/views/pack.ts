// The printable pack for one submitted application (docs/plan.md 6.1 "/applications/[id]/print", M3-11). Pure.
// Everything in it is what was fixed at submit (bound checklist versions, firm, product, scheme and test snapshots) plus the
// responses, requests and decision so far. It is built for the viewer: a facility reviewer's copy lists only the files that
// person may open under the visibility rules (4.2), and says "Restricted to: ..." for the rest.
import { STAGE_LABELS, STAGE_ORDER, TYPE_LABELS, REQUIREMENT_FIRM_LABELS, type MergedLine, type Stage } from "../../core/checklist";
import { FIRM_TYPES, SCHEMES } from "../../core/reference";
import { canOpenLineFiles, canOpenRequestFiles } from "../access";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { ActorStamp, Application, AttachedFile, Db, FacilityOrg, FileRef, Id, ISODate, ISODateTime, RejectionCategory, RequestStatus } from "../types";
import { displayStatus, type DisplayStatus } from "./application";
import { applicationRoute } from "./inbox";

export const REJECTION_LABELS: Record<RejectionCategory, string> = {
  outside_capability: "Outside our capability", incomplete: "Incomplete", safety: "Safety reasons", eligibility: "Not eligible", other: "Other"
};

export interface PackFile { name: string; size: number; sha256: string }

export interface PackLine {
  name: string;
  /** "Platform default", "DRDO default" or the facility's name. */
  source: string;
  requirement: string;
  type: string;
  /** Plain words for the answer: "Declaration accepted by A on 3 Nov 2026" is built by the page from `declaration`. */
  text: string | null;
  declaration: { by: string; at: ISODateTime } | null;
  files: PackFile[];
  /** Why the viewer cannot see the answer ("Restricted to: Safety officer"), or null. */
  restricted: string | null;
  skip: { reason: string; decision: { accepted: boolean; note: string; by: string } | null } | null;
  /** True when nothing was provided and nothing is pending. */
  empty: boolean;
}

export interface PackRequestMessage { by: string; role: string; at: ISODateTime; kind: string; text: string; files: PackFile[]; restricted: string | null }
export interface PackRequest {
  id: Id; what: string; why: string; required: boolean; status: RequestStatus; responseType: "file" | "text";
  askedBy: string; askedAt: ISODateTime; dueDate: ISODate; messages: PackRequestMessage[];
}

export interface PackView {
  status: "ok";
  id: Id;
  instanceId: string;
  side: "firm" | "facility";
  applicationStatus: DisplayStatus;
  facilityName: string;
  firm: NonNullable<Application["firmSnapshot"]> & { typeLabel: string };
  product: NonNullable<Application["productSnapshot"]>;
  scheme: { name: string; funded: boolean; reference: string; endDate?: ISODate } | null;
  tests: NonNullable<Application["testSnapshot"]>;
  energetic: boolean | null;
  submittedAt: ISODateTime;
  boundAt: ISODateTime;
  /** "Platform defaults", "Proof Range A" ... each with the version fixed at submit. */
  versions: { label: string; version: number }[];
  stages: { stage: Stage; label: string; lines: PackLine[] }[];
  /** Names of the lines that did not apply to this application. */
  notApplicable: string[];
  requests: PackRequest[];
  decision: { kind: "approved" | "rejected"; category: string | null; note: string; overrideReason: string | null; by: string; role: string; at: ISODateTime } | null;
}

export type PackResult =
  | { status: "not_found" }
  | { status: "no_access" }
  /** The application is still a draft: nothing has been fixed yet. */
  | { status: "draft"; id: Id }
  | PackView;

const fileOf = (f: AttachedFile | { file: FileRef }): PackFile => ({ name: f.file.name, size: f.file.size, sha256: f.file.sha256 });

const roleWord = (facility: FacilityOrg | undefined, a: Pick<ActorStamp, "roles" | "orgName">): string => {
  const r = a.roles[0];
  return r ? roleLabel(r, facility?.customRoles) : a.orgName;
};

/** The pack for `/applications/[id]/print`. */
export function applicationPack(db: Db, viewer: ActorRef | null | undefined, id: Id): PackResult {
  const route = applicationRoute(db, viewer, id);
  if (route.status !== "ok") return { status: route.status };
  const app = route.application;
  if (!app.bound || !app.firmSnapshot || !app.productSnapshot || !app.testSnapshot || !app.submittedAt) return { status: "draft", id: app.id };
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === app.facilityId);
  const firmSnap = app.firmSnapshot;
  const firmTypeLabel = firmSnap.firmType === "other" ? "Other" : FIRM_TYPES.find((t) => t.id === firmSnap.firmType)?.label ?? firmSnap.firmType;

  const versions: PackView["versions"] = [];
  const v = app.bound.versions;
  if (v.platform > 0) versions.push({ label: "Platform defaults", version: v.platform });
  if (v.owner > 0) versions.push({ label: `${facility?.owningBody ?? "Owning body"} defaults`, version: v.owner });
  if (v.facility > 0) versions.push({ label: facility?.name ?? "Facility", version: v.facility });

  const lineFor = (l: MergedLine): PackLine => {
    const r = app.responses[l.mergedKey];
    const gate = canOpenLineFiles(db, viewer, app, l);
    const hasAnswer = !!r && (r.files.length > 0 || !!r.text || !!r.declaration);
    const shown = gate.ok;
    return {
      name: l.name, source: l.sourceLabel, requirement: REQUIREMENT_FIRM_LABELS[l.effectiveRequirement], type: TYPE_LABELS[l.type],
      text: shown ? r?.text || null : null,
      declaration: shown && r?.declaration ? { by: r.declaration.by.name, at: r.declaration.at } : null,
      files: shown ? (r?.files ?? []).map(fileOf) : [],
      restricted: !shown && hasAnswer ? gate.reason : !shown && l.visibleToRoles.length > 0 ? gate.reason : null,
      skip: r?.waiver ? {
        reason: r.waiver.reason,
        decision: r.waiver.decision ? { accepted: r.waiver.decision.accepted, note: r.waiver.decision.note, by: r.waiver.decision.by.name } : null
      } : null,
      empty: !hasAnswer && !r?.waiver
    };
  };

  const applying = app.bound.lines.filter((l) => l.applies !== false);
  const stages = STAGE_ORDER
    .map((stage) => ({ stage, label: STAGE_LABELS[stage], lines: applying.filter((l) => l.stage === stage).map(lineFor) }))
    .filter((s) => s.lines.length > 0);

  const requests: PackRequest[] = db.docRequests.filter((r) => r.applicationId === app.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((r) => {
      const gate = canOpenRequestFiles(db, viewer, r);
      return {
        id: r.id, what: r.what, why: r.why, required: r.required, status: r.status, responseType: r.responseType,
        askedBy: `${r.raisedBy.name} (${roleWord(facility, r.raisedBy)})`, askedAt: r.createdAt, dueDate: r.dueDate,
        messages: r.thread.map((m) => ({
          by: m.by.name, role: roleWord(facility, m.by), at: m.at, kind: m.kind,
          // A reply the viewer's role may not open is hidden whole (as in requestThreadView), text included.
          text: !gate.ok && m.kind === "response" ? "" : m.text, files: gate.ok ? m.files.map(fileOf) : [],
          restricted: !gate.ok && m.kind === "response" ? gate.reason : null
        }))
      };
    });

  const scheme = app.schemeSnapshot
    ? { name: SCHEMES[app.schemeSnapshot.scheme]?.name ?? app.schemeSnapshot.scheme, funded: SCHEMES[app.schemeSnapshot.scheme]?.funded ?? false, reference: app.schemeSnapshot.reference, ...(app.schemeSnapshot.endDate ? { endDate: app.schemeSnapshot.endDate } : {}) }
    : null;

  return {
    status: "ok", id: app.id, instanceId: db.meta.instanceId, side: route.side, applicationStatus: displayStatus(db, app),
    facilityName: facility?.name ?? "", firm: { ...firmSnap, typeLabel: firmTypeLabel }, product: app.productSnapshot, scheme,
    tests: app.testSnapshot, energetic: app.bound.facts.energeticItem ?? null, submittedAt: app.submittedAt, boundAt: app.bound.boundAt,
    versions, stages, notApplicable: app.bound.lines.filter((l) => l.applies === false).map((l) => l.name), requests,
    decision: app.decision ? {
      kind: app.decision.kind, category: app.decision.category ? REJECTION_LABELS[app.decision.category] : null, note: app.decision.note,
      overrideReason: app.decision.overrideReason ?? null, by: app.decision.by.name, role: roleWord(facility, app.decision.by), at: app.decision.at
    } : null
  };
}
