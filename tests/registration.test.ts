// M2-01: registering a firm or a facility, verifying, rejecting, resubmitting, and the self-approval guards.
// Everything goes through the real dispatcher on fake-indexeddb; the only test-only command appoints a range authority,
// because the staff commands arrive in M2-05.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { verifyPasscode } from "@/lib/core/passcode";
import { DEFAULT_WEIGHTS } from "@/lib/core/scheduler";
import { COMMANDS } from "@/lib/domain/commands";
import type { Command } from "@/lib/domain/commands/types";
import { actorStamp } from "@/lib/domain/stamp";
import type { Db, FacilityOrg, FirmOrg } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { pendingAppointments, verificationDetail, verificationList } from "@/lib/domain/views/admin";
import { visibleAudit } from "@/lib/domain/views/audit";
import { verifiedFacilities } from "@/lib/domain/views/directory";
import { verificationSummary, verifiedBadgeText } from "@/lib/domain/views/registration";
import { bootstrapAdmin, facilityInput, fileInput, firmInput, newHarness, quickHash } from "./helpers";

afterEach(() => __resetLoaderForTests());

// Test-only: the owner of a facility is appointed range authority (what addFacilityMember/grantRole will do in M2-05).
const appointRa: Command<{ membershipId: string }, void> = (d, ctx, i) => {
  const m = d.memberships.find((x) => x.id === i.membershipId)!;
  m.grants.push({ role: "range_authority", status: "pending_confirmation", grantedBy: actorStamp(d, { accountId: m.accountId, orgId: m.orgId }), grantedAt: ctx.now });
};
const COMMANDS_PLUS = { ...COMMANDS, appointRa };

async function setup() {
  const h = newHarness(COMMANDS_PLUS);
  const admin = await bootstrapAdmin(h);
  const db = () => h.state()!.db as Db;
  const two = await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two") });
  const obs = await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs") });
  // the two new accounts choose their own passcode before they can act
  for (const who of [two, obs]) {
    h.as(who.accountId, admin.orgId);
    await h.dispatch("changePasscode", { previousHashB64: db().accounts.find((a) => a.id === who.accountId)!.passcode.hashB64, passcode: await quickHash("my-own-passcode") });
  }
  h.as(null);
  return { h, admin, two, obs, db };
}

describe("registerFirm", () => {
  it("registers a firm without a CIN: account, pending firm, firm_admin membership, evidence file, audit", async () => {
    const { h, db } = await setup();
    const r = await h.dispatch("registerFirm", await firmInput({ firm: { pan: "abcde1234f" } }));
    expect(r).toEqual({ accountId: "ACC-0004", firmId: "ORG-0002" });

    const firm = db().orgs.find((o) => o.id === r.firmId) as FirmOrg;
    expect(firm).toMatchObject({ kind: "firm", name: "Alpha Defence Pvt Ltd", firmType: "startup", pan: "ABCDE1234F", evidenceDocIds: ["DOC-0001"], createdBy: "ACC-0004" });
    expect(firm.cin).toBeUndefined();
    expect(firm.verification.status).toBe("pending");
    expect(firm.verification.history).toMatchObject([{ kind: "registered", by: { accountId: "ACC-0004", name: "Firm Admin A", orgId: "ORG-0002", orgKind: "firm", roles: ["firm_admin"] } }]);

    expect(db().memberships.at(-1)).toMatchObject({ id: "MEM-0004", accountId: "ACC-0004", orgId: "ORG-0002", grants: [{ role: "firm_admin", status: "active" }] });
    const account = db().accounts.find((a) => a.id === "ACC-0004")!;
    expect(account).toMatchObject({ email: "firma@example.test", mustChangePasscode: false, createdBy: null });
    expect(await verifyPasscode("firm-a-passcode", account.passcode)).toBe(true);

    expect(db().firmDocuments).toMatchObject([{ id: "DOC-0001", firmId: "ORG-0002", type: "pan", title: "PAN", archived: false, file: { name: "pan-copy.pdf", declaredUnclassified: { accountId: "ACC-0004" } } }]);
    expect(db().audit.at(-1)).toMatchObject({ action: "org.registered", scope: { firmId: "ORG-0002" }, actor: { name: "Firm Admin A", orgName: "Alpha Defence Pvt Ltd" } });
    expect(validateDb(db())).toEqual([]);
    expect(JSON.stringify(db())).not.toContain("firm-a-passcode");
  });

  it("accepts a PAN that does not look like one (the form only hints) and optional CIN, GST, signatory email", async () => {
    const { h, db } = await setup();
    await h.dispatch("registerFirm", await firmInput({ firm: { pan: "not-a-pan", cin: "u12345mh2020ptc123456", gst: "27abcde1234f1z5", signatory: { name: "S", designation: "D", email: "S@Example.test" } } }));
    expect(db().orgs.at(-1)).toMatchObject({ pan: "NOT-A-PAN", cin: "U12345MH2020PTC123456", gst: "27ABCDE1234F1Z5", signatory: { email: "s@example.test" } });
  });

  it("refuses until the platform exists, and a refused registration creates nothing", async () => {
    const h = newHarness(COMMANDS_PLUS);
    await expect(h.dispatch("registerFirm", await firmInput())).rejects.toMatchObject({ code: "conflict", message: "The platform has not been set up yet. Ask the platform administrator to set it up first." });
    await expect(h.dispatch("registerFacility", await facilityInput())).rejects.toMatchObject({ code: "conflict" });
    expect(h.state()?.db.accounts ?? []).toEqual([]);
  });

  it("refuses bad forms before creating anything: no evidence, no unclassified tick, bad PIN, wrong type, duplicate email", async () => {
    const { h, db } = await setup();
    const before = db();
    const bad = async (over: Parameters<typeof firmInput>[0], code: string, text?: RegExp) => {
      const p = h.dispatch("registerFirm", await firmInput(over));
      await expect(p).rejects.toMatchObject({ code });
      if (text) await expect(p).rejects.toThrow(text);
    };
    await bad({ evidence: [] }, "invalid", /at least one evidence file/);
    await bad({ evidence: [{ file: await fileInput("a.pdf", "a", { unclassified: false }), docType: "pan" }] }, "invalid", /unclassified/);
    await bad({ evidence: [{ file: await fileInput("a.pdf", "a"), docType: "financials" as never }] }, "invalid", /what each evidence file is/);
    await bad({ evidence: [{ file: await fileInput("a.pdf", "a", { sha256: "xyz" }), docType: "pan" }] }, "invalid", /fingerprint/);
    await bad({ firm: { address: { line1: "x", city: "c", state: "s", pin: "12" } } }, "invalid", /PIN code must be 6 digits/);
    await bad({ firm: { firmType: "ministry" as never } }, "invalid", /type of firm/);
    await bad({ firm: { firmType: "other" } }, "invalid", /Firm type is required/);
    await bad({ firm: { name: "  " } }, "invalid", /Firm name is required/);
    await bad({ pan: "" }, "invalid", /PAN is required/);
    expect(db()).toBe(before); // nothing at all was written

    await h.dispatch("registerFirm", await firmInput());
    await bad({ name: "Second Firm" }, "conflict", /already exists/); // same email
  });

  it("an existing signed-in account can register another organisation and keeps its passcode", async () => {
    const { h, db } = await setup();
    const first = await h.dispatch("registerFirm", await firmInput());
    h.as(first.accountId, first.firmId);
    const second = await h.dispatch("registerFirm", await firmInput({ name: "Alpha Two", registrant: { mode: "existing" } }));
    expect(second.accountId).toBe(first.accountId);
    expect(db().accounts.filter((a) => a.email === "firma@example.test")).toHaveLength(1);
    expect(db().memberships.filter((m) => m.accountId === first.accountId).map((m) => m.orgId)).toEqual([first.firmId, second.firmId]);
    expect(db().audit.at(-1)).toMatchObject({ action: "org.registered", actor: { accountId: first.accountId, orgId: second.firmId } });
    // "existing" without a session is refused
    h.as(null);
    await expect(h.dispatch("registerFirm", await firmInput({ registrant: { mode: "existing" } }))).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("registerFacility", () => {
  it("creates a pending facility with its empty checklist layer, priority rule v1 and an owner", async () => {
    const { h, db } = await setup();
    const r = await h.dispatch("registerFacility", await facilityInput());
    expect(r).toEqual({ accountId: "ACC-0004", facilityId: "ORG-0002" });

    const f = db().orgs.find((o) => o.id === r.facilityId) as FacilityOrg;
    expect(f).toMatchObject({
      kind: "facility", name: "Proof Range A", owningBody: "DRDO", facilityKind: "proof_range",
      excludedItems: "", safetyLimits: "", numericLimits: [], customRoles: [], settings: { firmMayAddRecordFiles: true },
      batching: { calibres: [], instrumentation: [], safetyTemplates: [] },
      authorisingLetter: { name: "authorising-letter.pdf", declaredUnclassified: { accountId: "ACC-0004" } }
    });
    expect(f.verification.status).toBe("pending");
    expect(db().memberships.at(-1)).toMatchObject({ orgId: r.facilityId, grants: [{ role: "facility_owner", status: "active" }] });
    expect(db().checklistLayers.find((l) => l.id === r.facilityId)).toEqual({
      id: r.facilityId, kind: "facility", facilityId: r.facilityId, draft: { lines: [], questions: [], overrides: [] }, versions: [], nextLineNo: 1, nextQuestionNo: 1
    });
    expect(db().priorityRules).toEqual([{
      facilityId: r.facilityId, version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true,
      note: "AstraTest defaults, not SOP", createdAt: "2026-11-03T05:00:00.000Z", createdBy: null
    }]);
    expect(db().audit.at(-1)).toMatchObject({ action: "org.registered", scope: { facilityId: r.facilityId }, actor: { name: "Owner One" } });
    expect(validateDb(db())).toEqual([]);
  });

  it("needs the authorising letter, a known owning body and kind, and a nodal officer email", async () => {
    const { h } = await setup();
    const base = await facilityInput();
    const attempt = (over: object) => h.dispatch("registerFacility", { ...base, ...over } as typeof base);
    await expect(attempt({ authorisingLetter: undefined })).rejects.toThrow(/authorising letter/);
    await expect(attempt({ facility: { ...base.facility, owningBody: "Other" } })).rejects.toThrow(/Owning body is required/);
    await expect(attempt({ facility: { ...base.facility, facilityKind: "airfield" } })).rejects.toThrow(/kind of facility/);
    await expect(attempt({ facility: { ...base.facility, nodalOfficer: { ...base.facility.nodalOfficer, email: "nope" } } })).rejects.toThrow(/email address/);
    await expect(attempt({ authorisingLetter: { ...base.authorisingLetter, unclassified: false } })).rejects.toThrow(/unclassified/);
    const ok = await attempt({ facility: { ...base.facility, owningBody: "Other", owningBodyOther: "State range" } });
    expect(ok.facilityId).toBe("ORG-0002");
  });
});

describe("decideVerification", () => {
  it("verify records who checked what; the badge text names the verifier and date", async () => {
    const { h, two, db } = await setup();
    const r = await h.dispatch("registerFirm", await firmInput());
    h.as(two.accountId, "ORG-0001");
    expect(await h.dispatch("decideVerification", { orgId: r.firmId, decision: "verify", note: "Registration documents checked by a person; no registry lookup" })).toEqual({ status: "verified" });

    const firm = db().orgs.find((o) => o.id === r.firmId)!;
    expect(firm.verification.status).toBe("verified");
    expect(firm.verification.history.map((e) => e.kind)).toEqual(["registered", "verified"]);
    expect(firm.verification.history[1]).toMatchObject({ note: "Registration documents checked by a person; no registry lookup", by: { name: "Admin Two", orgName: "Platform (MoD)", roles: ["platform_admin"] } });
    expect(verifiedBadgeText(firm, (iso) => iso.slice(0, 10))).toBe("Verified: documents checked by Admin Two on 2026-11-03; no registry lookup. Note: Registration documents checked by a person; no registry lookup");
    expect(db().audit.at(-1)).toMatchObject({ action: "org.verified", scope: { firmId: r.firmId }, actor: { name: "Admin Two" } });
    // verified is final: no second decision
    await expect(h.dispatch("decideVerification", { orgId: r.firmId, decision: "reject", note: "changed my mind" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("reject needs a reason and the registrant sees it exactly as written", async () => {
    const { h, admin, db } = await setup();
    const r = await h.dispatch("registerFacility", await facilityInput());
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("decideVerification", { orgId: r.facilityId, decision: "reject", note: "  " })).rejects.toThrow(/reason for rejecting/);
    await expect(h.dispatch("decideVerification", { orgId: r.facilityId, decision: "verify", note: "" })).rejects.toThrow(/what was checked/);
    await h.dispatch("decideVerification", { orgId: r.facilityId, decision: "reject", note: "Authorising letter unreadable" });
    const f = db().orgs.find((o) => o.id === r.facilityId)!;
    expect(verificationSummary(f)).toMatchObject({ status: "rejected", rejectionReason: "Authorising letter unreadable", event: { by: { name: "Admin One" } } });
    expect(db().audit.at(-1)).toMatchObject({ action: "org.rejected", scope: { facilityId: r.facilityId } });
    // a rejected registration cannot be verified until it is resubmitted
    await expect(h.dispatch("decideVerification", { orgId: r.facilityId, decision: "verify", note: "ok" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("an admin who is a member of the organisation cannot verify it, but another admin can", async () => {
    const { h, admin, two, db } = await setup();
    h.as(admin.accountId, admin.orgId);
    // Admin One registers a firm with the account they are signed in with
    const mine = await h.dispatch("registerFirm", await firmInput({ registrant: { mode: "existing" }, name: "Admin One's Firm", email: "unused@example.test" }));
    expect(mine.accountId).toBe(admin.accountId);
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("decideVerification", { orgId: mine.firmId, decision: "verify", note: "ok" })).rejects.toMatchObject({
      code: "forbidden", message: "You are a member of this organisation, so another admin must verify it."
    });
    expect(verificationDetail(db(), mine.firmId, { accountId: admin.accountId, orgId: admin.orgId })).toMatchObject({ canDecide: false, cannotDecideReason: "You are a member of this organisation, so another admin must verify it." });
    h.as(two.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: mine.firmId, decision: "verify", note: "checked" });
    expect(db().orgs.find((o) => o.id === mine.firmId)!.verification.status).toBe("verified");
  });

  it("only a platform admin may decide: oversight, firm and facility accounts are refused", async () => {
    const { h, admin, obs, db } = await setup();
    const firm = await h.dispatch("registerFirm", await firmInput());
    const fac = await h.dispatch("registerFacility", await facilityInput());
    const attempt = { orgId: firm.firmId, decision: "verify" as const, note: "ok" };
    h.as(obs.accountId, admin.orgId);
    await expect(h.dispatch("decideVerification", attempt)).rejects.toMatchObject({ code: "forbidden" });
    h.as(firm.accountId, firm.firmId);
    await expect(h.dispatch("decideVerification", attempt)).rejects.toMatchObject({ code: "forbidden" });
    h.as(fac.accountId, fac.facilityId);
    await expect(h.dispatch("decideVerification", attempt)).rejects.toMatchObject({ code: "forbidden" });
    h.as(null);
    await expect(h.dispatch("decideVerification", attempt)).rejects.toMatchObject({ code: "forbidden" });
    expect(db().orgs.find((o) => o.id === firm.firmId)!.verification.status).toBe("pending");
  });

  it("unknown organisations and the platform organisation cannot be decided", async () => {
    const { h, admin } = await setup();
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0099", decision: "verify", note: "x" })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("decideVerification", { orgId: admin.orgId, decision: "verify", note: "x" })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("decideVerification", { orgId: admin.orgId, decision: "approve" as never, note: "x" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("resubmitRegistration", () => {
  it("keeps the whole history: registered, rejected, resubmitted, then verified", async () => {
    const { h, admin, db } = await setup();
    const r = await h.dispatch("registerFirm", await firmInput());
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: r.firmId, decision: "reject", note: "PAN document unreadable" });

    h.as(r.accountId, r.firmId);
    await expect(h.dispatch("resubmitRegistration", { note: "  " })).rejects.toThrow(/What changed is required/);
    h.setNow("2026-11-05T05:00:00.000Z");
    await h.dispatch("resubmitRegistration", { note: "Uploaded a clearer scan" });
    const firm = () => db().orgs.find((o) => o.id === r.firmId)!;
    expect(firm().verification.status).toBe("pending");
    expect(firm().verification.history.map((e) => [e.kind, e.note])).toEqual([
      ["registered", "Registered for verification"], ["rejected", "PAN document unreadable"], ["resubmitted", "Uploaded a clearer scan"]
    ]);
    expect(db().audit.at(-1)).toMatchObject({ action: "org.resubmitted", scope: { firmId: r.firmId } });
    await expect(h.dispatch("resubmitRegistration", { note: "again" })).rejects.toMatchObject({ code: "not_allowed_in_state" }); // already pending

    // the admin screen still shows the earlier rejection, and "waiting" counts from the resubmission
    const detail = verificationDetail(db(), r.firmId, { accountId: admin.accountId, orgId: admin.orgId })!;
    expect(detail.history.map((x) => x.label)).toEqual(["Registered", "Rejected", "Resubmitted"]);
    expect(verificationList(db(), "2026-11-08").pending).toMatchObject([{ orgId: r.firmId, waitingDays: 3, since: "2026-11-05T05:00:00.000Z" }]);

    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: r.firmId, decision: "verify", note: "Clear scan checked" });
    expect(firm().verification.history.map((e) => e.kind)).toEqual(["registered", "rejected", "resubmitted", "verified"]);
  });

  it("works for a facility owner, and nobody else can resubmit someone else's registration", async () => {
    const { h, admin, db } = await setup();
    const fac = await h.dispatch("registerFacility", await facilityInput());
    const firm = await h.dispatch("registerFirm", await firmInput());
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: fac.facilityId, decision: "reject", note: "Letter missing signature" });

    h.as(firm.accountId, firm.firmId); // a firm admin acting for their own (pending) firm: wrong org, and not rejected
    await expect(h.dispatch("resubmitRegistration", { note: "x".repeat(10) })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    h.as(firm.accountId, fac.facilityId); // acting for a facility they do not belong to
    await expect(h.dispatch("resubmitRegistration", { note: "please" })).rejects.toMatchObject({ code: "forbidden" });
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("resubmitRegistration", { note: "please" })).rejects.toMatchObject({ code: "forbidden" });

    h.as(fac.accountId, fac.facilityId);
    await h.dispatch("resubmitRegistration", { note: "Signed letter attached" });
    expect(db().orgs.find((o) => o.id === fac.facilityId)!.verification.status).toBe("pending");
  });
});

describe("the facility directory view", () => {
  it("lists a facility only after it is verified; pending and rejected ones are absent", async () => {
    const { h, admin, db } = await setup();
    expect(verifiedFacilities(db())).toEqual([]);
    const a = await h.dispatch("registerFacility", await facilityInput());
    const b = await h.dispatch("registerFacility", await facilityInput({ name: "Lab B", email: "owner2@example.test", facility: { facilityKind: "lab", location: { line1: "x", city: "Kanpur", state: "Uttar Pradesh", pin: "208001" } } }));
    expect(verifiedFacilities(db())).toEqual([]); // pending facilities are not listed to firms

    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: a.facilityId, decision: "verify", note: "ok" });
    await h.dispatch("decideVerification", { orgId: b.facilityId, decision: "reject", note: "Not an authorised facility" });
    expect(verifiedFacilities(db())).toEqual([{ id: a.facilityId, name: "Proof Range A", owningBody: "DRDO", kind: "Proof range", city: "Balasore", state: "Odisha" }]);

    // the audit log of the facility owner holds both events; the other facility's owner sees only their own
    const ownerA = { accountId: a.accountId, orgId: a.facilityId };
    expect(visibleAudit(db(), ownerA).map((e) => e.action)).toEqual(["org.registered", "org.verified"]);
    const ownerB = { accountId: b.accountId, orgId: b.facilityId };
    expect(visibleAudit(db(), ownerB).map((e) => e.action)).toEqual(["org.registered", "org.rejected"]);
  });
});

describe("confirmRoleGrant", () => {
  async function withOwner(kind: "proof_range" | "lab" = "proof_range") {
    const s = await setup();
    const fac = await s.h.dispatch("registerFacility", await facilityInput({ facility: { facilityKind: kind } }));
    s.h.as(fac.accountId, fac.facilityId);
    const membershipId = s.db().memberships.find((m) => m.accountId === fac.accountId)!.id;
    await s.h.dispatch("appointRa", { membershipId });
    return { ...s, fac, membershipId };
  }

  it("a pending range authority has no range authority capabilities until an admin confirms", async () => {
    const { h, two, fac, membershipId, db } = await withOwner();
    expect(pendingAppointments(db(), { accountId: two.accountId, orgId: "ORG-0001" })).toMatchObject([
      { membershipId, roleLabel: "Range authority", accountName: "Owner One", facilityName: "Proof Range A", cannotConfirmReason: "Verify the facility first." }
    ]);
    h.as(two.accountId, "ORG-0001");
    await expect(h.dispatch("confirmRoleGrant", { membershipId, role: "range_authority", decision: "confirm" })).rejects.toMatchObject({ code: "not_allowed_in_state", message: "Verify the facility first." });

    await h.dispatch("decideVerification", { orgId: fac.facilityId, decision: "verify", note: "ok" });
    await h.dispatch("confirmRoleGrant", { membershipId, role: "range_authority", decision: "confirm" });
    const grant = db().memberships.find((m) => m.id === membershipId)!.grants.find((g) => g.role === "range_authority")!;
    expect(grant).toMatchObject({ status: "active", decidedBy: { name: "Admin Two" }, decidedAt: "2026-11-03T05:00:00.000Z" });
    expect(db().audit.at(-1)).toMatchObject({ action: "role.confirmed", scope: { facilityId: fac.facilityId }, params: { role: "Range authority", account: "Owner One" } });
    expect(pendingAppointments(db(), null)).toEqual([]);
    await expect(h.dispatch("confirmRoleGrant", { membershipId, role: "range_authority", decision: "confirm" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("refusing needs a reason and works on an unverified facility; confirming needs a proof range", async () => {
    const lab = await withOwner("lab");
    lab.h.as(lab.two.accountId, "ORG-0001");
    await lab.h.dispatch("decideVerification", { orgId: lab.fac.facilityId, decision: "verify", note: "ok" });
    await expect(lab.h.dispatch("confirmRoleGrant", { membershipId: lab.membershipId, role: "range_authority", decision: "confirm" })).rejects.toThrow(/only at a proof range/);
    await expect(lab.h.dispatch("confirmRoleGrant", { membershipId: lab.membershipId, role: "range_authority", decision: "refuse" })).rejects.toThrow(/reason for refusing/);
    await lab.h.dispatch("confirmRoleGrant", { membershipId: lab.membershipId, role: "range_authority", decision: "refuse", note: "Labs do not use reserved windows" });
    expect(lab.db().memberships.find((m) => m.id === lab.membershipId)!.grants.find((g) => g.role === "range_authority")).toMatchObject({ status: "refused", note: "Labs do not use reserved windows" });
    expect(lab.db().audit.at(-1)!.action).toBe("role.refused");
  });

  it("only a platform admin who is not a member of the facility can decide", async () => {
    const { h, admin, obs, fac, membershipId } = await withOwner();
    const input = { membershipId, role: "range_authority" as const, decision: "refuse" as const, note: "no" };
    h.as(obs.accountId, admin.orgId);
    await expect(h.dispatch("confirmRoleGrant", input)).rejects.toMatchObject({ code: "forbidden" });
    h.as(fac.accountId, fac.facilityId);
    await expect(h.dispatch("confirmRoleGrant", input)).rejects.toMatchObject({ code: "forbidden" });
    h.as(null);
    await expect(h.dispatch("confirmRoleGrant", input)).rejects.toMatchObject({ code: "forbidden" });
  });
});
