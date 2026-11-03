// Pure date helpers. Calendar dates are India (Asia/Kolkata, UTC+5:30, no daylight saving) dates as "YYYY-MM-DD".
// Financial-year quarter helpers live in lib/core/quarter.ts.

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The India calendar date of an instant given as an ISO date-time string. */
export function istDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new RangeError(`Not a date-time: ${iso}`);
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** True for a well-formed, real calendar date. */
export function isISODate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function dayNumber(date: string): number {
  if (!isISODate(date)) throw new RangeError(`Not a date: ${date}`);
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

/** Adds whole days (may be negative) to a calendar date. */
export function addDaysISO(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}
