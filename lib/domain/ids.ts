// ID counters. A counter only ever goes up, so an ID is never reused (a deleted draft keeps its number).
import type { Db, Id } from "./types";

export const ID_PREFIXES = ["ACC", "ORG", "MEM", "DOC", "SCH", "PRD", "TST", "APP", "REQ", "WIN", "SLR", "REC", "ACX"] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];

/** Takes the next number for a prefix and returns the ID, for example "APP-0007". Past 9999 the number simply grows. */
export function nextId(db: Db, prefix: IdPrefix): Id {
  const n = (db.counters[prefix] ?? 0) + 1;
  db.counters[prefix] = n;
  return `${prefix}-${String(n).padStart(4, "0")}`;
}

/** Takes the next plain number from a counter (used for audit sequence numbers, counter "AUD"). */
export function nextSeq(db: Db, counter: string): number {
  const n = (db.counters[counter] ?? 0) + 1;
  db.counters[counter] = n;
  return n;
}

const ID_RE = /^([A-Z]+)-(\d+)$/;

/** Splits "APP-0007" into its prefix and number. Returns null for anything else. */
export function parseId(id: string): { prefix: string; n: number } | null {
  const m = ID_RE.exec(id);
  return m ? { prefix: m[1], n: Number(m[2]) } : null;
}
