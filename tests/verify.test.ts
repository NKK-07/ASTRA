import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as sealPOST } from "@/app/api/v1/seal/route";
import { POST as verifyPOST } from "@/app/api/v1/verify/route";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { verifyWithServer } from "@/lib/client/verifyClient";
import type { CanonicalRecordV2, Seal, VerifyStatus } from "@/lib/core/seal";
import {
  DAMAGED_FILE_MESSAGE, DEV_KEY_NOTE, NOT_PROVEN_LABEL, UNREACHABLE_MESSAGE, WRONG_FORMAT_MESSAGE,
  buildSealedRecordFile, findMatchingFile, isVerifyResult, parseSealedRecordFile, sealedFileName, verdictCopy
} from "@/lib/core/verdict";
import { COMMANDS } from "@/lib/domain/commands";
import type { Db, TrialRecord } from "@/lib/domain/types";
import { visibleSealedRecords } from "@/lib/domain/views/sealedRecords";
import { __resetKeysForTests } from "@/lib/server/keys";
import { bootstrapAdmin, newHarness } from "./helpers";

const SECRET = "verify-test-secret-with-more-than-32-characters";
const INSTANCE = "11111111-2222-4333-8444-555555555555";

function record(over: Partial<CanonicalRecordV2> = {}): CanonicalRecordV2 {
  return {
    v: 2, issuer: "AstraTest Bharat prototype", instanceId: INSTANCE,
    id: "REC-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0003", productId: "PRD-0001", testId: "TST-0001",
    date: "2027-01-02",
    names: { firm: "Test Firm", facility: "Test Facility", product: "Test Product", test: "Test A" },
    acceptanceCriterion: "No cracks",
    result: { outcome: "passed", remarks: "ok", notConductedReason: null },
    files: [{ name: "data.csv", size: 12, sha256: "b".repeat(64), kind: "Report", side: "facility" }],
    signoffs: [{ role: "range_officer", accountId: "ACC-0004", name: "Tester", at: "2027-01-02T05:00:00.000Z" }],
    ...over
  };
}

const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/v1/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** A fetch that calls the real route handler, so the client is tested against the real server code. */
const routeFetch: typeof fetch = async (_url, init) => verifyPOST(new Request("http://localhost/api/v1/verify", init as RequestInit));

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
  __resetLoaderForTests();
});

async function sealedText(c = record()): Promise<{ text: string; seal: Seal }> {
  const seal = (await (await sealPOST(post("seal", { record: c }))).json()) as Seal;
  return { text: JSON.stringify(buildSealedRecordFile(c, seal), null, 2), seal };
}

describe("verdict copy (plan 2.6)", () => {
  it("has the plan's word and sentence for every status, and only valid is trustworthy", () => {
    const expected: Record<VerifyStatus, [string, string]> = {
      valid: ["Valid", "Unchanged since it was sealed by the AstraTest Bharat prototype (instance 11111111)."],
      tampered: ["Tampered", "The record has changed since it was sealed."],
      unknown_key: ["Not issued by this platform", "This seal was not made with a key this platform publishes."],
      bad_signature: ["Not issued by this platform", "This seal was not made with a key this platform publishes."],
      revoked_key: ["Key not valid at that time", "The key was not valid when this seal says it was made."],
      outside_validity: ["Key not valid at that time", "The key was not valid when this seal says it was made."],
      dev_key: ["Not trustworthy", "This seal was made with the public development key, which anyone can copy. It does not prove the record is genuine."]
    };
    for (const [status, [word, sentence]] of Object.entries(expected)) {
      const c = verdictCopy(status as VerifyStatus, INSTANCE);
      expect([c.word, c.sentence]).toEqual([word, sentence]);
      expect(c.trustworthy).toBe(status === "valid");
    }
    expect(NOT_PROVEN_LABEL).toBe("What this does not prove:");
    expect(DEV_KEY_NOTE).toContain("Once the server has a real SEAL_SECRET");
  });
});

describe("parsing a sealed record file", () => {
  it("accepts an exported file and names it <id>-<instance 8>-sealed.json", async () => {
    const { text } = await sealedText();
    const parsed = parseSealedRecordFile(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.file).toMatchObject({ format: "astratest-sealed-record", formatVersion: 1, prototype: true });
    expect(sealedFileName("REC-0001", INSTANCE)).toBe("REC-0001-11111111-sealed.json");
  });

  it("says damaged for text that is not JSON and wrong format for any other JSON", async () => {
    expect(parseSealedRecordFile("{ nope")).toEqual({ ok: false, error: DAMAGED_FILE_MESSAGE });
    expect(DAMAGED_FILE_MESSAGE).toBe("This file is damaged or is not JSON.");
    expect(WRONG_FORMAT_MESSAGE).toBe("This is not a sealed record file exported from AstraTest.");
    const { text } = await sealedText();
    const good = JSON.parse(text);
    const bad = [
      "[]", "null", "42", "{}",
      JSON.stringify({ ...good, format: "astratest-backup" }),
      JSON.stringify({ ...good, formatVersion: 2 }),
      JSON.stringify({ ...good, record: { ...good.record, v: 1 } }),
      JSON.stringify({ ...good, record: { ...good.record, names: "x" } }),
      JSON.stringify({ ...good, record: { ...good.record, files: [{ name: 3 }] } }),
      JSON.stringify({ ...good, seal: undefined }),
      JSON.stringify({ ...good, seal: { ...good.seal, digest: 5 } })
    ];
    for (const b of bad) expect(parseSealedRecordFile(b), b.slice(0, 40)).toEqual({ ok: false, error: WRONG_FORMAT_MESSAGE });
  });

  it("recognises server answers that are verdicts and refuses everything else", () => {
    const ok = { status: "valid", recomputedDigest: "a", keyId: "k", signedAt: "t", instanceId: "i", dev: false, checkedAt: "c" };
    expect(isVerifyResult(ok)).toBe(true);
    expect(isVerifyResult({ ...ok, status: "great" })).toBe(false);
    expect(isVerifyResult({ error: "invalid_input" })).toBe(false);
    expect(isVerifyResult(null)).toBe(false);
  });
});

describe("verifying through the client", () => {
  it("valid for an untouched file", async () => {
    const parsed = parseSealedRecordFile((await sealedText()).text);
    if (!parsed.ok) throw new Error("setup");
    const out = await verifyWithServer(parsed.file, routeFetch);
    expect(out).toMatchObject({ kind: "verdict", result: { status: "valid", dev: false } });
  });

  it("Tampered when one character of a file name is edited in the JSON", async () => {
    const { text } = await sealedText();
    const edited = text.replace("data.csv", "data.csx");
    expect(edited).not.toBe(text);
    const parsed = parseSealedRecordFile(edited);
    if (!parsed.ok) throw new Error("setup");
    const out = await verifyWithServer(parsed.file, routeFetch);
    expect(out).toMatchObject({ kind: "verdict", result: { status: "tampered" } });
  });

  it("never returns a verdict when the service cannot be reached or answers badly", async () => {
    const parsed = parseSealedRecordFile((await sealedText()).text);
    if (!parsed.ok) throw new Error("setup");
    const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
    const down = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    expect(await verifyWithServer(parsed.file, down)).toEqual({ kind: "not_checked", message: UNREACHABLE_MESSAGE });
    expect(UNREACHABLE_MESSAGE).toBe("Could not reach the verification service. Nothing was checked.");
    expect(await verifyWithServer(parsed.file, answer(500, { error: "x" }))).toEqual({ kind: "not_checked", message: UNREACHABLE_MESSAGE });
    expect(await verifyWithServer(parsed.file, answer(404, "<html>"))).toEqual({ kind: "not_checked", message: UNREACHABLE_MESSAGE });
    expect(await verifyWithServer(parsed.file, answer(200, { status: "valid" }))).toEqual({ kind: "not_checked", message: UNREACHABLE_MESSAGE }); // truncated answer
    expect(await verifyWithServer(parsed.file, answer(200, "not an object"))).toEqual({ kind: "not_checked", message: UNREACHABLE_MESSAGE });
    expect(await verifyWithServer(parsed.file, answer(400, { error: "invalid_input" }))).toEqual({ kind: "not_checked", message: WRONG_FORMAT_MESSAGE });
  });

  it("a development-key seal on a production deployment is dev_key, not valid", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    __resetKeysForTests();
    const { text } = await sealedText();
    vi.stubEnv("VERCEL_ENV", "production");
    const parsed = parseSealedRecordFile(text);
    if (!parsed.ok) throw new Error("setup");
    const out = await verifyWithServer(parsed.file, routeFetch);
    expect(out).toMatchObject({ kind: "verdict", result: { status: "dev_key" } });
  });
});

describe("check a file against a record", () => {
  it("finds the file with the same fingerprint, and none otherwise", () => {
    const files = record().files;
    expect(findMatchingFile(files, "b".repeat(64))?.name).toBe("data.csv");
    expect(findMatchingFile(files, "c".repeat(64))).toBeNull();
  });
});

describe("visible sealed records", () => {
  it("is empty signed out and on an empty database, and lists a sealed record for an oversight holder, newest first", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const db: Db = JSON.parse(JSON.stringify(h.state()!.db));
    expect(visibleSealedRecords(db, null)).toEqual([]);
    expect(visibleSealedRecords(db, { accountId: admin.accountId, orgId: admin.orgId })).toEqual([]);

    const stamp = { accountId: admin.accountId, name: "Admin One", orgId: admin.orgId, orgName: "Platform", orgKind: "platform" as const, roles: [], at: "2026-11-03T05:00:00.000Z" };
    const base = {
      applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0003", productId: "PRD-0001", testId: "TST-0001",
      names: { firm: "F", facility: "R", product: "P", test: "T" }, requiredSignoffs: [], files: [], signoffs: [], verifications: [],
      createdAt: "2026-11-03T05:00:00.000Z", createdBy: stamp
    };
    const seal = (at: string): Seal => ({ digest: "d".repeat(64), signature: "s", keyId: "k", signedAt: at, instanceId: db.meta.instanceId, alg: "Ed25519", payloadVersion: 2, dev: false });
    db.records.push(
      { ...base, id: "REC-0001", date: "2027-01-02", seal: seal("2027-01-02T05:00:00.000Z") } as unknown as TrialRecord,
      { ...base, id: "REC-0002", date: "2027-01-03", seal: seal("2027-01-03T05:00:00.000Z") } as unknown as TrialRecord,
      { ...base, id: "REC-0003", date: "2027-01-04" } as unknown as TrialRecord // not sealed
    );
    const rows = visibleSealedRecords(db, { accountId: admin.accountId, orgId: admin.orgId });
    expect(rows.map((r) => r.id)).toEqual(["REC-0002", "REC-0001"]);
    expect(rows[0].label).toBe(`REC-0002 · ${db.meta.instanceId.slice(0, 8)}`);
    expect(visibleSealedRecords(db, { accountId: "ACC-9999", orgId: null })).toEqual([]);
  });
});
