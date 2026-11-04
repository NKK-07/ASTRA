// Where uploaded files live on the server: content-addressed (by SHA-256), in pieces, so one request never carries
// more than a serverless function accepts (about 4.5 MB). Pieces are uploaded one by one, then finalize() hashes them
// in order and only a file whose hash matches what the browser claimed is kept. Server only.
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { MAX_FILE_BYTES } from "../core/filePolicy";
import { DomainError } from "../domain/errors";

/** Browsers cut files into pieces of this size. */
export const CHUNK_BYTES = 3 * 1024 * 1024;
/** What the server accepts for one piece (below the platform's request limit). */
export const MAX_CHUNK_BYTES = 4_000_000;
export const MAX_PARTS = Math.ceil(MAX_FILE_BYTES / CHUNK_BYTES) + 1;
const SHA256_RE = /^[0-9a-f]{64}$/;

export interface BlobMeta { sha256: string; mime: string; size: number; parts: number }

export interface BlobStore {
  putChunk(sha256: string, idx: number, bytes: Uint8Array): Promise<void>;
  /** Hashes the pieces in order; keeps the file only if the hash is `sha256` and the size is `size`. */
  finalize(sha256: string, mime: string, size: number, parts: number): Promise<BlobMeta>;
  meta(sha256: string): Promise<BlobMeta | null>;
  chunk(sha256: string, idx: number): Promise<Uint8Array | null>;
}

export const isSha256 = (v: unknown): v is string => typeof v === "string" && SHA256_RE.test(v);

export function checkChunk(sha256: unknown, idx: unknown, length: number): void {
  if (!isSha256(sha256)) throw new DomainError("invalid", "That is not a valid file fingerprint.");
  if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= MAX_PARTS) throw new DomainError("invalid", "That piece number is not valid.");
  if (length < 1 || length > MAX_CHUNK_BYTES) throw new DomainError("invalid", "That piece of the file is empty or too large.");
}

/** Shared by both stores: reads the pieces in order, hashes them, and returns the number of bytes. */
async function verify(store: Pick<BlobStore, "chunk">, sha256: string, size: number, parts: number): Promise<void> {
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES) throw new DomainError("invalid", "That file is empty or over 25 MB.");
  if (!Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) throw new DomainError("invalid", "That file has an unusable number of pieces.");
  const h = createHash("sha256");
  let total = 0;
  for (let i = 0; i < parts; i++) {
    const c = await store.chunk(sha256, i);
    if (!c) throw new DomainError("invalid", "A piece of the file did not arrive. Upload it again.");
    h.update(c);
    total += c.length;
  }
  if (total !== size || h.digest("hex") !== sha256) throw new DomainError("invalid", "The file that arrived does not match its fingerprint. Choose it again.");
}

export function memoryBlobStore(): BlobStore & { files: Map<string, BlobMeta> } {
  const chunks = new Map<string, Uint8Array>();
  const files = new Map<string, BlobMeta>();
  const self: BlobStore & { files: Map<string, BlobMeta> } = {
    files,
    async putChunk(sha, idx, bytes) { if (!files.has(sha)) chunks.set(`${sha}:${idx}`, Uint8Array.from(bytes)); },
    async chunk(sha, idx) { return chunks.get(`${sha}:${idx}`) ?? null; },
    async meta(sha) { return files.get(sha) ?? null; },
    async finalize(sha, mime, size, parts) {
      const have = files.get(sha);
      if (have) return have;
      await verify(self, sha, size, parts);
      const m = { sha256: sha, mime, size, parts };
      files.set(sha, m);
      return m;
    }
  };
  return self;
}

export function pgBlobStore(url: string): BlobStore {
  const sql = neon(url, { fetchOptions: { cache: "no-store" } });
  const self: BlobStore = {
    async putChunk(sha, idx, bytes) {
      if (await self.meta(sha)) return; // already kept: nothing to add
      await sql`INSERT INTO file_chunks (sha256, idx, bytes) VALUES (${sha}, ${idx}, ${Buffer.from(bytes)})
                ON CONFLICT (sha256, idx) DO UPDATE SET bytes = EXCLUDED.bytes, made_at = now()`;
    },
    async chunk(sha, idx) {
      const rows = (await sql`SELECT bytes FROM file_chunks WHERE sha256 = ${sha} AND idx = ${idx}`) as { bytes: Buffer | Uint8Array | string }[];
      const b = rows[0]?.bytes;
      if (b === undefined) return null;
      return typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : new Uint8Array(b);
    },
    async meta(sha) {
      const rows = (await sql`SELECT sha256, mime, size, parts FROM files WHERE sha256 = ${sha}`) as BlobMeta[];
      return rows[0] ?? null;
    },
    async finalize(sha, mime, size, parts) {
      const have = await self.meta(sha);
      if (have) return have;
      await verify(self, sha, size, parts);
      await sql`INSERT INTO files (sha256, mime, size, parts) VALUES (${sha}, ${mime}, ${size}, ${parts}) ON CONFLICT (sha256) DO NOTHING`;
      await sql`DELETE FROM file_chunks WHERE sha256 = ${sha} AND idx >= ${parts}`;
      return { sha256: sha, mime, size, parts };
    }
  };
  return self;
}
