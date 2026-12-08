// Loads a backup file (the rehearsal accounts, or any export from local mode) into the server database.
//   DATABASE_URL=... npx vite-node scripts/seed-demo.ts <backup.json> [--force] [--demo-pdfs]
// Refuses to touch a database that already holds data unless --force is given. Files in the backup go to the file store.
// --demo-pdfs: the rehearsal accounts refer to placeholder files that were never stored; this writes a small real one-page
// PDF for each (so opening it in the demo works) and points the data at it. Trial records are left alone: their files are sealed.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { MIGRATIONS, SCHEMA_VERSION, migrate } from "../lib/domain/migrations";
import { DB_VALIDATOR_OPTS, validateDb } from "../lib/domain/validateDb";
import type { Db } from "../lib/domain/types";

const CHUNK = 3 * 1024 * 1024;
const [file, ...flags] = process.argv.slice(2);
const flag = flags.includes("--force") ? "--force" : "";
const demoPdfs = flags.includes("--demo-pdfs");
const url = process.env.DATABASE_URL;
if (!file || !url) { console.error("Usage: DATABASE_URL=... vite-node scripts/seed-demo.ts <backup.json> [--force]"); process.exit(2); }

const backup = JSON.parse(readFileSync(file, "utf8")) as { format?: string; schemaVersion: number; db: Db; blobs?: { sha256: string; mime: string; size: number; base64: string }[] };
if (backup.format !== "astratest-backup") { console.error("That is not an astratest backup file."); process.exit(2); }

const db = backup.schemaVersion === SCHEMA_VERSION ? backup.db : migrate(backup.db, backup.schemaVersion, SCHEMA_VERSION, MIGRATIONS);
const problems = validateDb(db, DB_VALIDATOR_OPTS);
if (problems.length) { console.error("The backup is not valid:\n" + problems.slice(0, 10).join("\n")); process.exit(1); }

/** A minimal valid one-page PDF with a line of text. */
function samplePdf(title: string): Buffer {
  const text = title.replace(/[()\\]/g, " ");
  const stream = `BT /F1 20 Tf 72 720 Td (${text}) Tj 0 -30 Td /F1 11 Tf (Sample document for the AstraTest demonstration. Not a real record.) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const sql = neon(url, { fetchOptions: { cache: "no-store" } });
const existing = (await sql`SELECT rev FROM app_db WHERE id = 'main'`) as { rev: number }[];
if (existing.length && existing[0].rev > 0 && flag !== "--force") {
  console.error(`The database already holds data (revision ${existing[0].rev}). Nothing was changed. Use --force to replace it.`);
  process.exit(1);
}

const blobs = [...(backup.blobs ?? [])];
if (demoPdfs) {
  // every file the data points at whose bytes the backup does not carry
  const have = new Set(blobs.map((b) => b.sha256));
  const seen = new Map<string, { sha256: string; size: number }>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.sha256 === "string" && typeof o.name === "string" && /\.pdf$/i.test(o.name) && !have.has(o.sha256)) {
      let made = seen.get(o.sha256);
      if (!made) {
        const bytes = samplePdf(String(o.name).replace(/\.pdf$/i, "").replace(/[-_]/g, " "));
        made = { sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
        seen.set(o.sha256, made);
        blobs.push({ sha256: made.sha256, mime: "application/pdf", size: bytes.length, base64: bytes.toString("base64") });
      }
      o.sha256 = made.sha256; o.size = made.size; o.mime = "application/pdf";
    }
    Object.values(o).forEach(walk);
  };
  // Never inside trial records: changing a sealed file's fingerprint would make its seal read Tampered.
  const { records: _sealed, ...rest } = db;
  walk(rest);
}

let files = 0;
for (const b of blobs) {
  const bytes = Buffer.from(b.base64, "base64");
  if (createHash("sha256").update(bytes).digest("hex") !== b.sha256) { console.error(`File ${b.sha256} does not match its fingerprint. Nothing was changed.`); process.exit(1); }
  const parts = Math.max(1, Math.ceil(bytes.length / CHUNK));
  for (let i = 0; i < parts; i++) {
    await sql`INSERT INTO file_chunks (sha256, idx, bytes) VALUES (${b.sha256}, ${i}, ${bytes.subarray(i * CHUNK, (i + 1) * CHUNK)}) ON CONFLICT (sha256, idx) DO UPDATE SET bytes = EXCLUDED.bytes`;
  }
  await sql`INSERT INTO files (sha256, mime, size, parts) VALUES (${b.sha256}, ${b.mime}, ${bytes.length}, ${parts}) ON CONFLICT (sha256) DO NOTHING`;
  files++;
}

const rev = (existing[0]?.rev ?? 0) + 1;
await sql`INSERT INTO app_db (id, schema_version, rev, saved_at, data) VALUES ('main', ${SCHEMA_VERSION}, ${rev}, now(), ${JSON.stringify(db)}::jsonb)
          ON CONFLICT (id) DO UPDATE SET schema_version = EXCLUDED.schema_version, rev = EXCLUDED.rev, saved_at = now(), data = EXCLUDED.data`;
console.log(`Loaded ${db.accounts.length} accounts, ${db.orgs.length} organisations and ${files} files at revision ${rev}.`);
