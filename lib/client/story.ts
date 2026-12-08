// Story mode: a guided run through the real app, on a private copy in this browser (see lib/client/mode.ts).
// The starting world is built here through the app's own commands, on a fixed clock, with real file bytes; Beta's
// record is sealed by the server's sealing service like any other. Nothing in story mode reaches the live platform's
// data: its writes go to the IndexedDB "astratest-story".
import { produce } from "immer";
import { fact } from "../core/condition";
import { hashPasscode } from "../core/passcode";
import { encodePassportLink, LINK_PARAM } from "../core/passportLink";
import { canonicalString, type CanonicalRecordV2, type Seal } from "../core/seal";
import { sha256Hex } from "../core/sha256";
import { COMMANDS } from "../domain/commands";
import type { LineDraftInput } from "../domain/commands/checklist";
import type { FileInput } from "../domain/files";
import { emptyDb } from "../domain/schema";
import type { ActorRef } from "../domain/stamp";
import type { Db, SignoffRole } from "../domain/types";
import { allocationRun } from "../domain/views/allocation";
import { buildCanonical } from "../domain/views/records";
import { resolveSession } from "../domain/views/session";
import { replaceAll, type StoredBlob } from "./idb";
import { STORY_KEY } from "./mode";
import { clearSession, startSession } from "./session";
import { announce, dispatch, useApp } from "./store";

export const STEP_KEY = "astratest.story.step";
const BUILT_KEY = "astratest.story.built";
const STORY_PASS = "story-mode-only";

// ---------- turning story mode on and off (each reloads the tab, so every module reads the new mode) ----------

const ss = (): Storage | null => { try { return window.sessionStorage; } catch { return null; } };
export function enterStory(): void { ss()?.setItem(STORY_KEY, "1"); ss()?.removeItem(BUILT_KEY); ss()?.removeItem("astratest.story.who"); ss()?.setItem(STEP_KEY, "0"); window.location.assign("/story"); }
export function exitStory(): void { for (const k of [STORY_KEY, BUILT_KEY, STEP_KEY, "astratest.story.who", "astratest.session"]) ss()?.removeItem(k); window.location.assign("/"); }
export function restartStory(): void { ss()?.removeItem(BUILT_KEY); ss()?.removeItem("astratest.story.who"); ss()?.setItem(STEP_KEY, "0"); window.location.assign("/story"); }
export const storyBuilt = (): boolean => ss()?.getItem(BUILT_KEY) === "1";
export function readStep(): number { const n = Number(ss()?.getItem(STEP_KEY) ?? "0"); return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : 0; }
export function writeStep(i: number): void { ss()?.setItem(STEP_KEY, String(i)); }

// ---------- the cast: who acts in the story, and on which side ----------

export type Side = "firm" | "range" | "mod" | "public";
export interface CastMember { who: string | null; name: string; role: string; org: string; side: Side; initials: string }
export const CAST: CastMember[] = [
  { who: "firma@example.test", name: "Firm Admin A", role: "Firm admin", org: "Alpha Defence", side: "firm", initials: "FA" },
  { who: "ra1@example.test", name: "Range Authority One", role: "Range authority", org: "Proof Range A", side: "range", initials: "RA" },
  { who: "ro1@example.test", name: "Range Officer One", role: "Range officer", org: "Proof Range A", side: "range", initials: "RO" },
  { who: "so1@example.test", name: "Safety One", role: "Safety officer", org: "Proof Range A", side: "range", initials: "SO" },
  { who: "qa1@example.test", name: "QA Liaison One", role: "QA liaison", org: "Proof Range A", side: "range", initials: "QA" },
  { who: null, name: "Anyone", role: "Scans the QR code", org: "No account", side: "public", initials: "?" },
  { who: "mod1@example.test", name: "Oversight One", role: "Buyer's end", org: "Ministry of Defence", side: "mod", initials: "MoD" }
];
export const castOf = (who: string | null): CastMember => CAST.find((c) => c.who === who) ?? CAST[5];
export const SIDE_LABEL: Record<Side, string> = { firm: "The firm", range: "The test range", mod: "The ministry", public: "The public" };

// ---------- the steps ----------

/** What the guide points at: a button or link by its text, a panel by its title, or any element by CSS. In order; the first found wins. */
export type Target = { button: string; inDialog?: boolean } | { panel: string } | { css: string };
export interface StoryStep {
  title: string;
  /** One line to say out loud. */
  say: string;
  /** Who acts: an account's email, or null for someone signed out. */
  who: string | null;
  whoLabel: string;
  path: string;
  targets: Target[];
  /** For steps where the presenter does something: true once it is done. */
  done?: (db: Db) => boolean;
  /** "Do it for me": performs the step's action, as the step's person. */
  act?: () => Promise<void>;
}

const REC = "REC-0001";
const rec = (db: Db) => db.records.find((r) => r.id === REC);
const signed = (role: SignoffRole) => (db: Db) => !!rec(db)?.signoffs.some((s) => s.role === role);
const sign = (role: SignoffRole) => async () => { await dispatch("signRecord", { recordId: REC, role }); };
const signStep = (role: SignoffRole, label: string, who: string, whoLabel: string, say: string): StoryStep => ({
  title: `${label} signs the record`, say, who, whoLabel, path: `/records/${REC}`,
  targets: [{ button: "Sign", inDialog: true }, { button: `Sign as ${label}` }], done: signed(role), act: sign(role)
});

export const STEPS: StoryStep[] = [
  { title: "Alpha applies to Proof Range A", who: "firma@example.test", whoLabel: "Firm Admin A · Alpha Defence", path: "/applications/APP-0001", targets: [],
    say: "Alpha Defence built a rocket motor. It applied to Proof Range A against the range's own checklist, and the range approved it." },
  { title: "A fair place in the reserved window", who: "ra1@example.test", whoLabel: "Range Authority One · Proof Range A", path: "/windows/WIN-0001",
    targets: [{ panel: "Schedule" }, { panel: "Queue" }],
    say: "Test days are scarce. The range publishes its rule, runs the allocation, and every place comes with its reasons. Alpha got day 1." },
  signStep("range_officer", "Range officer", "ro1@example.test", "Range Officer One · Proof Range A",
    "Trial day. The data and the report are in the record, each file fixed by its fingerprint. The range officer signs first."),
  signStep("safety_officer", "Safety officer", "so1@example.test", "Safety One · Proof Range A", "Now the safety officer signs, inside the same record."),
  signStep("qa_liaison", "QA liaison", "qa1@example.test", "QA Liaison One · Proof Range A", "Quality assurance signs inside the record too. No separate certificate to chase."),
  signStep("firm_representative", "Firm representative", "firma@example.test", "Firm Admin A · Alpha Defence", "And the firm signs: everyone agrees on one record."),
  { title: "Seal the record", who: "ro1@example.test", whoLabel: "Range Officer One · Proof Range A", path: `/records/${REC}`,
    targets: [{ button: "Seal this record" }], done: (db) => !!rec(db)?.seal, act: () => sealRecordNow(REC),
    say: "Seal. The platform signs the whole record. From now on it cannot change, and anyone can prove that." },
  { title: "Publish the Trial Passport", who: "firma@example.test", whoLabel: "Firm Admin A · Alpha Defence", path: `/records/${REC}`,
    targets: [{ button: "Publish", inDialog: true }, { button: "Publish Trial Passport" }], done: (db) => !!rec(db)?.passport,
    act: async () => { await dispatch("publishPassport", { recordId: REC }); },
    say: "The firm decides to make it public as a Trial Passport. One click." },
  { title: "The QR code", who: "firma@example.test", whoLabel: "Firm Admin A · Alpha Defence", path: `/records/${REC}`, targets: [{ panel: "Trial Passport" }],
    say: "A QR code appears. Print it on the product's paperwork; a buyer scans it." },
  { title: "What a buyer sees on scanning", who: null, whoLabel: "Anyone · no account", path: `/passport/${REC}`, targets: [{ css: ".verdict" }, { panel: "The pipeline" }],
    say: "No login, no app. Valid, and the whole pipeline: firm, test range, quality assurance, buyer." },
  { title: "The buyer's end", who: "mod1@example.test", whoLabel: "Oversight One · MoD", path: "/tested-products", targets: [{ panel: "Find tested products" }],
    say: "Every tested product with its sealed proof, never ranked. We don't test, certify or buy. We carry the proof between the people who do." }
];

/** Signs in as the step's person (or signs out). Story mode has no passcodes: the copy is private to this tab. */
export function actAs(db: Db, who: string | null): void {
  if (!who) { clearSession(); return; }
  const account = db.accounts.find((a) => a.email === who);
  const m = account && db.memberships.find((x) => x.accountId === account.id);
  if (account && m) startSession({ accountId: account.id, orgId: m.orgId });
}

export function personName(db: Db, who: string | null): string | null {
  return who ? db.accounts.find((a) => a.email === who)?.name ?? null : null;
}

// ---------- sealing through the server, as the record page does ----------

const serverSealer: Sealer = async (canonical) => {
  const res = await fetch("/api/v1/seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record: canonical }) });
  if (!res.ok) throw new Error("The sealing service did not answer. Nothing was sealed.");
  return (await res.json()) as Seal;
};

async function sealOnServer(db: Db, recordId: string): Promise<{ canonical: string; seal: Seal }> {
  const r = db.records.find((x) => x.id === recordId);
  if (!r) throw new Error("That record is not in the story.");
  const canonical = buildCanonical(r, db.meta.instanceId);
  return { canonical: canonicalString(canonical), seal: await serverSealer(canonical) };
}

export async function sealRecordNow(recordId: string): Promise<void> {
  const db = useApp.getState().db;
  if (!db) return;
  const { canonical, seal } = await sealOnServer(db, recordId);
  await dispatch("sealRecord", { recordId, canonical, seal });
}

// ---------- the starting world ----------

function samplePdf(title: string): Uint8Array {
  const text = title.replace(/[()\\]/g, " ");
  const stream = `BT /F1 20 Tf 72 720 Td (${text}) Tj 0 -30 Td /F1 11 Tf (Sample document for the AstraTest story. Not a real record.) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
const csv = (header: string, rows: number, f: (i: number) => string) => new TextEncoder().encode([header, ...Array.from({ length: rows }, (_, i) => f(i))].join("\n") + "\n");
const line = (name: string, over: Partial<LineDraftInput> = {}): LineDraftInput => ({
  name, reason: `We need ${name} to plan the trial safely.`, type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over
});
const draftOf = (lines: LineDraftInput[]) => ({ lines, questions: [], overrides: [] });

/** Seals a canonical record: in the browser, the server's sealing service; in tests, the service itself. */
export type Sealer = (canonical: CanonicalRecordV2) => Promise<Seal>;

/** Loads the story world into this tab's private copy and shows it. */
export async function buildStoryWorld(onProgress: (text: string) => void = () => undefined): Promise<void> {
  const { db, blobs } = await composeStoryWorld(serverSealer, onProgress);
  onProgress("Saving the private copy in this browser…");
  const state = await replaceAll(blobs, { prepare: () => db });
  useApp.getState().setLoaded(state.db, state.rev);
  announce(state.rev);
  ss()?.setItem(BUILT_KEY, "1");
}

/** Builds the story's starting world: Alpha's static firing is recorded and waiting for its sign-offs; Beta's lab test is sealed and published. Pure apart from the sealer. */
export async function composeStoryWorld(sealer: Sealer, onProgress: (text: string) => void = () => undefined): Promise<{ db: Db; blobs: StoredBlob[] }> {
  let db: Db = emptyDb("2026-10-01T04:30:00.000Z");
  let now = "2026-10-01T04:30:00.000Z";
  let actor: ActorRef | null = null;
  const blobs: StoredBlob[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = (name: string, input?: unknown): any => {
    const command = (COMMANDS as unknown as Record<string, (d: Db, c: { now: string; actor: ActorRef | null }, i: unknown) => unknown>)[name];
    let result: unknown;
    const ctx = { now, actor: actor ? resolveSession(db, actor) : null };
    db = produce(db, (d) => { result = command(d, ctx, input === undefined ? undefined : JSON.parse(JSON.stringify(input))); });
    return result;
  };
  const at = (iso: string) => { now = iso; };
  const as = (accountId: string | null, orgId: string | null = null) => { actor = accountId ? { accountId, orgId } : null; };
  const stored = async (name: string, bytes: Uint8Array, mime: string): Promise<FileInput> => {
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const sha256 = await sha256Hex(buf);
    if (!blobs.some((b) => b.sha256 === sha256)) blobs.push({ sha256, mime, size: buf.byteLength, bytes: buf, storedAt: now });
    return { sha256, name, size: buf.byteLength, mime, unclassified: true };
  };
  const pass = await hashPasscode(STORY_PASS, 1000);
  const settle = (accountId: string, orgId: string) => {
    as(accountId, orgId);
    run("changePasscode", { previousHashB64: db.accounts.find((a) => a.id === accountId)!.passcode.hashB64, passcode: pass });
  };

  onProgress("Setting up the platform…");
  const boot = run("bootstrapPlatform", { name: "Admin One", email: "admin1@example.test", passcode: pass, orgName: "Platform (MoD)" });
  const P = boot.orgId as string;
  as(boot.accountId, P);
  const two = run("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: pass });
  const obs = run("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: pass });
  settle(two.accountId, P); settle(obs.accountId, P);
  as(boot.accountId, P);
  run("editChecklistDraft", draftOf([line("Unclassified data declaration", { type: "declaration", declarationText: "All information and files I provide are unclassified." })]));
  run("publishChecklist");

  onProgress("Registering Proof Range A and Test Lab B…");
  const letter = await stored("authorising-letter.pdf", samplePdf("Authorising letter"), "application/pdf");
  const facility = (name: string, owner: string, email: string, kind: "proof_range" | "lab", city: string, state: string, pin: string, body: string) => {
    as(null);
    const r = run("registerFacility", {
      registrant: { mode: "new", name: owner, email, passcode: pass },
      facility: { name, owningBody: body, facilityKind: kind, location: { line1: "Range Road", city, state, pin }, nodalOfficer: { name: "Nodal Officer", designation: "Scientist", email: `nodal.${email}` } },
      authorisingLetter: letter
    });
    as(two.accountId, P);
    run("decideVerification", { orgId: r.facilityId, decision: "verify", note: "Checked by a person" });
    as(r.accountId, r.facilityId);
    return { ownerId: r.accountId as string, id: r.facilityId as string };
  };
  const staff = (orgId: string, ownerId: string, name: string, email: string, roles: string[]) => {
    as(ownerId, orgId);
    const s = run("addFacilityMember", { account: { mode: "new", name, email, passcode: pass }, roles });
    return s as { accountId: string; membershipId: string };
  };

  const range = facility("Proof Range A", "Owner One", "owner1@example.test", "proof_range", "Balasore", "Odisha", "756001", "DRDO");
  run("saveBatchingLists", { calibres: ["122 mm", "155 mm"], instrumentation: ["Thrust stand"], safetyTemplates: ["RK-1"] });
  run("saveTest", { name: "Static firing", family: "rocket", standards: ["MIL-STD-810H"], trialHours: 1.5, setupHours: 2,
    signoffRoles: ["range_officer", "safety_officer", "qa_liaison", "firm_representative"], acceptanceCriterion: "Thrust curve recorded for full burn",
    instrumentation: "Thrust stand", safetyTemplate: "RK-1" });
  run("editChecklistDraft", draftOf([line("Trial plan"), line("Sanction letter", { condition: fact("funded_scheme") }),
    line("MSDS for energetic material", { stage: "before_trial", condition: fact("energetic_item"), visibleToRoles: ["safety_officer"] })]));
  run("publishChecklist");
  const rop = staff(range.id, range.ownerId, "Operator One", "op1@example.test", ["operator"]);
  const rro = staff(range.id, range.ownerId, "Range Officer One", "ro1@example.test", ["range_officer"]);
  const rso = staff(range.id, range.ownerId, "Safety One", "so1@example.test", ["safety_officer"]);
  const rqa = staff(range.id, range.ownerId, "QA Liaison One", "qa1@example.test", ["qa_liaison"]);
  const rra = staff(range.id, range.ownerId, "Range Authority One", "ra1@example.test", ["range_authority"]);
  as(two.accountId, P);
  run("confirmRoleGrant", { membershipId: rra.membershipId, role: "range_authority", decision: "confirm" });
  for (const s of [rop, rro, rso, rqa, rra]) settle(s.accountId, range.id);

  const lab = facility("Test Lab B", "Lab Owner", "owner2@example.test", "lab", "Bengaluru", "Karnataka", "560001", "DRDO");
  run("saveBatchingLists", { instrumentation: ["EMC chamber"], safetyTemplates: ["LAB-1"] });
  run("saveTest", { name: "Radiated emission", family: "emc", standards: ["MIL-STD-461G"], trialHours: 4, setupHours: 1,
    signoffRoles: ["operator", "firm_representative"], acceptanceCriterion: "Emission within the stated limit", instrumentation: "EMC chamber", safetyTemplate: "LAB-1" });
  run("editChecklistDraft", draftOf([line("Test plan"), line("Equipment under test description", { stage: "before_trial" })]));
  run("publishChecklist");
  const lop = staff(lab.id, lab.ownerId, "Lab Operator", "lop1@example.test", ["operator"]);
  settle(lop.accountId, lab.id);

  onProgress("Registering Alpha Defence and Beta Systems…");
  const pan = await stored("pan-copy.pdf", samplePdf("PAN card copy"), "application/pdf");
  const firm = (name: string, admin: string, email: string, panNo: string) => {
    as(null);
    const r = run("registerFirm", {
      registrant: { mode: "new", name: admin, email, passcode: pass },
      firm: { name, firmType: "startup", address: { line1: "Plot 12, MIDC Chikalthana", city: "Chhatrapati Sambhajinagar", state: "Maharashtra", pin: "431006" }, pan: panNo, signatory: { name: "A Signatory", designation: "Director" } },
      evidence: [{ file: pan, docType: "pan" }]
    });
    as(two.accountId, P);
    run("decideVerification", { orgId: r.firmId, decision: "verify", note: "Checked by a person" });
    as(r.accountId, r.firmId);
    return { accountId: r.accountId as string, id: r.firmId as string };
  };
  const A = firm("Alpha Defence Pvt Ltd", "Firm Admin A", "firma@example.test", "ABCDE1234F");
  const sanction = run("addFirmDocument", { type: "sanction_letter", file: await stored("sanction.pdf", samplePdf("iDEX sanction letter IDX-1"), "application/pdf") });
  const scheme = run("saveSchemeLink", { scheme: "idex", reference: "IDX-1", sanctionDocId: sanction.documentId });
  const rocket = run("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket", energetic: true });
  const B = firm("Beta Systems Pvt Ltd", "Firm Admin B", "firmb@example.test", "PQRST6789U");
  const radio = run("saveProduct", { name: "Radio unit", category: "Communication", energetic: false });
  const rangeTest = db.facilityTests.find((t) => t.facilityId === range.id)!.id;
  const labTest = db.facilityTests.find((t) => t.facilityId === lab.id)!.id;

  onProgress("Alpha applies, the range approves, the window is allocated…");
  at("2026-10-06T05:00:00.000Z"); as(A.accountId, A.id);
  const appA = run("createDraft", { facilityId: range.id, productId: rocket.productId, testIds: [rangeTest], schemeLinkId: scheme.schemeLinkId, energeticItem: true }).applicationId;
  run("respondToLine", { applicationId: appA, mergedKey: "platform:P-1", declaration: true });
  run("respondToLine", { applicationId: appA, mergedKey: "facility:F-1", addFiles: [{ file: await stored("trial-plan-rocket-motor.pdf", samplePdf("Trial plan: rocket motor static firing"), "application/pdf") }] });
  run("respondToLine", { applicationId: appA, mergedKey: "facility:F-2", addFiles: [{ fromDocId: sanction.documentId }] });
  run("submitApplication", { applicationId: appA });
  at("2026-10-08T06:30:00.000Z"); as(rop.accountId, range.id);
  run("approveApplication", { applicationId: appA });
  at("2026-10-10T07:00:00.000Z"); as(A.accountId, A.id);
  run("respondToLine", { applicationId: appA, mergedKey: "facility:F-3", addFiles: [{ file: await stored("msds-propellant.pdf", samplePdf("MSDS: composite propellant sample"), "application/pdf") }] });

  at("2026-10-12T05:00:00.000Z"); as(B.accountId, B.id);
  const appB = run("createDraft", { facilityId: lab.id, productId: radio.productId, testIds: [labTest], schemeLinkId: null, energeticItem: false }).applicationId;
  run("respondToLine", { applicationId: appB, mergedKey: "platform:P-1", declaration: true });
  run("respondToLine", { applicationId: appB, mergedKey: "facility:F-1", addFiles: [{ file: await stored("test-plan-radio-unit.pdf", samplePdf("Test plan: radio unit, MIL-STD-461G RE102"), "application/pdf") }] });
  run("submitApplication", { applicationId: appB });
  at("2026-10-14T06:00:00.000Z"); as(lop.accountId, lab.id);
  run("approveApplication", { applicationId: appB });
  at("2026-10-15T06:00:00.000Z"); as(B.accountId, B.id);
  run("respondToLine", { applicationId: appB, mergedKey: "facility:F-2", addFiles: [{ file: await stored("eut-description-radio.pdf", samplePdf("Equipment under test: radio unit"), "application/pdf") }] });

  at("2026-10-20T05:00:00.000Z"); as(rra.accountId, range.id);
  const win = run("createWindow", { startDate: "2026-11-24", dayCount: 3, dayHours: 8, closesOn: "2026-11-17" }).windowId;
  run("openWindow", { windowId: win });
  at("2026-10-22T06:00:00.000Z"); as(A.accountId, A.id);
  const slot = run("requestSlot", { windowId: win, applicationId: appA, testId: rangeTest, calibre: "122 mm" }).requestId;
  at("2026-11-18T05:00:00.000Z"); as(rra.accountId, range.id);
  run("closeWindow", { windowId: win });
  const plan = allocationRun(db, db.windows.find((w) => w.id === win)!)!;
  run("addProposal", { windowId: win, inputs: plan.inputs, excluded: plan.excluded });
  at("2026-11-18T05:20:00.000Z");
  run("publishWindow", { windowId: win });

  onProgress("Trial day at Proof Range A…");
  at("2026-11-24T04:00:00.000Z"); as(rro.accountId, range.id);
  const recA = run("createRecord", { applicationId: appA, testId: rangeTest, slotRequestId: slot }).recordId;
  at("2026-11-24T07:30:00.000Z");
  run("addRecordFiles", { recordId: recA, files: [
    { file: await stored("thrust-curve-RM-01.csv", csv("time_s,thrust_kN", 81, (i) => `${(i * 0.05).toFixed(2)},${(i < 4 ? i * 3.1 : i > 74 ? Math.max(0, 12.4 - (i - 74) * 2) : 12.4 + Math.sin(i / 6) * 0.6).toFixed(2)}`), "text/csv"), kind: "Instrument data" },
    { file: await stored("range-report-RM-01.pdf", samplePdf("Proof Range A trial report: static firing RM-01"), "application/pdf"), kind: "Report" }
  ] });
  at("2026-11-24T07:45:00.000Z");
  run("enterResult", { recordId: recA, outcome: "passed", remarks: "Full 4.0 s burn. Thrust curve recorded for the full burn; peak 12.9 kN. No anomalies." });

  onProgress("Beta's lab test, sealed by the sealing service…");
  at("2026-11-25T05:00:00.000Z"); as(lop.accountId, lab.id);
  const recB = run("createRecord", { applicationId: appB, testId: labTest, date: "2026-11-25" }).recordId;
  at("2026-11-25T10:00:00.000Z");
  run("addRecordFiles", { recordId: recB, files: [
    { file: await stored("re102-scan-radio.csv", csv("freq_MHz,level_dBuV_m,limit_dBuV_m", 60, (i) => `${2 + i * 30},${(38 - i * 0.12).toFixed(1)},${(54 - i * 0.05).toFixed(1)}`), "text/csv"), kind: "Instrument data" },
    { file: await stored("lab-report-radio.pdf", samplePdf("Test Lab B report: radiated emission, radio unit"), "application/pdf"), kind: "Report" }
  ] });
  run("enterResult", { recordId: recB, outcome: "passed", remarks: "Radiated emission below the RE102 limit across 2 MHz to 1.8 GHz; minimum margin 9.6 dB." });
  at("2026-11-25T10:30:00.000Z"); run("signRecord", { recordId: recB, role: "operator" });
  at("2026-11-25T12:00:00.000Z"); as(B.accountId, B.id); run("signRecord", { recordId: recB, role: "firm_representative" });
  try {
    const canonical = buildCanonical(db.records.find((r) => r.id === recB)!, db.meta.instanceId);
    const seal = await sealer(canonical);
    at(seal.signedAt); as(lop.accountId, lab.id);
    run("sealRecord", { recordId: recB, canonical: canonicalString(canonical), seal });
    as(B.accountId, B.id);
    run("publishPassport", { recordId: recB });
  } catch { /* without the sealing service Beta's record stays open; the story still runs */ }

  void obs;
  return { db, blobs };
}

/** The story's Trial Passport link: the sealed record rides in the link, so a phone opens it on the live site with nothing stored there. */
export async function storyPassportLink(db: Db, recordId: string, origin: string): Promise<string | null> {
  const r = db.records.find((x) => x.id === recordId);
  if (!r?.seal || !r.passport) return null;
  const canonical = buildCanonical(r, db.meta.instanceId);
  const packed = await encodePassportLink({ canonical, seal: r.seal, publishedAt: r.passport.publishedAt });
  return `${origin}/passport/${encodeURIComponent(recordId)}#${LINK_PARAM}=${packed}`;
}
