// The server's write path and sign-in. Same commands, same rules as the browser dispatcher (lib/client/store.ts), but
// the actor comes from the signed session, never from the request, and the stored document is the single copy.
// Everything here takes its storage as an argument, so tests run it on memory and the routes on Postgres.
// Server only.
import { createHash, timingSafeEqual } from "node:crypto";
import { produce } from "immer";
import { COMMANDS } from "../domain/commands";
import { normalizeEmail } from "../domain/commands/auth";
import type { Ctx } from "../domain/commands/types";
import { assertAuditAppendOnly } from "../domain/audit";
import { AppError, DomainError, StaleError, toAppError } from "../domain/errors";
import { emptyDb } from "../domain/schema";
import type { ActorRef } from "../domain/stamp";
import type { Db } from "../domain/types";
import { defaultOrgFor, platformIsSetUp, resolveSession } from "../domain/views/session";
import { verifyPasscode, type PasscodeHash } from "../core/passcode";
import type { DbStorage } from "../client/idb";
import { assertMayReadBlob } from "./blobAccess";
import { checkChunk, isSha256, type BlobMeta, type BlobStore } from "./blobStore";
import { TOO_MANY, type RateLimiter } from "./rateLimit";
import { signSession } from "./sessionToken";
import { normalizeMime } from "../core/filePolicy";
import type { FileAccessContext } from "../domain/commands/access";

const MAX_ATTEMPTS = 4;
const MAX_INPUT_BYTES = 2_000_000;

/** Reached only through signIn, which has checked the passcode. A request body can never name it. */
const INTERNAL_ONLY = new Set(["recordSignIn"]);

const NO_MATCH = "Email or passcode does not match.";
// A throwaway record so an unknown email costs the same as a wrong passcode.
const DUMMY: PasscodeHash = { algo: "PBKDF2-SHA256", iterations: 600_000, saltB64: "AAAAAAAAAAAAAAAAAAAAAA==", hashB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" };

export interface Backend {
  storage: DbStorage;
  secret: string;
  /** SETUP_TOKEN. Whoever holds it can create the first platform admin. Unset means set-up is closed. */
  setupToken?: string;
  /** Slows down guessing and abuse. Unset means no limits (tests). */
  limiter?: RateLimiter;
  /** Where uploaded files are kept. Unset means files are refused. */
  blobs?: BlobStore;
  now?: () => string;
}

const WINDOW_SIGNIN = 15 * 60;
const MAX_SIGNIN_PER_IP = 30;
const MAX_SIGNIN_FAILS_PER_ACCOUNT = 8;
const MAX_SETUP_FAILS_PER_IP = 10;
const MAX_ANON_COMMANDS_PER_IP = 120;
const MAX_UPLOADS_PER_ACCOUNT = 1500;
const MAX_UPLOADS_PER_IP = 150;

async function limit(b: Backend, key: string, windowSeconds: number, max: number): Promise<void> {
  if (b.limiter && (await b.limiter.hit(key, windowSeconds)) > max) throw new DomainError("forbidden", TOO_MANY);
}
async function blocked(b: Backend, key: string, windowSeconds: number, max: number): Promise<void> {
  if (b.limiter && (await b.limiter.count(key, windowSeconds)) >= max) throw new DomainError("forbidden", TOO_MANY);
}
const nowOf = (b: Backend) => (b.now ?? (() => new Date().toISOString()))();

/** Runs one command against the latest stored document. Retries when another request committed first. */
async function execute(storage: DbStorage, actor: ActorRef | null, name: string, rawInput: unknown, now: string, prepare?: (db: Db) => unknown) {
  const command = Object.prototype.hasOwnProperty.call(COMMANDS, name) ? (COMMANDS as Record<string, (d: Db, c: Ctx, i: unknown) => unknown>)[name] : undefined;
  if (!command) throw new DomainError("invalid", `Unknown command "${name}".`);
  let input: unknown;
  try {
    const text = rawInput === undefined ? undefined : JSON.stringify(rawInput);
    if (text !== undefined && text.length > MAX_INPUT_BYTES) throw new Error("too large");
    input = text === undefined ? undefined : JSON.parse(text);
  } catch { throw new DomainError("invalid", "That input cannot be saved. Nothing was changed."); }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const base = await storage.load();
    const who = actor ? resolveSession(base.db, actor) : null;
    if (actor && !who) throw new DomainError("forbidden", "Your session is no longer valid. Sign in again.");
    const ctx: Ctx = { now, actor: who };
    let result: unknown;
    const next = produce(base.db, (draft) => { result = command(draft, ctx, prepare ? prepare(base.db) : input); });
    assertAuditAppendOnly(base.db, next);
    if (next === base.db) return { result, rev: base.rev };
    try {
      const rev = await storage.commit(base.rev, next);
      return { result, rev };
    } catch (e) {
      if (e instanceof StaleError) continue;
      throw toAppError(e);
    }
  }
  throw new AppError("unexpected", "The data is changing too quickly. Please repeat your last action.");
}

const digest = (v: string) => createHash("sha256").update(v).digest();
async function checkSetupToken(b: Backend, given: unknown, ip: string): Promise<void> {
  if (!b.setupToken) throw new DomainError("forbidden", "Set-up is closed on this server (SETUP_TOKEN is not set).");
  await blocked(b, `setup:ip:${ip}`, 3600, MAX_SETUP_FAILS_PER_IP);
  if (typeof given !== "string" || !timingSafeEqual(digest(given), digest(b.setupToken))) {
    if (b.limiter) await b.limiter.hit(`setup:ip:${ip}`, 3600);
    throw new DomainError("forbidden", "The set-up code does not match.");
  }
}

/** Commands that create a person and an organisation in one step. The person is signed in as that organisation. */
const SIGNS_IN_AFTER: Record<string, string> = { bootstrapPlatform: "orgId", registerFirm: "firmId", registerFacility: "facilityId" };

export interface DispatchOut { result: unknown; rev: number; issued: { actor: ActorRef; token: string } | null }

/** POST /dispatch: a command as the session's person. `issued` is a new session the route must set as the cookie. */
export async function dispatchCommand(b: Backend, actor: ActorRef | null, name: string, input: unknown, ip = "unknown"): Promise<DispatchOut> {
  if (INTERNAL_ONLY.has(name)) throw new DomainError("forbidden", "That action is not available here.");
  if (!actor) await limit(b, `anon:ip:${ip}`, 600, MAX_ANON_COMMANDS_PER_IP);
  const now = nowOf(b);
  let out: { result: unknown; rev: number };
  if (name === "changePasscode") {
    // The browser no longer holds the current hash. The server checks the typed passcode, then pins the command to
    // the hash it checked against, so a change made meanwhile is refused as before.
    const typed = (input as { currentPasscode?: unknown; passcode?: unknown } | null) ?? {};
    if (!actor) throw new DomainError("forbidden", "Sign in first.");
    if (typeof typed.currentPasscode !== "string") throw new DomainError("invalid", "Enter your current passcode.");
    const { db } = await b.storage.load();
    const account = db.accounts.find((a) => a.id === actor.accountId);
    if (!account || account.disabled || !(await verifyPasscode(typed.currentPasscode, account.passcode))) throw new DomainError("forbidden", "Your current passcode does not match.");
    const previousHashB64 = account.passcode.hashB64;
    out = await execute(b.storage, actor, name, { passcode: typed.passcode }, now, () => ({ passcode: typed.passcode, previousHashB64 }));
  } else if (name === "bootstrapPlatform") {
    const { setupToken, ...rest } = (input as { setupToken?: unknown } & Record<string, unknown>) ?? {};
    await checkSetupToken(b, setupToken, ip);
    out = await execute(b.storage, actor, name, rest, now);
  } else {
    out = await execute(b.storage, actor, name, input, now);
  }

  const key = SIGNS_IN_AFTER[name];
  const r = out.result as Record<string, unknown> | null;
  if (key && r && typeof r.accountId === "string" && typeof r[key] === "string") {
    const next: ActorRef = { accountId: r.accountId, orgId: r[key] as string };
    if (!actor) await execute(b.storage, null, "recordSignIn", next, now).catch(() => undefined);
    return { ...out, issued: { actor: next, token: signSession(next, b.secret) } };
  }
  return { ...out, issued: null };
}

export interface SignInResult { actor: ActorRef; mustChangePasscode: boolean; token: string }

/** POST /session: checks the passcode, records the sign-in, returns the signed session. */
export async function signIn(b: Backend, email: unknown, passcode: unknown, ip = "unknown"): Promise<SignInResult> {
  if (typeof email !== "string" || typeof passcode !== "string" || !email || !passcode || email.length > 200 || passcode.length > 200) {
    throw new DomainError("invalid", NO_MATCH);
  }
  const wanted = normalizeEmail(email);
  await limit(b, `signin:ip:${ip}`, WINDOW_SIGNIN, MAX_SIGNIN_PER_IP);
  await blocked(b, `signin:acct:${wanted}`, WINDOW_SIGNIN, MAX_SIGNIN_FAILS_PER_ACCOUNT);
  const { db } = await b.storage.load();
  const account = db.accounts.find((a) => a.email === wanted);
  const ok = await verifyPasscode(passcode, account ? account.passcode : DUMMY);
  if (!account || account.disabled || !ok) {
    if (b.limiter) await b.limiter.hit(`signin:acct:${wanted}`, WINDOW_SIGNIN);
    throw new DomainError("forbidden", NO_MATCH);
  }
  const orgId = defaultOrgFor(db, account.id);
  const now = nowOf(b);
  const { result } = await execute(b.storage, null, "recordSignIn", { accountId: account.id, orgId }, now);
  const actor: ActorRef = { accountId: account.id, orgId };
  return { actor, mustChangePasscode: (result as { mustChangePasscode: boolean }).mustChangePasscode, token: signSession(actor, b.secret) };
}

/** PUT /session: act for another organisation of the same account. */
export async function chooseOrganisation(b: Backend, actor: ActorRef | null, orgId: unknown): Promise<{ actor: ActorRef; token: string }> {
  if (!actor) throw new DomainError("forbidden", "Sign in first.");
  const { db } = await b.storage.load();
  const next = typeof orgId === "string" ? resolveSession(db, { accountId: actor.accountId, orgId }) : null;
  if (!next || next.orgId !== orgId) throw new DomainError("invalid", "That account does not belong to that organisation.");
  return { actor: next, token: signSession(next, b.secret) };
}

/** A passcode record that checks nothing: the browser needs the field to exist, never the hash. */
const HIDDEN_PASSCODE: PasscodeHash = { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "", hashB64: "" };

/**
 * What the browser may hold. Signed in: the document without any passcode hash. Signed out: no accounts, no
 * applications, no records, only the verified organisations (names and kinds) and one empty platform_admin grant, so the public pages still render.
 * Prototype stage A still sends a signed-in browser everything else; docs/backend.md says what that means.
 */
export function clientDb(db: Db, actor: ActorRef | null): Db {
  const who = actor ? resolveSession(db, actor) : null;
  if (who) return { ...db, accounts: db.accounts.map((a) => ({ ...a, passcode: HIDDEN_PASSCODE })) };
  const blank = emptyDb(db.meta.createdAt);
  const platform = db.orgs.find((o) => o.kind === "platform");
  // The public pages ask "is the platform set up?" by looking for a platform_admin grant (platformIsSetUp). A visitor
  // gets one empty grant that says so and names nobody.
  const memberships = platformIsSetUp(db) && platform ? [{
    id: "MEM-0000", accountId: "", orgId: platform.id, createdAt: platform.createdAt,
    grants: [{ role: "platform_admin" as const, status: "active" as const, grantedBy: { accountId: "", name: "", orgId: platform.id, orgName: platform.name, orgKind: "platform" as const, roles: [] }, grantedAt: platform.createdAt }]
  }] : [];
  // Published Trial Passports are public by the firm's choice: their sealed contents and the tests they name, nothing else.
  const records = db.records.filter((r) => r.seal && r.passport).map((r) => ({ ...r, verifications: [] }));
  const facilityTests = db.facilityTests.filter((t) => records.some((r) => r.testId === t.id));
  return { ...blank, orgs: db.orgs.filter((o) => o.verification.status === "verified"), memberships, records, facilityTests, meta: { ...db.meta } };
}

export async function readState(b: Backend, actor: ActorRef | null) {
  const { db, rev } = await b.storage.load();
  const who = actor ? resolveSession(db, actor) : null;
  return { db: clientDb(db, who), rev, session: who, platformReady: platformIsSetUp(db) };
}

// ---------- files ----------

function blobsOf(b: Backend): BlobStore {
  if (!b.blobs) throw new DomainError("forbidden", "File storage is not available on this server.");
  return b.blobs;
}

/** One piece of an upload. Anyone may upload (registration attaches evidence before there is a session), within limits. */
export async function uploadChunk(b: Backend, actor: ActorRef | null, ip: string, sha256: unknown, idx: number, bytes: Uint8Array): Promise<void> {
  const store = blobsOf(b);
  checkChunk(sha256, idx, bytes.length);
  if (actor) await limit(b, `up:acct:${actor.accountId}`, 3600, MAX_UPLOADS_PER_ACCOUNT);
  else await limit(b, `up:ip:${ip}`, 3600, MAX_UPLOADS_PER_IP);
  await store.putChunk(sha256 as string, idx, bytes);
}

/** Closes an upload: the server hashes what arrived and keeps the file only if it is what the browser said. */
export async function finishUpload(b: Backend, sha256: unknown, body: { mime?: unknown; size?: unknown; parts?: unknown }): Promise<BlobMeta> {
  const store = blobsOf(b);
  if (!isSha256(sha256)) throw new DomainError("invalid", "That is not a valid file fingerprint.");
  const mime = typeof body.mime === "string" ? normalizeMime(body.mime).slice(0, 100) : "";
  return store.finalize(sha256, mime || "application/octet-stream", Number(body.size), Number(body.parts));
}

/** A file's pieces, after checking against the stored data that this person may read it. */
export async function openBlob(b: Backend, actor: ActorRef | null, sha256: unknown, context: FileAccessContext | null): Promise<{ meta: BlobMeta; store: BlobStore }> {
  const store = blobsOf(b);
  if (!isSha256(sha256)) throw new DomainError("invalid", "That is not a valid file fingerprint.");
  const { db } = await b.storage.load();
  assertMayReadBlob(db, actor && resolveSession(db, actor), sha256, context);
  const meta = await store.meta(sha256);
  if (!meta) throw new DomainError("not_found", "That file does not exist.");
  return { meta, store };
}
