import "server-only";
import { recordDigest, sealPayload, type CanonicalRecordV2, type Seal, type VerifyResult, type VerifyStatus } from "../core/seal";
import { currentKey, signPayload, verifyPayload } from "./keys";
import { keyIsTrusted, registry, sealingEnabled } from "./registry";

export class SealingNotConfiguredError extends Error {
  constructor() {
    super("Sealing is not configured: set SEAL_SECRET (at least 32 characters) on the server.");
    this.name = "SealingNotConfiguredError";
  }
}

/** One line per call: the only server-side trace of what the prototype sealed or checked. */
function log(evt: "seal" | "verify", c: CanonicalRecordV2, keyId: string, digest: string, status: string, at: string) {
  console.log(JSON.stringify({ evt, recordId: c.id, instanceId: c.instanceId, keyId, digest, status, at }));
}

/** Signs a canonical record with the current platform key. Throws SealingNotConfiguredError when sealing is closed. */
export async function sealCanonical(c: CanonicalRecordV2, now: Date = new Date()): Promise<Seal> {
  if (!sealingEnabled()) throw new SealingNotConfiguredError();
  const digest = await recordDigest(c);
  const signedAt = now.toISOString();
  const { signature, keyId, dev } = signPayload(sealPayload(digest, currentKey().keyId, signedAt, c.instanceId));
  log("seal", c, keyId, digest, "sealed", signedAt);
  return { digest, signature, keyId, signedAt, instanceId: c.instanceId, alg: "Ed25519", payloadVersion: 2, dev };
}

/**
 * Verification ladder. The first failing rung decides; the request's own claims about keys are never trusted.
 *
 *   seal.keyId not in the registry             -> unknown_key
 *   registry key revoked                       -> revoked_key
 *   development key in production              -> dev_key (anyone can forge it; never "valid")
 *   signedAt outside [validFrom, validTo)      -> outside_validity
 *   signature over the payload fails against
 *     the REGISTRY public key                  -> bad_signature
 *   recomputed digest != seal.digest, or the
 *     record belongs to another instance       -> tampered
 *   otherwise                                  -> valid
 */
export async function verifySeal(c: CanonicalRecordV2, seal: Seal, now: Date = new Date()): Promise<VerifyResult> {
  const recomputedDigest = await recordDigest(c);
  const checkedAt = now.toISOString();
  const key = registry().find((k) => k.keyId === seal.keyId);

  const status: VerifyStatus = (() => {
    if (!key) return "unknown_key";
    if (key.revoked) return "revoked_key";
    if (!keyIsTrusted(key)) return "dev_key";
    const at = Date.parse(seal.signedAt);
    if (Number.isNaN(at) || at < Date.parse(key.validFrom) || (key.validTo !== null && at >= Date.parse(key.validTo))) return "outside_validity";
    const payload = sealPayload(seal.digest, seal.keyId, seal.signedAt, seal.instanceId);
    if (!verifyPayload(key.publicKey, payload, seal.signature)) return "bad_signature";
    if (recomputedDigest !== seal.digest || c.instanceId !== seal.instanceId) return "tampered";
    return "valid";
  })();

  log("verify", c, seal.keyId, recomputedDigest, status, checkedAt);
  return { status, recomputedDigest, keyId: seal.keyId, signedAt: seal.signedAt, instanceId: seal.instanceId, dev: key ? key.dev : null, checkedAt };
}
