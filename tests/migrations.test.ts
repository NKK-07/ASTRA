import { describe, expect, it } from "vitest";
import { emptyDb } from "@/lib/domain/schema";
import { MIGRATIONS, SCHEMA_VERSION, migrate, type Migration } from "@/lib/domain/migrations";
import { validateDb } from "@/lib/domain/validateDb";
import type { Account, ChecklistLayer, Db } from "@/lib/domain/types";

const NOW = "2026-11-03T05:00:00.000Z";
const account = (id: string, iterations = 1000): Account => ({
  id, name: "Test", email: "t@example.com", passcode: { algo: "PBKDF2-SHA256", iterations, saltB64: "AA==", hashB64: "AA==" },
  mustChangePasscode: false, createdAt: NOW, createdBy: null, disabled: false
});

describe("migrate", () => {
  it("has a schema version and a (so far empty) step table", () => {
    expect(SCHEMA_VERSION).toBe(1);
    expect(Object.keys(MIGRATIONS)).toEqual([]);
  });

  it("returns the data untouched when from equals to", () => {
    const db = emptyDb(NOW);
    expect(migrate(db, 1, 1)).toBe(db);
  });

  it("a no-op migration to targetVersion + 1 keeps an account", () => {
    const db = emptyDb(NOW);
    db.accounts.push(account("ACC-0001"));
    db.counters.ACC = 1;
    const noop: Migration = (d) => ({ ...(d as Db) });
    const out = migrate(db, SCHEMA_VERSION, SCHEMA_VERSION + 1, { [SCHEMA_VERSION + 1]: noop });
    expect(out.accounts).toHaveLength(1);
    expect(out.accounts[0].id).toBe("ACC-0001");
    expect(validateDb(out)).toEqual([]);
  });

  it("runs steps in order", () => {
    const seen: number[] = [];
    const step = (n: number): Migration => (d) => { seen.push(n); return d; };
    migrate({}, 1, 4, { 2: step(2), 3: step(3), 4: step(4) });
    expect(seen).toEqual([2, 3, 4]);
  });

  it("throws when a step is missing", () => {
    expect(() => migrate(emptyDb(NOW), 1, 3, { 3: (d) => d })).toThrow(/No migration from version 1 to 2/);
  });

  it("throws going backwards", () => {
    expect(() => migrate(emptyDb(NOW), 3, 1)).toThrow();
  });
});

describe("validateDb", () => {
  it("accepts an empty database", () => {
    expect(validateDb(emptyDb(NOW))).toEqual([]);
  });

  it("catches a counter behind an ID in use", () => {
    const db = emptyDb(NOW);
    db.accounts.push(account("ACC-0005"));
    db.counters.ACC = 2;
    expect(validateDb(db).join("\n")).toMatch(/Counter ACC is 2 but ACC-5 exists/);
    db.counters.ACC = 5;
    expect(validateDb(db)).toEqual([]);
  });

  it("catches an audit counter behind a sequence number", () => {
    const db = emptyDb(NOW);
    db.audit.push({ seq: 3, at: NOW, actor: null, action: "backup.imported", target: { kind: "backup", id: "x" }, params: {}, scope: {} });
    expect(validateDb(db).join("\n")).toMatch(/Counter AUD/);
  });

  it("catches a missing collection", () => {
    const db = emptyDb(NOW) as unknown as Record<string, unknown>;
    delete db.records;
    expect(validateDb(db as unknown as Db).join("\n")).toMatch(/"records"/);
  });

  it("refuses passcode iterations outside 1,000 to 2,000,000", () => {
    for (const bad of [999, 2_000_001, 1e9]) {
      const db = emptyDb(NOW);
      db.accounts.push(account("ACC-0001", bad));
      db.counters.ACC = 1;
      expect(validateDb(db).join("\n")).toMatch(/iterations/);
    }
  });

  it("refuses an instance id that is not a UUID", () => {
    const db = emptyDb(NOW);
    db.meta.instanceId = "nope";
    expect(validateDb(db).join("\n")).toMatch(/instanceId/);
  });

  it("checks per-layer line counters", () => {
    const db = emptyDb(NOW);
    const layer: ChecklistLayer = {
      id: "platform", kind: "platform", draft: { lines: [{ key: "P-3" } as never], questions: [], overrides: [] },
      versions: [], nextLineNo: 2, nextQuestionNo: 1
    };
    db.checklistLayers.push(layer);
    expect(validateDb(db).join("\n")).toMatch(/nextLineNo/);
  });

  it("runs an injected condition validator over every line and reports its messages", () => {
    const db = emptyDb(NOW);
    db.checklistLayers.push({
      id: "platform", kind: "platform", nextLineNo: 2, nextQuestionNo: 1, versions: [],
      draft: { lines: [{ key: "P-1", condition: { op: "bogus" } } as never], questions: [], overrides: [] }
    });
    expect(validateDb(db, { validateCondition: () => ["Unknown op"] }).join("\n")).toMatch(/P-1: Unknown op/);
    expect(validateDb(db, { validateCondition: () => [] })).toEqual([]);
  });
});
