import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { activeHref, navFor, pendingVerificationCount } from "@/lib/domain/views/nav";
import { bootstrapAdmin, newHarness, quickHash } from "./helpers";

afterEach(() => __resetLoaderForTests());

describe("navigation rail", () => {
  it("gives a platform admin the admin items and no firm or facility items", async () => {
    const h = newHarness(COMMANDS);
    const a = await bootstrapAdmin(h);
    const groups = navFor(h.state()!.db, { accountId: a.accountId, orgId: a.orgId });
    const labels = groups.flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toEqual(["Overview", "Verifications", "People", "Platform checklist", "Insights", "Tested products", "Reserved windows", "Audit log", "Guide", "Verify a record"]);
    expect(groups.flatMap((g) => g.items).every((i) => i.count === undefined)).toBe(true);
  });

  it("gives MoD oversight only insights, tested products, windows, audit, guide and verify", async () => {
    const h = newHarness(COMMANDS);
    const a = await bootstrapAdmin(h);
    const r = await h.dispatch("addPlatformMember", { name: "Obs", email: "obs@example.com", role: "mod_oversight", passcode: await quickHash("temporary-pass") });
    const groups = navFor(h.state()!.db, { accountId: r.accountId, orgId: a.orgId });
    expect(groups).toEqual([]); // must choose a passcode first
    h.as(r.accountId, a.orgId);
    await h.dispatch("changePasscode", { previousHashB64: h.state()!.db.accounts[1].passcode.hashB64, passcode: await quickHash("chosen-passcode") });
    const labels = navFor(h.state()!.db, { accountId: r.accountId, orgId: a.orgId }).flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toEqual(["Insights", "Tested products", "Reserved windows", "Audit log", "Guide", "Verify a record"]);
  });

  it("shows nothing when signed out and counts nothing pending on an empty platform", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    expect(navFor(h.state()!.db, null)).toEqual([]);
    expect(pendingVerificationCount(h.state()!.db)).toBe(0);
  });

  it("highlights the longest matching href", () => {
    const groups = [{ label: null, items: [{ href: "/facility", label: "Overview" }, { href: "/facility/tests", label: "Tests" }] }];
    expect(activeHref(groups, "/facility")).toBe("/facility");
    expect(activeHref(groups, "/facility/tests")).toBe("/facility/tests");
    expect(activeHref(groups, "/facility/tests/new")).toBe("/facility/tests");
    expect(activeHref(groups, "/facilities")).toBeNull();
  });
});
