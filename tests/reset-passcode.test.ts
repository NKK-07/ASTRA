// Review NIT 12: a platform admin can reset another platform person's passcode; nobody else can, and not for firm or facility accounts.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { verifyPasscode } from "@/lib/core/passcode";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { RESET_NOT_PLATFORM_ONLY_MESSAGE, RESET_SELF_MESSAGE } from "@/lib/domain/commands/platform";
import { visibleAudit } from "@/lib/domain/views/audit";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, quickHash, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const two = await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two-pass") });
  const obs = await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs-pass") });
  await chooseOwnPasscode(h, two.accountId, admin.orgId);
  await chooseOwnPasscode(h, obs.accountId, admin.orgId);
  h.as(admin.accountId, admin.orgId);
  const account = (id: string) => h.state()!.db.accounts.find((a) => a.id === id)!;
  return { h, admin, two, obs, account };
}

describe("resetPasscode", () => {
  it("an admin sets a new initial passcode for another platform person, who must choose their own at next sign-in", async () => {
    const { h, admin, two, obs, account } = await world();
    await h.dispatch("resetPasscode", { accountId: obs.accountId, passcode: await quickHash("reset-by-admin") });
    expect(account(obs.accountId).mustChangePasscode).toBe(true);
    expect(await verifyPasscode("reset-by-admin", account(obs.accountId).passcode)).toBe(true);
    expect(await verifyPasscode("obs-one-own-pass", account(obs.accountId).passcode)).toBe(false);
    // a person with a reset passcode cannot act until they choose a new one
    h.as(obs.accountId, admin.orgId);
    await expect(h.dispatch("resetPasscode", { accountId: two.accountId, passcode: await quickHash("another-reset") })).rejects.toMatchObject({ code: "forbidden" });
    // another admin can reset the first admin too
    h.as(two.accountId, admin.orgId);
    await h.dispatch("resetPasscode", { accountId: admin.accountId, passcode: await quickHash("reset-admin-one") });
    expect(account(admin.accountId).mustChangePasscode).toBe(true);
  });

  it("is audited under the admin's name, never stores the plain passcode, and the database stays valid", async () => {
    const { h, admin, obs } = await world();
    await h.dispatch("resetPasscode", { accountId: obs.accountId, passcode: await quickHash("reset-by-admin") });
    const entry = h.state()!.db.audit.at(-1)!;
    expect(entry).toMatchObject({ action: "auth.passcode_reset", target: { kind: "account", id: obs.accountId }, params: { account: "Oversight One" }, actor: { name: "Admin One" } });
    expect(JSON.stringify(h.state()!.db)).not.toContain("reset-by-admin");
    expect(visibleAudit(h.state()!.db, { accountId: admin.accountId, orgId: admin.orgId }).at(-1)).toBe(entry);
  });

  it("refuses your own account, an unknown account and a bad passcode record, changing nothing", async () => {
    const { h, admin, obs } = await world();
    const before = h.state()!.db;
    await expect(h.dispatch("resetPasscode", { accountId: admin.accountId, passcode: await quickHash("reset-myself") })).rejects.toMatchObject({ code: "invalid", message: RESET_SELF_MESSAGE });
    await expect(h.dispatch("resetPasscode", { accountId: "ACC-0099", passcode: await quickHash("reset-nobody") })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("resetPasscode", { accountId: obs.accountId, passcode: { algo: "x" } as never })).rejects.toMatchObject({ code: "invalid" });
    expect(h.state()!.db).toBe(before);
  });

  it("does not reach firm or facility accounts, or a platform person who also works for one", async () => {
    const { h, admin, two } = await world();
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
    const staff = await addStaff(h, "Operator One", "operator1@example.test", ["operator"]);
    h.as(admin.accountId, admin.orgId);
    for (const target of [f.ownerId, staff.accountId]) {
      await expect(h.dispatch("resetPasscode", { accountId: target, passcode: await quickHash("reset-facility") })).rejects.toMatchObject({ code: "not_found" });
    }
    // Admin Two is also made a member of the facility: the platform admin may not reset it any more
    h.as(f.ownerId, f.facilityId);
    await h.dispatch("addFacilityMember", { account: { mode: "existing", email: "admin2@example.test" }, roles: ["qa_liaison"] });
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("resetPasscode", { accountId: two.accountId, passcode: await quickHash("reset-both") })).rejects.toMatchObject({ code: "forbidden", message: RESET_NOT_PLATFORM_ONLY_MESSAGE });
  });

  it("is for platform admins only: oversight, facility and firm accounts are refused by the registry sweep, and by name here", async () => {
    const { h, admin, two, obs } = await world();
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
    for (const [who, org] of [[obs.accountId, admin.orgId], [f.ownerId, f.facilityId], [null, null]] as const) {
      h.as(who, org);
      await expect(h.dispatch("resetPasscode", { accountId: two.accountId, passcode: await quickHash("reset-denied") })).rejects.toMatchObject({ code: "forbidden" });
    }
  });
});
