// Content-addressed file store: bytes are kept once, keyed by their SHA-256. Browser only.
import { sha256Hex } from "../core/sha256";
import { toAppError } from "../domain/errors";
import { getConnection, type LoadOptions, type StoredBlob } from "./idb";
import { SERVER_MODE } from "./mode";
import { downloadBlobBytes, uploadBlob, type BlobContext } from "./serverApi";

/** `context` (server mode) says what the file belongs to, so the server can check the viewer may read it. */
type BlobOptions = Pick<LoadOptions, "name"> & { context?: BlobContext };

/** An exact copy of the bytes as a standalone ArrayBuffer (a Uint8Array may be a view into a larger buffer). */
function toArrayBuffer(bytes: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (bytes instanceof Uint8Array) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return bytes;
}

/**
 * Hashes the bytes and stores them unless a blob with that hash is already there. Returns the hash and size.
 * The hash is computed before the transaction opens: nothing but IndexedDB requests may be awaited inside one.
 * A full browser surfaces as AppError("storage_full").
 */
export async function putBytes(bytes: ArrayBuffer | Uint8Array, mime: string, opts: BlobOptions = {}): Promise<{ sha256: string; size: number }> {
  const buf = toArrayBuffer(bytes);
  const sha256 = await sha256Hex(buf);
  if (SERVER_MODE) {
    await uploadBlob(sha256, new Uint8Array(buf), mime);
    return { sha256, size: buf.byteLength };
  }
  const conn = await getConnection(opts);
  try {
    const tx = conn.transaction("blobs", "readwrite");
    const store = tx.objectStore("blobs");
    if (!(await store.getKey(sha256))) {
      const rec: StoredBlob = { sha256, mime, size: buf.byteLength, bytes: buf, storedAt: new Date().toISOString() };
      await store.put(rec);
    }
    await tx.done;
  } catch (e) {
    throw toAppError(e);
  }
  return { sha256, size: buf.byteLength };
}

/** The stored bytes and their mime type, or null when this browser does not hold that file. */
export async function getBlob(sha256: string, opts: BlobOptions = {}): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  if (SERVER_MODE) return downloadBlobBytes(sha256, opts.context);
  const conn = await getConnection(opts);
  const rec = await conn.get("blobs", sha256);
  return rec ? { bytes: rec.bytes, mime: rec.mime } : null;
}

/** The stored bytes, or null when this browser does not hold that file. */
export async function getBytes(sha256: string, opts: BlobOptions = {}): Promise<ArrayBuffer | null> {
  return (await getBlob(sha256, opts))?.bytes ?? null;
}
