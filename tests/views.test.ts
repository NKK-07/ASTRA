import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { AuditEntry, Db } from "@/lib/domain/types";
import { adminOverview, platformPeople, sealKeyNotice } from "@/lib/domain/views/admin";
import { AUDIT_PAGE_SIZE, auditPage, visibleAudit } from "@/lib/domain/views/audit";
import { afterSignInPath, defaultOrgFor, landingMode, safeNext, signInAccountCount, signInGroups } from "@/lib/domain/views/session";
import { bootstrapAdmin, newHarness, quickHash } from "./helpers";

afterEach(() => __resetLoaderForTests());

async function twoPeople() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const two = await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two") });
  const obs = await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs") });
  return { h, admin, two, obs, db: () => h.state()!.db };
}

describe("landing and sign-in views", () => {
  it("an empty database offers set-up; once set up a signed-out visitor sees the menu; a session redirects", async () => {
    const { admin, db } = await twoPeople();
    const empty = newHarness(COMMANDS);
    const fresh = await empty.storage.load();
    expect(landingMode(fresh.db, null)).toBe("setup");
    expect(landingMode(db(), null)).toBe("visitor");
    expect(landingMode(db(), { accountId: admin.accountId, orgId: admin.orgId })).toBe("signed_in");
    expect(landingMode(db(), { accountId: "ACC-0099", orgId: null })).toBe("visitor"); // a stale session counts as signed out
  });

  it("groups accounts by organisation with roles, flags forced changes, and filters", async () => {
    const { db } = await twoPeople();
    const groups = signInGroups(db());
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ orgName: "Platform (MoD)", orgKind: "platform" });
    expect(groups[0].accounts.map((a) => [a.name, a.roleLabels, a.mustChangePasscode])).toEqual([
      ["Admin One", ["Platform admin"], false],
      ["Admin Two", ["Platform admin"], true],
      ["Oversight One", ["MoD oversight"], true]
    ]);
    expect(signInAccountCount(db())).toBe(3);
    expect(signInGroups(db(), "OVERSIGHT")[0].accounts.map((a) => a.name)).toEqual(["Oversight One"]);
    expect(signInGroups(db(), "mod1@")[0].accounts).toHaveLength(1);
    expect(signInGroups(db(), "nobody")).toEqual([]);
  });

  it("chooses the only organisation, and builds the post-sign-in path", async () => {
    const { db } = await twoPeople();
    expect(defaultOrgFor(db(), "ACC-0002")).toBe("ORG-0001");
    expect(afterSignInPath({ mustChangePasscode: true, orgId: "ORG-0001", next: "/audit" })).toBe("/change-passcode");
    expect(afterSignInPath({ mustChangePasscode: false, orgId: null, next: "/audit" })).toBe("/choose-organisation");
    expect(afterSignInPath({ mustChangePasscode: false, orgId: "ORG-0001", next: "/audit" })).toBe("/audit");
    expect(afterSignInPath({ mustChangePasscode: false, orgId: "ORG-0001" })).toBe("/home");
  });

  it("accepts only paths inside the app as `next`", () => {
    expect(safeNext("/audit?page=2")).toBe("/audit?page=2");
    expect(safeNext("//evil.example")).toBeNull();
    expect(safeNext("https://evil.example")).toBeNull();
    expect(safeNext("/\\evil")).toBeNull();
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext("")).toBeNull();
    expect(safeNext("/audit#top")).toBe("/audit#top");
  });

  it("refuses the tab, newline, control-character and encoded tricks that browsers turn into another site (S1)", () => {
    for (const bad of [
      "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\r\n/evil.com", "/\u0000/evil.com", "/\u007f/evil.com",
      "/\\x", "/\\/evil.com", "/ok\\evil.com","//evil.com", "///evil.com", "\t//evil.com", " //evil.com",
      "javascript:alert(1)", "/javascript:alert(1)\n", "http://evil.com", "https://evil.com/", "data:text/html,x", "evil.com", "x/y"
    ]) {
      expect(safeNext(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("keeps an encoded tab as a harmless path on this site, and never returns anything that leaves the origin", () => {
    expect(safeNext("/%09/evil.com")).toBe("/%09/evil.com");
    for (const v of ["/%09/evil.com", "/%0a/evil.com", "/..//evil.com", "/a/../../b", "/%5Cevil.com", "/%2F%2Fevil.com", "/?next=//evil.com", "/@evil.com", "/.//evil.com"]) {
      const got = safeNext(v);
      if (got !== null) expect(new URL(got, "https://app.example/").origin, v).toBe("https://app.example");
    }
  });
});

describe("admin views", () => {
  it("tracks the next steps from real data", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    expect(adminOverview(h.state()!.db).steps.map((s) => s.doneOn)).toEqual([null, null, null, null]);
    await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two") });
    await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs") });
    await h.dispatch("backupExported", { files: 0, bytes: 10 });
    const o = adminOverview(h.state()!.db);
    expect(o.steps.map((s) => s.key)).toEqual(["second_admin", "oversight", "platform_lines", "backup"]);
    expect(o.steps.map((s) => s.doneOn !== null)).toEqual([true, true, false, true]);
    expect(o.pendingVerifications).toBe(0);
    expect(o.lastBackupAt).not.toBeNull();
  });

  it("lists the platform people with who created them", async () => {
    const { db, admin } = await twoPeople();
    const people = platformPeople(db(), admin.orgId);
    expect(people.map((p) => [p.name, p.createdByName, p.mustChangePasscode])).toEqual([
      ["Admin One", null, false], ["Admin Two", "Admin One", true], ["Oversight One", "Admin One", true]
    ]);
  });

  it("warns about a development key, sealing switched off or an unreadable answer", () => {
    expect(sealKeyNotice({ sealingEnabled: true, keys: [{ dev: false, revoked: false }] }).tone).toBe("ok");
    expect(sealKeyNotice({ sealingEnabled: true, keys: [{ dev: true }] })).toMatchObject({ tone: "warn", title: "Development key" });
    expect(sealKeyNotice({ sealingEnabled: false, keys: [{ dev: true }] })).toMatchObject({ tone: "warn", title: "Sealing is off" });
    expect(sealKeyNotice(null).tone).toBe("warn");
    expect(sealKeyNotice({ keys: "x" }).tone).toBe("warn");
  });
});

describe("audit view", () => {
  it("shows platform admins and oversight everything, and nobody else anything they have no scope for", async () => {
    const { h, admin, two, obs, db } = await twoPeople();
    const pa = { accountId: admin.accountId, orgId: admin.orgId };
    expect(visibleAudit(db(), pa)).toHaveLength(db().audit.length);
    expect(visibleAudit(db(), null)).toEqual([]);
    // oversight must choose a passcode before any capability works
    expect(visibleAudit(db(), { accountId: obs.accountId, orgId: admin.orgId })).toEqual([]);
    h.as(obs.accountId, admin.orgId);
    await h.dispatch("changePasscode", { previousHashB64: db().accounts[2].passcode.hashB64, passcode: await quickHash("my-own-passcode") });
    expect(visibleAudit(db(), { accountId: obs.accountId, orgId: admin.orgId })).toHaveLength(db().audit.length);
    // a viewer who is not a member of the claimed organisation sees nothing
    expect(visibleAudit(db(), { accountId: two.accountId, orgId: "ORG-0099" })).toEqual([]);
  });

  it("renders real actors, readable targets and pages newest first without a cap", async () => {
    const { admin, db } = await twoPeople();
    const pa = { accountId: admin.accountId, orgId: admin.orgId };
    const first = auditPage(db(), pa, 1);
    expect(first.rows.map((r) => r.action)).toEqual([
      "Added Oversight One to Platform (MoD)", "Created account Oversight One", "Added Admin Two to Platform (MoD)", "Created account Admin Two", "Set up the platform Platform (MoD)"
    ]);
    expect(first.rows[0].who).toEqual({ name: "Admin One", org: "Platform (MoD)", roles: "Platform admin" });
    expect(first.rows.at(-1)!.target).toBe("Platform (MoD)");
    expect(first.rows[1].target).toBe("Oversight One");

    // 250 entries: three pages of 100, 100 and 50, nothing dropped
    const base = db();
    const extra: AuditEntry[] = Array.from({ length: 245 }, (_, i) => ({
      seq: 6 + i, at: "2026-11-03T05:00:00.000Z", actor: base.audit[0].actor, action: "auth.signed_in", target: { kind: "account", id: "ACC-0001" }, params: {}, scope: {}
    }));
    const big: Db = { ...base, audit: [...base.audit, ...extra] };
    const p1 = auditPage(big, pa, 1), p2 = auditPage(big, pa, 2), p3 = auditPage(big, pa, 3);
    expect([p1.rows.length, p2.rows.length, p3.rows.length]).toEqual([AUDIT_PAGE_SIZE, AUDIT_PAGE_SIZE, 50]);
    expect(p1.total).toBe(250);
    expect(p1.rows[0].seq).toBe(250);
    expect(p3.rows.at(-1)!.seq).toBe(1);
    expect(new Set([...p1.rows, ...p2.rows, ...p3.rows].map((r) => r.seq)).size).toBe(250);
    expect(auditPage(big, pa, 99).page).toBe(3);
    expect(auditPage(big, pa, Number.NaN).page).toBe(1);
  });
});
