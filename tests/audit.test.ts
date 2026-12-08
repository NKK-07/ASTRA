import { describe, expect, it } from "vitest";
import { produce } from "immer";
import { emptyDb } from "@/lib/domain/schema";
import { AUDIT_ACTIONS, AUDIT_TEXT, appendAudit, assertAuditAppendOnly, auditText } from "@/lib/domain/audit";
import { DomainError } from "@/lib/domain/errors";
import { actorStamp } from "@/lib/domain/stamp";
import type { Db } from "@/lib/domain/types";

const NOW = "2026-11-03T05:00:00.000Z";

/** A database with one account that is platform admin of one platform organisation (built by hand: commands arrive in M1-10). */
function withAdmin(): Db {
  const db = emptyDb(NOW);
  const stamp = { accountId: "ACC-0001", name: "Asha", orgId: "ORG-0001", orgName: "Platform", orgKind: "platform" as const, roles: ["platform_admin" as const] };
  db.accounts.push({ id: "ACC-0001", name: "Asha", email: "a@example.com", passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "AA==", hashB64: "AA==" }, mustChangePasscode: false, createdAt: NOW, createdBy: null, disabled: false });
  db.orgs.push({ id: "ORG-0001", kind: "platform", name: "Platform", createdAt: NOW, createdBy: "ACC-0001", verification: { status: "verified", history: [] } });
  db.memberships.push({ id: "MEM-0001", accountId: "ACC-0001", orgId: "ORG-0001", createdAt: NOW, grants: [{ role: "platform_admin", status: "active", grantedBy: stamp, grantedAt: NOW }] });
  db.counters = { ACC: 1, ORG: 1, MEM: 1 };
  return db;
}
const ctx = { now: NOW, actor: { accountId: "ACC-0001", orgId: "ORG-0001" } };
const target = { kind: "account" as const, id: "ACC-0001" };

describe("appendAudit", () => {
  it("stamps the actor with name, organisation and active roles", () => {
    const db = withAdmin();
    const e = appendAudit(db, ctx, "auth.signed_in", target, {}, {});
    expect(e.seq).toBe(1);
    expect(e.actor).toEqual({ accountId: "ACC-0001", name: "Asha", orgId: "ORG-0001", orgName: "Platform", orgKind: "platform", roles: ["platform_admin"] });
    expect(db.audit).toHaveLength(1);
    expect(db.counters.AUD).toBe(1);
  });

  it("uses actorOverride, and the first membership when orgId is null (sign-in)", () => {
    const db = withAdmin();
    const e = appendAudit(db, { now: NOW, actor: null }, "auth.signed_in", target, {}, {}, { actorOverride: { accountId: "ACC-0001", orgId: null } });
    expect(e.actor?.orgId).toBe("ORG-0001");
  });

  it("refuses with no actor unless explicitly allowed", () => {
    const db = withAdmin();
    expect(() => appendAudit(db, { now: NOW, actor: null }, "backup.imported", { kind: "backup", id: "x" }, {}, {})).toThrow(DomainError);
    expect(db.audit).toHaveLength(0);
    const e = appendAudit(db, { now: NOW, actor: null }, "backup.imported", { kind: "backup", id: "x" }, {}, {}, { allowNoActor: true });
    expect(e.actor).toBeNull();
  });

  it("actorStamp refuses an unknown account", () => {
    expect(() => actorStamp(withAdmin(), { accountId: "ACC-0099", orgId: null })).toThrow(DomainError);
  });

  it("has English text for every action code and renders placeholders", () => {
    expect(AUDIT_ACTIONS.length).toBe(62); // the 59 of plan 3.9, auth.passcode_reset (review NIT 12), and the two Trial Passport actions
    expect(AUDIT_ACTIONS).toContain("auth.passcode_reset");
    for (const a of AUDIT_ACTIONS) expect(AUDIT_TEXT[a].length).toBeGreaterThan(0);
    expect(auditText("application.approved", { app: "APP-0001" })).toBe("Approved application APP-0001");
  });
});

describe("audit is append-only", () => {
  it("250 appends keep 250 entries in order with no cap", () => {
    const db = withAdmin();
    for (let i = 0; i < 250; i++) appendAudit(db, ctx, "auth.signed_in", target, { n: i }, {});
    expect(db.audit).toHaveLength(250);
    expect(db.audit.map((e) => e.seq)).toEqual(Array.from({ length: 250 }, (_, i) => i + 1));
  });

  it("assertAuditAppendOnly accepts an append made through immer", () => {
    const before = withAdmin();
    for (let i = 0; i < 5; i++) appendAudit(before, ctx, "auth.signed_in", target, {}, {});
    const after = produce(before, (d) => { appendAudit(d, ctx, "auth.signed_out", target, {}, {}); });
    expect(() => assertAuditAppendOnly(before, after)).not.toThrow();
    expect(after.audit).toHaveLength(6);
  });

  it("throws on removal", () => {
    const before = produce(withAdmin(), (d) => { for (let i = 0; i < 5; i++) appendAudit(d, ctx, "auth.signed_in", target, {}, {}); });
    const after = produce(before, (d) => { d.audit.pop(); });
    expect(() => assertAuditAppendOnly(before, after)).toThrow(/removed/);
  });

  it("throws on a replaced middle entry", () => {
    const before = produce(withAdmin(), (d) => { for (let i = 0; i < 5; i++) appendAudit(d, ctx, "auth.signed_in", target, {}, {}); });
    const after = produce(before, (d) => { d.audit[2].params = { tampered: 1 }; });
    expect(() => assertAuditAppendOnly(before, after)).toThrow(/Audit entry 3 was changed/);
    const swapped = produce(before, (d) => { d.audit[2] = { ...d.audit[2] }; });
    expect(() => assertAuditAppendOnly(before, swapped)).toThrow(/changed/);
  });

  it("an immer draft that edits an old entry fails even when the length grows", () => {
    const before = produce(withAdmin(), (d) => { appendAudit(d, ctx, "auth.signed_in", target, {}, {}); });
    const after = produce(before, (d) => { d.audit[0].action = "auth.signed_out"; appendAudit(d, ctx, "auth.signed_in", target, {}, {}); });
    expect(() => assertAuditAppendOnly(before, after)).toThrow();
  });
});
