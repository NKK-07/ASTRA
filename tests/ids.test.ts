import { describe, expect, it } from "vitest";
import { emptyDb } from "@/lib/domain/schema";
import { ID_PREFIXES, nextId, nextSeq, parseId } from "@/lib/domain/ids";
import { collectFileRefs } from "@/lib/domain/files";
import { isFirstTimeAt } from "@/lib/domain/firstTime";
import type { Db, FileRef, TrialRecord } from "@/lib/domain/types";

const NOW = "2026-11-03T05:00:00.000Z";

describe("emptyDb", () => {
  it("has every collection empty, no counters, and a UUID instance id", () => {
    const db = emptyDb(NOW);
    expect(db.counters).toEqual({});
    for (const k of ["accounts", "orgs", "memberships", "checklistLayers", "facilityTests", "priorityRules", "firmDocuments", "schemeLinks", "products", "applications", "docRequests", "windows", "slotRequests", "records", "accessLog", "audit"] as const) {
      expect(db[k]).toEqual([]);
    }
    expect(db.meta.createdAt).toBe(NOW);
    expect(db.meta.instanceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(emptyDb(NOW).meta.instanceId).not.toBe(db.meta.instanceId);
  });
});

describe("nextId", () => {
  it("pads to four digits and counts per prefix", () => {
    const db = emptyDb(NOW);
    expect(nextId(db, "APP")).toBe("APP-0001");
    expect(nextId(db, "APP")).toBe("APP-0002");
    expect(nextId(db, "ORG")).toBe("ORG-0001");
    expect(db.counters).toEqual({ APP: 2, ORG: 1 });
  });

  it("grows past 9999 without breaking", () => {
    const db = emptyDb(NOW);
    db.counters.REC = 9999;
    expect(nextId(db, "REC")).toBe("REC-10000");
  });

  it("never decreases: removing an item does not free its number", () => {
    const db = emptyDb(NOW);
    const a = nextId(db, "APP");
    const b = nextId(db, "APP");
    expect([a, b]).toEqual(["APP-0001", "APP-0002"]);
    // the draft APP-0002 is deleted elsewhere; the counter is untouched by that
    expect(nextId(db, "APP")).toBe("APP-0003");
  });

  it("covers every prefix in the plan", () => {
    expect([...ID_PREFIXES]).toEqual(["ACC", "ORG", "MEM", "DOC", "SCH", "PRD", "TST", "APP", "REQ", "WIN", "SLR", "REC", "ACX"]);
  });

  it("nextSeq counts plainly", () => {
    const db = emptyDb(NOW);
    expect([nextSeq(db, "AUD"), nextSeq(db, "AUD")]).toEqual([1, 2]);
  });

  it("parseId splits an ID and rejects other strings", () => {
    expect(parseId("APP-0007")).toEqual({ prefix: "APP", n: 7 });
    expect(parseId("P-3")).toEqual({ prefix: "P", n: 3 });
    expect(parseId("platform")).toBeNull();
  });
});

const ref = (sha: string): FileRef => ({ sha256: sha, name: "f", size: 1, mime: "text/plain", declaredUnclassified: { accountId: "ACC-0001", at: NOW } });

describe("collectFileRefs", () => {
  it("finds files in documents and records", () => {
    const db = emptyDb(NOW);
    db.firmDocuments.push({ id: "DOC-0001", firmId: "ORG-0002", type: "pan", title: "PAN", file: ref("a".repeat(64)), archived: false } as unknown as Db["firmDocuments"][number]);
    db.records.push({ id: "REC-0001", files: [{ file: ref("b".repeat(64)) }] } as unknown as TrialRecord);
    expect(collectFileRefs(db).map((r) => r.sha256)).toEqual(["a".repeat(64), "b".repeat(64)]);
  });
});

describe("isFirstTimeAt", () => {
  const sealed = (firm: string, fac: string, signedAt: string) =>
    ({ id: "REC-0001", firmId: firm, facilityId: fac, seal: { signedAt } }) as unknown as TrialRecord;

  it("is true with no sealed record, false once one is sealed", () => {
    const db = emptyDb(NOW);
    expect(isFirstTimeAt(db, "ORG-0002", "ORG-0003")).toBe(true);
    db.records.push(sealed("ORG-0002", "ORG-0003", "2026-11-01T05:00:00.000Z"));
    expect(isFirstTimeAt(db, "ORG-0002", "ORG-0003")).toBe(false);
    expect(isFirstTimeAt(db, "ORG-0002", "ORG-0009")).toBe(true);
  });

  it("with `before` only counts records sealed on an earlier India date", () => {
    const db = emptyDb(NOW);
    db.records.push(sealed("ORG-0002", "ORG-0003", "2026-11-01T05:00:00.000Z"));
    expect(isFirstTimeAt(db, "ORG-0002", "ORG-0003", "2026-11-01")).toBe(true);
    expect(isFirstTimeAt(db, "ORG-0002", "ORG-0003", "2026-11-02")).toBe(false);
  });
});
