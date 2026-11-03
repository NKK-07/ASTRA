import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { verifyPasscode } from "@/lib/core/passcode";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { Command } from "@/lib/domain/commands/types";
import { DomainError } from "@/lib/domain/errors";
import { nextId } from "@/lib/domain/ids";
import { FORCED_CHANGE_MESSAGE } from "@/lib/domain/permissions";
import { validateDb } from "@/lib/domain/validateDb";
import { consoleRedirect, homePathFor, resolveSession, sessionView } from "@/lib/domain/views/session";
import { bootstrapAdmin, newHarness, quickHash } from "./helpers";

afterEach(() => __resetLoaderForTests());

// Test-only: gives an account a second membership so the "several organisations" paths can be exercised.
const addSecondOrg: Command<{ accountId: string }, { orgId: string }> = (d, ctx, input) => {
  const orgId = nextId(d, "ORG");
  d.orgs.push({ id: orgId, kind: "platform", name: "Second platform", createdAt: ctx.now, createdBy: input.accountId, verification: { status: "verified", history: [] } });
  d.memberships.push({ id: nextId(d, "MEM"), accountId: input.accountId, orgId, createdAt: ctx.now, grants: [] });
  return { orgId };
};
const WITH_TEST = { ...COMMANDS, addSecondOrg };

const person = async (name: string, email: string, role: "platform_admin" | "mod_oversight" = "platform_admin", passcode = "initial-passcode") =>
  ({ name, email, role, passcode: await quickHash(passcode) });

describe("bootstrapPlatform", () => {
  it("creates the admin, the platform organisation, the membership, the empty platform layer and an audit entry", async () => {
    const h = newHarness(COMMANDS);
    const r = await bootstrapAdmin(h);
    expect(r).toEqual({ accountId: "ACC-0001", orgId: "ORG-0001" });
    const db = h.state()!.db;

    expect(db.accounts).toHaveLength(1);
    expect(db.accounts[0]).toMatchObject({ name: "Admin One", email: "admin1@example.com", mustChangePasscode: false, createdBy: null, disabled: false });
    expect(JSON.stringify(db.accounts[0])).not.toContain("first-passcode");
    expect(await verifyPasscode("first-passcode", db.accounts[0].passcode)).toBe(true);

    expect(db.orgs).toHaveLength(1);
    expect(db.orgs[0]).toMatchObject({ kind: "platform", name: "Platform (MoD)", verification: { status: "verified" } });
    expect(db.orgs[0].verification.history[0]).toMatchObject({ kind: "bootstrapped", note: "Created at platform set-up" });

    expect(db.memberships).toHaveLength(1);
    expect(db.memberships[0]).toMatchObject({ accountId: "ACC-0001", orgId: "ORG-0001" });
    expect(db.memberships[0].grants).toMatchObject([{ role: "platform_admin", status: "active" }]);
    expect(db.memberships[0].grants[0].grantedBy.accountId).toBe("ACC-0001");

    expect(db.checklistLayers).toHaveLength(1);
    expect(db.checklistLayers[0]).toMatchObject({ id: "platform", kind: "platform", versions: [] });
    expect(db.checklistLayers[0].draft).toEqual({ lines: [], questions: [], overrides: [] });

    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({ seq: 1, action: "platform.bootstrapped", target: { kind: "org", id: "ORG-0001" } });
    expect(db.audit[0].actor).toMatchObject({ accountId: "ACC-0001", name: "Admin One", orgId: "ORG-0001", orgName: "Platform (MoD)", orgKind: "platform", roles: ["platform_admin"] });
    expect(validateDb(db)).toEqual([]);
  });

  it("is refused once an admin exists", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    h.as(null);
    await expect(h.dispatch("bootstrapPlatform", { name: "Other", email: "other@example.com", passcode: await quickHash("another-passcode"), orgName: "Second" }))
      .rejects.toMatchObject({ code: "conflict" });
    expect(h.state()!.db.accounts).toHaveLength(1);
  });

  it("requires a name, an organisation name, a valid email and a well-formed passcode record", async () => {
    const h = newHarness(COMMANDS);
    const ok = { name: "A", email: "a@example.com", passcode: await quickHash("long-enough"), orgName: "P" };
    await expect(h.dispatch("bootstrapPlatform", { ...ok, name: " " })).rejects.toBeInstanceOf(DomainError);
    await expect(h.dispatch("bootstrapPlatform", { ...ok, orgName: "" })).rejects.toBeInstanceOf(DomainError);
    await expect(h.dispatch("bootstrapPlatform", { ...ok, email: "not-an-email" })).rejects.toBeInstanceOf(DomainError);
    await expect(h.dispatch("bootstrapPlatform", { ...ok, passcode: { ...ok.passcode, iterations: 1e9 } })).rejects.toBeInstanceOf(DomainError);
    expect((await h.raw()).data.accounts).toEqual([]);
  });
});

describe("addPlatformMember", () => {
  it("creates an account that must change its passcode, with audit entries from the creating admin", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const r = await h.dispatch("addPlatformMember", await person("Admin Two", "Admin2@Example.com"));
    expect(r).toEqual({ accountId: "ACC-0002", membershipId: "MEM-0002" });
    const db = h.state()!.db;
    const acc = db.accounts[1];
    expect(acc).toMatchObject({ email: "admin2@example.com", mustChangePasscode: true, createdBy: admin.accountId });
    expect(db.memberships[1].grants[0]).toMatchObject({ role: "platform_admin", status: "active" });
    const tail = db.audit.slice(1);
    expect(tail.map((e) => e.action)).toEqual(["account.created", "member.added"]);
    expect(tail.every((e) => e.actor?.accountId === "ACC-0001")).toBe(true);
    expect(validateDb(db)).toEqual([]);
  });

  it("creates MoD oversight accounts", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    await h.dispatch("addPlatformMember", await person("Observer", "observer@example.com", "mod_oversight"));
    expect(h.state()!.db.memberships[1].grants[0].role).toBe("mod_oversight");
  });

  it("refuses a duplicate email, ignoring case and spaces", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    await expect(h.dispatch("addPlatformMember", await person("Copy", "  ADMIN1@example.com ")))
      .rejects.toMatchObject({ code: "conflict", message: "An account with this email already exists in this browser." });
    expect(h.state()!.db.accounts).toHaveLength(1);
  });

  it("is refused for anyone who is not a platform admin", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const obs = await h.dispatch("addPlatformMember", await person("Observer", "observer@example.com", "mod_oversight", "temp-passcode-1"));
    // signed out
    h.as(null);
    await expect(h.dispatch("addPlatformMember", await person("X", "x@example.com"))).rejects.toMatchObject({ code: "forbidden" });
    // the oversight account, after choosing its own passcode
    h.as(obs.accountId, "ORG-0001");
    await h.dispatch("changePasscode", { previousHashB64: h.state()!.db.accounts[1].passcode.hashB64, passcode: await quickHash("my-own-passcode") });
    await expect(h.dispatch("addPlatformMember", await person("X", "x@example.com"))).rejects.toMatchObject({ code: "forbidden" });
    expect(h.state()!.db.accounts).toHaveLength(2);
  });

  it("is refused while the account still has to choose its own passcode", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const two = await h.dispatch("addPlatformMember", await person("Admin Two", "admin2@example.com"));
    h.as(two.accountId, "ORG-0001");
    await expect(h.dispatch("addPlatformMember", await person("Admin Three", "admin3@example.com")))
      .rejects.toMatchObject({ code: "forbidden", message: FORCED_CHANGE_MESSAGE });
    await h.dispatch("changePasscode", { previousHashB64: h.state()!.db.accounts[1].passcode.hashB64, passcode: await quickHash("admin-two-secret") });
    await h.dispatch("addPlatformMember", await person("Admin Three", "admin3@example.com"));
    expect(h.state()!.db.accounts).toHaveLength(3);
  });
});

describe("sign-in, sign-out and passcode change", () => {
  it("stamps the sign-in audit entry with the account that signed in, not the session", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const two = await h.dispatch("addPlatformMember", await person("Admin Two", "admin2@example.com"));
    h.as(null); // nobody is signed in yet
    const r = await h.dispatch("recordSignIn", { accountId: two.accountId, orgId: "ORG-0001" });
    expect(r).toEqual({ mustChangePasscode: true });
    const last = h.state()!.db.audit.at(-1)!;
    expect(last.action).toBe("auth.signed_in");
    expect(last.actor).toMatchObject({ accountId: two.accountId, name: "Admin Two", orgName: "Platform (MoD)", roles: ["platform_admin"] });
  });

  it("refuses a sign-in for an unknown account or another account's organisation", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    h.as(null);
    await expect(h.dispatch("recordSignIn", { accountId: "ACC-0099", orgId: null })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("recordSignIn", { accountId: "ACC-0001", orgId: "ORG-0099" })).rejects.toMatchObject({ code: "invalid" });
  });

  it("an account with two memberships signs in with orgId null and is sent to choose", async () => {
    const h = newHarness(WITH_TEST);
    const admin = await bootstrapAdmin(h);
    const second = await h.dispatch("addSecondOrg", { accountId: admin.accountId });
    const db = h.state()!.db;
    h.as(null);
    await h.dispatch("recordSignIn", { accountId: admin.accountId, orgId: null });
    const last = h.state()!.db.audit.at(-1)!;
    expect(last.actor?.orgId).toBe("ORG-0001"); // stamped with the first membership

    const view = sessionView(db, { accountId: admin.accountId, orgId: null })!;
    expect(view.memberships.map((m) => m.orgId)).toEqual(["ORG-0001", second.orgId]);
    expect(view.current).toBeNull();
    expect(consoleRedirect(view, "/audit")).toBe("/choose-organisation");
    const chosen = sessionView(db, { accountId: admin.accountId, orgId: "ORG-0001" })!;
    expect(chosen.current?.roleLabels).toEqual(["Platform admin"]);
    expect(consoleRedirect(chosen, "/audit")).toBeNull();
    expect(homePathFor(chosen.current)).toBe("/admin");
  });

  it("the session guard sends signed-out visitors to sign in and forced changes to /change-passcode", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const two = await h.dispatch("addPlatformMember", await person("Admin Two", "admin2@example.com", "mod_oversight"));
    const db = h.state()!.db;
    expect(consoleRedirect(null, "/audit")).toBe("/sign-in?next=%2Faudit");
    const forced = sessionView(db, { accountId: two.accountId, orgId: "ORG-0001" })!;
    expect(consoleRedirect(forced, "/audit")).toBe("/change-passcode");
    expect(homePathFor(forced.current)).toBe("/ministry");
    expect(resolveSession(db, { accountId: "ACC-0099", orgId: null })).toBeNull();
    expect(resolveSession(db, { accountId: two.accountId, orgId: "ORG-0099" })).toBeNull();
  });

  it("records a sign-out for the signed-in account and writes nothing without a session", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    await h.dispatch("recordSignOut", undefined);
    expect(h.state()!.db.audit.at(-1)).toMatchObject({ action: "auth.signed_out", actor: { accountId: "ACC-0001" } });
    const before = h.state()!.rev;
    h.as(null);
    await h.dispatch("recordSignOut", undefined);
    expect(h.state()!.rev).toBe(before);
  });

  it("changePasscode stores a new hash, clears the forced flag and audits; a stale previous hash is refused", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const two = await h.dispatch("addPlatformMember", await person("Admin Two", "admin2@example.com"));
    h.as(two.accountId, "ORG-0001");
    const current = h.state()!.db.accounts[1].passcode.hashB64;

    await expect(h.dispatch("changePasscode", { previousHashB64: "someone-else", passcode: await quickHash("brand-new-secret") })).rejects.toMatchObject({ code: "conflict" });
    await expect(h.dispatch("changePasscode", { previousHashB64: current, passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "AA==", hashB64: "AA==" } as never })).rejects.toMatchObject({ code: "invalid" });

    await h.dispatch("changePasscode", { previousHashB64: current, passcode: await quickHash("brand-new-secret") });
    const acc = h.state()!.db.accounts[1];
    expect(acc.mustChangePasscode).toBe(false);
    expect(await verifyPasscode("brand-new-secret", acc.passcode)).toBe(true);
    expect(await verifyPasscode("initial-passcode", acc.passcode)).toBe(false);
    expect(h.state()!.db.audit.at(-1)).toMatchObject({ action: "auth.passcode_changed", actor: { accountId: two.accountId } });
  });

  it("changePasscode needs a session", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    h.as(null);
    await expect(h.dispatch("changePasscode", { previousHashB64: "x", passcode: await quickHash("brand-new-secret") })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("backup bookkeeping commands", () => {
  it("backupExported records the time for admins only", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    await h.dispatch("backupExported", { files: 2, bytes: 1024 });
    expect(h.state()!.db.meta.lastBackupAt).toBe("2026-11-03T05:00:00.000Z");
    expect(h.state()!.db.audit.at(-1)).toMatchObject({ action: "backup.exported", params: { files: 2, bytes: 1024 } });
    h.as(null);
    await expect(h.dispatch("backupExported", undefined)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("has no backupImported command: nobody can plant an import entry in a live database (S2)", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const before = h.state()!.db.audit.length;
    for (const who of [null, "ACC-0001"]) {
      h.as(who, who ? "ORG-0001" : null);
      await expect(h.dispatch("backupImported" as never, { files: 3 } as never)).rejects.toMatchObject({ code: "invalid" });
    }
    expect(h.state()!.db.audit).toHaveLength(before);
    expect(Object.keys(COMMANDS)).not.toContain("backupImported");
  });
});
