// What the application pages show (docs/plan.md 3.1, 3.2, 3.4, 6.5; M3-01). Pure.
// Pages call applicationView() for a whole workspace, or the smaller functions for lists. Commands use applicationLines(),
// factsFor() and blockersFor() so that what the firm sees is exactly what submit checks.
import {
  applicabilityReason, inputPrompt, lineSatisfied, mergeChecklist, STAGE_ORDER, submitBlockers,
  type Blocker, type MergedLine, type RequestInput, type Stage
} from "../../core/checklist";
import type { ConditionFacts, ConditionInput } from "../../core/condition";
import { SCHEMES, type SchemeId } from "../../core/reference";
import { isFirstTimeAt } from "../firstTime";
import { activeRoles } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Application, Db, DocumentRequest, FacilityOrg, FirmOrg, Id, LineResponse } from "../types";
import { conditionLabels, publishedLayers, publishedVersions } from "./checklist";

/** What a person reads as the status. "awaiting_firm" is derived: submitted/under_review with at least one open request. */
export type DisplayStatus = "draft" | "submitted" | "under_review" | "awaiting_firm" | "approved" | "rejected" | "completed" | "withdrawn";

export type LineStatus = "satisfied" | "waiver_pending" | "waived" | "missing";
export interface LineState {
  line: MergedLine;
  response: LineResponse | undefined;
  status: LineStatus;
  /** Why the line is on the list ("Applies because ..."). */
  reason: string;
  /** True when the firm can no longer change this response (apply-stage line on a submitted application, unless re-opened). */
  frozen: boolean;
  /** A refused skip request re-opened this frozen line. */
  reopened: boolean;
}
export interface SplitApplicationLines {
  /** Lines that apply, in an opened stage, not requests: "Needed now". */
  neededNow: LineState[];
  /** Lines that apply (or may, still unanswered) in stages not yet opened, by stage in stage order. */
  later: { stage: Stage; lines: LineState[] }[];
  /** Lines that do not apply, each with why ("Only for energetic items. You answered No."). */
  notApplicable: { line: MergedLine; reason: string }[];
  /** Lines in an opened stage that depend on an input the firm has not given yet. */
  undecided: LineState[];
}

export interface QuestionPrompt {
  input: ConditionInput;
  /** "Does the item contain energetic material?" or the question text. */
  prompt: string;
  /** null = not answered yet */
  answer: boolean | null;
}

export interface ApplicationView {
  application: Application;
  /** Which side is looking. */
  side: "firm" | "facility";
  firmName: string; facilityName: string; productName: string;
  tests: { id: Id; name: string; family: string }[];
  /** "iDEX" or "Own initiative". */
  schemeLabel: string;
  status: DisplayStatus;
  /** "Platform defaults v1 and Proof Range A v1" (the versions bound at submit, or those that would bind now for a draft). */
  checklistLabel: string;
  facts: ConditionFacts;
  lines: SplitApplicationLines;
  /** Why a draft cannot be submitted yet (empty after submit). */
  blockers: Blocker[];
  /** The yes/no inputs the checklist depends on. */
  questions: QuestionPrompt[];
  /** `open` = status open or supplied (still on the table, open first); `closed` = waived or withdrawn. Oldest first. */
  requests: { open: DocumentRequest[]; closed: DocumentRequest[] };
}

export const ENERGETIC_PROMPT = "Does the item contain energetic material?";

const firmOf = (db: Db, id: Id) => db.orgs.find((o): o is FirmOrg => o.kind === "firm" && o.id === id);
const facilityOf = (db: Db, id: Id) => db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);

/** The facts conditions are evaluated against (3.1), from the application as it is now. Uses isFirstTimeAt for "first trial here". */
export function factsFor(db: Db, app: Application): ConditionFacts {
  const link = app.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId && l.firmId === app.firmId) : undefined;
  const scheme: SchemeId = link?.scheme ?? "own";
  const product = db.products.find((p) => p.id === app.productId);
  const firm = firmOf(db, app.firmId);
  const tests = db.facilityTests.filter((t) => app.testIds.includes(t.id));
  const facts: ConditionFacts = {
    fundedScheme: SCHEMES[scheme].funded,
    firstTimeHere: isFirstTimeAt(db, app.firmId, app.facilityId),
    testFamilies: tests.map((t) => t.family),
    scheme,
    answers: { ...app.answers.custom }
  };
  if (app.answers.energeticItem !== null && app.answers.energeticItem !== undefined) facts.energeticItem = app.answers.energeticItem;
  if (product) facts.productCategory = product.category;
  if (firm) facts.firmType = firm.firmType;
  return facts;
}

/** The facts to evaluate with: frozen at submit once bound, live while a draft. */
export const effectiveFacts = (db: Db, app: Application): ConditionFacts => app.bound?.facts ?? factsFor(db, app);

/** The status to show; derives "awaiting_firm" from open requests. */
export function displayStatus(db: Db, app: Application): DisplayStatus {
  if ((app.status === "submitted" || app.status === "under_review") && db.docRequests.some((r) => r.applicationId === app.id && r.status === "open")) return "awaiting_firm";
  return app.status;
}

function requestInputs(db: Db, app: Application): RequestInput[] {
  return db.docRequests
    .filter((r) => r.applicationId === app.id && (r.status === "open" || r.status === "supplied"))
    .map((r) => {
      const role = r.raisedBy.roles[0];
      const facility = facilityOf(db, app.facilityId);
      return {
        id: r.id, what: r.what, why: r.why, responseType: r.responseType, required: r.required,
        raisedByLabel: role ? roleLabel(role, facility?.customRoles) : r.raisedBy.orgName, visibleToRoles: r.visibleToRoles
      };
    });
}

/** The merged lines of an application: live published layers for a draft; `bound.lines` plus live request lines once submitted. */
export function applicationLines(db: Db, app: Application): MergedLine[] {
  const facts = effectiveFacts(db, app);
  if (app.status === "draft" || !app.bound) {
    return mergeChecklist({ ...publishedLayers(db, app.facilityId), facts, openedStages: app.openedStages });
  }
  const requestLines = mergeChecklist({ requests: requestInputs(db, app), facts, openedStages: app.openedStages });
  return [...app.bound.lines, ...requestLines];
}

/** Why a draft cannot be submitted, each blocker naming its exact input. Empty when it can. */
export function blockersFor(db: Db, app: Application): Blocker[] {
  const facts = effectiveFacts(db, app);
  return submitBlockers(applicationLines(db, app), app.responses, app.openedStages, { facts, labels: conditionLabels(db, app.facilityId) });
}

/** The lines split into needed now / later / not applicable / undecided. Request lines are left out (they are rendered from the requests). */
export function splitApplicationLines(db: Db, app: Application): SplitApplicationLines {
  const facts = effectiveFacts(db, app);
  const labels = conditionLabels(db, app.facilityId);
  const out: SplitApplicationLines = { neededNow: [], later: [], notApplicable: [], undecided: [] };
  const laterBy = new Map<Stage, LineState[]>();
  for (const line of applicationLines(db, app)) {
    if (line.source === "request") continue;
    const response = app.responses[line.mergedKey];
    const reason = applicabilityReason(line, facts, labels);
    if (line.applies === false) { out.notApplicable.push({ line, reason }); continue; }
    const reopened = !!response?.reopenedAt;
    const state: LineState = {
      line, response, status: lineSatisfied(line, response), reason,
      frozen: app.status !== "draft" && line.stage === "apply" && !reopened, reopened
    };
    if (app.openedStages.includes(line.stage)) (line.applies === "unknown" ? out.undecided : out.neededNow).push(state);
    else laterBy.set(line.stage, [...(laterBy.get(line.stage) ?? []), state]);
  }
  for (const stage of STAGE_ORDER) if (laterBy.has(stage)) out.later.push({ stage, lines: laterBy.get(stage)! });
  return out;
}

/** “Platform defaults v1 and Proof Range A v1”. */
export function checklistLabelFor(versions: { platform: number; facility: number }, facilityName: string): string {
  const parts: string[] = [];
  if (versions.platform > 0) parts.push(`Platform defaults v${versions.platform}`);
  if (versions.facility > 0) parts.push(`${facilityName} v${versions.facility}`);
  return parts.length ? parts.join(" and ") : "No checklist published yet";
}

/** Which side may see this application: firm members of the applicant firm; active facility members once it is submitted. */
export function viewerSide(db: Db, viewer: ActorRef | null | undefined, app: Application): "firm" | "facility" | null {
  if (!viewer?.orgId) return null;
  const member = db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === viewer.orgId);
  if (!member || activeRoles(db, viewer.accountId, viewer.orgId).length === 0) return null;
  if (viewer.orgId === app.firmId) return "firm";
  if (viewer.orgId === app.facilityId && app.status !== "draft") return "facility";
  return null;
}

function questionsOf(lines: MergedLine[], facts: ConditionFacts, labels: ReturnType<typeof conditionLabels>): QuestionPrompt[] {
  const seen = new Set<string>();
  const out: QuestionPrompt[] = [];
  for (const line of lines) {
    if (line.source === "request") continue;
    for (const input of line.inputs) {
      const key = input.kind === "question" ? `q:${input.qid}` : input.fact === "energetic_item" ? "f:energetic" : "";
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const answer = input.kind === "question" ? facts.answers?.[input.qid] ?? null : facts.energeticItem ?? null;
      out.push({ input, prompt: inputPrompt(input, labels), answer });
    }
  }
  return out;
}

/** The whole workspace model, or null when the viewer may not see this application (a facility never sees a draft). */
export function applicationView(db: Db, viewer: ActorRef | null | undefined, applicationId: Id): ApplicationView | null {
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app) return null;
  const side = viewerSide(db, viewer, app);
  if (!side) return null;

  const facts = effectiveFacts(db, app);
  const labels = conditionLabels(db, app.facilityId);
  const facility = facilityOf(db, app.facilityId);
  const live = side === "firm" || !app.firmSnapshot;
  const tests = (live || !app.testSnapshot)
    ? db.facilityTests.filter((t) => app.testIds.includes(t.id)).map((t) => ({ id: t.id, name: t.name, family: t.family }))
    : app.testSnapshot.map((t) => ({ id: t.id, name: t.name, family: t.family }));
  const link = app.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId) : undefined;
  const schemeId: SchemeId = (app.bound && app.schemeSnapshot !== undefined ? app.schemeSnapshot?.scheme : link?.scheme) ?? "own";
  const versions = app.bound ? app.bound.versions : publishedVersions(db, app.facilityId);
  const requests = db.docRequests.filter((r) => r.applicationId === app.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const lines = applicationLines(db, app);

  return {
    application: app, side,
    firmName: (!live && app.firmSnapshot?.name) || firmOf(db, app.firmId)?.name || "",
    facilityName: facility?.name ?? "",
    productName: (!live && app.productSnapshot?.name) || db.products.find((p) => p.id === app.productId)?.name || "",
    tests,
    schemeLabel: SCHEMES[schemeId].name,
    status: displayStatus(db, app),
    checklistLabel: checklistLabelFor(versions, facility?.name ?? ""),
    facts,
    lines: splitApplicationLines(db, app),
    blockers: app.status === "draft" ? blockersFor(db, app) : [],
    questions: questionsOf(lines, facts, labels),
    requests: {
      open: requests.filter((r) => r.status === "open" || r.status === "supplied"),
      closed: requests.filter((r) => r.status === "waived" || r.status === "withdrawn")
    }
  };
}
