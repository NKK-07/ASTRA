import "server-only";
import { isISODate } from "../core/dates";
import { SEAL_ISSUER, type CanonicalRecordV2, type Seal } from "../core/seal";
import { validateRule, type AllocRequestInput, type RuleInput } from "../core/scheduler";

// Strict parsers for request bodies. Each returns null when anything is off; extra properties are ignored.

const HEX64 = /^[0-9a-f]{64}$/;
type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const str = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const text = (v: unknown, max = 2000): v is string => typeof v === "string" && v.length <= max;
const num = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const time = (v: unknown): v is string => str(v, 40) && !Number.isNaN(Date.parse(v));

const OUTCOMES = ["passed", "failed", "not_conducted", "partial"] as const;

export function parseCanonicalV2(x: unknown): CanonicalRecordV2 | null {
  if (!isObj(x) || x.v !== 2 || x.issuer !== SEAL_ISSUER) return null;
  for (const k of ["instanceId", "id", "applicationId", "firmId", "facilityId", "productId", "testId"]) if (!str(x[k])) return null;
  if (!str(x.date, 10) || !isISODate(x.date)) return null;

  const n = x.names;
  if (!isObj(n) || !str(n.firm) || !str(n.facility) || !str(n.product) || !str(n.test)) return null;

  if (x.acceptanceCriterion !== null && !text(x.acceptanceCriterion)) return null;

  const r = x.result;
  if (!isObj(r) || !OUTCOMES.includes(r.outcome as (typeof OUTCOMES)[number]) || !text(r.remarks)) return null;
  if (r.notConductedReason !== null && !text(r.notConductedReason)) return null;

  if (!Array.isArray(x.files) || x.files.length < 1 || x.files.length > 200) return null;
  const files: CanonicalRecordV2["files"] = [];
  for (const f of x.files) {
    if (!isObj(f) || !str(f.name, 255) || !num(f.size, 0, Number.MAX_SAFE_INTEGER) || !Number.isInteger(f.size)) return null;
    if (typeof f.sha256 !== "string" || !HEX64.test(f.sha256) || !str(f.kind) || (f.side !== "facility" && f.side !== "firm")) return null;
    files.push({ name: f.name, size: f.size, sha256: f.sha256, kind: f.kind, side: f.side });
  }

  if (!Array.isArray(x.signoffs) || x.signoffs.length < 1 || x.signoffs.length > 20) return null;
  const signoffs: CanonicalRecordV2["signoffs"] = [];
  for (const s of x.signoffs) {
    if (!isObj(s) || !str(s.role) || !str(s.accountId) || !str(s.name) || !time(s.at)) return null;
    signoffs.push({ role: s.role, accountId: s.accountId, name: s.name, at: s.at });
  }

  return {
    v: 2, issuer: SEAL_ISSUER,
    instanceId: x.instanceId as string, id: x.id as string, applicationId: x.applicationId as string, firmId: x.firmId as string,
    facilityId: x.facilityId as string, productId: x.productId as string, testId: x.testId as string, date: x.date,
    names: { firm: n.firm, facility: n.facility, product: n.product, test: n.test },
    acceptanceCriterion: x.acceptanceCriterion as string | null,
    result: { outcome: r.outcome as CanonicalRecordV2["result"]["outcome"], remarks: r.remarks, notConductedReason: r.notConductedReason as string | null },
    files, signoffs
  };
}

export function parseSeal(x: unknown): Seal | null {
  if (!isObj(x)) return null;
  if (typeof x.digest !== "string" || !HEX64.test(x.digest)) return null;
  if (!str(x.signature, 200) || !str(x.keyId, 64) || !time(x.signedAt) || !str(x.instanceId)) return null;
  if (x.alg !== "Ed25519" || x.payloadVersion !== 2 || typeof x.dev !== "boolean") return null;
  // Only the known fields are kept: a posted public key, for example, is dropped here and never reaches verification.
  return { digest: x.digest, signature: x.signature, keyId: x.keyId, signedAt: x.signedAt, instanceId: x.instanceId, alg: "Ed25519", payloadVersion: 2, dev: x.dev };
}

export const MAX_ALLOCATE_REQUESTS = 500;

export interface AllocateInput {
  window: { days: string[]; dayHours: number };
  requests: AllocRequestInput[];
  rule: RuleInput;
  asOf: string;
  excluded: string[];
}

export function parseAllocateInput(x: unknown): AllocateInput | null {
  if (!isObj(x)) return null;
  const w = x.window;
  if (!isObj(w) || !Array.isArray(w.days) || w.days.length < 1 || w.days.length > 31) return null;
  if (!w.days.every((d) => typeof d === "string" && isISODate(d)) || !num(w.dayHours, 1, 24)) return null;
  if (new Set(w.days as string[]).size !== w.days.length) return null; // a day listed twice would double the room

  if (!Array.isArray(x.requests) || x.requests.length > MAX_ALLOCATE_REQUESTS) return null;
  const requests: AllocRequestInput[] = [];
  const seenIds = new Set<string>();
  for (const r of x.requests) {
    if (isObj(r) && typeof r.id === "string") { if (seenIds.has(r.id)) return null; seenIds.add(r.id); } // duplicate request ids are refused
    if (!isObj(r) || !str(r.id) || !str(r.firmId) || !num(r.trialHours, 0.01, 24) || !num(r.setupHours, 0, 24) || !time(r.createdAt)) return null;
    const b = r.batch;
    if (!isObj(b) || !str(b.family) || !str(b.calibre) || !str(b.instrumentation) || !str(b.safetyTemplate)) return null;
    const f = r.factors;
    if (!isObj(f) || typeof f.milestoneAccepted !== "boolean" || typeof f.funded !== "boolean" || typeof f.firstTime !== "boolean" || typeof f.retest !== "boolean") return null;
    if (typeof f.waitingSince !== "string" || !isISODate(f.waitingSince)) return null;
    requests.push({
      id: r.id, firmId: r.firmId, trialHours: r.trialHours, setupHours: r.setupHours,
      batch: { family: b.family, calibre: b.calibre, instrumentation: b.instrumentation, safetyTemplate: b.safetyTemplate },
      factors: { milestoneAccepted: f.milestoneAccepted, funded: f.funded, firstTime: f.firstTime, retest: f.retest, waitingSince: f.waitingSince },
      createdAt: new Date(r.createdAt).toISOString() // one format, so the tie-break compares times and not spellings
    });
  }

  const ru = x.rule;
  if (!isObj(ru) || !isObj(ru.weights)) return null;
  const rule = {
    version: ru.version, perFirmCap: ru.perFirmCap, batching: ru.batching,
    weights: {
      milestone: ru.weights.milestone, waitingMax: ru.weights.waitingMax, waitingDaysPerPoint: ru.weights.waitingDaysPerPoint,
      funded: ru.weights.funded, firstTime: ru.weights.firstTime, retest: ru.weights.retest
    }
  } as RuleInput;
  if (validateRule(rule).length > 0) return null;

  if (typeof x.asOf !== "string" || !isISODate(x.asOf)) return null;
  const excluded = x.excluded === undefined ? [] : x.excluded;
  if (!Array.isArray(excluded) || excluded.length > MAX_ALLOCATE_REQUESTS || !excluded.every((e) => str(e))) return null;

  return { window: { days: w.days as string[], dayHours: w.dayHours }, requests, rule, asOf: x.asOf, excluded: excluded as string[] };
}
