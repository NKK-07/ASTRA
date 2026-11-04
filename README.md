# AstraTest Bharat

One front door to India's defence test ranges, from prototype to procurement.
Built for the Seva Innovation Challenge 2026 (shared defence testing, certification and prototype-to-procurement access), on the Raksha Mantri's revised SOP of 7 October 2026.

> **Prototype.** Everything is stored in the browser that uses it. No account, firm, facility, application or record is pre-loaded: everything you see was typed in during use. Authentication, privacy and seals of browser-entered data are weaker than a production system and are labelled as such on screen.

> **Server mode.** Built with `NEXT_PUBLIC_BACKEND=server`, the data lives in a shared Postgres database instead of the browser, people sign in on the server, and uploaded files are stored there too. Setup, deploy and seeding are in [`docs/server-setup.md`](docs/server-setup.md); the demo walk is in [`docs/demo-runbook.md`](docs/demo-runbook.md). The labels below describe the default single-browser mode.

## What it is

A working prototype of the path from a firm's application to a sealed, verifiable trial record:

- **Register and verify.** Firms and facilities register; a platform admin verifies them. MoD oversight accounts get a read-only view.
- **Define.** Facilities define tests, calibres and a checklist; the platform admin can publish platform-wide lines.
- **Apply.** A firm applies against the merged checklist, which is fixed at submission. Facility staff raise requests; the firm answers with files.
- **Reserve.** A proof range opens one reserved window per quarter, runs a deterministic allocation with batching, bumps with a logged reason, and publishes. Other firms appear as Firm 1, Firm 2 and so on.
- **Prove.** Range staff and the firm sign a trial record; the server seals it with an Ed25519 key; anyone can check the exported file at `/verify`, signed out.
- **Oversee.** MoD sees demand against reserved capacity, bumps, sealed records and time to decision, computed from the records in the browser.

## What the prototype labels honestly

- **Data lives in this browser only** (IndexedDB). Clearing site data deletes it. Admins can export and restore a backup file.
- **Each person signs in with their own account** (passcode hashed in the browser). To act as different people, use a separate browser tab for each.
- **The seal proves the record is unchanged since it was sealed. It does not prove who entered it.** In this prototype anyone can submit a record to the sealing service. Every verdict says so.
- **Development key.** Without a real `SEAL_SECRET`, a public development key is used. Anyone can forge seals made with it. A production deployment refuses to seal with it, and reports any seal made with it as "Not trustworthy", never as valid.
- Files are fingerprinted (SHA-256) in the browser and stay there. Only names, sizes and fingerprints reach the server.
- Use unclassified information only.

## Run locally

Requires Node 20 or later.

```bash
npm install
cp .env.example .env.local     # then set SEAL_SECRET (at least 32 random characters)
npm run dev                    # http://localhost:3000
npm test                       # unit, route and end-to-end tests (no browser needed)
npm run build                  # production build
```

Open the app on `http://localhost:3000` or over HTTPS. The browser blocks the encryption it needs on plain `http` addresses such as a LAN IP.

`SEAL_SECRET` derives the platform's Ed25519 sealing key. It must be at least 32 characters; a shorter value is ignored and the development key is used. `npm start` runs with `NODE_ENV=production`, so without a real `SEAL_SECRET` it refuses to seal; for a local rehearsal only, set `ALLOW_DEV_SEAL=1`. The admin overview shows "Development key: set SEAL_SECRET" until you set a real one.

### Walk the whole flow

Follow section 8 of [`docs/plan.md`](docs/plan.md), "End-to-end acceptance script": 31 steps from first admin set-up to a sealed, exported and re-verified record. It names every account, file and expected result. Use a fresh browser profile (or Clear site data) and set `SEAL_SECRET` in `.env.local` first.

## Deploy to Vercel (runbook for the project owner)

Nothing here deploys automatically.

1. Create a Vercel project for this repository (Framework: Next.js, auto-detected; no build settings to change).
2. Set `SEAL_SECRET` (at least 32 random characters) for **Production** and **Preview** under Settings, Environment Variables.
3. Deploy.
4. Check, on the deployed address:
   - `/api/v1/health` answers `{"ok":true,...}`.
   - `/api/v1/key` shows `"sealingEnabled": true` and every key with `"dev": false`.
   - IndexedDB works and the fonts load (open `/`; the page should not show the "storage is blocked" screen).
   - Section 8 steps 1 to 4 of the plan, in a fresh browser profile.
5. Retire any old deployment of the earlier persona prototype so evaluators do not open the wrong one.
6. Rehearse the full script once and keep the rehearsal backup privately as a recovery net. It is your own working data: never ship it, commit it or present it as sample data.
7. Record a short screen video of the walk for evaluators.

Without `SEAL_SECRET`, a production deployment (`VERCEL_ENV=production`) answers 503 to `POST /api/v1/seal` and the record page says "Sealing is switched off on this server because it has no SEAL_SECRET." Verification keeps working.

`vercel.json` applies `cleanUrls` and a long cache header on `/assets/*` to this deployment; both are harmless.

## How it is built

- Next.js 14 (App Router) and TypeScript. All pages are client components; the first render is a loading screen while the browser database opens.
- `lib/core/`: pure, tested logic (checklist and condition language, scheduler, seal and verdict, dates, SHA-256). No framework imports.
- `lib/domain/`: the data model, permissions, audit and the **commands** that are the only way to write (`dispatch("<command>", json)`), plus **views** that pages read through.
- `lib/client/`: the IndexedDB store, backup, file hashing and the dispatcher (immer and zustand).
- `app/api/v1/`: stateless helpers: `seal`, `verify`, `key`, `allocate`, `health`. They store nothing; each seal and verify call writes one log line.
- `tests/`: vitest with `fake-indexeddb`; every test builds its data through the commands.
- Design tokens and component styles are in `app/globals.css`; shared primitives are in `components/ui.tsx`.

## Security notes

Unclassified data only. Production hosting is planned on NIC Cloud or a MeitY-empanelled Indian cloud, following CERT-In rules (6-hour incident reporting, 180-day logs). Security headers are set in `next.config.mjs`. Server persistence, real authentication and a registry-backed seal are the planned next step (see `docs/plan.md` section 9.5).
