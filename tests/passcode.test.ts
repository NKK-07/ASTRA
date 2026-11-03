import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INSECURE_CONTEXT_MESSAGE, PASSCODE_ITERATIONS, PasscodeUnavailableError, cryptoAvailable, fromBase64, hashPasscode,
  passcodeProblem, passcodeRecordProblem, toBase64, verifyPasscode
} from "@/lib/core/passcode";

afterEach(() => vi.unstubAllGlobals());

describe("passcodes", () => {
  it("uses 600,000 iterations by default and stores salt and hash as base64", async () => {
    expect(PASSCODE_ITERATIONS).toBe(600_000);
    const h = await hashPasscode("a long passcode");
    expect(h.algo).toBe("PBKDF2-SHA256");
    expect(h.iterations).toBe(600_000);
    expect(fromBase64(h.saltB64)).toHaveLength(16);
    expect(fromBase64(h.hashB64)).toHaveLength(32);
    expect(JSON.stringify(h)).not.toContain("a long passcode");
  });

  it("verifies the right passcode and refuses a wrong one", async () => {
    const h = await hashPasscode("correct horse", 1000);
    expect(await verifyPasscode("correct horse", h)).toBe(true);
    expect(await verifyPasscode("correct horsf", h)).toBe(false);
    expect(await verifyPasscode("", h)).toBe(false);
  });

  it("salts every hash differently", async () => {
    const a = await hashPasscode("same passcode", 1000);
    const b = await hashPasscode("same passcode", 1000);
    expect(a.saltB64).not.toBe(b.saltB64);
    expect(a.hashB64).not.toBe(b.hashB64);
  });

  it("refuses records whose iteration count is outside 1,000 to 2,000,000", async () => {
    const h = await hashPasscode("correct horse", 1000);
    expect(await verifyPasscode("correct horse", { ...h, iterations: 999 })).toBe(false);
    expect(await verifyPasscode("correct horse", { ...h, iterations: 1e9 })).toBe(false);
    expect(await verifyPasscode("correct horse", { ...h, iterations: 2_000_001 })).toBe(false);
    await expect(hashPasscode("x".repeat(8), 10)).rejects.toThrow(RangeError);
    await expect(hashPasscode("x".repeat(8), 1e9)).rejects.toThrow(RangeError);
  });

  it("validates the shape of a stored record", async () => {
    const h = await hashPasscode("correct horse", 1000);
    expect(passcodeRecordProblem(h)).toBeNull();
    expect(passcodeRecordProblem({ ...h, algo: "MD5" })).not.toBeNull();
    expect(passcodeRecordProblem({ ...h, saltB64: "AA==" })).not.toBeNull();
    expect(passcodeRecordProblem({ ...h, hashB64: "!!!" })).not.toBeNull();
    expect(passcodeRecordProblem(null)).not.toBeNull();
  });

  it("requires at least 8 characters", () => {
    expect(passcodeProblem("1234567")).not.toBeNull();
    expect(passcodeProblem("12345678")).toBeNull();
  });

  it("round-trips base64 for large inputs", () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it("gives a clear message instead of a crash when WebCrypto is unavailable (plain http)", async () => {
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) }); // no subtle
    expect(cryptoAvailable()).toBe(false);
    await expect(hashPasscode("long enough")).rejects.toThrow(PasscodeUnavailableError);
    await expect(hashPasscode("long enough")).rejects.toThrow(INSECURE_CONTEXT_MESSAGE);
    const record = { algo: "PBKDF2-SHA256" as const, iterations: 1000, saltB64: toBase64(new Uint8Array(16)), hashB64: toBase64(new Uint8Array(32)) };
    await expect(verifyPasscode("long enough", record)).rejects.toThrow(INSECURE_CONTEXT_MESSAGE);
  });
});
