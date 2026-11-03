// Prototype passcodes: PBKDF2-SHA256 through WebCrypto. Works in the browser and in Node 20+. See docs/plan.md 5.1.
// Pure apart from the crypto calls: nothing here touches storage, and nothing runs at import time.

export const PASSCODE_ITERATIONS = 600_000;
export const PASSCODE_MIN_ITERATIONS = 1_000;
export const PASSCODE_MAX_ITERATIONS = 2_000_000;
export const PASSCODE_MIN_LENGTH = 8;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

export interface PasscodeHash { algo: "PBKDF2-SHA256"; iterations: number; saltB64: string; hashB64: string }

/** Shown when the browser blocks WebCrypto (plain http on a network address). Also used by DbGate. */
export const INSECURE_CONTEXT_MESSAGE = "Open this prototype over HTTPS or on localhost. This browser blocks the encryption it needs on plain http.";

export class PasscodeUnavailableError extends Error {
  constructor(message = INSECURE_CONTEXT_MESSAGE) {
    super(message);
    this.name = "PasscodeUnavailableError";
  }
}

/** True when WebCrypto's subtle interface exists (it is missing outside secure contexts). */
export function cryptoAvailable(): boolean {
  return typeof globalThis.crypto !== "undefined" && !!globalThis.crypto.subtle && typeof globalThis.crypto.getRandomValues === "function";
}

function requireCrypto(): SubtleCrypto {
  if (!cryptoAvailable()) throw new PasscodeUnavailableError();
  return globalThis.crypto.subtle;
}

/** The rule from the plan: at least 8 characters. Returns the message to show, or null when the passcode is acceptable. */
export function passcodeProblem(passcode: string): string | null {
  return passcode.length >= PASSCODE_MIN_LENGTH ? null : `Use at least ${PASSCODE_MIN_LENGTH} characters.`;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function derive(passcode: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const subtle = requireCrypto();
  const key = await subtle.importKey("raw", new TextEncoder().encode(passcode.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, HASH_BYTES * 8);
  return new Uint8Array(bits);
}

/** The iteration count is stored in the record, so tests can use 1,000. */
export async function hashPasscode(passcode: string, iterations: number = PASSCODE_ITERATIONS): Promise<PasscodeHash> {
  if (!Number.isInteger(iterations) || iterations < PASSCODE_MIN_ITERATIONS || iterations > PASSCODE_MAX_ITERATIONS) {
    throw new RangeError(`Iterations must be between ${PASSCODE_MIN_ITERATIONS} and ${PASSCODE_MAX_ITERATIONS}.`);
  }
  requireCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(passcode, salt, iterations);
  return { algo: "PBKDF2-SHA256", iterations, saltB64: toBase64(salt), hashB64: toBase64(hash) };
}

/** Structure check for a record that arrives from outside (a command input or a backup). */
export function passcodeRecordProblem(p: unknown): string | null {
  const r = p as Partial<PasscodeHash> | null;
  if (!r || typeof r !== "object") return "The passcode record is missing.";
  if (r.algo !== "PBKDF2-SHA256") return "The passcode record uses an unknown algorithm.";
  if (!Number.isInteger(r.iterations) || (r.iterations as number) < PASSCODE_MIN_ITERATIONS || (r.iterations as number) > PASSCODE_MAX_ITERATIONS) {
    return "The passcode record has an unusable iteration count.";
  }
  try {
    if (typeof r.saltB64 !== "string" || fromBase64(r.saltB64).length !== SALT_BYTES) return "The passcode record has a bad salt.";
    if (typeof r.hashB64 !== "string" || fromBase64(r.hashB64).length !== HASH_BYTES) return "The passcode record has a bad hash.";
  } catch {
    return "The passcode record is not valid base64.";
  }
  return null;
}

/**
 * Compares a typed passcode with a stored record. Records whose iteration count is outside 1,000 to 2,000,000 are
 * refused (a hostile backup could otherwise hang the tab). Throws PasscodeUnavailableError when WebCrypto is missing.
 */
export async function verifyPasscode(passcode: string, stored: PasscodeHash): Promise<boolean> {
  if (passcodeRecordProblem(stored)) return false;
  const expected = fromBase64(stored.hashB64);
  const actual = await derive(passcode, fromBase64(stored.saltB64), stored.iterations);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ actual[i]; // no early exit
  return diff === 0;
}
