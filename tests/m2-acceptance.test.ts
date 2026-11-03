// M2 acceptance lines (docs/plan.md section 7, end of M2) that the other test files do not already pin down.
// The screens themselves (banners, focus, layout) need a browser; see the hand-off notes for the manual checks.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { can } from "@/lib/domain/permissions";
import { navFor } from "@/lib/domain/views/nav";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

const hrefs = (db: Parameters<typeof navFor>[0], who: { accountId: string; orgId: string }) => navFor(db, who).flatMap((g) => g.items.map((i) => i.href));

describe("T-010: who sees the Staff page", () => {
  it("the owner has Staff, Tests, Profile and Checklist in the rail; an operator has Checklist but no Staff, Tests or Profile", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
    const op = await addStaff(h, "Operator One", "operator1@example.test", ["operator"]);
    const ra = await addStaff(h, "Authority One", "authority1@example.test", ["range_authority"]);
    await chooseOwnPasscode(h, op.accountId, f.facilityId);
    await chooseOwnPasscode(h, ra.accountId, f.facilityId);
    const db = h.state()!.db;

    const owner = hrefs(db, { accountId: f.ownerId, orgId: f.facilityId });
    expect(owner).toEqual(expect.arrayContaining(["/facility/staff", "/facility/tests", "/facility/profile", "/facility/checklist"]));

    const operator = hrefs(db, { accountId: op.accountId, orgId: f.facilityId });
    expect(operator).toContain("/facility/checklist");
    for (const h of ["/facility/staff", "/facility/tests", "/facility/profile"]) expect(operator).not.toContain(h);
    // the page itself shows "No access" (RequireCap) and the command refuses
    expect(can(db, { accountId: op.accountId, orgId: f.facilityId }, "facility.manage_staff")).toBe(false);
    h.as(op.accountId, f.facilityId);
    return expect(h.dispatch("addFacilityMember", { account: { mode: "existing", email: "owner1@example.test" }, roles: ["qa_liaison"] })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a range authority waiting for confirmation sees Tests only after an admin confirms (pending grants give no capability)", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
    const ra = await addStaff(h, "Authority One", "authority1@example.test", ["range_authority"]);
    await chooseOwnPasscode(h, ra.accountId, f.facilityId);
    const who = { accountId: ra.accountId, orgId: f.facilityId };
    expect(hrefs(h.state()!.db, who)).not.toContain("/facility/tests");
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "confirm" });
    expect(hrefs(h.state()!.db, who)).toContain("/facility/tests");
    expect(hrefs(h.state()!.db, who)).not.toContain("/facility/staff");
  });
});
