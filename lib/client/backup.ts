// Full backup export and import (docs/plan.md 2.2). One JSON file: the whole database plus every stored file as base64.
// The export is built from parts so a large backup never needs one giant string; base64 is produced in chunks.
// Import verifies every file's SHA-256 before anything is written, then replaces the document and the files in
// one transaction. A damaged or newer-than-this-app backup changes nothing.
import { sha256Hex } from "../core/sha256";
import { produce } from "immer";
import { appendImportAudit, assertMayRestore } from "../domain/backupImport";
import { DomainError } from "../domain/errors";
import { collectFileRefs } from "../domain/files";
import { MIGRATIONS, SCHEMA_VERSION, migrate, type Migration } from "../domain/migrations";
import { DB_VALIDATOR_OPTS, validateDb } from "../domain/validateDb";
import type { ActorRef } from "../domain/stamp";
import type { Db } from "../domain/types";
import { getBlob } from "./blobs";
import { replaceAll, type DbState, type StoredBlob } from "./idb";
import { announce, useApp } from "./store";

export interface BackupBlob { sha256: string; mime: string; size: number; base64: string }
export interface BackupFile {
  format: "astratest-backup";
  formatVersion: 1;
  exportedAt: string;
  schemaVersion: number;
  rev: number;
  db: Db;
  blobs: BackupBlob[];
}

export const LARGE_BACKUP_BYTES = 200 * 1024 * 1024;
export const LARGE_BACKUP_MESSAGE = (mb: number) => `This backup is about ${mb} MB. Very large backups may fail to export or import in some browsers.`;
export const BACKUP_SHARING_WARNING = "This file contains every account's passcode hash and every uploaded file. Share it only with someone allowed to see everything.";
export const IMPORT_CONFIRM_MESSAGE = "Importing replaces all data in this browser, including every account and every uploaded file. Uploaded files cannot be recovered afterwards; the old data is kept only as a recovery copy of the records. Continue?";

// ---------- base64 in chunks ----------

const ENCODE_CHUNK = 3 * 1024 * 1024; // multiple of 3, so every chunk's base64 can simply be concatenated
const ENCODE_STEP = 3 * 10_922;       // about 32 KB per String.fromCharCode call (never spread a whole array)
const DECODE_STEP = 32_768;           // multiple of 4

function encodeSlice(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += ENCODE_STEP) {
    out += btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + ENCODE_STEP) as unknown as number[]));
  }
  return out;
}

/** The base64 text of `bytes` as pieces that concatenate to the whole encoding. */
export function base64Pieces(bytes: Uint8Array): string[] {
  const pieces: string[] = [];
  for (let i = 0; i < bytes.length; i += ENCODE_CHUNK) pieces.push(encodeSlice(bytes.subarray(i, i + ENCODE_CHUNK)));
  return pieces;
}

export function decodeBase64(b64: string): Uint8Array {
  if (b64.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(b64)) throw new Error("not base64");
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((b64.length / 4) * 3 - padding);
  let at = 0;
  for (let i = 0; i < b64.length; i += DECODE_STEP) {
    const bin = atob(b64.slice(i, i + DECODE_STEP));
    for (let j = 0; j < bin.length; j++) out[at++] = bin.charCodeAt(j);
  }
  return out;
}

// ---------- export ----------

export interface BackupEstimate { files: number; fileBytes: number; projectedBytes: number; large: boolean; megabytes: number }

/** What a backup of this database would weigh, so the dialog can warn before building it. */
export function estimateBackup(db: Db): BackupEstimate {
  const sizes = new Map<string, number>();
  for (const r of collectFileRefs(db)) sizes.set(r.sha256, r.size);
  let fileBytes = 0;
  for (const n of sizes.values()) fileBytes += n;
  const projectedBytes = JSON.stringify(db).length + Math.ceil(fileBytes / 3) * 4 + sizes.size * 120 + 200;
  return { files: sizes.size, fileBytes, projectedBytes, large: projectedBytes > LARGE_BACKUP_BYTES, megabytes: Math.round(projectedBytes / (1024 * 1024)) };
}

export interface BackupResult {
  blob: Blob;
  files: number;
  /** Size of the backup in bytes. */
  bytes: number;
  /** Names of files the database refers to but this browser no longer holds. They are not in the backup. */
  missing: string[];
}

export async function createBackup(state: DbState, opts: { name?: string; now?: string; schemaVersion?: number } = {}): Promise<BackupResult> {
  const refs = new Map<string, { name: string; mime: string }>();
  for (const r of collectFileRefs(state.db)) if (!refs.has(r.sha256)) refs.set(r.sha256, { name: r.name, mime: r.mime });

  const parts: string[] = [];
  parts.push(
    `{"format":"astratest-backup","formatVersion":1,"exportedAt":${JSON.stringify(opts.now ?? new Date().toISOString())},` +
    `"schemaVersion":${opts.schemaVersion ?? SCHEMA_VERSION},"rev":${state.rev},"db":${JSON.stringify(state.db)},"blobs":[`
  );
  const missing: string[] = [];
  let written = 0;
  for (const [sha256, info] of refs) {
    const stored = await getBlob(sha256, { name: opts.name });
    if (!stored) { missing.push(info.name); continue; }
    const bytes = new Uint8Array(stored.bytes);
    parts.push(`${written ? "," : ""}{"sha256":"${sha256}","mime":${JSON.stringify(stored.mime || info.mime)},"size":${bytes.byteLength},"base64":"`);
    for (const piece of base64Pieces(bytes)) parts.push(piece);
    parts.push(`"}`);
    written++;
  }
  parts.push("]}");
  const blob = new Blob(parts, { type: "application/json" });
  return { blob, files: written, bytes: blob.size, missing };
}

/** The file name for a download: astratest-backup-2026-11-03.json */
export const backupFileName = (iso: string) => `astratest-backup-${iso.slice(0, 10)}.json`;

// ---------- import ----------

export interface ImportOptions {
  name?: string;
  targetVersion?: number;
  migrations?: Record<number, Migration>;
  now?: string;
}
export interface ImportResult { db: Db; rev: number; files: number; schemaVersion: number }

const HEX64 = /^[0-9a-f]{64}$/;
const refuse = (message: string): never => { throw new DomainError("invalid", message); };

/** Parses and verifies a backup; throws a DomainError with a plain message and changes nothing when anything is wrong. */
export async function parseBackup(text: string, opts: ImportOptions = {}): Promise<{ db: Db; blobs: StoredBlob[]; schemaVersion: number }> {
  const target = opts.targetVersion ?? SCHEMA_VERSION;
  const now = opts.now ?? new Date().toISOString();

  let raw: Partial<BackupFile>;
  try { raw = JSON.parse(text) as Partial<BackupFile>; } catch { return refuse("This is not an AstraTest Bharat backup file. Nothing was changed."); }
  if (!raw || typeof raw !== "object" || raw.format !== "astratest-backup") return refuse("This is not an AstraTest Bharat backup file. Nothing was changed.");
  if (raw.formatVersion !== 1) return refuse("This backup file format is not supported by this version of the app. Nothing was changed.");
  const schemaVersion = raw.schemaVersion;
  if (!Number.isInteger(schemaVersion) || (schemaVersion as number) < 1) return refuse("The backup file is damaged. Nothing was changed.");
  if ((schemaVersion as number) > target) return refuse("This backup was made by a newer version of the app. Update the app first. Nothing was changed.");
  if (!raw.db || typeof raw.db !== "object" || !Array.isArray(raw.blobs)) return refuse("The backup file is damaged. Nothing was changed.");

  // every file's fingerprint is recomputed; one mismatch refuses everything
  const blobs: StoredBlob[] = [];
  let bad = 0;
  const seen = new Set<string>();
  for (const b of raw.blobs as BackupBlob[]) {
    if (!b || typeof b.sha256 !== "string" || !HEX64.test(b.sha256) || typeof b.base64 !== "string" || typeof b.mime !== "string") { bad++; continue; }
    if (seen.has(b.sha256)) continue;
    let bytes: Uint8Array;
    try { bytes = decodeBase64(b.base64); } catch { bad++; continue; }
    if ((await sha256Hex(bytes)) !== b.sha256 || bytes.byteLength !== b.size) { bad++; continue; }
    seen.add(b.sha256);
    blobs.push({ sha256: b.sha256, mime: b.mime, size: bytes.byteLength, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, storedAt: now });
  }
  if (bad > 0) return refuse(`The backup file is damaged: ${bad} ${bad === 1 ? "file does" : "files do"} not match. Nothing was changed.`);

  let db: Db;
  try { db = migrate(raw.db, schemaVersion as number, target, opts.migrations ?? MIGRATIONS); }
  catch (e) { return refuse(`The backup could not be upgraded to this version of the app: ${(e as Error).message} Nothing was changed.`); }
  const problems = validateDb(db, DB_VALIDATOR_OPTS);
  if (problems.length) return refuse(`The backup data is not valid: ${problems.slice(0, 3).join(" ")} Nothing was changed.`);
  return { db, blobs, schemaVersion: schemaVersion as number };
}

/** `actor` is who is restoring: the signed-in account, or null when nobody is (an empty browser). It is checked in code. */
export interface RestoreOptions extends ImportOptions { actor: ActorRef | null }

/**
 * Replaces everything stored in this browser with the backup (document and files, one transaction).
 * Inside that transaction: the actor must be allowed (empty browser, or platform.backup in the data being replaced),
 * the old document is copied to a "pre-import" snapshot, and the `backup.imported` audit entry (flagged when the
 * restored history does not continue the replaced one) is added to the restored document. The caller confirms first
 * (IMPORT_CONFIRM_MESSAGE).
 */
export async function importBackup(input: string | Blob, opts: RestoreOptions): Promise<ImportResult> {
  const text = typeof input === "string" ? input : await input.text();
  const parsed = await parseBackup(text, opts);
  const now = opts.now ?? new Date().toISOString();
  const state = await replaceAll(parsed.blobs, {
    name: opts.name, targetVersion: opts.targetVersion, migrations: opts.migrations, now: opts.now,
    prepare: (stored) => {
      assertMayRestore(stored, opts.actor);
      return produce(parsed.db, (draft) => { appendImportAudit(draft, { now, actor: null }, { files: parsed.blobs.length, previous: stored, actor: opts.actor }); });
    }
  });
  return { db: state.db, rev: state.rev, files: parsed.blobs.length, schemaVersion: parsed.schemaVersion };
}

/** Browser glue: import as the signed-in account, refresh the in-memory copy and tell other tabs. */
export async function restoreBackup(input: string | Blob): Promise<ImportResult> {
  const session = useApp.getState().session;
  const r = await importBackup(input, { actor: session ? { accountId: session.accountId, orgId: session.orgId } : null });
  useApp.getState().setLoaded(r.db, r.rev);
  announce(r.rev);
  return r;
}
