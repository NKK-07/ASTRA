import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalString, isTrustworthy, recordDigest, sealPayload, type CanonicalRecordV2, type Seal } from "@/lib/core/seal";
import { sha256Hex } from "@/lib/core/sha256";
import { __resetKeysForTests, currentKey, signPayload, verifyPayload } from "@/lib/server/keys";
import { parseRegistryEnv, registry, sealingEnabled } from "@/lib/server/registry";
import { SealingNotConfiguredError, sealCanonical, verifySeal } from "@/lib/server/sealService";
import { parseAllocateInput, parseCanonicalV2, parseSeal } from "@/lib/server/validate";

const SECRET = "test-secret-with-more-than-thirty-two-characters";

function record(over: Partial<CanonicalRecordV2> = {}): CanonicalRecordV2 {
  return {
    v: 2,
    issuer: "AstraTest Bharat prototype",
    instanceId: "11111111-2222-4333-8444-555555555555",
    id: "REC-0001",
    applicationId: "APP-0001",
    firmId: "ORG-0002",
    facilityId: "ORG-0003",
    productId: "PRD-0001",
    testId: "TST-0001",
    date: "2027-01-02",
    names: { firm: "Test Firm", facility: "Test Facility", product: "Test Product", test: "Test A" },
    acceptanceCriterion: "Within limits",
    result: { outcome: "passed", remarks: "ok", notConductedReason: null },
    files: [{ name: "data.csv", size: 12, sha256: "a".repeat(64), kind: "Instrument data", side: "facility" }],
    signoffs: [{ role: "range_officer", accountId: "ACC-0004", name: "Tester", at: "2027-01-02T05:00:00.000Z" }],
    ...over
  };
}

/** Builds a seal signed with an arbitrary Ed25519 key (a "foreign" or retired key). */
function foreignSeal(c: CanonicalRecordV2, digest: string, opts: { keyId: string; signedAt?: string; priv: ReturnType<typeof generateKeyPairSync>["privateKey"] }): Seal {
  const signedAt = opts.signedAt ?? "2026-12-01T00:00:00.000Z";
  const signature = sign(null, Buffer.from(sealPayload(digest, opts.keyId, signedAt, c.instanceId)), opts.priv).toString("base64");
  return { digest, signature, keyId: opts.keyId, signedAt, instanceId: c.instanceId, alg: "Ed25519", payloadVersion: 2, dev: false };
}
const rawPublic = (pub: ReturnType<typeof generateKeyPairSync>["publicKey"]) => (pub.export({ format: "der", type: "spki" }) as Buffer).subarray(12).toString("base64");

beforeEach(() => {
  vi.unstubAllEnvs();
  __resetKeysForTests();
  vi.stubEnv("SEAL_SECRET", SECRET);
  vi.stubEnv("SEAL_KEY_VALID_FROM", "2020-01-01T00:00:00Z");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("SEAL_KEY_REGISTRY", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  __resetKeysForTests();
});

describe("canonical record v2", () => {
  it("has a fixed field order whatever the input order", () => {
    const c = record();
    const shuffled = { signoffs: c.signoffs, files: c.files, result: c.result, names: c.names, date: c.date, testId: c.testId, productId: c.productId,
      facilityId: c.facilityId, firmId: c.firmId, applicationId: c.applicationId, id: c.id, instanceId: c.instanceId, issuer: c.issuer, v: c.v,
      acceptanceCriterion: c.acceptanceCriterion } as CanonicalRecordV2;
    expect(canonicalString(shuffled)).toBe(canonicalString(c));
    expect(Object.keys(JSON.parse(canonicalString(c)))).toEqual(
      ["v", "issuer", "instanceId", "id", "applicationId", "firmId", "facilityId", "productId", "testId", "date", "names", "acceptanceCriterion", "result", "files", "signoffs"]
    );
  });
  it("changes its digest when the result changes", async () => {
    const a = await recordDigest(record());
    const b = await recordDigest(record({ result: { outcome: "failed", remarks: "ok", notConductedReason: null } }));
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex(canonicalString(record()))).toBe(a);
  });
  it("puts the instance id in the payload", () => {
    expect(sealPayload("d", "k", "t", "i")).toBe("astratest-seal-v2\nd\nk\nt\ni");
    expect(sealPayload("d", "k", "t", "i1")).not.toBe(sealPayload("d", "k", "t", "i2"));
  });
});

describe("sealing and verifying", () => {
  it("verifies a fresh seal as valid and reports the registry key", async () => {
    const c = record();
    const seal = await sealCanonical(c);
    expect(seal).toMatchObject({ alg: "Ed25519", payloadVersion: 2, instanceId: c.instanceId, dev: false, keyId: currentKey().keyId });
    const res = await verifySeal(c, seal);
    expect(res.status).toBe("valid");
    expect(res.dev).toBe(false);
    expect(res.recomputedDigest).toBe(seal.digest);
  });

  it("writes one structured log line per seal and per verify", async () => {
    const log = vi.mocked(console.log);
    const c = record();
    const seal = await sealCanonical(c);
    await verifySeal(c, seal);
    expect(log).toHaveBeenCalledTimes(2);
    const first = JSON.parse(log.mock.calls[0][0] as string);
    const second = JSON.parse(log.mock.calls[1][0] as string);
    expect(first).toMatchObject({ evt: "seal", recordId: "REC-0001", instanceId: c.instanceId, keyId: seal.keyId, digest: seal.digest, status: "sealed" });
    expect(second).toMatchObject({ evt: "verify", status: "valid" });
    expect(typeof first.at).toBe("string");
  });

  it("flags a changed byte of a file name as tampered", async () => {
    const c = record();
    const seal = await sealCanonical(c);
    const changed = record({ files: [{ ...c.files[0], name: "data.csw" }] });
    expect((await verifySeal(changed, seal)).status).toBe("tampered");
  });

  it("flags a changed result as tampered", async () => {
    const c = record();
    const seal = await sealCanonical(c);
    expect((await verifySeal(record({ result: { ...c.result, remarks: "ok!" } }), seal)).status).toBe("tampered");
  });

  it("does NOT verify a record signed with a foreign key that reuses the platform key id", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const { privateKey } = generateKeyPairSync("ed25519");
    const forged = foreignSeal(c, digest, { keyId: currentKey().keyId, priv: privateKey });
    expect((await verifySeal(c, forged)).status).toBe("bad_signature");
  });

  it("does NOT verify a seal that carries its own made-up key id", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const { privateKey } = generateKeyPairSync("ed25519");
    const forged = foreignSeal(c, digest, { keyId: "madeupkey000", priv: privateKey });
    expect((await verifySeal(c, forged)).status).toBe("unknown_key");
    // a public key smuggled into the seal object changes nothing
    const withKey = { ...forged, publicKey: "AAAA" } as unknown as Seal;
    expect((await verifySeal(c, withKey)).status).toBe("unknown_key");
  });

  it("does NOT verify a seal made under another secret once the secret changed", async () => {
    const c = record();
    const seal = await sealCanonical(c);
    vi.stubEnv("SEAL_SECRET", "another-secret-that-is-also-longer-than-32-chars");
    __resetKeysForTests();
    expect((await verifySeal(c, seal)).status).toBe("unknown_key");
  });

  it("flags an edited signedAt as bad_signature", async () => {
    const c = record();
    const seal = await sealCanonical(c, new Date("2026-12-01T00:00:00Z"));
    const edited = { ...seal, signedAt: "2026-12-02T00:00:00.000Z" };
    expect((await verifySeal(c, edited)).status).toBe("bad_signature");
  });

  it("includes the instance id in the signature", async () => {
    const c = record();
    const seal = await sealCanonical(c);
    // seal edited to claim another instance, record unchanged: the signed payload no longer matches
    expect((await verifySeal(c, { ...seal, instanceId: "other-instance" })).status).toBe("bad_signature");
    // seal moved to a record of another instance: the digest differs
    const moved = record({ instanceId: "99999999-2222-4333-8444-555555555555" });
    expect((await verifySeal(moved, seal)).status).not.toBe("valid");
    expect((await verifySeal(moved, seal)).status).toBe("tampered");
  });

  it("reports a revoked registry key, and a non-revoked copy of the same key as valid", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const entry = { keyId: "retired-0001", publicKey: rawPublic(publicKey), validFrom: "2020-01-01T00:00:00Z", validTo: null, revoked: false, dev: false };
    const seal = foreignSeal(c, digest, { keyId: "retired-0001", priv: privateKey });

    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([entry]));
    expect((await verifySeal(c, seal)).status).toBe("valid");

    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ ...entry, revoked: true }]));
    expect((await verifySeal(c, seal)).status).toBe("revoked_key");
  });

  it("reports outside_validity before validFrom and after validTo", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const base = { keyId: "retired-0002", publicKey: rawPublic(publicKey), revoked: false, dev: false };
    const seal = foreignSeal(c, digest, { keyId: "retired-0002", priv: privateKey, signedAt: "2026-06-01T00:00:00.000Z" });

    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ ...base, validFrom: "2026-01-01T00:00:00Z", validTo: "2026-12-31T00:00:00Z" }]));
    expect((await verifySeal(c, seal)).status).toBe("valid");

    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ ...base, validFrom: "2026-07-01T00:00:00Z", validTo: null }]));
    expect((await verifySeal(c, seal)).status).toBe("outside_validity");

    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ ...base, validFrom: "2026-01-01T00:00:00Z", validTo: "2026-06-01T00:00:00Z" }]));
    expect((await verifySeal(c, seal)).status).toBe("outside_validity"); // validTo is exclusive
  });

  it("reports outside_validity for the platform key signed before SEAL_KEY_VALID_FROM", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const signedAt = "2026-03-01T00:00:00.000Z";
    const { signature, keyId } = signPayload(sealPayload(digest, currentKey().keyId, signedAt, c.instanceId));
    const seal: Seal = { digest, signature, keyId, signedAt, instanceId: c.instanceId, alg: "Ed25519", payloadVersion: 2, dev: false };
    expect((await verifySeal(c, seal)).status).toBe("valid");
    vi.stubEnv("SEAL_KEY_VALID_FROM", "2026-04-01T00:00:00Z");
    expect((await verifySeal(c, seal)).status).toBe("outside_validity");
  });
});

describe("keys and the production gate", () => {
  it("uses the development key when SEAL_SECRET is unset", () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    expect(currentKey().dev).toBe(true);
    expect(registry()[0].dev).toBe(true);
  });
  it("uses the development key for a 31-character secret and a real key for 32", () => {
    vi.stubEnv("SEAL_SECRET", "x".repeat(31));
    __resetKeysForTests();
    const dev = currentKey();
    expect(dev.dev).toBe(true);
    vi.stubEnv("SEAL_SECRET", "x".repeat(32));
    __resetKeysForTests();
    const real = currentKey();
    expect(real.dev).toBe(false);
    expect(real.keyId).not.toBe(dev.keyId);
  });
  it("derives the same key from the same secret", () => {
    const a = currentKey().publicKey;
    __resetKeysForTests();
    expect(currentKey().publicKey).toBe(a);
  });
  it("closes sealing in production with the development key, but not with a real secret", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("SEAL_SECRET", "short");
    __resetKeysForTests();
    expect(sealingEnabled()).toBe(false);
    await expect(sealCanonical(record())).rejects.toBeInstanceOf(SealingNotConfiguredError);
    vi.stubEnv("SEAL_SECRET", SECRET);
    __resetKeysForTests();
    expect(sealingEnabled()).toBe(true);
    await expect(sealCanonical(record())).resolves.toMatchObject({ dev: false });
  });
  it("closes sealing when NODE_ENV is production on any host, unless ALLOW_DEV_SEAL=1 (S7)", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    vi.stubEnv("NODE_ENV", "production");
    expect(sealingEnabled()).toBe(false);
    await expect(sealCanonical(record())).rejects.toBeInstanceOf(SealingNotConfiguredError);
    vi.stubEnv("ALLOW_DEV_SEAL", "1");
    expect(sealingEnabled()).toBe(true);
    await expect(sealCanonical(record())).resolves.toMatchObject({ dev: true });
    // ALLOW_DEV_SEAL never opens a Vercel production deployment
    vi.stubEnv("VERCEL_ENV", "production");
    expect(sealingEnabled()).toBe(false);
    // a real secret is fine everywhere
    vi.stubEnv("SEAL_SECRET", SECRET);
    __resetKeysForTests();
    vi.stubEnv("ALLOW_DEV_SEAL", "");
    expect(sealingEnabled()).toBe(true);
  });
  it("keeps sealing open locally and in preview with the development key", () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    expect(sealingEnabled()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(sealingEnabled()).toBe(true);
  });
  it("reports a dev-key seal as dev_key (not valid) in production, by either gate (S6, S7)", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    const c = record();
    const seal = await sealCanonical(c);
    expect(seal.dev).toBe(true);
    expect((await verifySeal(c, seal)).status).toBe("valid"); // outside production it is a labelled development seal
    vi.stubEnv("VERCEL_ENV", "production");
    const res = await verifySeal(c, seal);
    expect(res).toMatchObject({ status: "dev_key", dev: true });
    expect(isTrustworthy(res.status)).toBe(false);
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "production");
    expect((await verifySeal(c, seal)).status).toBe("dev_key");
    // a real-secret deployment with the old dev key still in the registry does not trust it either
    vi.stubEnv("SEAL_SECRET", SECRET);
    __resetKeysForTests();
    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ keyId: seal.keyId, publicKey: rawPublic(generateKeyPairSync("ed25519").publicKey), validFrom: "2020-01-01T00:00:00Z", revoked: false, dev: true }]));
    expect((await verifySeal(c, seal)).status).toBe("dev_key");
  });
  it("isTrustworthy is true only for valid", () => {
    for (const s of ["tampered", "unknown_key", "revoked_key", "outside_validity", "bad_signature", "dev_key"] as const) expect(isTrustworthy(s)).toBe(false);
    expect(isTrustworthy("valid")).toBe(true);
  });
  it("lists the current key first and parses retired keys from the environment", () => {
    expect(registry()).toHaveLength(1);
    const { publicKey } = generateKeyPairSync("ed25519");
    vi.stubEnv("SEAL_KEY_REGISTRY", JSON.stringify([{ keyId: "old-1", publicKey: rawPublic(publicKey), validFrom: "2020-01-01T00:00:00Z", validTo: "2026-01-01T00:00:00Z", revoked: false }]));
    const r = registry();
    expect(r.map((k) => k.keyId)).toEqual([currentKey().keyId, "old-1"]);
    expect(r[1]).toMatchObject({ validTo: "2026-01-01T00:00:00Z", revoked: false, dev: false });
  });
  it("ignores malformed registry environment values", () => {
    expect(parseRegistryEnv(undefined)).toEqual([]);
    expect(parseRegistryEnv("not json")).toEqual([]);
    expect(parseRegistryEnv('{"a":1}')).toEqual([]);
    expect(parseRegistryEnv('[{"keyId":"x","publicKey":"AAAA","validFrom":"2020-01-01"}]')).toEqual([]);
  });
  it("verifyPayload rejects malformed keys and signatures without throwing", () => {
    const { signature, publicKey } = signPayload("hello");
    expect(verifyPayload(publicKey, "hello", signature)).toBe(true);
    expect(verifyPayload(publicKey, "hellO", signature)).toBe(false);
    expect(verifyPayload("AAAA", "hello", signature)).toBe(false);
    expect(verifyPayload(publicKey, "hello", "!!")).toBe(false);
  });
});

describe("request parsing", () => {
  it("accepts a valid record and drops extra properties", () => {
    const parsed = parseCanonicalV2({ ...record(), extra: "x" });
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty("extra");
    expect(canonicalString(parsed as CanonicalRecordV2)).toBe(canonicalString(record()));
  });
  it("rejects bad shapes", () => {
    const bad = (over: object) => parseCanonicalV2({ ...record(), ...over });
    expect(bad({ v: 1 })).toBeNull();
    expect(bad({ issuer: "someone else" })).toBeNull();
    expect(bad({ id: "x".repeat(201) })).toBeNull();
    expect(bad({ date: "2027-02-30" })).toBeNull();
    expect(bad({ files: [] })).toBeNull();
    expect(bad({ files: Array.from({ length: 201 }, () => record().files[0]) })).toBeNull();
    expect(bad({ files: [{ ...record().files[0], sha256: "XYZ" }] })).toBeNull();
    expect(bad({ files: [{ ...record().files[0], side: "other" }] })).toBeNull();
    expect(bad({ signoffs: [] })).toBeNull();
    expect(bad({ signoffs: Array.from({ length: 21 }, () => record().signoffs[0]) })).toBeNull();
    expect(bad({ result: { outcome: "great", remarks: "", notConductedReason: null } })).toBeNull();
    expect(parseCanonicalV2(null)).toBeNull();
    expect(parseCanonicalV2("record")).toBeNull();
  });
  it("parses a seal strictly and keeps only known fields", async () => {
    const seal = await sealCanonical(record());
    const parsed = parseSeal({ ...seal, publicKey: "AAAA" });
    expect(parsed).toEqual(seal);
    expect(parsed).not.toHaveProperty("publicKey");
    expect(parseSeal({ ...seal, digest: "abc" })).toBeNull();
    expect(parseSeal({ ...seal, alg: "RSA" })).toBeNull();
    expect(parseSeal({ ...seal, payloadVersion: 1 })).toBeNull();
    expect(parseSeal({ ...seal, signedAt: "yesterday" })).toBeNull();
    expect(parseSeal({ ...seal, dev: "no" })).toBeNull();
    expect(parseSeal(undefined)).toBeNull();
  });
  it("validates allocation input", () => {
    const ok = {
      window: { days: ["2027-01-01"], dayHours: 8 },
      requests: [{ id: "R1", firmId: "F1", trialHours: 1, setupHours: 1, batch: { family: "a", calibre: "b", instrumentation: "c", safetyTemplate: "d" },
        factors: { milestoneAccepted: false, funded: true, firstTime: false, retest: false, waitingSince: "2026-12-01" }, createdAt: "2026-12-01T00:00:00Z" }],
      rule: { version: 1, perFirmCap: null, batching: true, weights: { milestone: 40, waitingMax: 30, waitingDaysPerPoint: 3, funded: 20, firstTime: 10, retest: 0 } },
      asOf: "2026-12-10"
    };
    expect(parseAllocateInput(ok)).not.toBeNull();
    expect(parseAllocateInput({ ...ok, window: { days: [], dayHours: 8 } })).toBeNull();
    expect(parseAllocateInput({ ...ok, window: { days: ["2027-01-01"], dayHours: 25 } })).toBeNull();
    expect(parseAllocateInput({ ...ok, rule: { ...ok.rule, perFirmCap: 0 } })).toBeNull();
    expect(parseAllocateInput({ ...ok, asOf: "soon" })).toBeNull();
    expect(parseAllocateInput({ ...ok, requests: Array.from({ length: 501 }, () => ok.requests[0]) })).toBeNull();
    expect(parseAllocateInput({ ...ok, requests: [{ ...ok.requests[0], trialHours: -1 }] })).toBeNull();
  });
});
