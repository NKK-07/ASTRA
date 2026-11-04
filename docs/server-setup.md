# Server mode: setup, deploy, seed, reset

Server mode keeps one shared database in Postgres (Neon) behind `/api/v1`. The original single-browser mode is still the default; server mode is chosen at build time with `NEXT_PUBLIC_BACKEND=server`.

## What runs where

| Piece | Where | Notes |
| --- | --- | --- |
| Pages and domain rules | Next.js on Vercel | Same commands and views as local mode. |
| Commands | `POST /api/v1/dispatch` | Runs `COMMANDS[name]` as the person in the session cookie; retries on a lost race. |
| Sign-in | `POST /api/v1/session` | Email and passcode checked on the server. `PUT` switches organisation, `DELETE` signs out. |
| Reading data | `GET /api/v1/db` | The document without any passcode hash. Signed out: no accounts, applications, records or audit. |
| Files | `PUT /api/v1/blob/<sha>/<n>`, `POST /api/v1/blob/<sha>`, `GET /api/v1/blob/<sha>` | Uploaded in pieces of 3 MB, verified against the fingerprint, read back only after the same access check as opening the file in the interface. |
| Sealing | `POST /api/v1/seal` | Unchanged. Needs `SEAL_SECRET`. |

## Environment variables (Vercel: Production, Preview, Development)

| Name | Purpose |
| --- | --- |
| `NEXT_PUBLIC_BACKEND=server` | Build-time switch. Production and Preview. |
| `DATABASE_URL` | Postgres connection string (Neon pooled). Sensitive. |
| `SESSION_SECRET` | Signs the session cookie, at least 32 random characters. Production refuses to start without it. |
| `SETUP_TOKEN` | Code that allows the first platform admin to be created on an empty server. Unset means set-up is closed. |
| `SEAL_SECRET` | Derives the Ed25519 sealing key. See `seal secret.md` (not committed). |

## Database tables

```sql
CREATE TABLE app_db (            -- the whole document, one row, compare-and-swap on rev
  id text PRIMARY KEY DEFAULT 'main' CHECK (id = 'main'),
  schema_version integer NOT NULL, rev integer NOT NULL CHECK (rev >= 0),
  saved_at timestamptz NOT NULL DEFAULT now(), data jsonb NOT NULL);
CREATE TABLE snapshots (         -- copy taken before a migration
  id bigserial PRIMARY KEY, taken_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (reason IN ('pre-migration','pre-import')),
  schema_version integer NOT NULL, rev integer NOT NULL, data jsonb NOT NULL);
CREATE TABLE files (             -- one row per stored file
  sha256 text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'), mime text NOT NULL,
  size integer NOT NULL CHECK (size > 0), parts integer NOT NULL CHECK (parts > 0),
  stored_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE file_chunks (       -- its pieces; rows without a files row are an unfinished upload
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'), idx integer NOT NULL CHECK (idx >= 0),
  bytes bytea NOT NULL, made_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (sha256, idx));
CREATE TABLE rate_limits (       -- sign-in, set-up and upload counters
  key text PRIMARY KEY, window_start timestamptz NOT NULL DEFAULT now(), n integer NOT NULL DEFAULT 0);
```

A table named `blobs` from an earlier draft exists and is unused.

## Deploy

1. Set the variables above in Vercel.
2. `vercel deploy --prod`.
3. Check `/api/v1/health`, then `/api/v1/key` (`"sealingEnabled": true`, no key with `"dev": true`).
4. Sign in with a demo account (see the runbook), open a PDF from a firm's documents, sign out.

## Seed the demo accounts

```bash
DATABASE_URL=... npx vite-node scripts/seed-demo.ts <backup.json> [--force] [--demo-pdfs]
```

- Takes a backup file (the rehearsal accounts from `tests/zz-rehearsal.test.ts`, or any local-mode export).
- Refuses to touch a database that already holds data unless `--force` is given. `--force` replaces the whole document.
- `--demo-pdfs` writes a small real one-page PDF for every placeholder file the data points at, so opening evidence works in the demo.

To reset a demo to its starting state, run the same command with `--force`.

## What this stage does not do

- A signed-in browser still receives the whole document (minus passcode hashes) and the interface computes its screens from it, so the privacy rules for what a person may see are enforced by the interface, not the server. Fix: compute each screen on the server per session.
- Passcodes are short and the demo accounts share one. Do not put real personal or defence data in this system.
- Unfinished upload pieces and the unused `blobs` table are not cleaned up.
- Backups are the database host's point-in-time restore; browser backup files are turned off in this mode.
