// Choosing, fingerprinting, storing, opening and downloading files. Browser only; nothing here runs at import time.
// See docs/plan.md 4.3 (safe opening), 2.2 (blobs) and M1-13.
import { MAX_FILE_BYTES, bytesMatchMime, guessMimeFromName, inlineMimeOf, normalizeMime, safeFileName } from "../core/filePolicy";
import { sha256Hex } from "../core/sha256";
import type { LogFileAccessInput, LogFileAccessResult } from "../domain/commands/access";
import { DomainError } from "../domain/errors";
import type { FileRef } from "../domain/types";
import { getBytes, putBytes } from "./blobs";
import { formatSize } from "./format";

/** A FileRef before anyone has ticked "This file is unclassified": the command that attaches it adds that declaration. */
export type HashedRef = Omit<FileRef, "declaredUnclassified">;
export interface HashedFile { ref: HashedRef; bytes: ArrayBuffer }

export const NOT_READABLE_MESSAGE = "This file could not be read. It may have been moved, deleted or changed since you chose it. Choose it again.";
export const MISSING_BYTES_MESSAGE = "This file's contents are not in this browser. Restore the backup it came from.";
export const POPUP_BLOCKED_MESSAGE = "Your browser blocked the new tab; the file was downloaded instead.";
export const TYPE_MISMATCH_MESSAGE = "The file was downloaded instead of opened because its contents do not match its file type.";

const READ_CHUNK = 4 * 1024 * 1024;

/**
 * Reads the file in chunks (so progress can be shown) and computes its SHA-256. Refuses files over 25 MB and empty
 * files. The bytes are returned so the caller can store them with storeFile; nothing is stored here.
 */
export async function hashFile(file: File, opts: { onProgress?: (percent: number) => void } = {}): Promise<HashedFile> {
  if (file.size > MAX_FILE_BYTES) {
    throw new DomainError("invalid", `${file.name} is ${formatSize(file.size)}. The limit is ${formatSize(MAX_FILE_BYTES)} per file.`);
  }
  if (file.size === 0) throw new DomainError("invalid", `${file.name} is empty.`);
  const out = new Uint8Array(file.size);
  try {
    for (let at = 0; at < file.size; at += READ_CHUNK) {
      const chunk = await file.slice(at, Math.min(file.size, at + READ_CHUNK)).arrayBuffer();
      out.set(new Uint8Array(chunk), at);
      opts.onProgress?.(Math.round((Math.min(file.size, at + READ_CHUNK) / file.size) * 100));
    }
  } catch (e) {
    if ((e as { name?: string } | null)?.name === "NotReadableError" || (e as { name?: string } | null)?.name === "NotFoundError") {
      throw new DomainError("invalid", NOT_READABLE_MESSAGE);
    }
    throw e;
  }
  const bytes = out.buffer as ArrayBuffer;
  const sha256 = await sha256Hex(bytes);
  const mime = normalizeMime(file.type) || guessMimeFromName(file.name);
  return { ref: { sha256, name: file.name, size: file.size, mime }, bytes };
}

/** Stores the bytes by fingerprint (a no-op when the browser already holds them). A full browser surfaces as AppError("storage_full"). */
export async function storeFile(hashed: HashedFile, opts: { name?: string } = {}): Promise<HashedRef> {
  const stored = await putBytes(hashed.bytes, hashed.ref.mime, opts);
  if (stored.sha256 !== hashed.ref.sha256) throw new Error("The stored file does not match its fingerprint.");
  return hashed.ref;
}

// ---------- downloading ----------

/** Offers a Blob as a download. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeFileName(filename);
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---------- opening ----------

export type OpenCheck = { ok: true } | { ok: false; reason: string };
export interface OpenResult { status: "opened" | "downloaded" | "refused" | "missing"; message?: string }

/** The pieces of the browser openFile uses, replaceable in tests. */
export interface OpenDeps {
  open(url: string): { closed?: boolean; close(): void; opener?: unknown; location: { href: string } } | null;
  getBytes(sha256: string, context?: LogFileAccessInput["context"]): Promise<ArrayBuffer | null>;
  download(blob: Blob, filename: string): void;
  createObjectURL(blob: Blob): string;
  revokeLater(url: string): void;
}

function browserDeps(): OpenDeps {
  return {
    open: (url) => window.open(url),
    getBytes: (sha, context) => getBytes(sha, context ? { context } : {}),
    download: downloadBlob,
    createObjectURL: (b) => URL.createObjectURL(b),
    revokeLater: (u) => { setTimeout(() => URL.revokeObjectURL(u), 60_000); }
  };
}

/**
 * Opens a stored file from a click handler.
 *
 * Order matters: (1) a new tab is opened SYNCHRONOUSLY, before any await, for allow-listed types only (otherwise Safari
 * blocks it); (2) `onBeforeOpen` runs the access check and logging (M2-02 supplies it) and may refuse; (3) the bytes
 * are read; (4) PDF, PNG, JPEG, GIF, WebP and plain text whose bytes match their type are shown in the new tab as a blob:
 * URL created with the allow-listed type; everything else (HTML, SVG, XML, unknown) is downloaded as
 * application/octet-stream and never gets a blob: URL of its own type. If the tab was blocked the file is downloaded and
 * the message says so.
 */
export async function openFile(
  ref: Pick<FileRef, "sha256" | "name" | "mime">,
  opts: { onBeforeOpen?: () => OpenCheck | Promise<OpenCheck>; context?: LogFileAccessInput["context"] } = {},
  deps: OpenDeps = browserDeps()
): Promise<OpenResult> {
  const inline = inlineMimeOf(ref.mime);
  const tab = inline ? deps.open("about:blank") : null; // before the first await
  if (tab) { try { tab.opener = null; } catch { /* some browsers forbid it; the tab only ever shows allow-listed types */ } }

  const download = (bytes: ArrayBuffer) => deps.download(new Blob([bytes], { type: "application/octet-stream" }), ref.name);

  try {
    if (opts.onBeforeOpen) {
      const check = await opts.onBeforeOpen();
      if (!check.ok) { tab?.close(); return { status: "refused", message: check.reason }; }
    }
    const bytes = await deps.getBytes(ref.sha256, opts.context);
    if (!bytes) { tab?.close(); return { status: "missing", message: MISSING_BYTES_MESSAGE }; }

    if (!inline) { download(bytes); return { status: "downloaded" }; }

    if (!bytesMatchMime(inline, new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 4096)))) {
      tab?.close();
      download(bytes);
      return { status: "downloaded", message: TYPE_MISMATCH_MESSAGE };
    }
    if (!tab || tab.closed) {
      download(bytes);
      return { status: "downloaded", message: POPUP_BLOCKED_MESSAGE };
    }
    const url = deps.createObjectURL(new Blob([bytes], { type: inline }));
    tab.location.href = url;
    deps.revokeLater(url);
    return { status: "opened" };
  } catch (e) {
    tab?.close();
    throw e;
  }
}

// ---------- opening with the access check and log (M2-02, docs/plan.md 4.3) ----------

/** Runs the logFileAccess command (browser: dispatch). Injected so this module does not depend on the store. */
export type LogAccess = (input: LogFileAccessInput) => Promise<LogFileAccessResult>;

/**
 * Opens a stored file after the access check: `log` (the logFileAccess command) runs first and either records the
 * opening in the owner's access log or refuses, in which case nothing is read and the new tab is closed. A member of
 * the owning firm passes without a log entry (the command decides). The new tab is still opened synchronously.
 */
export function openFileLogged(
  ref: Pick<FileRef, "sha256" | "name" | "mime">,
  context: LogFileAccessInput["context"],
  log: LogAccess,
  deps?: OpenDeps
): Promise<OpenResult> {
  const action = inlineMimeOf(ref.mime) ? "open" : "download";
  return openFile(ref, {
    context,
    onBeforeOpen: async () => {
      try {
        await log({ context, sha256: ref.sha256, action });
        return { ok: true };
      } catch (e) {
        return { ok: false, reason: (e as Error)?.message || "You cannot open this file." };
      }
    }
  }, deps);
}
