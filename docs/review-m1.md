# Review of milestone M1 (tasks M1-01 to M1-16)

Reviewer pass on the working tree of branch `prototype/real-flow` against commit `f3b30d1`. Read-only on application code. Date 3 Nov 2026.

## What was run

| Command | Result |
| --- | --- |
| `npm test` | 21 files, 264 tests, all passed (2.72 s). Perf test: one dispatch on 20,000 audit entries and 2,000 access events took 129.9 ms (budget 250 ms). |
| `npx tsc --noEmit` | exit 0, no output. |
| `npm run build` | exit 0. 16 static pages (all `○`), 5 API routes (`ƒ`). Largest first-load JS 125 kB (`/admin`). No warnings. |
| Extra probes (in a scratch copy outside the repo) | Production build served with `next start`; RSC payloads fetched with `curl -H "RSC: 1"`; a 20,000-case random test of the scheduler; hostile-backup probes through `parseBackup`; `safeNext` probes. Nothing in the repo was changed except this file. |

Side effect to know about: two `next start` processes I started on ports 3917 and 3918 may still be running (the sandbox refused to let me stop them). 3917 serves the repo's `.next` folder, which showed `static/development` files, so another process (probably a `next dev`) is also writing to `.next`. Do not read anything into a `Cannot find module './vendor-chunks/immer.js'` error on port 3917; it came from that clash.

## Summary

| Severity | Count |
| --- | --- |
| BLOCKER (fix before M2) | 1 |
| SHOULD-FIX (during M2) | 12 |
| NIT | 14 |

**BLOCKER list**

1. **B1. `searchParams` is always empty in the production build.** `/audit` can never leave page 1, `/sign-in?next=` is never honoured, `/later?feature=qa` never names the feature. Verified against a real build.

Everything else in the seal, key-registry, passcode, permission, IndexedDB write-path and file-opening stack held up under inspection. The forged-key bug is fixed and tested through the real route handlers.

---

## BLOCKER

### B1. Query strings never reach client pages in the production build

- Files: `app/(console)/audit/page.tsx:12,15`, `app/(public)/sign-in/page.tsx:15,73`, `app/(public)/later/page.tsx:12,14`; rule that forced this: `tests/hygiene.test.ts:167-171` ("never calls useSearchParams (pages read the searchParams prop)"), plan 6.1 and M1-16.
- What is wrong: these pages are prerendered (`○` in the build table), and a prerendered route's `searchParams` prop is frozen at build time. I started the production build and fetched the RSC payload for each URL:
  - `/audit?page=2` returns `"searchParams":{}`
  - `/later?feature=qa` returns `"searchParams":{}`
  - `/sign-in?next=%2Faudit` returns `"searchParams":{}`
  `node_modules/next/dist/client/components/client-page.js` confirms the client only uses `props.searchParams` from that payload; it never reads the URL. The 264 tests cannot see this because none renders a page.
- Failure scenarios:
  - Audit log: the "Older" link goes to `/audit?page=2`, the page still renders page 1. Every entry beyond the newest 100 is unreachable, which breaks the M1-15 line "100 per page" and the plan's "no cap" promise.
  - Sign-in: a visitor sent to `/sign-in?next=%2Fadmin%2Fpeople` lands on `/home` after signing in. The "deep link survives sign-in" behaviour does not exist.
  - Retired routes: `/qa` redirects to `/later?feature=qa`, which shows "This feature is planned for a later release" instead of "QA inspection" (test-plan edge case).
  - M2 will add `/applications/new?facility=` and `/facilities` search; they would fail the same way.
- Fix: replace the prop with a client-side read of the URL. Cheapest safe form is a small hook in `lib/client/` that reads `window.location.search` in an effect and re-reads on `usePathname()`/`popstate` change, returning `{}` on the first render (so hydration matches). Alternatively use `useSearchParams` inside a `<Suspense>` boundary and change the hygiene rule. Whichever is chosen, replace the hygiene rule with one that fails if any `app/**/page.tsx` declares a `searchParams` prop. Add a test that mounts nothing but asserts the hook parses `?page=2` and `?next=%2Fx` correctly.
- Interaction: fixing B1 activates S1 (open redirect). Fix S1 in the same change.

---

## SHOULD-FIX

### S1. `safeNext` lets a tab or newline through (open redirect once B1 is fixed)

- `lib/domain/views/session.ts:150-153`; test `tests/views.test.ts:57-65` does not cover it.
- `safeNext("/\t/evil.com")` and `safeNext("/\n/evil.com")` both return the input (I ran them). `new URL("/\t/evil.com", "https://app/")` resolves to `https://evil.com/` because URL parsing strips tabs and newlines. `sign-in/page.tsx:73` then calls `router.replace(...)`, which does a full navigation to the other origin after a successful sign-in. Phishing hop from a trusted sign-in.
- Fix: parse with `new URL(next, "https://x.invalid")`, require `origin === "https://x.invalid"`, reject any character below U+0020 or U+007F, and return `pathname + search + hash`. Add the tab, newline, `/%09/`, `/\\x` and `javascript:` cases to the test.

### S2. `backupImported` lets anyone append an actor-less audit entry to a populated database

- `lib/domain/commands/platform.ts:52-59`; the test that enshrines it is `tests/auth.test.ts:239-247`.
- With no capability the command falls through to `allowNoActor: true`. The test itself signs out (`h.as(null)`) on a database that already has an admin, dispatches `backupImported`, and expects an entry with `actor: null` and the note "restored on an empty browser". So a signed-out visitor (or a firm user) can plant a believable "Imported a backup" row in the audit log of a live database. This is the only command that skips the permission check, and it is exactly the kind that a future `POST /api/v1/command` would expose.
- Fix: write the `backup.imported` entry inside the same IndexedDB transaction as `replaceAll` (so it cannot be requested separately), or make the command refuse unless `db.audit.length` is 0 or the actor passes `platform.backup`. Remove it from `COMMANDS` if it is written by the importer. Update the test to assert that a signed-out call is refused on a populated database.

### S3. Backup import and export have no authorization in code, can rewrite audit history, and leave no way back

- `lib/client/backup.ts:169-183` (`importBackup`, `restoreBackup`), `lib/client/idb.ts:269-290` (`replaceAll`), `app/(public)/page.tsx:40-74` and `app/(console)/admin/page.tsx:96-109` (the only gates are UI conditions).
- Authorization lives only in which page renders the button. Nothing in `restoreBackup` checks "no accounts yet" or `platform.backup`.
- A backup file has no integrity check on `db`: only the file blobs are hashed. Importing a hand-edited file replaces the entire audit log, which defeats the append-only guarantee (that guarantee is only enforced by the dispatcher, `lib/domain/audit.ts:105`).
- `replaceAll` does `meta.clear()` and `blobs.clear()` with no pre-import snapshot, so a wrong file picked and confirmed destroys everything including uploaded files. Migrations write a snapshot; imports do not.
- Fix: (a) make `restoreBackup` take the current state and refuse unless `db.accounts.length === 0` or the actor holds `platform.backup`; (b) before `meta.clear()` copy the old document into `snapshots` with reason `"pre-import"` (files cannot be kept, say so in the confirm text); (c) record in the new `backup.imported` entry the old audit length and last `seq`, so a shortened history is visible; (d) in `replaceAll`, refuse when the stored `schemaVersion` is newer than the code.

### S4. `validateDb` is too shallow: a bad backup passes, then crashes every page

- `lib/domain/validateDb.ts:25-89`; called from `lib/client/backup.ts:160` and `lib/client/idb.ts:144`.
- I ran three inputs through `parseBackup`:
  - `accounts: [null]` throws `TypeError: Cannot read properties of null (reading 'id')` (line 38). It is not a `DomainError`, so the admin page shows a generic message.
  - A membership `{ id: "MEM-0001", accountId, orgId }` with no `grants` is accepted. After the import is written, `signInGroups` (`lib/domain/views/session.ts:130`) throws `Cannot read properties of undefined (reading 'filter')` on the sign-in page. The stored data is now permanently unusable from the UI.
  - `counters: { ACC: "abc" }` returns no errors; `nextId` would then produce `"abc1"`.
- Failure scenario: someone sends an admin a "backup to restore"; the import succeeds, every page that reads memberships crashes, and the only recovery is clearing site data in developer tools. M2 multiplies the number of shapes this must cover.
- Fix: validate each collection element (is an object, `id` string, required arrays are arrays, required fields have the right primitive type), require counters to be non-negative safe integers, require audit `seq` strictly increasing, reject duplicate IDs, and wrap the whole of `validateDb` in try/catch that returns a message instead of throwing. Keep the check next to the types so M2 additions are forced to extend it.

### S5. No error boundary anywhere

- Missing `app/error.tsx` and `app/global-error.tsx` (checked with `ls`).
- Any exception thrown while rendering (S4 is one source) shows Next's default blank "Application error" screen with no way to export the raw data or reset. For a local-first app whose only copy of the data is in the browser this is the failure mode that most needs a planned exit.
- Fix: add `app/error.tsx` and `app/global-error.tsx` (both `"use client"`) with a plain message, a "Try again" button, a "Download raw data" button that reuses the DbGate `migration_failed` download, and the error code. Record the digest in `lib/client/diagnostics.ts`.

### S6. In production without a real secret, `/api/v1/verify` still answers `valid` for forged seals

- `lib/server/sealService.ts:43-54`, `lib/server/registry.ts:59-61`; tests `tests/routes.test.ts:113-115` and `tests/seal.test.ts:246` assert `status: "valid"` with `dev: true` for this case.
- The development secret is a string in the public source. With `VERCEL_ENV=production` and no `SEAL_SECRET`, sealing is refused (good) but anyone can compute a valid signature offline and `POST /api/v1/verify` returns `{ status: "valid", dev: true }`. The plan accepts this and relies on the UI to show the dev warning; any other consumer of the API (a buyer's script, a future integration) reads `valid`.
- Fix: when `!sealingEnabled()` (production plus dev key), drop dev keys from the registry used by `verifySeal`, so a dev-key seal reports `unknown_key` ("Not issued by this platform"). Update the two tests. Decide this before M4-10 builds the verdict screen.

### S7. Production gate is `VERCEL_ENV` only; self-hosted production seals with the public key

- `lib/server/registry.ts:60`.
- `NODE_ENV=production` on any host other than Vercel (Docker, Render, Fly, `npm start` on a VM) seals with the public development key and reports `sealingEnabled: true`. The plan chose this so `npm start` works locally, which is reasonable, but it means "production without a real secret refuses to seal" holds on one platform only.
- Fix: refuse when the key is dev and `VERCEL_ENV === "production"` **or** (`NODE_ENV === "production"` and `ALLOW_DEV_SEAL !== "1"`). Document `ALLOW_DEV_SEAL=1` in `.env.example` for local `npm start`. Add the case to `tests/seal.test.ts`.

### S8. Batching can place fewer trials than no batching, so a "gain" count can be negative

- `lib/core/scheduler.ts:177-181` (`withBatching` is `placements.length`), `:189-204` (`countWithoutBatching`); test claim at `tests/scheduler.test.ts:129` ("batching on fits at least as many as off").
- Over 20,000 random cases (up to 3 days, 8 requests, mixed set-ups) the batched count was lower than the unbatched count in 330 (1.65%). Day minutes were never exceeded in any case (0 overruns), so the charging rule is correct. Example: one 6 h day, requests R0 (1 h, set-up 0.5 h, batch a), R2 (2 h, set-up 3 h, batch a), R1, R3, R5, R7 and others. Batching places only R0 and R2 (they share a set-up and use all 6 h, both high priority). Without batching R2 does not fit, so five smaller requests are placed. Behaviour follows the plan (priority order inside batches), so this is not a code bug, but the metric is misleading.
- Failure scenario: M4-05/M4-11 show "batching gain" as trials gained. For a window like the example the screen would say batching lost three trials.
- Fix: compute and show set-up hours saved (sum of avoided set-ups) instead of, or beside, the trial count; or label it "trials placed with / without sharing set-ups" with copy that explains priority. Replace the test claim with the property that holds (day minutes never exceeded; set-up charged once per batch per day).

### S9. Field errors are not announced and do not take focus

- `components/ui.tsx:132` (`<p className="error">` without a role), `app/(public)/setup/page.tsx:52-53`, `app/(console)/admin/people/page.tsx:42-43`, `components/ChangePasscodeForm.tsx:30-31`.
- On a failed submit the page sets `errors` and returns; focus stays on the submit button and a screen reader hears nothing. Plan 6.4 asks for `role="alert"` for errors and the design review asked for an error summary with focus. Only the sign-in page moves focus (to the passcode field).
- Fix: after setting errors, focus the first control with `aria-invalid` (a `useEffect` keyed on the errors object in `Input`, or a shared `focusFirstInvalid(form)` helper), and give `.error` `role="alert"` or add one live summary above the action bar.

### S10. Duplicate element id `org-switch-select`

- `components/Shell.tsx:87-88` rendered twice: the header (`:180`) and the Menu sheet (`:129`) both render `OrgSwitcher`, so an account with two or more memberships has two `<select id="org-switch-select">` and two labels pointing at the first. Invalid HTML, and the second label (inside the sheet) labels the wrong control.
- Fix: use `useId()` inside `OrgSwitcher`.

### S11. Deferred `validateCondition` wiring has no guard

- `lib/domain/validateDb.ts:21-26`, `lib/client/idb.ts:144`, `lib/client/backup.ts:160` call `validateDb` without the injected validator. Acceptable for M1 (the condition language arrives in M2-08), but nothing will fail if M2-08 adds `validateCondition` and forgets one of the two call sites, which would let an imported backup with a malformed condition through.
- Fix: in M2-08 export a single `DB_VALIDATOR_OPTS` and use it in both places, and add a test that imports a backup with a bad condition. Until then add a `it.todo` in `tests/backup.test.ts` so it shows up in test output.

### S12. Test gaps that matter for M2

- `tests/hygiene.test.ts:92` scans only `app/`, `components/`, `lib/`. The brief says no demo data anywhere; `tests/`, `public/`, `docs` examples and `scripts/` are not scanned. I scanned them by hand (see "Checked and clean") and found nothing, but the guard is narrower than the constraint. Add `tests/` (excluding the hygiene file) and `public/`.
- No sweep over the command registry. `tests/permissions.test.ts:179` checks two named commands. A test that loops over `COMMANDS` and requires every command to be either in an explicit public list (`bootstrapPlatform`, `recordSignIn`, `recordSignOut`, `changePasscode`) or to throw `forbidden` for a signed-out and a wrong-org actor would have caught S2 and will catch every M2 command.
- `tests/e2e.test.ts:27` uses `toEqual` for the JSON round trip. `toEqual` ignores properties that are `undefined`, so a field that does not survive JSON (but does survive IndexedDB's structured clone) still passes. Use `toStrictEqual`.
- No `tests/fixtures/db-v1.json`. The plan's rule is that the first schema bump (M2) writes the previous version's fixture first. Create `db-v1.json` now from the e2e run, so the M2 migration test has something real to migrate.
- Nothing renders a page, so B1, S9, S10 and every hydration question are invisible to CI. At minimum add the hygiene rule from B1; better, add one Playwright smoke (`/` → setup → `/admin` → reload keeps the session) when M2 starts.

---

## NIT

1. `lib/client/store.ts:69` runs `JSON.parse(JSON.stringify(rawInput))` outside the `try`. A BigInt or circular input rejects with a raw `TypeError` that skips `recordDiagnostic` and `toAppError`. Move it inside the try.
2. `lib/core/text.ts:3` `fill` uses `k in p`, so `{constructor}` renders `function Object() { [native code] }`. Use `Object.hasOwn`. No template uses such a key today.
3. `lib/client/session.ts:60` sets `leavingTo = "/"` on sign-out and only `startSession` clears it. After signing out, opening any console URL in the same page lifetime redirects to `/` instead of `/sign-in?next=...`.
4. `components/ui.tsx:89` `Alert` re-focuses on every render when `children` is JSX (new object each render). Safe today because callers pass strings; key it on a string or document it.
5. `lib/core/scheduler.ts:73` batch key joins fields with `|`; `("a|b","c")` and `("a","b|c")` collide. Use `JSON.stringify([...])`.
6. `lib/server/validate.ts:84-99`: allocate input accepts duplicate request IDs and duplicate days, and `createdAt` only has to parse as a date, so mixed formats (`...Z` vs `....000Z`) compare wrongly as strings in the tie-break (`scheduler.ts:102`). API-only today. Reject duplicates and normalise with `new Date(x).toISOString()`.
7. `lib/client/idb.ts:257-258`: when `store.put` rejects (for example `DataCloneError`) the transaction's `tx.done` also rejects and nobody awaits it, so the console logs an unhandled rejection. Wrap with `quiet(tx.done)` in a catch.
8. `lib/domain/views/audit.ts:17-23`: a facility or firm member whose roles are all revoked still sees the scoped audit log (membership exists, `activeRoles` is empty). Require at least one active role.
9. Public header and landing page link to `/verify`, `/register/firm`, `/register/facility`; `homePathFor` sends MoD oversight to `/ministry`; the rail lists many later routes. All 404 until M2/M4 (accepted deviation). One concrete trap: an oversight user signs in, `/home` redirects to `/ministry` (404), and the 404 page's button goes to `/home`, which loops. Ship a one-line `/ministry` placeholder in M1 or make the 404 button smart.
10. No Content-Security-Policy in `next.config.mjs:headers`. The app opens user-supplied PDFs and images from `blob:` URLs, so `object-src 'none'; base-uri 'self'; frame-ancestors 'none'` is cheap defence in depth (a full script policy needs nonces with Next).
11. `components/NextSteps.tsx:21`: the "Publish platform checklist lines (optional)" step is an unfinished step forever for an admin who does not need it, so "Set-up complete" never shows. Treat optional steps as non-blocking.
12. No passcode recovery or account-disable command exists. If the sole admin forgets the passcode, only a backup restore helps. The sign-in page does not say so. Add a sentence now, a `resetPasscode` command for platform admins in M2.
13. `lib/core/passcode.ts:51-56` does not normalise the passcode (NFC) before hashing. The same visible accented passcode typed on two keyboards can produce different bytes.
14. `README.md` and `.env.example` still describe seeded demo data ("Reset demo data", "LM-7", "demo key"), and `index.html` says "with demo data". The plan defers README and `.env.example` to M4-13 and forbids editing `index.html`, so this is tracked, not a defect. Keep M4-13 on the list.

---

## Checked and clean

- **Constraint compliance.** Searched the whole repo (not only the hygiene scope), excluding `node_modules`, `.next`, `docs`, for `Ananya`, `SkyVeer`, `Itarsi`, `LM-7`, `dtis-kanpur`, personas, seed, fixtures and `demo`. Hits are only: comments and test helper names (`seedPeople`, `seedOrg`, `seedV1`) that are not data, the `OLD_LOCAL_STORAGE_KEY` comment in `lib/client/idb.ts:19`, `README.md`, `.env.example` and the untouched pitch page `index.html` (Oct 29 timestamps, not changed by M1). `public/` holds only `icon.svg`. `emptyDb` has no records; `tests/e2e.test.ts:42` asserts every collection empty and `landingMode === "setup"`. The only suggestion lists are the allowed ones in `lib/core/reference.ts`.
- **Light theme only.** `app/globals.css:3` `color-scheme:light`, no `prefers-color-scheme` rule anywhere in `app/`, `components/`, `public/`; `viewport.colorScheme = "light"`.
- **Seal / verify / key registry.** Verified by reading and by `tests/seal.test.ts` and `tests/routes.test.ts` (real handlers, real `Request`s): verification uses only registry keys (`sealService.ts:43`); `parseSeal` and `parseCanonicalV2` copy named fields only, so a posted `publicKey` or extra field is dropped; a record signed with a fresh key reusing the platform key id gives `bad_signature`; a made-up key id gives `unknown_key`; edited `signedAt` and moved `instanceId` fail; revoked and out-of-validity keys are reported before the signature check; a 31-character secret is the dev key; production plus dev key gives 503 on seal; `server-only` is imported by every server module; the private key is never serialised. See S6 and S7 for the two policy gaps.
- **Passcodes.** PBKDF2-SHA256, 600,000 iterations, 16-byte salt, 32-byte hash, stored iterations bounded 1,000 to 2,000,000 on verify, import and command input; comparison XORs all 32 bytes with no early exit; failed sign-in gives one message ("Passcode does not match.") and the account list is already public by design, so there is no enumeration channel; the plain passcode never enters a command input (hashing happens before dispatch).
- **Permissions.** `can` denies when signed out, no org, account disabled or `mustChangePasscode`, role held in the wrong kind of organisation, or range authority pending; `assertFacilityCap` and `assertFirmCap` also check ownership; the 4.1 matrix is transcribed row by row in the test and compared both ways. Commands: `addPlatformMember` and `backupExported` call `assertPlatformCap`; `bootstrapPlatform` is state-guarded; `recordSignIn`, `recordSignOut` and `changePasscode` act only on the named or session account. The one exception is S2. Admin pages are wrapped in `RequireCap` (`admin/page.tsx:179`, `people/page.tsx:115`).
- **Session.** Per-tab `sessionStorage`, shape-checked on read, re-resolved against the database on every load and on every change (`DbGate.tsx:101-106`); nothing touches storage at import time or during render. Honest label shown ("Prototype authentication").
- **Write path.** Queue serialises (tested); base state is taken inside the queued task; the input is JSON round-tripped; the audit append-only guard runs on every dispatch; the revision guard and schema guard run inside the same readwrite transaction as the put; `StaleError` reloads and rethrows; `QuotaExceededError` and `DataCloneError` map to the plan's copy; loads are a per-name singleton so StrictMode's double effect shares one load; first-boot uses `add` with `ConstraintError` retry; migration, snapshot and `validateDb` run in one transaction and abort cleanly; BroadcastChannel is feature-detected, and a tab ignores its own announcement because `onCommitted` sets the new revision before `announce`.
- **IDs.** Counters only increase, live in the same document, and `validateDb` refuses a counter behind any ID in use (tested, including on import).
- **Files.** Inline allow-list is PDF, PNG, JPEG, GIF, WebP and plain text only; HTML, SVG, XML and unknown types are never given a blob URL of their own type and are downloaded as `application/octet-stream`; magic bytes are checked before showing; the tab is opened synchronously before any await; a blocked tab falls back to download with the plan's message; 25 MB limit enforced in `hashFile` (command-level `FileRef` validation belongs to M2-02).
- **Integer minutes and quarters.** `Math.round(hours * 60)` throughout; the random test found no day exceeding its minutes; per-batch maximum set-up is charged once per day; cap counts placements. Indian financial-year quarters and labels are correct at all four boundaries and across year ends.
- **Next.js pitfalls.** No `window`, `document`, `navigator`, `localStorage`, `sessionStorage` or `crypto` use at module top level or during server render (all in effects, handlers or functions); every `app/**/page.tsx` starts with `"use client"`; redirects are in effects with `router.replace`; first client render equals the server render (loading screen) so there is no hydration mismatch; dates are formatted in fixed IST with fixed month names.

## Plan fidelity

| Item | Verdict |
| --- | --- |
| M1-01 to M1-16 acceptance lines | Met, with two exceptions: M1-14/M1-15 query-string behaviour (B1), and M1-15 "100 per page" is unreachable past page 1 for the same reason. |
| Scheduler and seal types live in `lib/core` | Acceptable. Needed so `lib/core` imports nothing from `lib/domain`; `types.ts` re-exports them. |
| Async seal functions (`sealCanonical`, `verifySeal`, `recordDigest`) | Acceptable. WebCrypto digest is async. The plan's own `recordDigest` was async; make sure M4 callers `await` them. |
| `validateDb` without `validateCondition` | Acceptable for M1 only. Must be wired in M2-08 at both call sites (S11). |
| `FileButton` (extra component) | Acceptable and useful: real button, hidden labelled input, keyboard works. Needed by the backup import. |
| Rail and landing links to routes that 404 | Acceptable for M1 as listed. Fix the `/ministry` loop (NIT 9) and remove `/verify` from the public header until M4 or add a stub. |
| Missing `error.tsx` | Not listed as a deviation; see S5. |

## Suggested order for M2

1. B1 and S1 together (query-string hook, safe redirect, new hygiene rule).
2. S2 and S3 (import and `backupImported`), S4 and S5 (validation depth and error boundary): these protect the data M2 starts creating in volume.
3. S12 test additions (registry sweep, fixture `db-v1.json`, `toStrictEqual`), before the first M2 command lands.
4. S6, S7, S8 before M4; S9, S10 with the first M2 form.
