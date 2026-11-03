// M2-15: searching the facility directory (lib/core/search.ts) and what the directory and facility page show
// (lib/domain/views/directory.ts). Real dispatcher on fake-indexeddb for the views; no data is seeded.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { filterFacilities, searchFacilities, type SearchableFacility } from "@/lib/core/search";
import { COMMANDS } from "@/lib/domain/commands";
import type { Db } from "@/lib/domain/types";
import { directoryEntries, facilityPage, filterOptions } from "@/lib/domain/views/directory";
import { bootstrapAdmin, newHarness, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

// ---------- pure search ----------

const fac = (over: Partial<SearchableFacility> & { id: string; name: string }): SearchableFacility => ({
  owningBody: "DRDO", owningBodyId: "DRDO", kind: "Proof range", kindId: "proof_range", city: "Balasore", state: "Odisha", description: "", tests: [], ...over
});
const A = fac({ id: "A", name: "Alpha Range", tests: [{ name: "Static firing", family: "rocket", standards: ["MIL-STD-810"] }], description: "Open-air range by the sea" });
const B = fac({ id: "B", name: "Beta Lab", kind: "Lab", kindId: "lab", owningBody: "DGQA", owningBodyId: "DGQA", city: "Pune", state: "Maharashtra", tests: [{ name: "Vibration", family: "environmental", standards: ["155 mm gauge", "IS 9000"] }] });
const C = fac({ id: "C", name: "Static Works", kind: "Lab", kindId: "lab", city: "Nagpur", state: "Maharashtra", tests: [{ name: "Drop test", family: "environmental", standards: [] }] });
const ALL = [C, B, A];
const ids = (xs: SearchableFacility[]) => xs.map((x) => x.id);

describe("searchFacilities", () => {
  it("an empty query keeps every facility, by name", () => {
    expect(ids(searchFacilities(ALL, ""))).toEqual(["A", "B", "C"]);
    expect(ids(searchFacilities(ALL, "   "))).toEqual(["A", "B", "C"]);
  });

  it("every word must match somewhere", () => {
    expect(ids(searchFacilities(ALL, "static firing"))).toEqual(["A"]);
    expect(ids(searchFacilities(ALL, "static zzz"))).toEqual([]);
    expect(ids(searchFacilities(ALL, "lab maharashtra"))).toEqual(["B", "C"]);
  });

  it("ranks a name match above a test match above a place match, and ties by name", () => {
    // "static" is a name word at C and a test name at A, so C comes first.
    expect(ids(searchFacilities(ALL, "static"))).toEqual(["C", "A"]);
    // "pune" is a place at B only.
    expect(ids(searchFacilities(ALL, "pune"))).toEqual(["B"]);
    // "environmental" is a test family at B and C, equal weight, so by name.
    expect(ids(searchFacilities(ALL, "environmental"))).toEqual(["B", "C"]);
  });

  it("finds a standard, ignoring case, spaces and hyphens", () => {
    expect(ids(searchFacilities(ALL, "mil-std-810"))).toEqual(["A"]);
    expect(ids(searchFacilities(ALL, "MILSTD810"))).toEqual(["A"]);
    expect(ids(searchFacilities(ALL, "155mm"))).toEqual(["B"]);
    expect(ids(searchFacilities(ALL, "155 MM"))).toEqual(["B"]);
  });

  it("looks in the description last", () => {
    expect(ids(searchFacilities(ALL, "open-air sea"))).toEqual(["A"]);
  });

  it("does not match a very short word loosely inside spaced text", () => {
    // "ab" is two characters: only a plain substring counts, and "a b range" has no "ab" in it ...
    expect(ids(searchFacilities([fac({ id: "X", name: "A B Range" })], "ab"))).toEqual([]);
    // ... while a longer word does (“abr” finds “A B Range” once spaces are ignored).
    expect(ids(searchFacilities([fac({ id: "X", name: "A B Range" })], "abr"))).toEqual(["X"]);
  });

  it("filters narrow the list before the words do", () => {
    expect(ids(searchFacilities(ALL, "", { kind: "lab" }))).toEqual(["B", "C"]);
    expect(ids(searchFacilities(ALL, "", { owningBody: "DGQA" }))).toEqual(["B"]);
    expect(ids(searchFacilities(ALL, "", { family: "Environmental" }))).toEqual(["B", "C"]);
    expect(ids(searchFacilities(ALL, "static", { kind: "lab" }))).toEqual(["C"]);
    expect(ids(filterFacilities(ALL, { kind: "lab", owningBody: "DRDO" }))).toEqual(["C"]);
  });

  it("does not change its input", () => {
    const copy = [...ALL];
    searchFacilities(ALL, "static");
    expect(ALL).toEqual(copy);
  });
});

// ---------- directory and facility page ----------

const TEST = { name: "Static firing", family: "Rocket", standards: ["MIL-STD-810"], trialHours: 2, setupHours: 1, signoffRoles: ["operator" as const, "firm_representative" as const] };

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const db = () => h.state()!.db as Db;
  return { h, admin, db };
}

describe("directory", () => {
  it("lists a verified facility only once it has an active test, and drops it when its last test is removed", async () => {
    const { h, admin, db } = await world();
    const a = await setupFacility(h as never, admin, { name: "Proof Range A" });
    expect(directoryEntries(db())).toEqual([]);
    const t = await h.dispatch("saveTest", TEST);
    expect(directoryEntries(db()).map((e) => e.name)).toEqual(["Proof Range A"]);
    expect(directoryEntries(db())[0]).toMatchObject({ id: a.facilityId, kind: "Proof range", kindId: "proof_range", testNames: ["Static firing"], tests: [{ name: "Static firing", family: "rocket" }] });
    await h.dispatch("deactivateTest", { id: t.testId });
    expect(directoryEntries(db())).toEqual([]);
  });

  it("never lists a pending facility, even with a test", async () => {
    const { h, admin, db } = await world();
    await setupFacility(h as never, admin, { name: "Pending Range", verify: false });
    await h.dispatch("saveTest", TEST);
    expect(directoryEntries(db())).toEqual([]);
  });

  it("a test saved at one facility appears only on that facility", async () => {
    const { h, admin, db } = await world();
    await setupFacility(h as never, admin, { name: "Range One", email: "one@example.test" });
    await h.dispatch("saveTest", TEST);
    await setupFacility(h as never, admin, { name: "Range Two", email: "two@example.test" });
    await h.dispatch("saveTest", { ...TEST, name: "Vibration", family: "Environmental", standards: [] });
    const found = (q: string) => searchFacilities(directoryEntries(db()), q).map((e) => e.name);
    expect(found("static firing")).toEqual(["Range One"]);
    expect(found("vibration")).toEqual(["Range Two"]);
    expect(filterOptions(directoryEntries(db())).families).toEqual(["environmental", "rocket"]);
  });

  it("offers only the filter values that listed facilities have", async () => {
    const { h, admin, db } = await world();
    await setupFacility(h as never, admin, { name: "Lab One", kind: "lab" });
    await h.dispatch("saveTest", TEST);
    await setupFacility(h as never, admin, { name: "Pending Range", email: "p@example.test", verify: false });
    await h.dispatch("saveTest", TEST);
    const o = filterOptions(directoryEntries(db()));
    expect(o.kinds).toEqual([{ id: "lab", label: "Lab" }]);
    expect(o.owningBodies.map((b) => b.id)).toHaveLength(1);
  });
});

describe("facilityPage", () => {
  async function two() {
    const w = await world();
    const a = await setupFacility(w.h as never, w.admin, { name: "Proof Range A", email: "a@example.test" });
    await w.h.dispatch("updateFacilityProfile", { excludedItems: "No nuclear items", safetyLimits: "Maximum 155 mm", numericLimits: [{ label: "Maximum charge", value: 12.5, unit: "kg" }] });
    await w.h.dispatch("saveTest", TEST);
    const p = await setupFacility(w.h as never, w.admin, { name: "Pending Range", email: "p@example.test", verify: false });
    const firm = await setupFirm(w.h as never, w.admin, { name: "Alpha Defence", email: "firm@example.test" });
    return { ...w, a, p, firm };
  }

  it("shows a verified facility with tests to a firm admin, with the start-an-application action", async () => {
    const { db, a, firm } = await two();
    const r = facilityPage(db(), { accountId: firm.accountId, orgId: firm.firmId }, a.facilityId);
    expect(r).toMatchObject({ status: "ok", preview: false, canStartApplication: true });
    if (r.status !== "ok") return;
    expect(r.facility).toMatchObject({
      name: "Proof Range A", excludedItems: "No nuclear items", safetyLimits: "Maximum 155 mm",
      numericLimits: [{ label: "Maximum charge", value: 12.5, unit: "kg" }],
      tests: [{ name: "Static firing", standards: ["MIL-STD-810"], signoffs: ["Operator", "Firm representative"], trialHours: 2, setupHours: 1 }]
    });
    expect(r.facility.nodalOfficer.email).toContain("@");
  });

  it("a pending firm can start an application too (the workspace shows the submit restriction)", async () => {
    const { h, admin, db, a } = await two();
    const pendingFirm = await setupFirm(h as never, admin, { name: "Pending Firm", email: "pf@example.test", verify: false });
    expect(facilityPage(db(), { accountId: pendingFirm.accountId, orgId: pendingFirm.firmId }, a.facilityId)).toMatchObject({ status: "ok", canStartApplication: true });
  });

  it("staff and platform people can read it but are not offered to start an application", async () => {
    const { db, a, admin } = await two();
    expect(facilityPage(db(), { accountId: a.ownerId, orgId: a.facilityId }, a.facilityId)).toMatchObject({ status: "ok", preview: false, canStartApplication: false });
    expect(facilityPage(db(), { accountId: admin.accountId, orgId: admin.orgId }, a.facilityId)).toMatchObject({ status: "ok", canStartApplication: false });
  });

  it("a pending facility is unavailable to everyone but its own members, who get a preview", async () => {
    const { db, p, a, firm, admin } = await two();
    const pendingId = p.facilityId;
    expect(facilityPage(db(), { accountId: firm.accountId, orgId: firm.firmId }, pendingId)).toEqual({ status: "unavailable" });
    expect(facilityPage(db(), { accountId: admin.accountId, orgId: admin.orgId }, pendingId)).toEqual({ status: "unavailable" });
    expect(facilityPage(db(), { accountId: a.ownerId, orgId: a.facilityId }, pendingId)).toEqual({ status: "unavailable" }); // another facility's owner
    expect(facilityPage(db(), null, pendingId)).toEqual({ status: "unavailable" });
    expect(facilityPage(db(), { accountId: p.ownerId, orgId: pendingId }, pendingId)).toMatchObject({ status: "ok", preview: true, canStartApplication: false });
  });

  it("a verified facility with no active test is a preview for its members and unavailable to firms", async () => {
    const { h, admin, db, firm } = await two();
    const lab = await setupFacility(h as never, admin, { name: "Empty Lab", email: "e@example.test", kind: "lab" });
    expect(facilityPage(db(), { accountId: firm.accountId, orgId: firm.firmId }, lab.facilityId)).toEqual({ status: "unavailable" });
    expect(facilityPage(db(), { accountId: lab.ownerId, orgId: lab.facilityId }, lab.facilityId)).toMatchObject({ status: "ok", preview: true });
  });

  it("an unknown id is unavailable", async () => {
    const { db, firm } = await two();
    expect(facilityPage(db(), { accountId: firm.accountId, orgId: firm.firmId }, "ORG-9999")).toEqual({ status: "unavailable" });
  });
});
