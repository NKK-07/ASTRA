// Canonical trial record v2 and the signed seal payload. Pure: the same functions run in the browser and on the server,
// so both compute byte-identical strings. See docs/plan.md sections 2.6 and 3.7.
import { sha256Hex } from "./sha256";

export const SEAL_ISSUER = "AstraTest Bharat prototype";

export type CanonicalOutcome = "passed" | "failed" | "not_conducted" | "partial";

export interface CanonicalRecordV2 {
  v: 2;
  issuer: typeof SEAL_ISSUER;
  instanceId: string;
  id: string;
  applicationId: string;
  firmId: string;
  facilityId: string;
  productId: string;
  testId: string;
  date: string;
  names: { firm: string; facility: string; product: string; test: string };
  acceptanceCriterion: string | null;
  result: { outcome: CanonicalOutcome; remarks: string; notConductedReason: string | null };
  files: { name: string; size: number; sha256: string; kind: string; side: "facility" | "firm" }[];
  signoffs: { role: string; accountId: string; name: string; at: string }[];
}

export interface Seal {
  digest: string;
  signature: string;
  keyId: string;
  signedAt: string;
  instanceId: string;
  alg: "Ed25519";
  payloadVersion: 2;
  dev: boolean;
}

/**
 * `dev_key` is an addition to the plan's vocabulary (review S6): the seal names the public development key on a
 * production deployment. Anyone can forge such a seal, so the screen must show it as "not trustworthy", never as valid.
 */
export type VerifyStatus = "valid" | "tampered" | "unknown_key" | "revoked_key" | "outside_validity" | "bad_signature" | "dev_key";

/** The only verdict a screen may present as a good result. Every other status, including `dev_key`, is "not trustworthy". */
export const isTrustworthy = (status: VerifyStatus): boolean => status === "valid";

export interface VerifyResult {
  status: VerifyStatus;
  recomputedDigest: string;
  keyId: string;
  signedAt: string;
  instanceId: string;
  dev: boolean | null; // from the registry key; null when the key is unknown
  checkedAt: string;
}

/** The exact bytes that are hashed. Field order is fixed here, whatever the order of the input object. */
export function canonicalString(c: CanonicalRecordV2): string {
  return JSON.stringify({
    v: 2,
    issuer: SEAL_ISSUER,
    instanceId: c.instanceId,
    id: c.id,
    applicationId: c.applicationId,
    firmId: c.firmId,
    facilityId: c.facilityId,
    productId: c.productId,
    testId: c.testId,
    date: c.date,
    names: { firm: c.names.firm, facility: c.names.facility, product: c.names.product, test: c.names.test },
    acceptanceCriterion: c.acceptanceCriterion ?? null,
    result: { outcome: c.result.outcome, remarks: c.result.remarks, notConductedReason: c.result.notConductedReason ?? null },
    files: c.files.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256, kind: f.kind, side: f.side })),
    signoffs: c.signoffs.map((s) => ({ role: s.role, accountId: s.accountId, name: s.name, at: s.at }))
  });
}

export const recordDigest = (c: CanonicalRecordV2): Promise<string> => sha256Hex(canonicalString(c));

/** What the platform key signs. It binds the digest to the key, the signing time and the instance. */
export function sealPayload(digest: string, keyId: string, signedAt: string, instanceId: string): string {
  return `astratest-seal-v2\n${digest}\n${keyId}\n${signedAt}\n${instanceId}`;
}
