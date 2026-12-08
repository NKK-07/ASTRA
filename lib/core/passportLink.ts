// A self-contained Trial Passport link: the sealed record travels in the URL's fragment (after #), so a phone that
// scans the QR code can show the passport without the platform storing it. The fragment never reaches a server; the
// page sends the record and seal to /api/v1/verify, which checks the seal against the key registry as for any file.
// Pure apart from the web streams used for compression. Fields that can be recomputed are left out of the link.
import { SEAL_ISSUER, recordDigest, type CanonicalRecordV2, type Seal } from "./seal";

export const LINK_PARAM = "s";

export interface PassportLinkData { canonical: CanonicalRecordV2; seal: Seal; publishedAt: string }

type Packed = [Omit<CanonicalRecordV2, "v" | "issuer">, [string, string, string, 0 | 1], string];

function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodePassportLink(d: PassportLinkData): Promise<string> {
  const { v: _v, issuer: _i, ...rest } = d.canonical;
  const packed: Packed = [rest, [d.seal.signature, d.seal.keyId, d.seal.signedAt, d.seal.dev ? 1 : 0], d.publishedAt];
  return toB64url(await pipe(new TextEncoder().encode(JSON.stringify(packed)), new CompressionStream("deflate-raw")));
}

/** Null when the text is not a passport link this version wrote. The seal itself is not checked here. */
export async function decodePassportLink(text: string): Promise<PassportLinkData | null> {
  try {
    const json = new TextDecoder().decode(await pipe(fromB64url(text), new DecompressionStream("deflate-raw")));
    const [rest, [signature, keyId, signedAt, dev], publishedAt] = JSON.parse(json) as Packed;
    if (!rest || typeof rest.id !== "string" || typeof signature !== "string" || typeof publishedAt !== "string") return null;
    const canonical = { v: 2, issuer: SEAL_ISSUER, ...rest } as CanonicalRecordV2;
    const seal: Seal = { digest: await recordDigest(canonical), signature, keyId, signedAt, instanceId: canonical.instanceId, alg: "Ed25519", payloadVersion: 2, dev: dev === 1 };
    return { canonical, seal, publishedAt };
  } catch { return null; }
}

/** Reads the link from a location hash such as "#s=…". */
export function linkFromHash(hash: string): string | null {
  const m = /(?:^#|&)s=([A-Za-z0-9_-]+)/.exec(hash);
  return m ? m[1] : null;
}
