import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { POST as sealPOST } from "@/app/api/v1/seal/route";
import { POST as verifyPOST } from "@/app/api/v1/verify/route";
import { POST as allocatePOST } from "@/app/api/v1/allocate/route";
import { GET as keyGET } from "@/app/api/v1/key/route";
import { GET as healthGET } from "@/app/api/v1/health/route";
import { isTrustworthy, recordDigest, sealPayload, type CanonicalRecordV2 } from "@/lib/core/seal";
import { __resetKeysForTests, currentKey } from "@/lib/server/keys";

const SECRET = "route-test-secret-with-more-than-32-characters";

function record(over: Partial<CanonicalRecordV2> = {}): CanonicalRecordV2 {
  return {
    v: 2, issuer: "AstraTest Bharat prototype",
    instanceId: "11111111-2222-4333-8444-555555555555",
    id: "REC-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0003", productId: "PRD-0001", testId: "TST-0001",
    date: "2027-01-02",
    names: { firm: "Test Firm", facility: "Test Facility", product: "Test Product", test: "Test A" },
    acceptanceCriterion: null,
    result: { outcome: "passed", remarks: "ok", notConductedReason: null },
    files: [{ name: "data.csv", size: 12, sha256: "b".repeat(64), kind: "Report", side: "facility" }],
    signoffs: [{ role: "range_officer", accountId: "ACC-0004", name: "Tester", at: "2027-01-02T05:00:00.000Z" }],
    ...over
  };
}

const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/v1/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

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

describe("POST /api/v1/seal and /api/v1/verify", () => {
  it("seals a record and verifies it as valid", async () => {
    const c = record();
    const sealRes = await sealPOST(post("seal", { record: c }));
    expect(sealRes.status).toBe(200);
    const seal = await sealRes.json();
    expect(seal).toMatchObject({ alg: "Ed25519", payloadVersion: 2, instanceId: c.instanceId, dev: false, keyId: currentKey().keyId });
    expect(seal.digest).toBe(await recordDigest(c));

    const verifyRes = await verifyPOST(post("verify", { record: c, seal }));
    expect(verifyRes.status).toBe(200);
    expect(await verifyRes.json()).toMatchObject({ status: "valid", recomputedDigest: seal.digest, dev: false });
  });

  it("reports tampered when the record changed after sealing", async () => {
    const c = record();
    const seal = await (await sealPOST(post("seal", { record: c }))).json();
    const res = await verifyPOST(post("verify", { record: record({ date: "2027-01-03" }), seal }));
    expect((await res.json()).status).toBe("tampered");
  });

  it("ignores a publicKey added to the posted seal (the forged-key bug)", async () => {
    const c = record();
    const digest = await recordDigest(c);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "forged-key-01";
    const signedAt = new Date().toISOString();
    const signature = sign(null, Buffer.from(sealPayload(digest, keyId, signedAt, c.instanceId)), privateKey).toString("base64");
    const rawPub = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(12).toString("base64");
    const forged = { digest, signature, keyId, signedAt, instanceId: c.instanceId, alg: "Ed25519", payloadVersion: 2, dev: false, publicKey: rawPub };

    const res = await verifyPOST(post("verify", { record: c, seal: forged, publicKey: rawPub }));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("unknown_key");

    // same forger reusing the platform key id still fails
    const reuse = { ...forged, keyId: currentKey().keyId };
    reuse.signature = sign(null, Buffer.from(sealPayload(digest, reuse.keyId, signedAt, c.instanceId)), privateKey).toString("base64");
    const res2 = await verifyPOST(post("verify", { record: c, seal: reuse }));
    expect((await res2.json()).status).toBe("bad_signature");
  });

  it("answers 400 for malformed bodies", async () => {
    expect((await sealPOST(post("seal", "not json"))).status).toBe(400);
    expect((await sealPOST(post("seal", {}))).status).toBe(400);
    expect((await sealPOST(post("seal", { record: { ...record(), v: 1 } }))).status).toBe(400);
    expect((await sealPOST(post("seal", { record: { ...record(), files: [] } }))).status).toBe(400);
    expect((await verifyPOST(post("verify", "{"))).status).toBe(400);
    expect((await verifyPOST(post("verify", { record: record() }))).status).toBe(400);
    expect((await verifyPOST(post("verify", { seal: {} }))).status).toBe(400);
    const body = await (await sealPOST(post("seal", {}))).json();
    expect(body).toEqual({ error: "invalid_record" });
  });

  it("in production without a real secret refuses to seal (503) and never reports a dev-key seal as valid (S6)", async () => {
    const c = record();
    // seal under the dev key while not in production
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    const seal = await (await sealPOST(post("seal", { record: c }))).json();
    expect(seal.dev).toBe(true);

    vi.stubEnv("VERCEL_ENV", "production");
    const refused = await sealPOST(post("seal", { record: c }));
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: "sealing_not_configured" });

    const verified = await verifyPOST(post("verify", { record: c, seal }));
    expect(verified.status).toBe(200);
    const body = await verified.json();
    expect(body).toMatchObject({ status: "dev_key", dev: true });
    expect(isTrustworthy(body.status)).toBe(false);

    // a forgery made offline with the public development key gets the same answer, not "valid"
    const forged = { ...seal, signedAt: "2026-11-04T00:00:00.000Z" };
    expect(await (await verifyPOST(post("verify", { record: c, seal: forged }))).json()).toMatchObject({ status: "dev_key" });
  });

  it("outside production the same dev-key seal still verifies as valid with dev: true", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    const c = record();
    const seal = await (await sealPOST(post("seal", { record: c }))).json();
    expect(await (await verifyPOST(post("verify", { record: c, seal }))).json()).toMatchObject({ status: "valid", dev: true });
  });

  it("NODE_ENV=production alone also refuses to seal with the dev key, unless ALLOW_DEV_SEAL=1 (S7)", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    __resetKeysForTests();
    expect((await sealPOST(post("seal", { record: record() }))).status).toBe(503);
    expect((await (await keyGET()).json()).sealingEnabled).toBe(false);
    vi.stubEnv("ALLOW_DEV_SEAL", "1");
    expect((await sealPOST(post("seal", { record: record() }))).status).toBe(200);
  });

  it("in production with a real secret seals normally", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const res = await sealPOST(post("seal", { record: record() }));
    expect(res.status).toBe(200);
    expect((await res.json()).dev).toBe(false);
  });
});

describe("GET /api/v1/key", () => {
  it("returns the registry shape", async () => {
    const res = await keyGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      algorithm: "Ed25519",
      sealingEnabled: true,
      keys: [{ keyId: currentKey().keyId, publicKey: currentKey().publicKey, validFrom: "2020-01-01T00:00:00Z", validTo: null, revoked: false, dev: false }]
    });
  });
  it("says sealing is disabled in production with the development key", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    vi.stubEnv("VERCEL_ENV", "production");
    __resetKeysForTests();
    const body = await (await keyGET()).json();
    expect(body.sealingEnabled).toBe(false);
    expect(body.keys[0].dev).toBe(true);
  });
  it("never exposes a private key", async () => {
    const text = JSON.stringify(await (await keyGET()).json());
    expect(text).not.toMatch(/priv|secret|seed/i);
    expect(text).not.toContain(SECRET);
  });
});

describe("POST /api/v1/allocate", () => {
  const rule = { version: 1, perFirmCap: null, batching: true, weights: { milestone: 40, waitingMax: 30, waitingDaysPerPoint: 3, funded: 20, firstTime: 10, retest: 0 } };
  const mk = (i: number) => ({
    id: `R${i}`, firmId: `F${i}`, trialHours: 1, setupHours: 1,
    batch: { family: "a", calibre: "b", instrumentation: "c", safetyTemplate: "d" },
    factors: { milestoneAccepted: false, funded: i % 2 === 0, firstTime: false, retest: false, waitingSince: "2026-12-01" },
    createdAt: "2026-12-01T00:00:00.000Z"
  });
  const input = (n: number) => ({ window: { days: ["2027-01-01", "2027-01-02"], dayHours: 8 }, requests: Array.from({ length: n }, (_, i) => mk(i)), rule, asOf: "2026-12-20", excluded: [] });

  it("allocates and returns placements with a priority breakdown", async () => {
    const res = await allocatePOST(post("allocate", input(4)));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.placements).toHaveLength(4);
    expect(body.withBatching).toBe(4);
    expect(body.ruleVersion).toBe(1);
    expect(body.asOf).toBe("2026-12-20");
    expect(body.placements[0].priority.total).toBeGreaterThanOrEqual(body.placements[3].priority.total);
  });
  it("honours excluded ids", async () => {
    const res = await allocatePOST(post("allocate", { ...input(3), excluded: ["R0"] }));
    const body = await res.json();
    expect(body.placements.map((p: { requestId: string }) => p.requestId)).not.toContain("R0");
  });
  it("accepts 500 requests and refuses 501 with 400", async () => {
    expect((await allocatePOST(post("allocate", input(500)))).status).toBe(200);
    expect((await allocatePOST(post("allocate", input(501)))).status).toBe(400);
  });
  it("answers 400 for malformed input", async () => {
    expect((await allocatePOST(post("allocate", "oops"))).status).toBe(400);
    expect((await allocatePOST(post("allocate", {}))).status).toBe(400);
    expect((await allocatePOST(post("allocate", { ...input(1), rule: { ...rule, perFirmCap: 99 } }))).status).toBe(400);
    expect((await allocatePOST(post("allocate", { ...input(1), asOf: "2026-13-01" }))).status).toBe(400);
  });
});

describe("GET /api/v1/health", () => {
  it("is ok", async () => {
    const body = await healthGET().json();
    expect(body).toMatchObject({ ok: true, service: "astratest-bharat" });
  });
});
