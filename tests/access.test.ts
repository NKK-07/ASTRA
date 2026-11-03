// M2-02: the access check and log that run before a stored file opens (docs/plan.md 4.3, T-028), tested with the real
// dispatcher on fake-indexeddb and openFile's replaceable browser pieces. Registration evidence is the first file kind.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MISSING_BYTES_MESSAGE, openFileLogged, type OpenDeps } from "@/lib/client/files";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { canOpenRegistrationEvidence, registrationEvidenceViewer } from "@/lib/domain/access";
import { fileRefFromInput } from "@/lib/domain/files";
import type { Db } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { bootstrapAdmin, facilityInput, fileInput, firmInput, newHarness, quickHash } from "./helpers";

afterEach(() => __resetLoaderForTests());

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const db = () => h.state()!.db as Db;
  const two = await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two") });
  const obs = await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs") });
  for (const who of [two, obs]) {
    h.as(who.accountId, admin.orgId);
    await h.dispatch("changePasscode", { previousHashB64: db().accounts.find((a) => a.id === who.accountId)!.passcode.hashB64, passcode: await quickHash("my-own-passcode") });
  }
  h.as(null);
  const alpha = await h.dispatch("registerFirm", await firmInput());
  const beta = await h.dispatch("registerFirm", await firmInput({ name: "Beta Systems", email: "betaadmin@example.test", evidence: [{ file: await fileInput("beta-pan.pdf", "beta pan"), docType: "pan" }] }));
  const fac = await h.dispatch("registerFacility", await facilityInput());
  const panDoc = db().firmDocuments.find((d) => d.firmId === alpha.firmId)!;
  return { h, admin, two, obs, alpha, beta, fac, db, panDoc };
}

/** Browser pieces that never touch a real window: records which tab was opened and what was downloaded. */
function fakeDeps(bytes: ArrayBuffer | null = new TextEncoder().encode("%PDF-1.7 fake").buffer as ArrayBuffer) {
  const tab = { closed: false, close: vi.fn(function (this: { closed: boolean }) { this.closed = true; }), location: { href: "" }, opener: {} as unknown };
  const deps: OpenDeps & { downloads: string[] } = {
    downloads: [],
    open: vi.fn(() => tab),
    getBytes: vi.fn(async () => bytes),
    download: vi.fn((_blob: Blob, filename: string) => { deps.downloads.push(filename); }),
    createObjectURL: vi.fn(() => "blob:test"),
    revokeLater: vi.fn()
  };
  return { deps, tab };
}

describe("opening registration evidence", () => {
  it("a platform admin opening the PAN copy creates an access event naming who, what and when", async () => {
    const { h, admin, two, alpha, panDoc, db } = await world();
    h.as(two.accountId, admin.orgId);
    h.setNow("2026-11-04T06:30:00.000Z");
    const { deps, tab } = fakeDeps();
    const r = await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, (i) => h.dispatch("logFileAccess", i), deps);
    expect(r.status).toBe("opened");
    expect(tab.location.href).toBe("blob:test");

    expect(db().accessLog).toEqual([{
      id: "ACX-0001", at: "2026-11-04T06:30:00.000Z", viewerKind: "platform_admin", firmId: alpha.firmId, action: "open",
      viewer: { accountId: two.accountId, name: "Admin Two", orgId: admin.orgId, orgName: "Platform (MoD)", orgKind: "platform", roles: ["platform_admin"] },
      file: { sha256: panDoc.file.sha256, name: "pan-copy.pdf" },
      context: { kind: "registration_evidence", id: panDoc.id, label: "Registration evidence: PAN" }
    }]);
    expect(validateDb(db())).toEqual([]);
    // file opens are access events, not audit entries
    expect(db().audit.some((e) => /ACX|open/i.test(e.action))).toBe(false);
  });

  it("each opening is its own event, and a non-inline type is logged as a download", async () => {
    const { h, admin, two, panDoc, db } = await world();
    h.as(two.accountId, admin.orgId);
    const log = (i: Parameters<typeof h.dispatch<"logFileAccess">>[1]) => h.dispatch("logFileAccess", i);
    await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, log, fakeDeps().deps);
    await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, log, fakeDeps().deps);
    const octet = fakeDeps();
    await openFileLogged({ ...panDoc.file, mime: "application/octet-stream" }, { kind: "registration_evidence", id: panDoc.id }, log, octet.deps);
    expect(db().accessLog.map((e) => [e.id, e.action])).toEqual([["ACX-0001", "open"], ["ACX-0002", "open"], ["ACX-0003", "download"]]);
    expect(octet.deps.downloads).toEqual(["pan-copy.pdf"]);
  });

  it("another firm cannot open it: no event, nothing is read, the tab is closed, the reason is returned", async () => {
    const { h, alpha, beta, panDoc, db } = await world();
    h.as(beta.accountId, beta.firmId);
    const { deps, tab } = fakeDeps();
    const r = await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, (i) => h.dispatch("logFileAccess", i), deps);
    expect(r).toEqual({ status: "refused", message: "You cannot open this file." });
    expect(deps.getBytes).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalled();
    expect(db().accessLog).toEqual([]);
    expect(canOpenRegistrationEvidence(db(), { accountId: beta.accountId, orgId: beta.firmId }, alpha.firmId)).toBe(false);
  });

  it("the firm's own members open it freely and are not logged", async () => {
    const { h, alpha, panDoc, db } = await world();
    h.as(alpha.accountId, alpha.firmId);
    expect(registrationEvidenceViewer(db(), { accountId: alpha.accountId, orgId: alpha.firmId }, alpha.firmId)).toBe("firm_member");
    const r = await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, (i) => h.dispatch("logFileAccess", i), fakeDeps().deps);
    expect(r.status).toBe("opened");
    expect(db().accessLog).toEqual([]);
  });

  it("facility staff, MoD oversight and signed-out visitors cannot open a firm's registration evidence", async () => {
    const { h, admin, obs, fac, alpha, panDoc, db } = await world();
    const attempt = { context: { kind: "registration_evidence" as const, id: panDoc.id }, sha256: panDoc.file.sha256, action: "open" as const };
    for (const [account, org] of [[obs.accountId, admin.orgId], [fac.accountId, fac.facilityId], [null, null]] as const) {
      h.as(account, org);
      await expect(h.dispatch("logFileAccess", attempt)).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(db().accessLog).toEqual([]);
    expect(canOpenRegistrationEvidence(db(), { accountId: obs.accountId, orgId: admin.orgId }, alpha.firmId)).toBe(false);
  });

  it("a platform admin acting for another organisation, or still on the forced passcode change, is refused", async () => {
    const { h, admin, two, fac, panDoc } = await world();
    const attempt = { context: { kind: "registration_evidence" as const, id: panDoc.id }, sha256: panDoc.file.sha256, action: "open" as const };
    h.as(two.accountId, fac.facilityId); // not a member there
    await expect(h.dispatch("logFileAccess", attempt)).rejects.toMatchObject({ code: "forbidden" });
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("addPlatformMember", { name: "Admin Three", email: "admin3@example.test", role: "platform_admin", passcode: await quickHash("initial-three") });
    h.as("ACC-0007", admin.orgId); // created by Admin One; has not chosen a passcode yet
    await expect(h.dispatch("logFileAccess", attempt)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("takes the file name and the owning firm from the stored record, and refuses a fingerprint that does not belong to the document", async () => {
    const { h, admin, two, panDoc, beta, db } = await world();
    h.as(two.accountId, admin.orgId);
    const betaDoc = db().firmDocuments.find((d) => d.firmId === beta.firmId)!;
    await expect(h.dispatch("logFileAccess", { context: { kind: "registration_evidence", id: panDoc.id }, sha256: betaDoc.file.sha256, action: "open" })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("logFileAccess", { context: { kind: "registration_evidence", id: "DOC-0099" }, sha256: panDoc.file.sha256, action: "open" })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("logFileAccess", { context: { kind: "application_line", id: panDoc.id } as never, sha256: panDoc.file.sha256, action: "open" })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("logFileAccess", { context: { kind: "registration_evidence", id: panDoc.id }, sha256: panDoc.file.sha256, action: "peek" as never })).rejects.toMatchObject({ code: "invalid" });
    // injected extras are ignored: the stored name and firm are what get logged
    await h.dispatch("logFileAccess", { context: { kind: "registration_evidence", id: panDoc.id }, sha256: panDoc.file.sha256, action: "open", file: { name: "forged.pdf" }, firmId: beta.firmId } as never);
    expect(db().accessLog.at(-1)).toMatchObject({ file: { name: "pan-copy.pdf" }, firmId: panDoc.firmId });
  });

  it("when the contents are not in this browser the opening is still logged but the message says so", async () => {
    const { h, admin, two, panDoc, db } = await world();
    h.as(two.accountId, admin.orgId);
    const r = await openFileLogged(panDoc.file, { kind: "registration_evidence", id: panDoc.id }, (i) => h.dispatch("logFileAccess", i), fakeDeps(null).deps);
    expect(r).toEqual({ status: "missing", message: MISSING_BYTES_MESSAGE });
    expect(db().accessLog).toHaveLength(1);
  });
});

describe("file inputs from forms (M2-02)", () => {
  it("builds a FileRef with the unclassified declaration and refuses what the picker would never send", async () => {
    const ok = await fileInput("letter.pdf", "abc");
    expect(fileRefFromInput(ok, "ACC-0001", "2026-11-03T05:00:00.000Z")).toEqual({
      sha256: ok.sha256, name: "letter.pdf", size: 3, mime: "application/pdf", declaredUnclassified: { accountId: "ACC-0001", at: "2026-11-03T05:00:00.000Z" }
    });
    const bad = (over: object) => () => fileRefFromInput({ ...ok, ...over }, "ACC-0001", "2026-11-03T05:00:00.000Z");
    expect(bad({ unclassified: false })).toThrow(/unclassified/);
    expect(bad({ unclassified: "yes" })).toThrow(/unclassified/);
    expect(bad({ sha256: "A".repeat(64) })).toThrow(/fingerprint/); // upper case is not the stored form
    expect(bad({ size: 0 })).toThrow(/25 MB/);
    expect(bad({ size: 25 * 1024 * 1024 + 1 })).toThrow(/25 MB/);
    expect(bad({ name: "  " })).toThrow(/no name/);
    expect(bad({ name: "x".repeat(201) })).toThrow(/200 characters/);
    expect(() => fileRefFromInput(null, "ACC-0001", "2026-11-03T05:00:00.000Z")).toThrow(/missing/);
  });
});
