// What may be opened inside the browser and what must be downloaded (docs/plan.md 4.3, ENG-9).
// A blob: URL runs in the app's own origin, so HTML, SVG, XML and anything unknown must never be opened inline.
// Pure: no browser access.

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** The only types a new tab may show. Everything else is downloaded as application/octet-stream. */
export const INLINE_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"] as const;
export type InlineMime = (typeof INLINE_MIME_TYPES)[number];

/** "Text/Plain; charset=utf-8" becomes "text/plain". */
export function normalizeMime(mime: string | null | undefined): string {
  return String(mime ?? "").split(";")[0].trim().toLowerCase();
}

/** "inline" only for the allow-list; "download" for everything else, including an empty or unknown type. */
export function openMode(mime: string | null | undefined): "inline" | "download" {
  return (INLINE_MIME_TYPES as readonly string[]).includes(normalizeMime(mime)) ? "inline" : "download";
}

/** The allow-listed type, or null. This (not the stored string) is the type a blob URL is created with. */
export function inlineMimeOf(mime: string | null | undefined): InlineMime | null {
  const m = normalizeMime(mime);
  return (INLINE_MIME_TYPES as readonly string[]).includes(m) ? (m as InlineMime) : null;
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);

/**
 * Whether the first bytes agree with the claimed type. A file renamed to .png that is really HTML fails this and
 * is downloaded instead of shown. Plain text has no signature, so it only has to contain no NUL byte in its start.
 */
export function bytesMatchMime(mime: InlineMime, head: Uint8Array): boolean {
  switch (mime) {
    case "application/pdf": return indexOfPdfHeader(head) >= 0;
    case "image/png": return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg": return startsWith(head, [0xff, 0xd8, 0xff]);
    case "image/gif": return startsWith(head, [0x47, 0x49, 0x46, 0x38]);
    case "image/webp": return startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8);
    case "text/plain": return !head.subarray(0, 4096).includes(0);
  }
}

// PDF readers accept "%PDF" anywhere in the first kilobyte.
function indexOfPdfHeader(head: Uint8Array): number {
  const n = Math.min(head.length, 1024) - 3;
  for (let i = 0; i < n; i++) if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46) return i;
  return -1;
}

/** A best-effort type from the file name, for browsers that report an empty type. Only allow-listed types are guessed. */
export function guessMimeFromName(name: string): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", txt: "text/plain" };
  return map[ext] ?? "application/octet-stream";
}

/** A file name that is safe to hand to a download link: no path parts, no control characters. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim();
  return cleaned.slice(0, 120) || "file";
}
