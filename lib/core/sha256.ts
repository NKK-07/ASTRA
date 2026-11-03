// Isomorphic SHA-256 (browser and Node 20+ both expose globalThis.crypto.subtle).

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource));
}
