// Structural checks run after every migration and on backup import. Returns a list of problems; [] means valid.
//
// This is the gate between "a file somebody gave us" and "data every page reads", so it must never throw and must
// check the shape pages rely on: every collection element is an object with the fields the views touch, IDs are
// unique, counters are sane, the audit log only grows. Keep it next to the types: a new collection or a new required
// field in lib/domain/types.ts needs a check here (tests/validate.test.ts shows the pattern).
import { validateCondition } from "../core/condition";
import { PASSCODE_MAX_ITERATIONS, PASSCODE_MIN_ITERATIONS } from "../core/passcode";
import { COLLECTIONS } from "./schema";
import { parseId } from "./ids";
import type { ChecklistContent, Db } from "./types";

export const MIN_ITERATIONS = PASSCODE_MIN_ITERATIONS;
export const MAX_ITERATIONS = PASSCODE_MAX_ITERATIONS;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REPORTED = 50;

/** Signature of validateCondition from lib/core/condition.ts. */
export type ConditionValidator = (c: unknown, opts: { knownQuestions: Set<string> }) => string[];
export interface ValidateOptions { validateCondition?: ConditionValidator }

/**
 * The options EVERY validateDb call outside tests passes: lib/client/idb.ts (migration on load) and lib/client/backup.ts
 * (import) both use this one constant, so a stored or imported checklist condition is always checked with the real
 * validator from lib/core/condition.ts (review S11). validateDb falls back to the same validator when none is given,
 * so a forgotten call site cannot let a bad condition through. tests/validate.test.ts checks both call sites and that
 * a bad condition is refused on load and on import.
 */
export const DB_VALIDATOR_OPTS: ValidateOptions = { validateCondition };

/** Which collection holds IDs of which prefix. Counters must be at or above the largest number used. */
const ID_COLLECTIONS: [prefix: string, collection: keyof Db][] = [
  ["ACC", "accounts"], ["ORG", "orgs"], ["MEM", "memberships"], ["DOC", "firmDocuments"], ["SCH", "schemeLinks"],
  ["PRD", "products"], ["TST", "facilityTests"], ["APP", "applications"], ["REQ", "docRequests"], ["WIN", "windows"],
  ["SLR", "slotRequests"], ["REC", "records"], ["ACX", "accessLog"]
];
/** Collections whose elements have no string `id` (audit entries are numbered, priority rules are per facility and version). */
const NO_ID = new Set<string>(["audit", "priorityRules"]);

const ORG_KINDS = new Set(["platform", "firm", "facility"]);
const GRANT_STATUSES = new Set(["active", "pending_confirmation", "refused", "revoked"]);

type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Never throws: any unexpected shape becomes a message. */
export function validateDb(db: Db, opts: ValidateOptions = {}): string[] {
  try {
    return check(db, opts).slice(0, MAX_REPORTED);
  } catch (e) {
    return [`The data could not be checked and is not safe to use: ${(e as Error)?.message ?? "unknown problem"}`];
  }
}

function check(db: Db, opts: ValidateOptions): string[] {
  const errors: string[] = [];
  const d = db as unknown as Rec;
  if (!isObj(d)) return ["The data is not an object."];

  for (const c of COLLECTIONS) if (!Array.isArray(d[c])) errors.push(`Collection "${c}" is missing or not a list.`);
  if (!isObj(d.counters)) errors.push(`"counters" is missing.`);
  if (!isObj(d.meta)) errors.push(`"meta" is missing.`);
  if (errors.length) return errors; // the checks below assume this shape

  // ---- counters: non-negative whole numbers, never behind an ID in use ----
  for (const [k, v] of Object.entries(d.counters as Rec)) {
    if (!isCount(v)) errors.push(`Counter ${k} is ${JSON.stringify(v)}, not a whole number of 0 or more.`);
  }
  if (errors.length) return errors;

  // ---- every element is an object; IDs are strings and unique ----
  for (const c of COLLECTIONS) {
    const seen = new Set<string>();
    (d[c] as unknown[]).forEach((item, i) => {
      if (!isObj(item)) { errors.push(`${c}[${i}] is not an object.`); return; }
      if (NO_ID.has(c)) return;
      if (!isStr(item.id) || item.id === "") { errors.push(`${c}[${i}] has no ID.`); return; }
      if (seen.has(item.id)) errors.push(`${c}: ID ${item.id} appears more than once.`);
      seen.add(item.id);
    });
  }
  if (errors.length) return errors;

  const accounts = d.accounts as Rec[];
  const orgs = d.orgs as Rec[];
  const memberships = d.memberships as Rec[];
  const audit = d.audit as Rec[];

  // ---- accounts ----
  for (const a of accounts) {
    for (const f of ["name", "email", "createdAt"]) if (!isStr(a[f])) errors.push(`Account ${a.id}: "${f}" is not text.`);
    for (const f of ["mustChangePasscode", "disabled"]) if (typeof a[f] !== "boolean") errors.push(`Account ${a.id}: "${f}" is not true or false.`);
    const p = a.passcode;
    if (!isObj(p)) { errors.push(`Account ${a.id}: the passcode record is missing.`); continue; }
    const it = p.iterations;
    if (typeof it !== "number" || !Number.isInteger(it) || it < MIN_ITERATIONS || it > MAX_ITERATIONS) {
      errors.push(`Account ${a.id}: passcode iterations ${String(it)} are outside ${MIN_ITERATIONS} to ${MAX_ITERATIONS}.`);
    }
    if (!isStr(p.saltB64) || !isStr(p.hashB64)) errors.push(`Account ${a.id}: the passcode record is incomplete.`);
  }

  // ---- organisations ----
  for (const o of orgs) {
    if (!isStr(o.name)) errors.push(`Organisation ${o.id}: "name" is not text.`);
    if (!isStr(o.kind) || !ORG_KINDS.has(o.kind)) errors.push(`Organisation ${o.id}: unknown kind ${JSON.stringify(o.kind)}.`);
    const v = o.verification;
    if (!isObj(v) || !Array.isArray(v.history)) errors.push(`Organisation ${o.id}: the verification record is missing.`);
    if (o.kind === "facility" && !Array.isArray(o.customRoles)) errors.push(`Organisation ${o.id}: "customRoles" is not a list.`);
  }

  // ---- firms and facilities: the fields the registration, verification and profile pages read ----
  const SHA = /^[0-9a-f]{64}$/;
  const fileProblem = (f: unknown): boolean => !isObj(f) || !isStr(f.sha256) || !SHA.test(f.sha256) || !isStr(f.name) || !isCount(f.size) || !isStr(f.mime);
  const docIds = new Set((d.firmDocuments as Rec[]).map((x) => x.id as string));
  for (const o of orgs) {
    if (o.kind === "firm") {
      if (!isObj(o.address) || !isObj(o.signatory) || !isStr(o.pan)) errors.push(`Firm ${o.id}: its address, signatory or PAN is missing.`);
      if (!Array.isArray(o.evidenceDocIds) || o.evidenceDocIds.some((x: unknown) => !isStr(x) || !docIds.has(x))) errors.push(`Firm ${o.id}: an evidence document does not exist.`);
    } else if (o.kind === "facility") {
      if (!isObj(o.location) || !isObj(o.nodalOfficer) || !isObj(o.settings)) errors.push(`Facility ${o.id}: its location, nodal officer or settings are missing.`);
      const b = o.batching;
      if (!isObj(b) || !Array.isArray(b.calibres) || !Array.isArray(b.instrumentation) || !Array.isArray(b.safetyTemplates)) errors.push(`Facility ${o.id}: its batching lists are missing.`);
      if (fileProblem(o.authorisingLetter)) errors.push(`Facility ${o.id}: its authorising letter is not a valid file record.`);
      if (!isStr(o.description) || !isStr(o.excludedItems) || !isStr(o.safetyLimits) || !Array.isArray(o.numericLimits)) errors.push(`Facility ${o.id}: its description, excluded items, safety limits or numeric limits are missing.`);
      if (Array.isArray(o.customRoles) && o.customRoles.some((r: unknown) => !isObj(r) || !isStr(r.key) || !isStr(r.label))) errors.push(`Facility ${o.id}: a custom role is not valid.`);
    }
  }
  for (const t of d.facilityTests as Rec[]) {
    if (!isStr(t.facilityId) || !orgs.some((o) => o.id === t.facilityId && o.kind === "facility")) errors.push(`Test ${t.id}: its facility does not exist.`);
    if (!isStr(t.name) || !isStr(t.family) || !Array.isArray(t.standards) || !Array.isArray(t.signoffRoles) || t.signoffRoles.length === 0) errors.push(`Test ${t.id}: its name, family, standards or sign-off roles are missing.`);
    if (typeof t.trialHours !== "number" || typeof t.setupHours !== "number" || typeof t.active !== "boolean") errors.push(`Test ${t.id}: its hours or active flag are missing.`);
  }
  for (const doc of d.firmDocuments as Rec[]) {
    if (!isStr(doc.firmId)) errors.push(`Document ${doc.id}: it has no firm.`);
    if (fileProblem(doc.file)) errors.push(`Document ${doc.id}: its file record is not valid.`);
    if (!isStr(doc.type) || !isStr(doc.title) || typeof doc.archived !== "boolean") errors.push(`Document ${doc.id}: its type, title or archived flag is missing.`);
  }
  const firmIds = new Set(orgs.filter((o) => o.kind === "firm").map((o) => o.id as string));
  for (const p of d.products as Rec[]) {
    if (!isStr(p.firmId) || !firmIds.has(p.firmId)) errors.push(`Product ${p.id}: its firm does not exist.`);
    if (!isStr(p.name) || !isStr(p.category) || !isStr(p.description) || !isStr(p.specs) || typeof p.archived !== "boolean") errors.push(`Product ${p.id}: its name, category, description, specifications or archived flag is missing.`);
    if (p.energetic !== null && typeof p.energetic !== "boolean") errors.push(`Product ${p.id}: the energetic answer is not yes, no or not stated.`);
  }
  for (const l of d.schemeLinks as Rec[]) {
    if (!isStr(l.firmId) || !firmIds.has(l.firmId)) errors.push(`Scheme link ${l.id}: its firm does not exist.`);
    if (!isStr(l.scheme) || !isStr(l.reference) || !Array.isArray(l.productIds)) errors.push(`Scheme link ${l.id}: its scheme, reference or products are missing.`);
  }
  for (const [i, r] of (d.priorityRules as Rec[]).entries()) {
    if (!isStr(r.facilityId) || !orgs.some((o) => o.id === r.facilityId && o.kind === "facility")) errors.push(`Priority rule ${i + 1}: its facility does not exist.`);
    if (!isCount(r.version) || r.version < 1 || !isObj(r.weights) || !isStr(r.note)) errors.push(`Priority rule ${i + 1}: its version, weights or note are missing.`);
  }
  for (const e of d.accessLog as Rec[]) {
    if (!isObj(e.viewer) || !isObj(e.file) || !isStr(e.firmId) || !isObj(e.context)) errors.push(`Access event ${e.id}: its viewer, file, firm or context is missing.`);
  }

  // ---- applications, requests, windows, slot requests and trial records: the fields the M3/M4 views index into ----
  const strList = (v: unknown): boolean => Array.isArray(v) && v.every(isStr);
  const stampOk = (s: unknown): boolean => isObj(s) && isStr(s.accountId) && isStr(s.name);
  const APP_STATUSES = new Set(["draft", "submitted", "under_review", "approved", "rejected", "completed", "withdrawn"]);
  for (const a of d.applications as Rec[]) {
    if (!isStr(a.firmId) || !firmIds.has(a.firmId) || !isStr(a.facilityId) || !orgs.some((o) => o.id === a.facilityId && o.kind === "facility") || !isStr(a.productId)) {
      errors.push(`Application ${a.id}: its firm, facility or product does not exist.`);
    }
    if (!strList(a.testIds) || !strList(a.openedStages) || !isStr(a.status) || !APP_STATUSES.has(a.status)) errors.push(`Application ${a.id}: its tests, stages or status are not valid.`);
    if (!isObj(a.answers) || !isObj(a.answers.custom) || !isObj(a.responses)) errors.push(`Application ${a.id}: its answers or responses are missing.`);
    else if (Object.values(a.responses as Rec).some((r) => !isObj(r) || !Array.isArray(r.files))) errors.push(`Application ${a.id}: a response is not valid.`);
    if (a.status !== "draft" && (!isObj(a.bound) || !Array.isArray((a.bound as Rec).lines) || !isObj(a.firmSnapshot) || !isObj(a.productSnapshot) || !Array.isArray(a.testSnapshot))) {
      errors.push(`Application ${a.id}: it was submitted but its fixed checklist or snapshots are missing.`);
    }
    if (!isStr(a.createdAt) || !isStr(a.updatedAt)) errors.push(`Application ${a.id}: its dates are missing.`);
  }
  const appIds = new Set((d.applications as Rec[]).map((a) => a.id as string));
  const REQ_STATUSES = new Set(["open", "supplied", "waived", "withdrawn"]);
  for (const r of d.docRequests as Rec[]) {
    if (!isStr(r.applicationId) || !appIds.has(r.applicationId) || !isStr(r.firmId) || !isStr(r.facilityId)) errors.push(`Request ${r.id}: its application, firm or facility does not exist.`);
    if (!isStr(r.what) || !isStr(r.why) || !isStr(r.dueDate) || !isStr(r.status) || !REQ_STATUSES.has(r.status) || typeof r.required !== "boolean") errors.push(`Request ${r.id}: its text, due date, status or required flag is missing.`);
    if (!strList(r.visibleToRoles) || !stampOk(r.raisedBy)) errors.push(`Request ${r.id}: its roles or the person who asked are missing.`);
    if (!Array.isArray(r.thread) || r.thread.some((m: unknown) => !isObj(m) || !isStr(m.kind) || !isStr(m.text) || !Array.isArray(m.files) || !stampOk(m.by))) errors.push(`Request ${r.id}: its thread is not valid.`);
  }
  const WINDOW_STATUSES = new Set(["draft", "open", "closed", "proposed", "published"]);
  for (const w of d.windows as Rec[]) {
    if (!isStr(w.facilityId) || !orgs.some((o) => o.id === w.facilityId && o.kind === "facility")) errors.push(`Window ${w.id}: its facility does not exist.`);
    if (!isStr(w.quarter) || !strList(w.days) || (w.days as unknown[]).length === 0 || typeof w.dayHours !== "number" || !isStr(w.closesOn) || !isStr(w.status) || !WINDOW_STATUSES.has(w.status)) errors.push(`Window ${w.id}: its quarter, days, hours, closing date or status are not valid.`);
    if (!Array.isArray(w.proposals) || !Array.isArray(w.bumps)) { errors.push(`Window ${w.id}: its proposals or bumps are missing.`); continue; }
    w.proposals.forEach((p: unknown, i: number) => {
      const ok = isObj(p) && p.no === i + 1 && isCount(p.ruleVersion) && isStr(p.asOf) && Array.isArray(p.inputs) && p.inputs.every((x: unknown) => isObj(x) && isStr(x.id) && isObj(x.factors) && isObj(x.batch)) &&
        strList(p.excluded) && isCount(p.bumpSeqAtRun) && isObj(p.result) && Array.isArray((p.result as Rec).placements) && Array.isArray((p.result as Rec).waitlist);
      if (!ok) errors.push(`Window ${w.id}: proposal ${i + 1} is not valid.`);
    });
    let lastBump = 0;
    w.bumps.forEach((b: unknown, i: number) => {
      const ok = isObj(b) && isCount(b.seq) && b.seq > lastBump && isStr(b.requestId) && (b.action === "bump" || b.action === "reinstate") && isStr(b.reason) && stampOk(b.by);
      if (!ok) errors.push(`Window ${w.id}: bump entry ${i + 1} is not valid.`);
      else lastBump = b.seq as number;
    });
    if (w.status === "published" && !(isCount(w.publishedProposalNo) && w.proposals.some((p: unknown) => (p as Rec).no === w.publishedProposalNo))) errors.push(`Window ${w.id}: it is published but the published proposal does not exist.`);
  }
  const winIds = new Set((d.windows as Rec[]).map((w) => w.id as string));
  for (const s of d.slotRequests as Rec[]) {
    if (!isStr(s.windowId) || !winIds.has(s.windowId) || !isStr(s.applicationId) || !appIds.has(s.applicationId) || !isStr(s.firmId) || !isStr(s.facilityId) || !isStr(s.testId) || !isStr(s.calibre)) errors.push(`Slot request ${s.id}: its window, application, firm, test or calibre does not exist.`);
    const m = s.milestone;
    if (!isObj(m) || typeof m.claimed !== "boolean" || !["none", "pending", "accepted", "rejected"].includes(m.status as string) || (m.claimed && fileProblem(isObj(m.evidence) ? m.evidence.file : undefined))) errors.push(`Slot request ${s.id}: its milestone claim is not valid.`);
  }
  for (const r of d.records as Rec[]) {
    if (!isStr(r.applicationId) || !appIds.has(r.applicationId) || !isStr(r.firmId) || !isStr(r.facilityId) || !isStr(r.testId) || !isStr(r.date)) errors.push(`Record ${r.id}: its application, firm, facility, test or date is missing.`);
    if (!isObj(r.names) || !isStr(r.names.firm) || !isStr(r.names.facility) || !isStr(r.names.product) || !isStr(r.names.test)) errors.push(`Record ${r.id}: its frozen names are missing.`);
    if (!strList(r.requiredSignoffs) || !Array.isArray(r.signoffs) || !Array.isArray(r.verifications)) errors.push(`Record ${r.id}: its sign-offs or verifications are missing.`);
    if (!Array.isArray(r.files) || r.files.some((f: unknown) => !isObj(f) || fileProblem(f.file) || !isStr(f.kind) || (f.side !== "facility" && f.side !== "firm"))) errors.push(`Record ${r.id}: a file is not valid.`);
    if (Array.isArray(r.signoffs) && r.signoffs.some((s: unknown) => !isObj(s) || !isStr(s.role) || !isStr(s.accountId) || !isStr(s.name) || !isStr(s.at))) errors.push(`Record ${r.id}: a sign-off is not valid.`);
    if (r.result !== undefined && (!isObj(r.result) || !isStr(r.result.outcome) || !isStr(r.result.remarks))) errors.push(`Record ${r.id}: its result is not valid.`);
    if (r.seal !== undefined) {
      const s = r.seal;
      if (!isObj(s) || !isStr(s.digest) || !isStr(s.signature) || !isStr(s.keyId) || !isStr(s.signedAt) || !isStr(s.instanceId)) errors.push(`Record ${r.id}: its seal is not valid.`);
      else if (!isObj(r.result)) errors.push(`Record ${r.id}: it is sealed but has no result.`);
    }
  }

  // ---- memberships: grants are a list, and the account and organisation exist ----
  const accountIds = new Set(accounts.map((a) => a.id as string));
  const orgIds = new Set(orgs.map((o) => o.id as string));
  for (const m of memberships) {
    if (!isStr(m.accountId) || !accountIds.has(m.accountId)) errors.push(`Membership ${m.id}: its account does not exist.`);
    if (!isStr(m.orgId) || !orgIds.has(m.orgId)) errors.push(`Membership ${m.id}: its organisation does not exist.`);
    if (!Array.isArray(m.grants)) { errors.push(`Membership ${m.id}: "grants" is missing or not a list.`); continue; }
    m.grants.forEach((g: unknown, i: number) => {
      if (!isObj(g) || !isStr(g.role) || !isStr(g.status) || !GRANT_STATUSES.has(g.status)) errors.push(`Membership ${m.id}: grant ${i + 1} is not valid.`);
    });
  }

  // ---- audit: whole numbers that only increase ----
  let lastSeq = 0;
  audit.forEach((e, i) => {
    if (!isCount(e.seq) || e.seq <= lastSeq) { errors.push(`Audit entry ${i + 1}: number ${JSON.stringify(e.seq)} does not follow ${lastSeq}.`); return; }
    lastSeq = e.seq;
    if (!isStr(e.at) || !isStr(e.action)) errors.push(`Audit entry ${e.seq}: "at" or "action" is not text.`);
    if (!isObj(e.target) || !isObj(e.params) || !isObj(e.scope)) errors.push(`Audit entry ${e.seq}: target, params or scope is missing.`);
    if (e.actor !== null) {
      const a = e.actor;
      if (!isObj(a) || !isStr(a.accountId) || !isStr(a.name) || !isStr(a.orgId) || !isStr(a.orgName) || !Array.isArray(a.roles)) errors.push(`Audit entry ${e.seq}: the actor record is not valid.`);
    }
  });
  if (errors.length) return errors;

  // ---- counters never behind an ID in use ----
  const counters = d.counters as Record<string, number>;
  for (const [prefix, coll] of ID_COLLECTIONS) {
    let max = 0;
    for (const item of d[coll] as { id: string }[]) {
      const p = parseId(item.id);
      if (!p || p.prefix !== prefix) errors.push(`${coll}: "${item.id}" is not a ${prefix} ID.`);
      else if (p.n > max) max = p.n;
    }
    const counter = counters[prefix] ?? 0;
    if (counter < max) errors.push(`Counter ${prefix} is ${counter} but ${prefix}-${max} exists.`);
  }
  if ((counters.AUD ?? 0) < lastSeq) errors.push(`Counter AUD is ${counters.AUD ?? 0} but audit entry ${lastSeq} exists.`);

  // ---- checklist layers: shape, then per-layer line and question counters ----
  const layers = d.checklistLayers as Rec[];
  const contentsOf = (layer: Rec): ChecklistContent[] => [layer.draft as ChecklistContent, ...(layer.versions as ChecklistContent[])];
  let layersOk = true;
  for (const layer of layers) {
    const okShape = isObj(layer.draft) && Array.isArray(layer.versions) &&
      contentsOf(layer).every((c) => isObj(c) && Array.isArray(c.lines) && Array.isArray(c.questions) &&
        c.lines.every((l) => isObj(l) && isStr((l as unknown as Rec).key)) && c.questions.every((q) => isObj(q) && isStr((q as unknown as Rec).key)));
    if (!okShape) { errors.push(`Checklist ${layer.id}: its lines or questions are not valid.`); layersOk = false; }
    else if (!isCount(layer.nextLineNo) || !isCount(layer.nextQuestionNo)) { errors.push(`Checklist ${layer.id}: its line or question counter is not a whole number.`); layersOk = false; }
  }
  if (layersOk) {
    for (const layer of layers) {
      let maxLine = 0, maxQ = 0;
      for (const c of contentsOf(layer)) {
        for (const l of c.lines) maxLine = Math.max(maxLine, Number(l.key.split("-")[1]) || 0);
        for (const q of c.questions) maxQ = Math.max(maxQ, Number(q.key.split("-")[1]) || 0);
      }
      if ((layer.nextLineNo as number) <= maxLine) errors.push(`Checklist ${layer.id}: nextLineNo ${String(layer.nextLineNo)} is not above line ${maxLine}.`);
      if ((layer.nextQuestionNo as number) <= maxQ) errors.push(`Checklist ${layer.id}: nextQuestionNo ${String(layer.nextQuestionNo)} is not above question ${maxQ}.`);
    }

    // ---- checklist conditions: every line of every layer and version, with the questions it may refer to ----
    const checkCondition = opts.validateCondition ?? validateCondition;
    const platform = layers.find((l) => l.kind === "platform");
    for (const layer of layers) {
      const known = new Set<string>();
      for (const src of platform && platform !== layer ? [platform, layer] : [layer]) {
        for (const c of contentsOf(src)) for (const q of c.questions) known.add(`${src.id}:${q.key}`);
      }
      for (const c of contentsOf(layer)) {
        for (const line of c.lines) {
          for (const msg of checkCondition(line.condition, { knownQuestions: known })) {
            errors.push(`Checklist ${layer.id} line ${line.key}: ${msg}`);
          }
        }
      }
    }
  }

  if (!isStr((d.meta as Rec).instanceId) || !UUID_RE.test((d.meta as Rec).instanceId as string)) errors.push(`"meta.instanceId" is not a UUID.`);
  return errors;
}
