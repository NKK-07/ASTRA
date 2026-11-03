// Display formats (docs/plan.md 6.3). Built on lib/core/dates.ts; fixed to India time and fixed month names so the
// output does not depend on the viewer's locale or on the server's ICU data. Pure: safe to call during render.
import { daysBetween, istDate } from "../core/dates";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

function dateParts(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}

/** "3 Nov 2026" from a calendar date "2026-11-03" or an ISO date-time (read in India time). */
export function formatDate(value: string): string {
  const date = value.length > 10 ? istDate(value) : value;
  const { y, m, d } = dateParts(date);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "3 Nov 2026, 10:15 IST" from an ISO date-time. */
export function formatDateTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new RangeError(`Not a date-time: ${iso}`);
  const ist = new Date(t + IST_OFFSET_MS).toISOString(); // fields are India wall-clock time
  return `${formatDate(ist.slice(0, 10))}, ${ist.slice(11, 16)} IST`;
}

/** "Due 11 Nov (in 7 days)", "Due today", "Overdue by 2 days". Display only; `today` is an India calendar date. */
export function formatDue(due: string, today: string): string {
  const n = daysBetween(today, due);
  const { d, m } = dateParts(due);
  const short = `${d} ${MONTHS[m - 1]}`;
  if (n === 0) return "Due today";
  if (n > 0) return `Due ${short} (in ${n} ${n === 1 ? "day" : "days"})`;
  return `Overdue by ${-n} ${n === -1 ? "day" : "days"}`;
}

/** "1.2 MB", "340 KB", "12 B". */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

/** The first 12 hex characters of a fingerprint plus an ellipsis. The full value goes under "Technical details". */
export function shortFingerprint(sha256: string): string {
  return sha256.length > 12 ? `${sha256.slice(0, 12)}…` : sha256;
}

/** A record id shown outside its own browser carries the instance: "REC-0001 · 3f9a2c1b". */
export function withInstance(id: string, instanceId: string): string {
  return `${id} · ${instanceId.slice(0, 8)}`;
}
