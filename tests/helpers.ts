// Test harness: a real dispatcher on a fresh fake-indexeddb database, with a settable clock and session.
// Import "fake-indexeddb/auto" at the top of every test file that uses it.
import { openDB } from "idb";
import { hashPasscode, type PasscodeHash } from "@/lib/core/passcode";
import { __resetLoaderForTests, idbStorage, type DbState, type DbStorage } from "@/lib/client/idb";
import { createDispatcher, type Dispatch } from "@/lib/client/store";
import type { CommandMap, Ctx } from "@/lib/domain/commands/types";
import type { ActorRef } from "@/lib/domain/stamp";
import type { Db } from "@/lib/domain/types";

export const FIXED_NOW = "2026-11-03T05:00:00.000Z";

let counter = 0;
export const uniqueDbName = () => `astra-harness-${++counter}-${Math.random().toString(36).slice(2)}`;

export interface Harness<M extends CommandMap> {
  name: string;
  storage: DbStorage;
  dispatch: Dispatch<M>;
  /** The state the dispatcher last reported through onCommitted. */
  state(): DbState | null;
  /** Number of onCommitted calls so far. */
  commits(): number;
  setNow(iso: string): void;
  /** Acts as this account and organisation from now on (null = signed out). */
  as(accountId: string | null, orgId?: string | null): void;
  /** Reads the stored record straight from IndexedDB, bypassing app code. */
  raw(): Promise<{ schemaVersion: number; rev: number; data: Db }>;
}

export function newHarness<M extends CommandMap>(commands: M, opts: { name?: string; storage?: DbStorage } = {}): Harness<M> {
  const name = opts.name ?? uniqueDbName();
  const storage = opts.storage ?? idbStorage(name);
  let now = FIXED_NOW;
  let actor: ActorRef | null = null;
  let state: DbState | null = null;
  let commits = 0;
  const dispatch = createDispatcher({
    storage, commands,
    getCtx: (): Ctx => ({ now, actor }),
    onCommitted: (db, rev) => { state = { db, rev }; commits++; }
  });
  return {
    name, storage, dispatch,
    state: () => state,
    commits: () => commits,
    setNow: (iso) => { now = iso; },
    as: (accountId, orgId = null) => { actor = accountId ? { accountId, orgId } : null; },
    async raw() {
      const c = await openDB(name);
      const rec = await c.get("meta", "db");
      c.close();
      return rec;
    }
  };
}

/** Forgets shared loads so the next idbStorage(name) opens its own connection, like a second browser tab. */
export const openAnotherTab = () => __resetLoaderForTests({ close: false });

/** A real passcode record with 1,000 iterations, so tests stay fast. */
export const quickHash = (passcode: string): Promise<PasscodeHash> => hashPasscode(passcode, 1000);

/** Sets up the platform through the real command and acts as the new admin. */
export async function bootstrapAdmin<M extends CommandMap>(
  h: Harness<M>, over: { name?: string; email?: string; passcode?: string; orgName?: string } = {}
): Promise<{ accountId: string; orgId: string }> {
  const dispatch = h.dispatch as unknown as (n: string, i: unknown) => Promise<{ accountId: string; orgId: string }>;
  const r = await dispatch("bootstrapPlatform", {
    name: over.name ?? "Admin One", email: over.email ?? "admin1@example.com",
    passcode: await quickHash(over.passcode ?? "first-passcode"), orgName: over.orgName ?? "Platform (MoD)"
  });
  h.as(r.accountId, r.orgId);
  return r;
}

// ---------- registration helpers (M2): file inputs and registration inputs, built the way the wizards send them ----------

import { sha256Hex } from "@/lib/core/sha256";
import type { FileInput } from "@/lib/domain/files";
import type { RegisterFacilityInput, RegisterFirmInput } from "@/lib/domain/commands/registration";

/** A file description exactly as FilePicker sends it, with the fingerprint of `content`. */
export async function fileInput(name: string, content = name, over: Partial<FileInput> = {}): Promise<FileInput> {
  return { sha256: await sha256Hex(content), name, size: new TextEncoder().encode(content).length, mime: "application/pdf", unclassified: true, ...over };
}

export async function firmInput(over: { email?: string; name?: string; passcode?: string; pan?: string; registrant?: RegisterFirmInput["registrant"]; firm?: Partial<RegisterFirmInput["firm"]>; evidence?: RegisterFirmInput["evidence"] } = {}): Promise<RegisterFirmInput> {
  return {
    registrant: over.registrant ?? { mode: "new", name: "Firm Admin A", email: over.email ?? "firma@example.test", passcode: await quickHash(over.passcode ?? "firm-a-passcode") },
    firm: {
      name: over.name ?? "Alpha Defence Pvt Ltd", firmType: "startup",
      address: { line1: "12 Test Road", city: "Pune", state: "Maharashtra", pin: "411001" },
      pan: over.pan ?? "ABCDE1234F",
      signatory: { name: "A Signatory", designation: "Director" },
      ...over.firm
    },
    evidence: over.evidence ?? [{ file: await fileInput("pan-copy.pdf", "pan copy bytes"), docType: "pan" }]
  };
}

export async function facilityInput(over: { email?: string; name?: string; passcode?: string; registrant?: RegisterFacilityInput["registrant"]; facility?: Partial<RegisterFacilityInput["facility"]> } = {}): Promise<RegisterFacilityInput> {
  return {
    registrant: over.registrant ?? { mode: "new", name: "Owner One", email: over.email ?? "owner1@example.test", passcode: await quickHash(over.passcode ?? "owner-one-passcode") },
    facility: {
      name: over.name ?? "Proof Range A", owningBody: "DRDO", facilityKind: "proof_range",
      location: { line1: "Range Road", city: "Balasore", state: "Odisha", pin: "756001" },
      nodalOfficer: { name: "Nodal Officer", designation: "Scientist", email: "nodal@example.test" },
      ...over.facility
    },
    authorisingLetter: await fileInput("authorising-letter.pdf", "letter bytes")
  };
}

// ---------- facility helpers (M2-05 to M2-07): everything is built through the real commands ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHarness = Harness<any>;

/**
 * Registers a facility with its own new owner account, has the platform admin verify it (unless `verify` is false),
 * and leaves the harness acting as the owner.
 */
export async function setupFacility(
  h: AnyHarness, admin: { accountId: string; orgId: string },
  over: { name?: string; email?: string; kind?: "lab" | "proof_range" | "field_firing_range" | "test_range"; verify?: boolean } = {}
): Promise<{ ownerId: string; facilityId: string }> {
  h.as(null);
  const r = await h.dispatch("registerFacility", await facilityInput({ name: over.name, email: over.email, facility: { facilityKind: over.kind ?? "proof_range" } }));
  if (over.verify !== false) {
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: r.facilityId, decision: "verify", note: "Checked by a person" });
  }
  h.as(r.accountId, r.facilityId);
  return { ownerId: r.accountId, facilityId: r.facilityId };
}

/** The owner adds a new account with these roles; returns its ids. The harness keeps acting as the owner. */
export async function addStaff(
  h: AnyHarness, name: string, email: string, roles: import("@/lib/domain/types").FacilityRole[], passcode = "initial-passcode"
): Promise<{ accountId: string; membershipId: string }> {
  return h.dispatch("addFacilityMember", { account: { mode: "new", name, email, passcode: await quickHash(passcode) }, roles });
}

/** A created account chooses its own passcode, which it must do before it can act. */
export async function chooseOwnPasscode(h: AnyHarness, accountId: string, orgId: string): Promise<void> {
  const before = h.state()!.db.accounts.find((a) => a.id === accountId)!;
  h.as(accountId, orgId);
  await h.dispatch("changePasscode", { previousHashB64: before.passcode.hashB64, passcode: await quickHash("my-own-passcode") });
}

// ---------- firm helpers (M2-13 to M2-16) ----------

/**
 * Registers a firm with its own new firm admin account, has the platform admin verify it (unless `verify` is false), and
 * leaves the harness acting as the firm admin.
 */
export async function setupFirm(
  h: AnyHarness, admin: { accountId: string; orgId: string },
  over: { name?: string; email?: string; verify?: boolean } = {}
): Promise<{ accountId: string; firmId: string }> {
  h.as(null);
  const r = await h.dispatch("registerFirm", await firmInput({ name: over.name, email: over.email }));
  if (over.verify !== false) {
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: r.firmId, decision: "verify", note: "Checked by a person" });
  }
  h.as(r.accountId, r.firmId);
  return { accountId: r.accountId, firmId: r.firmId };
}
