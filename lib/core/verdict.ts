// Verdict copy, the sealed-record export file and its parser (docs/plan.md 2.6 and 3.7). Pure: browser and tests share it.
import { isTrustworthy, type CanonicalOutcome, type CanonicalRecordV2, type Seal, type VerifyResult, type VerifyStatus } from "./seal";

export type VerdictTone = "ok" | "r" | "a";

export interface VerdictCopy {
  word: string;
  sentence: string;
  tone: VerdictTone;
  trustworthy: boolean;
}

/** The verdict table of plan 2.6. Only `valid` is a good result. */
export function verdictCopy(status: VerifyStatus, instanceId: string): VerdictCopy {
  const trustworthy = isTrustworthy(status);
  switch (status) {
    case "valid":
      return { word: "Valid", tone: "ok", trustworthy, sentence: `Unchanged since it was sealed by the AstraTest Bharat prototype (instance ${instanceId.slice(0, 8)}).` };
    case "tampered":
      return { word: "Tampered", tone: "r", trustworthy, sentence: "The record has changed since it was sealed." };
    case "unknown_key":
    case "bad_signature":
      return { word: "Not issued by this platform", tone: "r", trustworthy, sentence: "This seal was not made with a key this platform publishes." };
    case "revoked_key":
    case "outside_validity":
      return { word: "Key not valid at that time", tone: "a", trustworthy, sentence: "The key was not valid when this seal says it was made." };
    case "dev_key":
      return {
        word: "Not trustworthy", tone: "a", trustworthy,
        sentence: "This seal was made with the public development key, which anyone can copy. It does not prove the record is genuine."
      };
  }
}

export const NOT_PROVEN_LABEL = "What this does not prove:";
export const NOT_PROVEN_TEXT = "who entered the contents or sign-offs. In this prototype, records are entered in a browser and anyone can submit one for sealing.";
export const DEV_KEY_NOTE =
  "Sealed with the development key. Its secret is public, so anyone could forge this seal. Once the server has a real SEAL_SECRET, this seal will read 'Not issued by this platform'.";

export const OUTCOME_LABELS: Record<CanonicalOutcome, string> = {
  passed: "Passed", failed: "Failed", not_conducted: "Not conducted", partial: "Partial"
};

// ---------- sealed-record export file ----------

export const SEALED_FORMAT = "astratest-sealed-record";
export const SEALED_FORMAT_VERSION = 1;

export interface SealedRecordFile {
  format: typeof SEALED_FORMAT;
  formatVersion: typeof SEALED_FORMAT_VERSION;
  prototype: true;
  record: CanonicalRecordV2;
  seal: Seal;
}

/** The file a record page offers to download for a QA body or buyer. */
export const buildSealedRecordFile = (record: CanonicalRecordV2, seal: Seal): SealedRecordFile =>
  ({ format: SEALED_FORMAT, formatVersion: SEALED_FORMAT_VERSION, prototype: true, record, seal });

/** `<record id>-<instance 8>-sealed.json` */
export const sealedFileName = (recordId: string, instanceId: string): string => `${recordId}-${instanceId.slice(0, 8)}-sealed.json`;

export const DAMAGED_FILE_MESSAGE = "This file is damaged or is not JSON.";
export const WRONG_FORMAT_MESSAGE = "This is not a sealed record file exported from AstraTest.";
export const UNREACHABLE_MESSAGE = "Could not reach the verification service. Nothing was checked.";

export type ParsedSealedFile = { ok: true; file: SealedRecordFile } | { ok: false; error: string };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === "string";
const strs = (o: Obj, keys: string[]) => keys.every((k) => isStr(o[k]));

/**
 * Light shape check, enough to show the contents safely. The server parses strictly and ignores everything it does
 * not know, so the record is passed on exactly as it was read.
 */
export function parseSealedRecordFile(text: string): ParsedSealedFile {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: DAMAGED_FILE_MESSAGE }; }
  const bad = { ok: false as const, error: WRONG_FORMAT_MESSAGE };
  if (!isObj(raw) || raw.format !== SEALED_FORMAT || raw.formatVersion !== SEALED_FORMAT_VERSION) return bad;
  const r = raw.record;
  const s = raw.seal;
  if (!isObj(r) || r.v !== 2 || !strs(r, ["instanceId", "id", "date"])) return bad;
  if (!isObj(r.names) || !strs(r.names, ["firm", "facility", "product", "test"])) return bad;
  if (!isObj(r.result) || !isStr(r.result.outcome) || !isStr(r.result.remarks)) return bad;
  if (!(r.acceptanceCriterion === null || isStr(r.acceptanceCriterion))) return bad;
  if (!Array.isArray(r.files) || !r.files.every((f) => isObj(f) && strs(f, ["name", "sha256", "kind", "side"]) && typeof f.size === "number")) return bad;
  if (!Array.isArray(r.signoffs) || !r.signoffs.every((x) => isObj(x) && strs(x, ["role", "name", "at"]))) return bad;
  if (!isObj(s) || !strs(s, ["digest", "signature", "keyId", "signedAt", "instanceId"])) return bad;
  return { ok: true, file: raw as unknown as SealedRecordFile };
}

const STATUSES: VerifyStatus[] = ["valid", "tampered", "unknown_key", "revoked_key", "outside_validity", "bad_signature", "dev_key"];

/** True when a server answer has the shape of a VerifyResult. Anything else must never be shown as a verdict. */
export function isVerifyResult(x: unknown): x is VerifyResult {
  return isObj(x) && STATUSES.includes(x.status as VerifyStatus) && strs(x, ["recomputedDigest", "keyId", "signedAt", "instanceId"]);
}

// ---------- checking a file against a record ----------

export interface RecordFileRow { name: string; size: number; sha256: string; kind: string; addedBy?: string; addedAt?: string }

/** The record's file whose fingerprint equals `sha256`, if any. */
export const findMatchingFile = <T extends { sha256: string }>(files: T[], sha256: string): T | null => files.find((f) => f.sha256 === sha256) ?? null;
