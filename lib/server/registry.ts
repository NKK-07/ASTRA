import "server-only";
import { currentKey } from "./keys";

export { __resetKeysForTests } from "./keys";

/** A public key the platform stands behind. Verification uses only these, never a key sent in a request. */
export interface RegistryKey { keyId: string; publicKey: string; validFrom: string; validTo: string | null; revoked: boolean; dev: boolean }

const DEFAULT_VALID_FROM = "2026-01-01T00:00:00Z";
const validTime = (s: unknown): s is string => typeof s === "string" && s.length <= 40 && !Number.isNaN(Date.parse(s));

/**
 * Parses SEAL_KEY_REGISTRY: a JSON array of retired or additional keys, e.g.
 * [{"keyId":"…","publicKey":"<base64>","validFrom":"…","validTo":"…","revoked":false}].
 * Anything malformed yields [] (or skips the bad entry); it never throws.
 */
export function parseRegistryEnv(raw: string | undefined): RegistryKey[] {
  if (!raw || !raw.trim()) return [];
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const out: RegistryKey[] = [];
  for (const e of data.slice(0, 50)) {
    if (!e || typeof e !== "object") continue;
    const k = e as Record<string, unknown>;
    if (typeof k.keyId !== "string" || !k.keyId || k.keyId.length > 64) continue;
    if (typeof k.publicKey !== "string" || Buffer.from(k.publicKey, "base64").length !== 32) continue;
    if (!validTime(k.validFrom)) continue;
    if (k.validTo !== null && k.validTo !== undefined && !validTime(k.validTo)) continue;
    out.push({
      keyId: k.keyId,
      publicKey: k.publicKey,
      validFrom: k.validFrom,
      validTo: typeof k.validTo === "string" ? k.validTo : null,
      revoked: k.revoked === true,
      dev: k.dev === true
    });
  }
  return out;
}

/** The current key first, then any keys from SEAL_KEY_REGISTRY. Reads process.env on every call. */
export function registry(): RegistryKey[] {
  const cur = currentKey();
  const from = process.env.SEAL_KEY_VALID_FROM;
  const current: RegistryKey = {
    keyId: cur.keyId,
    publicKey: cur.publicKey,
    validFrom: validTime(from) ? from : DEFAULT_VALID_FROM,
    validTo: null,
    revoked: false,
    dev: cur.dev
  };
  const extra = parseRegistryEnv(process.env.SEAL_KEY_REGISTRY).filter((k) => k.keyId !== current.keyId);
  return [current, ...extra];
}

/**
 * True on a production deployment: VERCEL_ENV=production, or NODE_ENV=production on any other host (Docker, Render,
 * a VM running `npm start`). Setting ALLOW_DEV_SEAL=1 opts a local `npm start` out of the NODE_ENV rule; it never
 * opts out of VERCEL_ENV=production.
 */
export function isProduction(): boolean {
  if (process.env.VERCEL_ENV === "production") return true;
  return process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_SEAL !== "1";
}

/** False in production while the key is the public development key: sealing fails closed (review S7). */
export function sealingEnabled(): boolean {
  return !(isProduction() && currentKey().dev);
}

/**
 * Whether a registry key may be believed. A development key is derived from a string in the public source, so in
 * production anyone can forge a signature with it; verification must not call such a seal valid (review S6).
 */
export function keyIsTrusted(key: Pick<RegistryKey, "dev">): boolean {
  return !(key.dev && isProduction());
}
