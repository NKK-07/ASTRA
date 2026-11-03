import "server-only";
import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

// The platform's Ed25519 sealing key is derived from SEAL_SECRET (set it in the host's environment).
// A secret that is unset or shorter than 32 characters is not accepted: a public development key is used instead,
// flagged dev: true. Anyone can derive that key, so seals made with it prove nothing, and production refuses to seal with it.
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export const DEV_SECRET = "astratest-bharat-development-key";
export const MIN_SECRET_LENGTH = 32;

export interface CurrentKey { keyId: string; publicKey: string; dev: boolean; priv: KeyObject }

export const keyIdOf = (rawPublicKey: Buffer) => createHash("sha256").update(rawPublicKey).digest("hex").slice(0, 12);

function derive(secret: string, dev: boolean): CurrentKey {
  const seed = createHash("sha256").update(secret).digest();
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
  const pubRaw = createPublicKey(priv).export({ format: "der", type: "spki" }).subarray(12);
  return { keyId: keyIdOf(pubRaw), publicKey: pubRaw.toString("base64"), dev, priv };
}

// Cached by secret value, so a changed environment is never served a stale key. Tests also reset it explicitly.
let cache: { secret: string; key: CurrentKey } | null = null;

export function currentKey(): CurrentKey {
  const raw = process.env.SEAL_SECRET ?? "";
  const dev = raw.length < MIN_SECRET_LENGTH;
  const secret = dev ? DEV_SECRET : raw;
  if (!cache || cache.secret !== secret) cache = { secret, key: derive(secret, dev) };
  return cache.key;
}

export function __resetKeysForTests(): void {
  cache = null;
}

/** Signs the seal payload with the current platform key. */
export function signPayload(payload: string): { signature: string; publicKey: string; keyId: string; dev: boolean } {
  const k = currentKey();
  return { signature: sign(null, Buffer.from(payload, "utf8"), k.priv).toString("base64"), publicKey: k.publicKey, keyId: k.keyId, dev: k.dev };
}

/** Checks an Ed25519 signature over `payload` against a raw 32-byte public key (base64). Never throws. */
export function verifyPayload(publicKeyB64: string, payload: string, sigB64: string): boolean {
  try {
    const raw = Buffer.from(publicKeyB64, "base64");
    if (raw.length !== 32) return false;
    const pub = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
    return verify(null, Buffer.from(payload, "utf8"), pub, Buffer.from(sigB64, "base64"));
  } catch {
    return false;
  }
}
