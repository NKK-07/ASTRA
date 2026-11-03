// Versioned migrations over plain JSON. See docs/plan.md section 2.2.
import type { Db } from "./types";

export const SCHEMA_VERSION = 1;                          // +1 per persisted shape change
export type Migration = (data: unknown) => unknown;       // pure; returns a new object; never drops collections
export const MIGRATIONS: Record<number, Migration> = {};  // key n migrates n-1 -> n

/** Runs every step from `from` (exclusive) to `to`. Throws when a step is missing or the direction is backwards. */
export function migrate(data: unknown, from: number, to: number, migrations: Record<number, Migration> = MIGRATIONS): Db {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from > to) throw new Error(`Cannot migrate from version ${from} to ${to}.`);
  let current = data;
  for (let v = from + 1; v <= to; v++) {
    const step = migrations[v];
    if (!step) throw new Error(`No migration from version ${v - 1} to ${v}.`);
    current = step(current);
  }
  return current as Db;
}
