// The browser's side of /api/v1 (server mode). Errors come back as the same classes the local dispatcher throws, so
// pages handle them as before. Nothing here touches IndexedDB.
import { AppError, DomainError, StaleError, type AppErrorCode, type DomainErrorCode } from "../domain/errors";
import type { ActorRef } from "../domain/stamp";
import type { Db } from "../domain/types";

export interface ServerState { db: Db; rev: number; session: ActorRef | null; platformReady: boolean }

const DOMAIN_CODES: readonly string[] = ["forbidden", "not_found", "invalid", "conflict", "not_allowed_in_state"] satisfies DomainErrorCode[];
const APP_CODES: readonly string[] = ["storage_full", "data_clone", "unexpected", "storage_unavailable", "close_other_tabs", "newer_schema", "migration_failed"] satisfies AppErrorCode[];
const NETWORK = "Could not reach the server. Nothing was saved. Check your connection and try again.";

export function errorFrom(e: { code?: string; message?: string } | undefined): Error {
  const message = typeof e?.message === "string" && e.message ? e.message : "Unexpected error (code UNEXPECTED). Nothing was saved.";
  if (e?.code === "stale") return new StaleError(message);
  if (e?.code && DOMAIN_CODES.includes(e.code)) return new DomainError(e.code as DomainErrorCode, message);
  return new AppError(e?.code && APP_CODES.includes(e.code) ? (e.code as AppErrorCode) : "unexpected", message);
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body)
    });
  } catch { throw new AppError("unexpected", NETWORK); }
  const body = (await res.json().catch(() => null)) as ({ error?: { code?: string; message?: string } } & T) | null;
  if (!res.ok) throw errorFrom(body?.error ?? { code: "unexpected", message: res.status >= 500 ? undefined : NETWORK });
  if (!body) throw new AppError("unexpected", NETWORK);
  return body;
}

export const fetchState = () => call<ServerState>("/api/v1/db");

export const postDispatch = (name: string, input: unknown) =>
  call<{ result: unknown; rev: number; state: ServerState }>("/api/v1/dispatch", { method: "POST", body: { name, input } });

export const postSignIn = (email: string, passcode: string) =>
  call<{ session: ActorRef; mustChangePasscode: boolean }>("/api/v1/session", { method: "POST", body: { email, passcode } });

export const putOrganisation = (orgId: string) => call<{ session: ActorRef }>("/api/v1/session", { method: "PUT", body: { orgId } });

export const deleteSession = () => call<{ session: null }>("/api/v1/session", { method: "DELETE" });

// ---------- files ----------

/** Browsers cut a file into pieces of this size before uploading (the server accepts up to about 4 MB a piece). Keep equal to CHUNK_BYTES in lib/server/blobStore.ts. */
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;

async function failed(res: Response): Promise<never> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  throw errorFrom(body?.error ?? { code: "unexpected", message: res.status >= 500 ? undefined : NETWORK });
}

/** Uploads the bytes in pieces, then asks the server to check them against the fingerprint and keep the file. */
export async function uploadBlob(sha256: string, bytes: Uint8Array, mime: string): Promise<void> {
  const parts = Math.max(1, Math.ceil(bytes.length / UPLOAD_CHUNK_BYTES));
  try {
    for (let i = 0; i < parts; i++) {
      const piece = bytes.subarray(i * UPLOAD_CHUNK_BYTES, Math.min(bytes.length, (i + 1) * UPLOAD_CHUNK_BYTES));
      const res = await fetch(`/api/v1/blob/${sha256}/${i}`, { method: "PUT", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/octet-stream" }, body: piece as BodyInit });
      if (!res.ok) await failed(res);
    }
  } catch (e) {
    if (e instanceof TypeError) throw new AppError("unexpected", NETWORK);
    throw e;
  }
  await call<{ sha256: string }>(`/api/v1/blob/${sha256}`, { method: "POST", body: { mime, size: bytes.length, parts } });
}

export interface BlobContext { kind: string; id: string; lineKey?: string }

/** The bytes of a stored file, or null when the server has no such file. A refusal throws the reason. */
export async function downloadBlobBytes(sha256: string, context?: BlobContext): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const q = context ? `?${new URLSearchParams({ kind: context.kind, id: context.id, ...(context.lineKey ? { lineKey: context.lineKey } : {}) })}` : "";
  let res: Response;
  try { res = await fetch(`/api/v1/blob/${sha256}${q}`, { credentials: "same-origin", cache: "no-store" }); }
  catch { throw new AppError("unexpected", NETWORK); }
  if (res.status === 404) return null;
  if (!res.ok) await failed(res);
  return { bytes: await res.arrayBuffer(), mime: res.headers.get("X-File-Mime") ?? "application/octet-stream" };
}
