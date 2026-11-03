import { describe, expect, it } from "vitest";
import {
  INLINE_MIME_TYPES, MAX_FILE_BYTES, bytesMatchMime, guessMimeFromName, inlineMimeOf, normalizeMime, openMode, safeFileName
} from "@/lib/core/filePolicy";
import { sha256Hex } from "@/lib/core/sha256";
import {
  MISSING_BYTES_MESSAGE, NOT_READABLE_MESSAGE, POPUP_BLOCKED_MESSAGE, TYPE_MISMATCH_MESSAGE, hashFile, openFile, type OpenDeps
} from "@/lib/client/files";

describe("openMode: which types may be shown inline", () => {
  it("allows exactly pdf, png, jpeg, gif, webp and plain text", () => {
    expect([...INLINE_MIME_TYPES].sort()).toEqual(["application/pdf", "image/gif", "image/jpeg", "image/png", "image/webp", "text/plain"]);
    for (const m of ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"]) expect(openMode(m), m).toBe("inline");
  });

  it("downloads html, svg, xml, scripts, office files and unknown types", () => {
    for (const m of ["text/html", "image/svg+xml", "application/xml", "text/xml", "application/xhtml+xml", "text/javascript", "application/octet-stream",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/csv", "", "garbage"]) {
      expect(openMode(m), m).toBe("download");
    }
    expect(openMode(undefined)).toBe("download");
    expect(openMode(null)).toBe("download");
  });

  it("ignores case, spaces and parameters when deciding, and builds blobs with the clean allow-listed type", () => {
    expect(normalizeMime(" Text/Plain; charset=UTF-8 ")).toBe("text/plain");
    expect(openMode("IMAGE/PNG")).toBe("inline");
    expect(inlineMimeOf("text/plain; charset=utf-8")).toBe("text/plain");
    expect(inlineMimeOf("text/html; x=text/plain")).toBeNull();
  });

  it("checks that the first bytes agree with the claimed type", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const html = new TextEncoder().encode("<html><script>alert(1)</script>");
    expect(bytesMatchMime("image/png", png)).toBe(true);
    expect(bytesMatchMime("image/png", html)).toBe(false);
    expect(bytesMatchMime("application/pdf", new TextEncoder().encode("%PDF-1.7\n"))).toBe(true);
    expect(bytesMatchMime("application/pdf", html)).toBe(false);
    expect(bytesMatchMime("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(bytesMatchMime("image/gif", new TextEncoder().encode("GIF89a"))).toBe(true);
    expect(bytesMatchMime("image/webp", new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe(true);
    expect(bytesMatchMime("image/webp", new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "))).toBe(false);
    expect(bytesMatchMime("text/plain", new TextEncoder().encode("plain words"))).toBe(true);
    expect(bytesMatchMime("text/plain", new Uint8Array([0x68, 0x00, 0x69]))).toBe(false);
  });

  it("guesses only allow-listed types from the file name and cleans download names", () => {
    expect(guessMimeFromName("Scan.PDF")).toBe("application/pdf");
    expect(guessMimeFromName("photo.jpeg")).toBe("image/jpeg");
    expect(guessMimeFromName("page.html")).toBe("application/octet-stream");
    expect(guessMimeFromName("noextension")).toBe("application/octet-stream");
    expect(safeFileName("..\\..\\evil/name?.pdf")).toBe("_.._evil_name_.pdf");
    expect(safeFileName("")).toBe("file");
  });
});

describe("hashFile", () => {
  const fileOf = (size: number, name = "a.pdf", type = "application/pdf") => new File([new Uint8Array(size).fill(7)], name, { type });

  it("accepts a file of exactly 25 MB and fingerprints it", async () => {
    expect(MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    const f = fileOf(MAX_FILE_BYTES);
    const percents: number[] = [];
    const h = await hashFile(f, { onProgress: (p) => percents.push(p) });
    expect(h.ref).toMatchObject({ name: "a.pdf", size: MAX_FILE_BYTES, mime: "application/pdf" });
    expect(h.ref.sha256).toBe(await sha256Hex(new Uint8Array(MAX_FILE_BYTES).fill(7)));
    expect(h.bytes.byteLength).toBe(MAX_FILE_BYTES);
    expect(percents.at(-1)).toBe(100);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
  });

  it("refuses 25 MB plus one byte with a message that names the limit", async () => {
    await expect(hashFile(fileOf(MAX_FILE_BYTES + 1, "big.pdf"))).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("The limit is 25 MB") });
  });

  it("refuses an empty file", async () => {
    await expect(hashFile(fileOf(0, "empty.txt", "text/plain"))).rejects.toMatchObject({ message: "empty.txt is empty." });
  });

  it("turns NotReadableError into a plain message", async () => {
    const unreadable = {
      name: "x.pdf", size: 10, type: "application/pdf",
      slice: () => ({ arrayBuffer: () => Promise.reject(Object.assign(new Error("denied"), { name: "NotReadableError" })) })
    } as unknown as File;
    await expect(hashFile(unreadable)).rejects.toMatchObject({ message: NOT_READABLE_MESSAGE });
  });

  it("falls back to a type guessed from the name, and strips type parameters", async () => {
    expect((await hashFile(fileOf(5, "notes.txt", ""))).ref.mime).toBe("text/plain");
    expect((await hashFile(fileOf(5, "weird.bin", ""))).ref.mime).toBe("application/octet-stream");
    expect((await hashFile(fileOf(5, "n.txt", "text/plain; charset=utf-8"))).ref.mime).toBe("text/plain");
  });
});

describe("openFile", () => {
  const PDF = new TextEncoder().encode("%PDF-1.7\nbody").buffer as ArrayBuffer;
  const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>").buffer as ArrayBuffer;

  function fakeDeps(bytes: ArrayBuffer | null, opts: { blockPopup?: boolean } = {}) {
    const log: string[] = [];
    const tab = { closed: false, opener: {} as unknown, location: { href: "about:blank" }, close() { this.closed = true; log.push("tab.close"); } };
    const blobs: Blob[] = [];
    const downloads: { blob: Blob; name: string }[] = [];
    const deps: OpenDeps = {
      open: (url) => { log.push(`open ${url}`); return opts.blockPopup ? null : tab; },
      getBytes: async () => { log.push("getBytes"); return bytes; },
      download: (blob, name) => { downloads.push({ blob, name }); log.push("download"); },
      createObjectURL: (b) => { blobs.push(b); return `blob:fake/${blobs.length}`; },
      revokeLater: () => { log.push("revokeLater"); }
    };
    return { deps, log, tab, blobs, downloads };
  }

  it("opens the new tab synchronously, before any await, then shows an allow-listed file in it", async () => {
    const f = fakeDeps(PDF);
    const p = openFile({ sha256: "a".repeat(64), name: "plan.pdf", mime: "application/pdf" }, {}, f.deps);
    expect(f.log[0]).toBe("open about:blank"); // the tab opened before anything was awaited
    expect(await p).toEqual({ status: "opened" });
    expect(f.tab.location.href).toBe("blob:fake/1");
    expect(f.blobs[0].type).toBe("application/pdf");
    expect(f.tab.opener).toBeNull();
    expect(f.downloads).toHaveLength(0);
  });

  it("never creates a blob URL for html, svg, xml or unknown types: it downloads them as octet-stream", async () => {
    for (const mime of ["text/html", "image/svg+xml", "application/xml", "application/octet-stream", ""]) {
      const f = fakeDeps(HTML);
      const r = await openFile({ sha256: "b".repeat(64), name: "x.html", mime }, {}, f.deps);
      expect(r.status, mime).toBe("downloaded");
      expect(f.blobs, mime).toHaveLength(0); // no createObjectURL at all
      expect(f.log.includes("open about:blank"), mime).toBe(false); // no tab was opened
      expect(f.downloads[0].blob.type, mime).toBe("application/octet-stream");
    }
  });

  it("downloads instead of showing when the bytes do not match the claimed type", async () => {
    const f = fakeDeps(HTML);
    const r = await openFile({ sha256: "c".repeat(64), name: "fake.png", mime: "image/png" }, {}, f.deps);
    expect(r).toEqual({ status: "downloaded", message: TYPE_MISMATCH_MESSAGE });
    expect(f.tab.closed).toBe(true);
    expect(f.blobs).toHaveLength(0);
    expect(f.downloads[0].blob.type).toBe("application/octet-stream");
  });

  it("downloads and says so when the browser blocked the new tab", async () => {
    const f = fakeDeps(PDF, { blockPopup: true });
    const r = await openFile({ sha256: "d".repeat(64), name: "plan.pdf", mime: "application/pdf" }, {}, f.deps);
    expect(r).toEqual({ status: "downloaded", message: POPUP_BLOCKED_MESSAGE });
    expect(POPUP_BLOCKED_MESSAGE).toBe("Your browser blocked the new tab; the file was downloaded instead.");
    expect(f.downloads).toHaveLength(1);
  });

  it("stops at a refusal: closes the tab and reads nothing", async () => {
    const f = fakeDeps(PDF);
    const r = await openFile({ sha256: "e".repeat(64), name: "plan.pdf", mime: "application/pdf" }, { onBeforeOpen: () => ({ ok: false, reason: "Only Safety officer can open this." }) }, f.deps);
    expect(r).toEqual({ status: "refused", message: "Only Safety officer can open this." });
    expect(f.tab.closed).toBe(true);
    expect(f.log).not.toContain("getBytes");
  });

  it("runs the access check after the tab is open and before the bytes are read", async () => {
    const f = fakeDeps(PDF);
    await openFile({ sha256: "f".repeat(64), name: "plan.pdf", mime: "application/pdf" }, { onBeforeOpen: async () => { f.log.push("check"); return { ok: true }; } }, f.deps);
    expect(f.log.slice(0, 3)).toEqual(["open about:blank", "check", "getBytes"]);
  });

  it("reports contents missing from this browser and closes the tab", async () => {
    const f = fakeDeps(null);
    const r = await openFile({ sha256: "1".repeat(64), name: "plan.pdf", mime: "application/pdf" }, {}, f.deps);
    expect(r).toEqual({ status: "missing", message: MISSING_BYTES_MESSAGE });
    expect(f.tab.closed).toBe(true);
  });
});
