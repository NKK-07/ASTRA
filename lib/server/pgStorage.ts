// Server-side DbStorage over Neon Postgres. Same contract as idbStorage (lib/client/idb.ts): one versioned document,
// writes accepted only if the stored revision is still the one the caller built on, else StaleError.
// Server only. Not wired to any route yet: a route that exposes load/commit needs real sessions first, otherwise it
// would hand the whole database (restricted requests, drafts) to anyone who can reach it.
import { neon } from "@neondatabase/serverless";
import { AppError, StaleError } from "../domain/errors";
import { MIGRATIONS, SCHEMA_VERSION, migrate, type Migration } from "../domain/migrations";
import { emptyDb } from "../domain/schema";
import type { Db } from "../domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "../domain/validateDb";
import type { DbState, DbStorage } from "../client/idb";

export interface PgStorageOptions {
  /** Defaults to process.env.DATABASE_URL. */
  url?: string;
  targetVersion?: number;
  migrations?: Record<number, Migration>;
  now?: () => string;
}

interface Row { schema_version: number; rev: number; data: Db }

export function pgStorage(opts: PgStorageOptions = {}): DbStorage {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (!url) throw new AppError("storage_unavailable", "DATABASE_URL is not set.");
  // Next patches fetch and caches POST requests made inside GET route handlers. The driver talks over fetch, so a
  // cached answer would show a revision that is no longer stored. Never cache the database.
  const sql = neon(url, { fetchOptions: { cache: "no-store" } });
  const target = opts.targetVersion ?? SCHEMA_VERSION;
  const migrations = opts.migrations ?? MIGRATIONS;
  const now = opts.now ?? (() => new Date().toISOString());

  async function readOrCreate(): Promise<DbState> {
    // Two first requests cannot both create: the primary key makes the second insert a no-op.
    await sql`INSERT INTO app_db (id, schema_version, rev, saved_at, data)
              VALUES ('main', ${target}, 0, ${now()}, ${JSON.stringify(emptyDb(now()))}::jsonb)
              ON CONFLICT (id) DO NOTHING`;
    const rows = (await sql`SELECT schema_version, rev, data FROM app_db WHERE id = 'main'`) as Row[];
    const stored = rows[0];
    if (!stored) throw new AppError("storage_unavailable", "The database row could not be read.");
    if (stored.schema_version > target) throw new AppError("newer_schema", "This data was saved by a newer version of the app. Update the app; nothing has been changed.");
    if (stored.schema_version === target) return { db: stored.data, rev: stored.rev };

    let migrated: Db;
    try {
      migrated = migrate(stored.data, stored.schema_version, target, migrations);
      const problems = validateDb(migrated, DB_VALIDATOR_OPTS);
      if (problems.length) throw new Error(problems.slice(0, 5).join(" "));
    } catch (e) {
      throw new AppError("migration_failed", `The saved data could not be upgraded and was not changed. ${(e as Error).message}`);
    }
    await sql`INSERT INTO snapshots (reason, schema_version, rev, data)
              VALUES ('pre-migration', ${stored.schema_version}, ${stored.rev}, ${JSON.stringify(stored.data)}::jsonb)`;
    const rev = stored.rev + 1;
    const done = (await sql`UPDATE app_db SET schema_version = ${target}, rev = ${rev}, saved_at = ${now()}, data = ${JSON.stringify(migrated)}::jsonb
                            WHERE id = 'main' AND rev = ${stored.rev} RETURNING rev`) as { rev: number }[];
    if (!done.length) return readOrCreate(); // another instance migrated first: read what it wrote
    return { db: migrated, rev };
  }

  return {
    load: readOrCreate,
    reload: readOrCreate,
    async commit(baseRev, next) {
      const rev = baseRev + 1;
      const done = (await sql`UPDATE app_db SET rev = ${rev}, saved_at = ${now()}, data = ${JSON.stringify(next)}::jsonb
                              WHERE id = 'main' AND rev = ${baseRev} AND schema_version = ${target} RETURNING rev`) as { rev: number }[];
      if (!done.length) throw new StaleError();
      return rev;
    }
  };
}
