# AstraTest Bharat: engineering plan for the P0 prototype slice

Written 3 Nov 2026; revision 2 on the same day after three reviews (`docs/review-ceo.md`, `docs/review-design.md`, `docs/review-eng.md`, test plan `docs/test-plan.md`; decision audit trail in `docs/plan-review.md`). Branch `prototype/real-flow`. Do not commit. Do not deploy.
Inputs: `docs/research-brief.md` (constraints), `docs/tickets.md` (34 P0 tickets, milestones M1 to M4), and the code at commit `f3b30d1`. This plan is self-sufficient: an implementer needs only this file, the brief and the tickets.

Build one milestone at a time, one task per coding session, in order. Every task ends with `npm run build` and `npm test` passing.

---

## Review changelog

One line per proposed change in the three reviews. **A** = applied as proposed, **Ad** = adapted (reason given), **R** = rejected (reason given). Prefixes: CEO = `review-ceo.md` section 14, DES = `review-design.md` "Proposed plan changes", ENG = `review-eng.md` "Proposed plan changes". Where two reviews conflicted, the choice that keeps the build green and the flow honest won; the conflict is named on the line.

**CEO review (20)**

- CEO-1 Honest seal semantics, `instanceId` in canonical v2 and payload, verdict copy on `/verify`, structured seal/verify log lines: **A** (2.6, 3.7, 6.5).
- CEO-2 `/guide` walk-through page from real data: **A** (M2-16, M3-11, M4-12).
- CEO-3 Server seam (named commands, JSON-only inputs) and pilot exit: **Ad**. Seam applied in M1 (2.4); pilot exit written as 9.5. T-095 stays out of P0 and `tickets.md` is not edited (the PM owns priorities); 9.5 recommends moving it to P1.
- CEO-4 Show batching gain on the window page and MoD view: **A** (M4-05, M4-11).
- CEO-5 `/verify` shows what was proven; export framed as QA/buyer hand-off: **A** (M4-10).
- CEO-6 Deploy previews, smoke test, runbook: **Ad**. Nothing is deployed without the user. Becomes a deploy-readiness check (build, `vercel.json`, `SEAL_SECRET` requirement, fail-closed seal) in M4-13 and a written runbook the user can follow (9.6).
- CEO-7 Browser failure handling (secure context, quota, clone errors, safe file open, BroadcastChannel detect, eviction copy, diagnostics, case-sensitive hygiene): **A** (M1-01, M1-08, M1-09, M1-11, M1-13, M1-15).
- CEO-8 Edit the pitch page `index.html`: **R**. Out of the build by instruction; listed as a post-prototype follow-up (9.7).
- CEO-9 Request lines after submit answered only through the thread; views list `docRequests`: **A** (3.2, 3.4). Where they render on the firm side follows DES-28 (one place, "Asked by the facility"), not "under Needed now": a request shown twice would offer two answer boxes.
- CEO-10 Compute allocation in the browser, drop the server-only publish gate and `client_preview`, add "Re-check this schedule": **A**, combined with ENG-7 (the command recomputes inputs and the allocation itself, so who computed it no longer matters).
- CEO-11 Do not recreate `/api/v1/eligibility`: **A**. Conflicts with ENG-27 (which would call it in e2e); CEO wins because no screen calls it and the rulings stay a tested pure function.
- CEO-12 Keep the printable pack; reorder the cut list: **A** (9.4).
- CEO-13 Checklist definition export, import into draft, print: **A** (M2-10, M2-12).
- CEO-14 MoD panels "requests after submission" and "time to decision / approval to trial": **A** (M4-11).
- CEO-15 Honesty copy at bootstrap and on backup export: **A** (5.2, M1-15).
- CEO-16 Delivery calendar: **Ad**. The submission date is unknown (open question 9.8); section 9.6 gives the milestone order, the minimum demo per audience and a cut-list trigger that works without a date. No task depends on the date.
- CEO-17 Minimum responsive layout: **A**, merged with DES-11 (6.4).
- CEO-18 Automated browser walk with gstack tooling against preview deploys: **Ad**. No deploys and the tool may not be installed for the implementer; T-092 is the dispatcher + fake IndexedDB + real route handler test (ENG-27), and an optional local headless walk against `npm run dev` is allowed but not required.
- CEO-19 Acceptance-script corrections (MSDS re-upload, milestone schedule document, new steps): **A** (section 8).
- CEO-20 Enums live in `lib/core/reference.ts`; `lib/domain/types.ts` re-exports: **A** (M1-02).

**Design review (42)**

- DES-1 Type scale (15 px body, 16 px inputs, 14 px table cells, sentence-case labels): **A** (6.2).
- DES-2 `--line-strong` for control borders; corrected contrast notes and table: **A** (6.2).
- DES-3 Radius 4/3/2 px, no shadows or gradients, reduced motion: **A** (6.2).
- DES-4 Banner tones and mapping: **A** (6.2).
- DES-5 Status vocabulary per viewer, `StatusTag`: **A** (6.3).
- DES-6 Date, due, size and fingerprint formats: **A** (6.3).
- DES-7 Inline success (`role=status`), alert block for errors, no toasts: **A** (6.3).
- DES-8 Confirm dialog contract and list: **A** (6.3).
- DES-9 Busy labels on every async button: **Ad**. Same, except the allocation label is "Running allocation…" (no server call after CEO-10).
- DES-10 Shell details (skip link, titles, truncation, breadcrumbs, readable honesty notes): **A** (M1-12).
- DES-11 Responsive breakpoint table, menu sheet below 900 px: **A** (6.4).
- DES-12 Accessibility contract: **A** (6.4).
- DES-13 Landing page document layout with "How this prototype works": **A** (6.1, M1-14).
- DES-14 Sign-in chooser grouped by organisation with filter: **A** (5.1, M1-14).
- DES-15 Handover panel after creating another person's account: **A** (5.2, M1-15, M2-05).
- DES-16 Next-steps ordered list component: **A** (M1-11).
- DES-17 Registration wizard stepper, hints, success panel: **A** (5.3, M2-03).
- DES-18 Admin verifications list/detail layout and consequence notes; default note allowed: **A** (M2-04, rule 0.1).
- DES-19 Plain role descriptions on the staff page: **A** (M2-05).
- DES-20 Role-specific "Waiting for you" facility overview: **A** (M2-06, M3-11, M4-12).
- DES-21 Checklist editor plain labels, sentence preview, locked platform lines, change summary: **A** (M2-11).
- DES-22 Preview-as-firm fact toggles in plain words; "Applies only if" hint: **A** (M2-12, M2-15).
- DES-23 Firm workspace hierarchy: **A** (6.5, M3-07).
- DES-24 Per-line provenance and collapsed "does not apply" list: **A** (M3-07).
- DES-25 Attach-from-profile dialog; expired documents allowed with a warning: **A** (M3-07).
- DES-26 Waiver as "Ask to skip this" with all states: **A** (M3-07).
- DES-27 Staff workspace hierarchy and inbox: **A** (6.5, M3-09, M3-10).
- DES-28 Request thread placement and header: **A** (M3-08, M3-10).
- DES-29 Access log intro, grouping, lock on restricted files: **A** (M3-04).
- DES-30 RulingsList outcome word and readable source: **A** (M3-05).
- DES-31 Priority rule page plain labels and confirm: **A** (M4-01, M4-07).
- DES-32 Window page by status with a stepper: **A** (6.5, M4-02, M4-05).
- DES-33 Schedule and waitlist table columns: **A** (M4-05).
- DES-34 Firm queue "You" label, explainer, privacy note: **A** (M4-06).
- DES-35 Slot request form "What counts toward your priority": **A** (M4-03).
- DES-36 Record page order, readiness list, technical details: **A** (M4-09).
- DES-37 Verify verdict block and failure states that never show a verdict: **A** (M4-10).
- DES-38 MoD page-level empty state and tables: **Ad**. The page-level state keeps the heading "No data yet" so T-030's acceptance text still holds.
- DES-39 Low-storage warning on `/admin`: **A** (M1-15).
- DES-40 Keyboard-only, 360 px, 200% zoom, server-stopped checks in acceptance: **A** (M3, M4 acceptance).
- DES-41 Input limits and truncation: **A** (6.3).
- DES-42 Copy glossary and sentence case: **A** (6.6).

**Engineering review (33)**

- ENG-1 Complete delete list, compiling stubs, hygiene test first: **A** (M1-01).
- ENG-2 Types before anything that imports them: **A** (M1-02).
- ENG-3 Final scheduler and seal/verify/key-registry stack in M1: **A** (M1-03 to M1-05).
- ENG-4 Commands return results: **A** (2.4).
- ENG-5 Actor override for bootstrap, registration, sign-in; session `orgId` may be null: **A** (2.5, 3.9).
- ENG-6 `sealRecord` compares the sealed canonical string: **A** (3.7).
- ENG-7 `addProposal` recomputes inputs and allocation, refuses on mismatch: **A** (3.6).
- ENG-8 Draft-stage audit entries carry no `facilityId`: **A** (3.9, 4.4).
- ENG-9 Safe `openFile` (synchronous open, allow-list, download fallback): **A** (4.3, M1-13).
- ENG-10 Scheduler per-batch maximum set-up, cap counts placements, integer minutes: **A** (M1-03).
- ENG-11 Never `useSearchParams`; read the `searchParams` prop: **A** (rule 0.2, hygiene). **Superseded after the M1 review (B1):** a prerendered page's `searchParams` prop is empty in the production build. Pages call `useQuery()` from `lib/client/query.ts` (the only file that may call `useSearchParams`; `DbGate` supplies the Suspense boundary) and never declare a `searchParams` prop; the hygiene test enforces both.
- ENG-12 Session read inside DbGate, `sessionStatus`, `router.replace` redirects: **A** (2.5, M1-11).
- ENG-13 Idempotent, injectable `loadDb`; in-transaction migration; `add` on first create; blocked handling; schema check on write: **A** (2.2, M1-08).
- ENG-14 `createDispatcher` factory with a node harness: **A** (2.4, M1-09).
- ENG-15 immer drafts: **A**, with one correction: immer drafts can still edit old entries, so `assertAuditAppendOnly` checks reference identity of every earlier entry (exact and cheap with structural sharing).
- ENG-16 Secure-context gate; `engines >=20`: **A** (M1-01, M1-11).
- ENG-17 Fail-closed seal in production, secret length, key cache reset, dev-seal copy: **A** (2.6, M1-04).
- ENG-18 `QuotaExceededError` mapping: **A** (2.4).
- ENG-19 `validateDb`, counter check, chunked backup, iteration bounds: **A** (2.2). "Clamp or refuse" decided as refuse.
- ENG-20 Request lines are a read-only projection: **A** (3.2).
- ENG-21 Declined waiver re-opens the line: **A** (3.4).
- ENG-22 Append-only questions; blockers name their input: **A** (3.1, 3.2).
- ENG-23 `editChecklistDraft` assigns keys: **A** (M2-10).
- ENG-24 Pure dates in `lib/core/dates.ts`; one `isFirstTimeAt`; one `schemaVersion`: **A** (M1-02, 3.6).
- ENG-25 `assertFacilityCap`/`assertFirmCap`, command registry, foreign-org sweep: **A** (4.1, M1-10, M2-16).
- ENG-26 Architecture hygiene tests: **A** (M1-16).
- ENG-27 Growing T-092 through the dispatcher and route handlers, version fixtures: **Ad**. Applied, except it calls seal, verify, key and allocate only (no eligibility route, CEO-11).
- ENG-28 Hidden dependency fixes: **A** (task order in section 7).
- ENG-29 Global pseudonyms per window, "You" for the viewer: **A** (4.4).
- ENG-30 Task splits: **A** (section 7; 56 tasks).
- ENG-31 Drafts need at least one test: **A** (3.4).
- ENG-32 Performance budget test: **A** (M1-09).
- ENG-33 Future trial date warning; record ticket deviations: **A** (M4-09, 9.3).

Totals: 95 proposals: 87 applied, 7 adapted, 1 rejected.

---

## 0. Read this first: rules for whoever implements this

1. **No demo data, ever.** No seeded firms, facilities, people, applications, windows, records, audit rows or sample values in code. Everything on screen was typed in the browser during use. Input placeholders (`placeholder="e.g. 122 mm"`) are allowed. **Default copy** in a form the user can edit (for example the prefilled verification note "Registration documents checked by a person; no registry lookup") is allowed; prefilled **data** is not. The only non-hand-made test data are version fixtures `tests/fixtures/db-v{n}.json` that the e2e test generates at a schema bump.
2. **All pages are client components** (`"use client"` on the first line of every `page.tsx`). Never touch `window`, `indexedDB`, `sessionStorage`, `localStorage`, `BroadcastChannel` or `crypto.subtle` at module top level or during render; only in `useEffect` or event handlers. `next build` prerenders every page; the first render shows the loading screen.
3. **Read query strings only with `useQuery()`** (`lib/client/query.ts`). Pages are prerendered, so the `searchParams` prop that the App Router passes to `page.tsx` is frozen at build time and is always empty in the production build (review B1): no `page.tsx` may declare it. `useQuery()` returns the live query string as a plain object (`const { next } = useQuery()`); it wraps `useSearchParams`, which is called nowhere else, and `DbGate` puts a `Suspense` boundary above every page. The hygiene test enforces all three.
4. **Redirects happen in effects** (`router.replace` inside `useEffect`), never by calling `redirect()` during render.
5. **The browser owns the data.** Server routes are stateless helpers (seal, verify, key list, allocate, health). They never store anything.
6. **Pure logic lives in `lib/core/` and `lib/domain/`** with unit tests. Neither imports `react`, `next`, `zustand`, `idb`, `immer` (except `lib/client`) or `@/lib/client` (hygiene test). `lib/core` imports nothing from `lib/domain`.
7. **Every write is `dispatch("<commandName>", jsonInput)`** (section 2.4). Inputs are plain JSON: no `File`, `Blob`, `Date`, `Map`, `undefined` inside arrays. No component mutates the database.
8. **Pages read through views only.** No file under `app/` or `components/` reads `db.applications`, `db.slotRequests`, `db.audit`, `db.accessLog`, `db.docRequests`, `db.records` or `db.firmDocuments` directly (hygiene test).
9. **English only**, sentence case, plain words from the glossary (6.6). No Hindi.
10. **Prototype honesty.** Anything weaker than production (authentication, privacy, seals of browser-entered data, who becomes admin) is labelled exactly as this plan specifies.
11. **No commits, no deployments, no edits to `index.html`, `assets/` or `vercel.json`.**
12. When this plan and a ticket disagree, this plan wins; 9.3 lists every change made to tickets.

---

## 1. Scope

### 1.1 Tickets built, by milestone

| Milestone | Tickets | Done when |
| --- | --- | --- |
| **M1** Clean slate, identity, trust core | T-001, T-002, T-003, T-004, T-005, T-006, T-029, T-093, T-094, plus the server half of T-021 (scheduler), T-026 (canonical v2) and T-027 (registry verify) | App boots empty in the light theme; all demo code is gone; the final scheduler, seal, verify and key-registry stack exists with tests (the live forged-key bug is fixed); first admin bootstrap, admins adding admins, sign-in/out and account switching with hashed passcodes work; data survives reloads, tab conflicts and schema bumps; backup export/import works; audit shows real actors with no cap; e2e steps 1 to 4 pass through the real dispatcher |
| **M2** Organisations and definitions | T-007, T-008, T-009, T-010, T-012, T-013, T-014, T-016, T-096 | Firm and facility register and are verified or rejected; MoD oversight account exists; staff and a confirmed range authority exist; the facility has tests, batching lists and a published checklist (exportable and printable); admin publishes platform lines; firm builds a profile; firms find verified facilities; `/guide` shows stages 1 to 6; e2e steps 5 to 12 pass |
| **M3** Application and review | T-017, T-015, T-018, T-019, T-028, T-031 | Firm applies against the merged checklist bound to its version; any reviewing role raises requests; firm answers with files; approval with stages; firm sees who opened which file; rulings state their source; printable pack; e2e steps 13 to 20 pass |
| **M4** Window, trial, seal, oversight | T-020, T-021, T-022, T-023, T-024, T-025, T-026, T-027, T-030, T-092 | Rule configured; window opened, allocated and published with append-only bumps, privacy, batching gain and re-check; record created, signed by real role holders, sealed and verified (also signed out via exported JSON); MoD view is real; e2e steps 21 to 31 pass; deploy-readiness check passes |

### 1.2 Pulled in beyond the P0 tickets (small, each closes a real hole)

| Item | Where | Why |
| --- | --- | --- |
| Forced passcode change at first sign-in of an account created by someone else (part of T-042) | M1 | Creators otherwise know staff passcodes forever |
| Stale-write guard across tabs (part of T-086) | M1 | One document per browser; a second tab must never overwrite the first |
| "This file is unclassified" tick on every upload (T-087) | M2 | One checkbox |
| Resubmit after a rejected registration (minimal T-035) | M2 | Rejection must not be a dead end |
| Facility member cannot decide an application of a firm they belong to; admin cannot verify own org (part of T-039) | M2, M3 | Prevents self-approval in a multi-membership browser |
| Proof ranges with no window this quarter (T-073) | M4 | One query on the MoD page |
| Sealed-record JSON export and signed-out verification showing what was sealed | M4 | The only way a QA body or buyer can check a browser-local record |
| `/guide` walk-through page from real data | M2 to M4 | Evaluators cannot self-drive 31 steps without a map; creates no data |
| Checklist definition export, import into draft, print | M2 | Keeps a facility's own checklist work outside one browser |
| Batching gain, schedule re-check, MoD "requests after submission" and "time to decision" panels | M4 | Shows the pitch's efficiency and fairness claims from real data |

### 1.3 Explicitly parked and how the code is handled

| Parked | Handling |
| --- | --- |
| QA (`/qa`), buyer (`/buyer`), programme body (`/programme`), order tracker (`/order`) | **Deleted** with their store actions (they import the deleted store, seed and catalog and cannot build). `next.config.mjs` redirects each to `/later?feature=<name>` ("Not part of this prototype"). No nav item links to them. Old code is recoverable from git `f3b30d1`. Corrects T-094. |
| Hindi interface | Deleted (6.6). |
| `/api/v1/eligibility` | Deleted; rulings are a pure client-side function (M3-05). |
| Owner-organisation checklist layer UI | Engine and types only. |
| Withdrawal, lapse, per-test decisions, multi-product, charges, payments, disputes, notifications, SLA clocks, re-test, amendments, key rotation UI, safety gate, custody, visitors, delegation, conflict of interest, bulk onboarding, server persistence (T-095) | Not built. Types keep fields later tickets need (`withdrawn`, `retest` weight) so no migration is needed later. |
| MoD drill-down into individual applications and files (T-080) | Not built. MoD sees aggregates and window queues with names. |
| Playwright / browser automation | Not added. T-092 is a node integration test plus the manual script (section 8). |
| Pitch page `index.html` | Untouched; follow-up listed in 9.7. |

### 1.4 Files: delete, keep, stub, rewrite

**Delete in M1-01** (demo, persona, seed, i18n code, and modules that are rewritten from scratch):

```
lib/data/                    (catalog.ts, seed.ts, seed-files.json, seed-seals.json)
scripts/                     (seal-seed.mjs, i18n-missing.json)
lib/i18n.ts  lib/i18n-hi.ts  lib/nav.ts  lib/select.ts  lib/store.ts  lib/types.ts  lib/useHydrated.ts
lib/core/eligibility.ts  lib/core/match.ts  lib/core/scheduler.ts  lib/core/seal.ts
lib/server/validate.ts
components/Journey.tsx  components/reasons.ts  components/RecordView.tsx
app/page.tsx
app/(console)/admin/  app/(console)/apply/  app/(console)/audit/  app/(console)/book/  app/(console)/buyer/
app/(console)/check/  app/(console)/evidence/  app/(console)/facility/  app/(console)/find/  app/(console)/home/
app/(console)/ministry/  app/(console)/operator/  app/(console)/order/  app/(console)/programme/  app/(console)/qa/
app/(console)/range/  app/(console)/record/  app/(console)/verify/
app/api/v1/allocate/  app/api/v1/eligibility/  app/api/v1/seal/  app/api/v1/verify/  app/api/v1/key/
tests/core.test.ts  tests/i18n-keys.test.ts
```

**Stub in M1-01** (replace the whole file with a minimal version that imports nothing deleted; rewritten later in M1):

| File | Stub content |
| --- | --- |
| `app/layout.tsx` | `<html lang="en"><body>{children}</body></html>`, imports `./globals.css`, metadata title "AstraTest Bharat" |
| `app/(console)/layout.tsx` | `"use client"`; returns `<>{children}</>` |
| `app/(public)/page.tsx` (new) | `"use client"`; `<main><h1>AstraTest Bharat</h1><p>Setting up.</p></main>` |
| `components/Shell.tsx` | `"use client"`; `export default function Shell({ children }: { children: React.ReactNode }) { return <main>{children}</main>; }` |
| `components/ui.tsx` | `Panel`, `Head` (without the demo tag) and `Tag` only, with no store or i18n imports |

**Keep:** `lib/core/text.ts` (`fill`, `Params`; delete `Msg`), `lib/server/keys.ts` (rewritten in M1-04, compiles unchanged meanwhile), `app/api/v1/health/route.ts`, `app/globals.css` (rewritten in M1-06), `next.config.mjs` (redirects added in M1-14), `vitest.config.ts`, `tests/empty.ts`, `public/icon.svg`, `tsconfig.json`.

**Leave untouched:** `index.html`, `assets/`, `vercel.json`, `docs/` (except this plan and `plan-review.md`). Note: `vercel.json` sits at the repo root, so its `cleanUrls` and `/assets` cache header also apply to a Next deployment; both are harmless (M4-13 checks this).

**`package.json` in M1-01:** remove script `seed:seal` and dependencies `geist`, `@fontsource/noto-sans-devanagari`; add dependencies `idb` (8.x), `immer` (10.x), `@fontsource/barlow-condensed`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` (5.x); add devDependency `fake-indexeddb` (6.x); set `"engines": { "node": ">=20" }`. Run `npm install`.

**Also:** on first boot the loader removes the old localStorage key `astratest-bharat-v1` (old seeded demo state). `README.md` and `.env.example` are updated in M4-13.

---

## 2. Architecture

### 2.1 Overview

```
Browser tab (secure context required: https or localhost)
  pages (app/) ──read──▶ views (lib/domain/views/*) ──▶ Db (zustand mirror, frozen by immer)
     │
     └─write─▶ dispatch(name, jsonInput)            lib/client/store.ts (browser instance of createDispatcher)
                 queued task:
                   base = current db (rev R)
                   draft = produce(base, d => COMMANDS[name](d, ctx, input))   pure, sync, may throw DomainError
                   assertAuditAppendOnly(base, draft)
                   IndexedDB readwrite tx: check stored rev == R and schemaVersion == code → put rev R+1
                   zustand set; BroadcastChannel "db-changed" (if supported)
                   return command result (ids)

  file bytes: lib/client/blobs.ts ── IndexedDB "blobs", keyed by SHA-256, stored as ArrayBuffer
  session:    lib/client/session.ts ── sessionStorage (per tab), read by DbGate

Next.js server (stateless, Node runtime; never runtime = "edge")
  POST /api/v1/seal     sign payload v2 (digest, keyId, signedAt, instanceId); 503 in production without a real secret
  POST /api/v1/verify   registry-only verification; ignores any public key in the request
  GET  /api/v1/key      registry list + whether sealing is enabled
  POST /api/v1/allocate pure scheduler for API consumers (the UI computes locally)
  GET  /api/v1/health

  later (T-095): the same COMMANDS run behind POST /api/v1/command; IndexedDB becomes a cache (9.5)
```

### 2.2 Persistence: one versioned document plus a content-addressed file store

**Decision:** the whole database (`Db`, section 3) is one JSON-serialisable object stored as a single IndexedDB record; file bytes are stored separately by SHA-256. At prototype scale this gives atomic writes, step-wise migrations over plain JSON, simple backup and one revision number for cross-tab conflicts.

**IndexedDB layout** (`lib/client/idb.ts`, package `idb`):

- Database name `astratest-bharat` (tests pass a unique name), IndexedDB version `1` (changes only when object stores are added).
- Store `meta` (out-of-line keys). Key `"db"` → `{ schemaVersion: number, rev: number, savedAt: string, data: Db }`. **`schemaVersion` lives only here**, not inside `Db`.
- Store `blobs` (keyPath `sha256`) → `{ sha256, mime, size, bytes: ArrayBuffer, storedAt }`.
- Store `snapshots` (autoIncrement) → `{ takenAt, reason: "pre-migration", schemaVersion, rev, data }`; newest 3 kept, older deleted in the same transaction.

**Loader** `loadDb(opts?: { name?: string; targetVersion?: number; migrations?: Record<number, Migration>; now?: string })`:

- Module-level **singleton promise per database name**, so React StrictMode's double effect and concurrent callers share one load.
- Steps:
  1. `localStorage.removeItem("astratest-bharat-v1")`.
  2. Open IndexedDB with `blocked` → state `close_other_tabs` ("Close other tabs of this app, then reload.") and `blocking` → close the connection and show "A newer version of the app was opened in another tab. Reload this tab."; any other open failure → `storage_unavailable`.
  3. One readwrite transaction over `meta` and `snapshots`: read `"db"`. Missing → `add` a new record `{ schemaVersion: target, rev: 0, data: emptyDb(now) }` (`add`, not `put`, so two first-boot tabs cannot both create; on `ConstraintError` re-read). Stored version greater than target → state `newer_schema` ("This data was saved by a newer version of the app. Update the app; nothing has been changed."), no write. Stored version lower → `add` a snapshot, run `migrate()` (synchronous), run `validateDb()`, `put` with `rev + 1`; if either throws, abort the transaction (data stays byte-identical) and show `migration_failed` with a "Download raw data" button.
  4. Call `navigator.storage?.persist?.()` once and ignore the result.
- **No `await` of non-IndexedDB promises inside a transaction** (it would close the transaction with `TransactionInactiveError`).
- Every later reload (after `StaleError` or a broadcast) goes through the same checks via `reloadDb()`.

**Migrations** (`lib/domain/migrations.ts`):

```ts
export const SCHEMA_VERSION = 1;                          // +1 per persisted shape change
export type Migration = (data: unknown) => unknown;       // pure; returns a new object; never drops collections
export const MIGRATIONS: Record<number, Migration> = {};  // key n migrates n-1 -> n
export function migrate(data: unknown, from: number, to: number, migrations = MIGRATIONS): Db; // throws if a step is missing
```

Rule after M1: any change to the persisted shape bumps `SCHEMA_VERSION`, adds a migration, and the e2e test writes `tests/fixtures/db-v{previous}.json` from the previous version first; `tests/migrations.test.ts` migrates every fixture and runs `validateDb`. Optional fields that may be absent need no migration.

**`validateDb(db): string[]`** (`lib/domain/validateDb.ts`), run after every migration and on backup import: every collection is an array; for each counter prefix, `counters[p] >=` the largest numeric suffix of IDs with that prefix; every checklist condition passes `validateCondition`; every passcode record has `iterations` between 1,000 and 2,000,000 (outside → error, the import is refused); `meta.instanceId` is a UUID.

**IDs** (`lib/domain/ids.ts`): `nextId(db, prefix)` increments `db.counters[prefix]` and returns `` `${prefix}-${String(n).padStart(4, "0")}` `` (5+ digits past 9999 are fine; nothing sorts by ID string). Prefixes: `ACC`, `ORG`, `MEM`, `DOC`, `SCH`, `PRD`, `TST`, `APP`, `REQ`, `WIN`, `SLR`, `REC`, `ACX`; audit uses numeric `seq` from counter `AUD`; checklist lines `P-1`/`O-1`/`F-1` and questions `Q-1` from per-layer counters. **Records leave the browser**, so wherever an ID is shown outside its own browser context (record page, print pack, verify page, exported JSON) it is displayed with the instance: `REC-0001 · 3f9a2c1b` (first 8 characters of `db.meta.instanceId`).

**Backup** (`lib/client/backup.ts`):

```ts
interface BackupFile { format: "astratest-backup"; formatVersion: 1; exportedAt: string; schemaVersion: number; rev: number;
  db: Db; blobs: { sha256: string; mime: string; size: number; base64: string }[] }
```

- Export (platform admin, `/admin`): collect every `FileRef.sha256` in `db` (`collectFileRefs`), read the blobs, and build a `Blob` **from parts**: header JSON, then each file's base64 in 3 MB input chunks (encode each chunk with a loop over 32 KB slices into a binary string and `btoa`; never `String.fromCharCode(...bytes)` on the whole array), then the closing JSON. Show the projected size first; above 200 MB show "This backup is about {n} MB. Very large backups may fail to export or import in some browsers." The dialog also says: "This file contains every account's passcode hash and every uploaded file. Share it only with someone allowed to see everything." Then dispatch `backupExported`.
- Import (platform admin on `/admin`, or on the landing page only when there are no accounts): `file.text()`, parse, check `format`, recompute every blob's SHA-256 (any mismatch refuses everything: "The backup file is damaged: {n} files do not match. Nothing was changed."), refuse a newer `schemaVersion`, migrate an older one, run `validateDb` (errors refuse), then one transaction clears `meta` and `blobs` and writes the document (`rev` = current + 1) and blobs. Confirm first: "Importing replaces all data in this browser, including every account. Continue?". **Changed after the M1 review (S2, S3, S4):** the check, the recovery copy and the audit entry all happen inside that same transaction (`replaceAll(blobs, { prepare })`). `prepare` refuses unless the browser is empty (no accounts, no audit entries) or the signed-in actor holds `platform.backup` in the data being replaced; the old document is first copied to `snapshots` with reason `pre-import` (uploaded files cannot be kept; the confirm text says so); a stored `schemaVersion` newer than the code is refused. The audit entry `backup.imported` records `files`, `auditBefore`, `lastSeqBefore`, `auditAfter`, `lastSeqAfter` and `by`; when the restored history does not continue the replaced one it is the flagged action `backup.imported_history_changed` ("Imported a backup that replaced the audit history (N entries before, M after)"). With no actor it carries a `note` ("restored on an empty browser" or "restored by an account that is not in the backup"). There is no `backupImported` command, so nobody can request such an entry on its own. The action-code list therefore has 59 codes.

### 2.3 Cross-tab safety

- The write transaction reads `meta/"db"` and refuses if the stored `rev` differs from the base `rev` **or** the stored `schemaVersion` differs from the code's. On `rev` mismatch: abort, `reloadDb()`, throw `StaleError` ("This data changed in another tab. The page has been refreshed; please repeat your last action."). On schema mismatch: state `newer_schema`.
- After a commit, post `{ type: "db-changed", rev }` on `BroadcastChannel("astratest-db")` when `typeof BroadcastChannel !== "undefined"`; other tabs `reloadDb()` on a higher `rev`. Without BroadcastChannel the rev check still refuses stale writes.
- Dispatches within a tab run in a promise queue; the base state is taken **inside** the queued task.

### 2.4 Commands, dispatcher and store (the server seam)

```ts
// lib/domain/commands/types.ts
export interface Ctx { now: string; actor: { accountId: Id; orgId: Id | null } | null }
export type Command<I, R = void> = (draft: Db, ctx: Ctx, input: I) => R;  // mutates the immer draft; throws DomainError

// lib/domain/commands/index.ts
export const COMMANDS = { bootstrapPlatform, addPlatformMember, recordSignIn, /* … every command … */ } as const;
export type CommandName = keyof typeof COMMANDS;
export type InputOf<N extends CommandName> = Parameters<(typeof COMMANDS)[N]>[2];
export type ResultOf<N extends CommandName> = ReturnType<(typeof COMMANDS)[N]>;
```

- Commands are called **by name** with **JSON-only inputs**. That is the seam for T-095: later `POST /api/v1/command { name, input }` runs the same `COMMANDS[name]` server-side.
- Commands that create things return their IDs (`createDraft` → `{ applicationId }`, `registerFirm` → `{ accountId, firmId }`, `registerFacility`, `createWindow`, `createRecord`, `raiseRequest`, `bootstrapPlatform`, `addPlatformMember`, `addFacilityMember`).
- Today: `ctx.now` from the clock; `istDate(ctx.now)` (from `lib/core/dates.ts`) is "today" inside commands.

```ts
// lib/client/store.ts
export interface DbStorage { load(): Promise<{ db: Db; rev: number }>; commit(baseRev: number, next: Db): Promise<number>; reload(): Promise<{ db: Db; rev: number }> }
export function createDispatcher(opts: { storage: DbStorage; getCtx: () => Ctx; onCommitted: (db: Db, rev: number) => void }):
  <N extends CommandName>(name: N, input: InputOf<N>) => Promise<ResultOf<N>>;
export const useApp = create<AppState>(…);   // { status, error?, db, rev, sessionStatus, session }
export const dispatch = createDispatcher({ storage: idbStorage(), getCtx: ctxFromSession, onCommitted: … });
export function useDb<T>(select: (db: Db) => T): T;
```

- Drafts use immer `produce` (structural sharing, auto-freeze). `assertAuditAppendOnly(before, after)` checks `after.audit.length >= before.audit.length` and `after.audit[i] === before.audit[i]` (reference identity) for every `i < before.audit.length`, which with structural sharing detects any edit or removal exactly.
- Error mapping in the dispatcher (nothing is written in any of these cases):

| Thrown | Becomes | Shown |
| --- | --- | --- |
| `DomainError` | unchanged | inline alert above the action (6.3) |
| `StaleError` | unchanged | warn banner at top of `main` |
| `QuotaExceededError` (commit or `putBytes`) | `AppError("storage_full")` | "This browser has no space left for the prototype. Export a backup from Admin, then remove files you no longer need." |
| `DataCloneError` | `AppError("data_clone")` | "Something went wrong saving this change (code DATA_CLONE). Nothing was saved." |
| anything else | `AppError("unexpected")` | "Unexpected error (code {code}). Nothing was saved." |

- Every `AppError` and `DomainError` is pushed to an in-memory ring buffer of the last 50 (`{ at, command, code }`, no personal data) used by "Export diagnostics" on `/admin`.
- Views: pages compute view models with `useMemo(() => view(db, viewer, args), [db, viewer, args])` after `const db = useDb(d => d)`.

`lib/domain/errors.ts`: `class DomainError extends Error { constructor(public code: "forbidden" | "not_found" | "invalid" | "conflict" | "not_allowed_in_state", message: string) }`; `class StaleError`; `class AppError` with `code`.

**Async work happens before dispatch:** passcode hashing, file hashing and `putBytes`, seal and verify fetches. A stored blob whose command later fails is a harmless orphan.

### 2.5 Session and multi-account

- `sessionStorage["astratest.session"] = { accountId, orgId: Id | null }` per tab. `orgId` is null until an organisation is chosen (accounts with several memberships).
- `DbGate` reads the session in the **same effect** as `loadDb()`; the store holds `sessionStatus: "unknown" | "ready"`. `RequireSession` renders the loading screen until `ready`, so a hard reload never flashes the sign-in page.
- A session whose account or membership no longer exists, or whose account is disabled, is cleared.
- "Duplicate tab" copies the session; signing out in one tab does not sign out others. Acceptable for the prototype.
- Not security: the UI says so (5.1).

### 2.6 Server routes, key registry and seal semantics (built in M1)

| Route | Input | Output |
| --- | --- | --- |
| `GET /api/v1/health` | none | `{ ok, service, time }` |
| `GET /api/v1/key` | none | `{ algorithm: "Ed25519", sealingEnabled: boolean, keys: RegistryKey[] }` |
| `POST /api/v1/seal` | `{ record: CanonicalRecordV2 }` | `Seal`, or 503 `{ error: "sealing_not_configured" }` |
| `POST /api/v1/verify` | `{ record: CanonicalRecordV2, seal: Seal }` | `VerifyResult` |
| `POST /api/v1/allocate` | `{ window, requests, rule, asOf, excluded }` | `AllocationResult` (API consumers; max 500 requests) |

Routes are thin: parse with `lib/server/validate.ts` (400 on any problem), call `lib/server/sealService.ts` or `lib/core/scheduler.ts`, return JSON.

**Keys** (`lib/server/keys.ts`, `lib/server/registry.ts`):

```ts
export interface RegistryKey { keyId: string; publicKey: string; validFrom: string; validTo: string | null; revoked: boolean; dev: boolean }
export function registry(): RegistryKey[];            // reads process.env on every call (no stale cache in tests)
export function sealingEnabled(): boolean;            // false when VERCEL_ENV === "production" and the key is dev
export function parseRegistryEnv(raw: string | undefined): RegistryKey[]; // SEAL_KEY_REGISTRY (retired keys, P1); [] when unset
export function __resetKeysForTests(): void;
```

- Current key derived from `SEAL_SECRET` as today (SHA-256 of the secret as the Ed25519 seed). If `SEAL_SECRET` is unset **or shorter than 32 characters**, the fallback secret `"astratest-bharat-development-key"` is used and the key is `dev: true`.
- **Fail closed in production:** when `process.env.VERCEL_ENV === "production"` and the key is dev, `/api/v1/seal` returns 503 and verify keeps working. Local `npm run dev` and `npm start` are not affected (they do not set `VERCEL_ENV`).
- `validFrom` = `SEAL_KEY_VALID_FROM ?? "2026-01-01T00:00:00Z"`.

**Canonical record v2 and payload** (`lib/core/seal.ts`, pure; one function builds the string both browser and server use):

```ts
export function canonicalString(c: CanonicalRecordV2): string;   // JSON.stringify with the fixed field order below
export async function recordDigest(c: CanonicalRecordV2): Promise<string>; // sha256Hex(canonicalString(c))
export function sealPayload(digest: string, keyId: string, signedAt: string, instanceId: string): string
  // `astratest-seal-v2\n${digest}\n${keyId}\n${signedAt}\n${instanceId}`
```

Field order of `CanonicalRecordV2`: `v: 2, issuer: "AstraTest Bharat prototype", instanceId, id, applicationId, firmId, facilityId, productId, testId, date, names { firm, facility, product, test }, acceptanceCriterion (string | null), result { outcome, remarks, notConductedReason (string | null) }, files [{ name, size, sha256, kind, side }], signoffs [{ role, accountId, name, at }]`.

**Verify ladder** (`verifySeal`): strict parse (400) → `seal.keyId` not in registry → `unknown_key` → revoked → `revoked_key` → **the key is a development key and this is a production deployment → `dev_key`** (added after the M1 review, S6) → `signedAt` outside `[validFrom, validTo)` → `outside_validity` → Ed25519 check of `sealPayload(...)` with the **registry** public key fails → `bad_signature` → recomputed digest differs from `seal.digest` → `tampered` → `valid`. The request's own public key, if any, is ignored.

**Logging:** each seal and verify call writes one line: `console.log(JSON.stringify({ evt: "seal" | "verify", recordId, instanceId, keyId, digest, status, at }))`. This is the only server-side trace of what the prototype sealed.

**Verdict copy** (record page and `/verify`):

| Status | Word | Sentence |
| --- | --- | --- |
| valid | Valid | "Unchanged since it was sealed by the AstraTest Bharat prototype (instance {8 chars})." |
| tampered | Tampered | "The record has changed since it was sealed." |
| unknown_key, bad_signature | Not issued by this platform | "This seal was not made with a key this platform publishes." |
| revoked_key, outside_validity | Key not valid at that time | "The key was not valid when this seal says it was made." |
| dev_key (**added after the M1 review, S6**) | Not trustworthy | "This seal was made with the public development key, which anyone can copy. It does not prove the record is genuine." |

Only `valid` is a good result (`isTrustworthy` in `lib/core/seal.ts`); every other status, `dev_key` included, is shown as not trustworthy. **Production** means `VERCEL_ENV=production`, or `NODE_ENV=production` on any other host unless `ALLOW_DEV_SEAL=1` is set (local `npm start` only; it never opens a Vercel production deployment). In production the development key neither seals (503 `sealing_not_configured`) nor verifies as valid.

Every verdict also shows: "What this does not prove: who entered the contents or sign-offs. In this prototype, records are entered in a browser and anyone can submit one for sealing." Dev-key seals add: "Sealed with the development key. Its secret is public, so anyone could forge this seal. Once the server has a real SEAL_SECRET, this seal will read 'Not issued by this platform'." Exported sealed-record files carry `prototype: true`.

### 2.7 Module layout

```
lib/
  core/                 pure; imports nothing from lib/domain, react, next, zustand, idb, immer
    text.ts             fill(), Params                                           (keep)
    reference.ts        SchemeId, FirmType, OwningBody, FacilityKind + label lists, SCHEMES, suggestions, FIRM_DOC_TYPES (M1-02)
    dates.ts            istDate(iso), addDaysISO(), daysBetween(), quarter helpers  (M1-02)
    quarter.ts          fyQuarterOf(), quarterLabel()                            (M1-03)
    scheduler.ts        DEFAULT_WEIGHTS, validateRule, priorityOf, batchKeyOf, allocate  (M1-03)
    sha256.ts           sha256Hex()                                              (M1-04)
    seal.ts             CanonicalRecordV2, canonicalString, recordDigest, sealPayload (M1-04)
    passcode.ts         hashPasscode, verifyPasscode, PASSCODE_ITERATIONS        (M1-10)
    norm.ts             norm(), looseKey()                                       (M2-06)
    condition.ts        Condition, evaluateCondition, validateCondition, describeCondition, inputsIn (M2-08)
    checklist.ts        mergeChecklist, validateFacilityLayer, validatePlatformLayer, lineSatisfied, submitBlockers (M2-09)
    docStatus.ts        documentStatus()                                         (M2-13)
    search.ts           searchFacilities()                                       (M2-15)
    eligibility.ts      rulings(), SOP_PUBLIC_CITATION                           (M3-05)
    filePolicy.ts       openMode(mime): "inline" | "download"; MAX_FILE_BYTES    (M1-13)
  domain/               pure data model and state transitions
    types.ts schema.ts migrations.ts validateDb.ts ids.ts errors.ts stamp.ts roles.ts
    permissions.ts access.ts redact.ts audit.ts files.ts firstTime.ts
    commands/  types.ts index.ts auth.ts platform.ts registration.ts staff.ts facility.ts checklist.ts
               firm.ts application.ts requests.ts access.ts windows.ts records.ts
    views/     session.ts nav.ts guide.ts admin.ts firm.ts facility.ts directory.ts application.ts
               inbox.ts windows.ts records.ts ministry.ts audit.ts accessLog.ts
  client/               browser adapters (may import idb, immer, zustand)
    idb.ts blobs.ts store.ts session.ts files.ts backup.ts api.ts format.ts diagnostics.ts
  server/               server-only (node:crypto)
    keys.ts registry.ts sealService.ts validate.ts
components/
  Shell.tsx ui.tsx DbGate.tsx Guard.tsx NextSteps.tsx StatusTag.tsx ConfirmDialog.tsx Wizard.tsx
  FilePicker.tsx FileLink.tsx VerificationBadge.tsx ConditionBuilder.tsx ChecklistEditor.tsx ChecklistView.tsx
  AttachDialog.tsx RequestThread.tsx RulingsList.tsx QueueTable.tsx ScheduleTables.tsx RecordView.tsx VerdictBlock.tsx
```

Diagrams to keep as comments in code: the dispatch pipeline (2.1) in `lib/client/store.ts`; the application state machine (3.4) in `commands/application.ts`; window statuses in `commands/windows.ts`; the tier table (4.2) in `access.ts`; the verify ladder in `sealService.ts`.

---

## 3. Domain model (`lib/domain/types.ts`, written in full in M1)

```ts
// ---------- primitives ----------
export type Id = string;
export type ISODateTime = string; // "2026-11-03T04:45:00.000Z"
export type ISODate = string;     // "2026-11-03", an India calendar date

export interface FileRef {
  sha256: string;                 // 64 lowercase hex; key into the blobs store
  name: string; size: number; mime: string;
  declaredUnclassified: { accountId: Id; at: ISODateTime }; // T-087 tick
}

/** Who did something, frozen at that moment. Never re-resolved later. */
export interface ActorStamp {
  accountId: Id; name: string;
  orgId: Id; orgName: string; orgKind: OrgKind;
  roles: RoleKey[];               // active roles in that org at that moment
}

// ---------- roles ----------
export type PlatformRole = "platform_admin" | "mod_oversight";
export type FirmRole = "firm_admin";
export type StdFacilityRole = "facility_owner" | "operator" | "safety_officer" | "range_officer" | "qa_liaison" | "range_authority";
export type CustomRole = `custom:${string}`;
export type FacilityRole = StdFacilityRole | CustomRole;
export type RoleKey = PlatformRole | FirmRole | FacilityRole;
export type SignoffRole = FacilityRole | "firm_representative";

// ---------- accounts ----------
export interface PasscodeHash { algo: "PBKDF2-SHA256"; iterations: number; saltB64: string; hashB64: string }
export interface Account {
  id: Id; name: string;
  email: string;                  // stored lowercased and trimmed; unique
  passcode: PasscodeHash;
  mustChangePasscode: boolean;    // true when created by someone else
  createdAt: ISODateTime;
  createdBy: Id | null;           // account id of the creator; null for self-registration and bootstrap
  disabled: boolean;              // no UI sets it in P0
}

// ---------- organisations ----------
export type OrgKind = "platform" | "firm" | "facility";
export type VerificationStatus = "pending" | "verified" | "rejected";
export interface VerificationEvent {
  kind: "registered" | "verified" | "rejected" | "resubmitted" | "bootstrapped";
  note: string;                   // verified: what was checked; rejected: reason; resubmitted: what changed
  by: ActorStamp; at: ISODateTime;
}
export interface Verification { status: VerificationStatus; history: VerificationEvent[] } // history append-only

interface OrgBase { id: Id; name: string; createdAt: ISODateTime; createdBy: Id; verification: Verification }
export interface PlatformOrg extends OrgBase { kind: "platform" }

// FirmType, OwningBody, FacilityKind and SchemeId are defined in lib/core/reference.ts and re-exported here:
export type { FirmType, OwningBody, FacilityKind, SchemeId } from "../core/reference";
// FirmType = "startup" | "msme" | "dpsu" | "large" | "proprietorship" | "other"
export interface Address { line1: string; line2?: string; city: string; state: string; pin: string }
export interface FirmOrg extends OrgBase {
  kind: "firm";
  firmType: FirmType; firmTypeOther?: string;
  address: Address;
  pan: string; cin?: string; gst?: string;      // only PAN is required
  signatory: { name: string; designation: string; email?: string };
  evidenceDocIds: Id[];                         // FirmDocument ids uploaded at registration
}

// OwningBody = "DRDO" | "DGQA" | "DGAQA" | "DTIS" | "Army" | "Navy" | "IAF" | "Other"   (lib/core/reference.ts)
// FacilityKind = "lab" | "proof_range" | "field_firing_range" | "test_range"          (lib/core/reference.ts)
export interface FacilityOrg extends OrgBase {
  kind: "facility";
  owningBody: OwningBody; owningBodyOther?: string;
  facilityKind: FacilityKind;
  location: Address;
  nodalOfficer: { name: string; designation: string; email: string; phone?: string };
  authorisingLetter: FileRef;
  description: string;
  excludedItems: string;                        // free text: item types not accepted
  safetyLimits: string;                         // free text
  numericLimits: { label: string; value: number; unit: string }[]; // shown, not enforced
  batching: { calibres: string[]; instrumentation: string[]; safetyTemplates: string[] }; // controlled lists
  customRoles: { key: CustomRole; label: string }[];
  settings: { firmMayAddRecordFiles: boolean }; // default true
}
export type Org = PlatformOrg | FirmOrg | FacilityOrg;

// ---------- memberships ----------
export interface RoleGrant {
  role: RoleKey;
  status: "active" | "pending_confirmation" | "refused" | "revoked";
  grantedBy: ActorStamp; grantedAt: ISODateTime;
  decidedBy?: ActorStamp; decidedAt?: ISODateTime; // admin confirmation/refusal, or revocation
  note?: string;
}
export interface Membership { id: Id; accountId: Id; orgId: Id; grants: RoleGrant[]; createdAt: ISODateTime }
// A role is "held" when a grant for it has status "active". range_authority starts as "pending_confirmation".

// ---------- facility tests ----------
export interface FacilityTest {
  id: Id; facilityId: Id;
  name: string;
  family: string;                 // normalised with norm(); suggestions from TEST_FAMILY_SUGGESTIONS
  standards: string[];            // free text; suggestions from STANDARD_SUGGESTIONS
  trialHours: number;             // range/chamber time per trial, excluding set-up (0.25..24)
  setupHours: number;             // set-up time for this test (0..24)
  signoffRoles: SignoffRole[];    // at least one
  acceptanceCriterion?: string;
  instrumentation?: string;       // must be a value in facility.batching.instrumentation
  safetyTemplate?: string;        // must be a value in facility.batching.safetyTemplates
  active: boolean;                // "remove" sets false; applications keep referencing it
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- checklists ----------
export type Stage = "apply" | "after_approval" | "before_trial" | "after_trial";
export const STAGE_ORDER: Stage[] = ["apply", "after_approval", "before_trial", "after_trial"];
export type LineType = "file" | "text" | "declaration" | "payment";
export type Requirement = "optional" | "waivable" | "required"; // tightness order, low to high
export type LayerKind = "platform" | "owner" | "facility";

export interface ChecklistQuestion { key: string; text: string; retired?: boolean } // "Q-1"; yes/no question shown to the firm.
// Questions are append-only per layer: "removing" one sets retired = true; its text stays resolvable for old conditions.

export interface ChecklistLine {
  key: string;                    // "P-3" / "F-12"; never reused inside its layer
  name: string;
  reason: string;                 // shown to the firm
  type: LineType;
  declarationText?: string;       // required when type = "declaration"
  requirement: Requirement;
  stage: Stage;
  condition: Condition;           // section 3.1
  templateFile?: FileRef;         // a form the firm downloads
  validityCheckStage?: Stage;     // stored and shown; not enforced in P0 (T-046)
  visibleToRoles: FacilityRole[]; // empty = every facility role; facility_owner always sees
}

export interface LineOverride {   // a lower layer tightening an upper layer's line
  target: { layer: "platform" | "owner"; key: string };
  requirement?: Requirement;      // only tighter than the target's; looser is refused at publish
  visibleToRoles?: FacilityRole[];// facility layer only
}

export interface ChecklistContent { lines: ChecklistLine[]; questions: ChecklistQuestion[]; overrides: LineOverride[] }
export interface ChecklistVersion extends ChecklistContent { version: number; publishedAt: ISODateTime; publishedBy: ActorStamp }
export interface ChecklistLayer {
  id: Id;                         // "platform", "owner:DRDO", or the facility org id
  kind: LayerKind;
  ownerBody?: OwningBody;         // kind = owner
  facilityId?: Id;                // kind = facility
  draft: ChecklistContent;
  versions: ChecklistVersion[];   // append-only; version numbers start at 1
  nextLineNo: number; nextQuestionNo: number;
}

// ---------- firm profile ----------
export type FirmDocType =
  | "pan" | "gst" | "cin" | "incorporation" | "address_proof"
  | "dpiit" | "udyam" | "iso9001" | "dgqa_vendor" | "dgaqa_vendor" | "drdo_partner" | "peso_licence"
  | "sanction_letter" | "milestone_schedule" | "financials"
  | "drawing" | "spec_sheet" | "msds" | "other";
export interface FirmDocument {
  id: Id; firmId: Id;
  type: FirmDocType; title: string;
  number?: string; issuer?: string;
  issueDate?: ISODate; expiryDate?: ISODate;
  file: FileRef;
  productId?: Id;                 // drawings/spec sheets/MSDS may belong to a product
  replacesDocId?: Id;             // set when uploaded as a replacement
  archived: boolean;              // archived docs stay readable where already attached
  createdAt: ISODateTime; createdBy: ActorStamp;
}
export type DocStatus = "valid" | "expiring" | "expired" | "no_expiry"; // computed, never stored

// SchemeId = "idex" | "tdf" | "make1" | "make2" | "mod_dev" | "own"   (lib/core/reference.ts)
export interface SchemeLink {
  id: Id; firmId: Id;
  scheme: Exclude<SchemeId, "own">;
  reference: string;              // sanction number
  endDate?: ISODate;
  sanctionDocId?: Id;
  productIds: Id[];
  createdAt: ISODateTime;
}
export interface Product {
  id: Id; firmId: Id;
  name: string; category: string; description: string; specs: string;
  energetic: boolean | null;      // default answer for applications; null = not stated
  archived: boolean;
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- applications ----------
export type ApplicationStatus =
  | "draft" | "submitted" | "under_review" | "approved" | "rejected" | "completed"
  | "withdrawn";                   // P1; no UI sets it
export type RejectionCategory = "outside_capability" | "incomplete" | "safety" | "eligibility" | "other";

export interface ConditionFacts {
  fundedScheme?: boolean; energeticItem?: boolean; firstTimeHere?: boolean;
  testFamilies?: string[]; productCategory?: string; scheme?: SchemeId; firmType?: FirmType;
  answers?: Record<string, boolean>; // key: `${layerId}:${questionKey}`
}

export interface MergedLine extends ChecklistLine {
  mergedKey: string;              // `${layer}:${key}`, e.g. "platform:P-1"
  source: LayerKind | "request";
  sourceLabel: string;            // "Platform default", "DRDO default", "<facility name>", "Request from Safety officer"
  sourceVersion: number;          // 0 for requests
  effectiveRequirement: Requirement; // after overrides
  overriddenBy?: string;          // "Tightened by <facility name> v2"
  applies: true | false | "unknown";
  inputs: ConditionInput[];       // the firm inputs this line's condition depends on (from inputsIn)
}

export interface BoundChecklist {  // frozen at submit (T-015)
  boundAt: ISODateTime;
  versions: { platform: number; owner: number; facility: number }; // 0 = no published version
  facts: ConditionFacts;
  lines: MergedLine[];            // includes non-applicable lines (applies=false) for the record; UI hides them from the firm
}

export interface AttachedFile {
  file: FileRef;
  fromDocId?: Id;                 // when picked from the firm profile
  docMeta?: { type: FirmDocType; title: string; issueDate?: ISODate; expiryDate?: ISODate }; // snapshot
  attachedBy: ActorStamp; attachedAt: ISODateTime;
}
export interface LineResponse {
  mergedKey: string;
  files: AttachedFile[];          // file / payment
  text?: string;                  // text
  declaration?: { by: ActorStamp; at: ISODateTime }; // declaration accepted
  waiver?: { reason: string; requestedAt: ISODateTime; decision?: { accepted: boolean; note: string; by: ActorStamp; at: ISODateTime } };
  reopenedAt?: ISODateTime;       // set when a declined skip request re-opens a frozen apply-stage line (3.4)
  updatedAt: ISODateTime;
}

export interface Application {
  id: Id; firmId: Id; facilityId: Id;
  productId: Id; testIds: Id[];
  schemeLinkId: Id | null;        // null = own initiative
  answers: { energeticItem: boolean | null; custom: Record<string, boolean> };
  status: ApplicationStatus;
  openedStages: Stage[];          // ["apply"] at creation
  responses: Record<string, LineResponse>; // keyed by mergedKey
  bound?: BoundChecklist;         // set at submit
  firmSnapshot?: {                // set at submit: what the facility sees about the firm
    name: string; firmType: FirmType; address: Address; pan: string; cin?: string; gst?: string;
    signatory: FirmOrg["signatory"]; verifiedNote: string;
    recognitions: { type: FirmDocType; title: string; number?: string; issuer?: string; issueDate?: ISODate; expiryDate?: ISODate }[];
  };
  productSnapshot?: { name: string; category: string; description: string; specs: string };
  schemeSnapshot?: { scheme: SchemeId; reference: string; endDate?: ISODate } | null;
  testSnapshot?: { id: Id; name: string; family: string; standards: string[] }[];
  decision?: {
    kind: "approved" | "rejected";
    category?: RejectionCategory; note: string;
    overrideReason?: string;      // approval with open required requests
    by: ActorStamp; at: ISODateTime;
  };
  submittedAt?: ISODateTime; approvedAt?: ISODateTime;
  createdAt: ISODateTime; createdBy: ActorStamp; updatedAt: ISODateTime;
}
// Display status: "awaiting_firm" is derived (status submitted/under_review AND at least one open request).

// ---------- document requests ----------
export type RequestStatus = "open" | "supplied" | "waived" | "withdrawn";
export interface RequestMessage {
  id: string;                     // "m1", "m2" within the request
  by: ActorStamp; at: ISODateTime;
  kind: "raise" | "response" | "reopen" | "waive" | "withdraw" | "comment";
  text: string; files: AttachedFile[];
}
export interface DocumentRequest {
  id: Id; applicationId: Id; firmId: Id; facilityId: Id;
  what: string; why: string; dueDate: ISODate;
  responseType: "file" | "text";
  required: boolean;              // blocks approval while open
  visibleToRoles: FacilityRole[]; // empty = every facility role
  status: RequestStatus;
  raisedBy: ActorStamp;
  thread: RequestMessage[];       // append-only
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- priority rule ----------
export interface PriorityWeights {
  milestone: number;              // default 40
  waitingMax: number;             // default 30
  waitingDaysPerPoint: number;    // default 3
  funded: number;                 // default 20
  firstTime: number;              // default 10
  retest: number;                 // default 0 (P1 uses it)
}
export interface PriorityRule {
  facilityId: Id; version: number; // version 1 = defaults, created at facility registration
  weights: PriorityWeights;
  perFirmCap: number | null;      // max placements per firm per window; null = no cap
  batching: boolean;              // default true
  note: string;                   // "AstraTest defaults, not SOP" for v1
  createdAt: ISODateTime; createdBy: ActorStamp | null; // null for v1 defaults
}

// ---------- reserved windows ----------
export type WindowStatus = "draft" | "open" | "closed" | "proposed" | "published";
export interface ReservedWindow {
  id: Id; facilityId: Id;
  quarter: string;                // computed: "Q4 FY2026-27"
  days: ISODate[];                // default 3 consecutive days; all in one FY quarter
  dayHours: number;               // range hours per day (1..24)
  closesOn: ISODate;              // last day to request; before days[0]
  status: WindowStatus;
  proposals: AllocationProposal[];// append-only, numbered from 1
  bumps: BumpEntry[];             // append-only across all proposals
  publishedProposalNo?: number; publishedAt?: ISODateTime; publishedBy?: ActorStamp;
  createdAt: ISODateTime; createdBy: ActorStamp; updatedAt: ISODateTime;
}
export interface AllocationProposal {
  no: number;
  ruleVersion: number; asOf: ISODate;           // asOf = window.closesOn (deterministic)
  // no computedBy: the addProposal command recomputes inputs and result itself (3.6)
  inputs: AllocRequestInput[];                  // the factors used, frozen
  excluded: Id[];                               // bumped requests at run time
  bumpSeqAtRun: number;                         // highest bump seq included
  result: AllocationResult;
  by: ActorStamp; at: ISODateTime;
}
export interface BumpEntry { seq: number; requestId: Id; action: "bump" | "reinstate"; reason: string; by: ActorStamp; at: ISODateTime }

export interface SlotRequest {
  id: Id; windowId: Id; facilityId: Id;
  applicationId: Id; testId: Id; firmId: Id; productId: Id;
  calibre: string;                // chosen from facility.batching.calibres
  milestone: { claimed: boolean; evidence?: AttachedFile; status: "none" | "pending" | "accepted" | "rejected"; reviewedBy?: ActorStamp; reviewNote?: string };
  createdAt: ISODateTime; createdBy: ActorStamp;
}
// Factors (funded, first-time, waiting-since, hours, batch attributes) are computed at allocation time
// from the application, test and records, and frozen into AllocationProposal.inputs.

// ---------- scheduler I/O (lib/core/scheduler.ts re-exports these) ----------
export interface AllocRequestInput {
  id: Id; firmId: Id;
  trialHours: number; setupHours: number;
  batch: { family: string; calibre: string; instrumentation: string; safetyTemplate: string };
  factors: { milestoneAccepted: boolean; funded: boolean; firstTime: boolean; retest: boolean; waitingSince: ISODate };
  createdAt: ISODateTime;
}
export interface AllocationResult {
  placements: { requestId: Id; day: number; batchKey: string; batchLetter?: string; sharedSetup: boolean; priority: PriorityBreakdown }[];
  waitlist: { requestId: Id; priority: PriorityBreakdown; reason: "no_capacity" | "per_firm_cap" }[];
  withoutBatching: number; withBatching: number;
  ruleVersion: number; asOf: ISODate;
}
export interface PriorityBreakdown { total: number; milestone: number; waiting: number; funded: number; firstTime: number; retest: number; waitingDays: number }

// ---------- trial records ----------
export type Outcome = "passed" | "failed" | "not_conducted" | "partial";
export interface EvidenceFile { file: FileRef; kind: string; side: "facility" | "firm"; addedBy: ActorStamp; addedAt: ISODateTime }
export interface Signoff { role: SignoffRole; accountId: Id; name: string; orgId: Id; orgName: string; at: ISODateTime }
export interface Seal { digest: string; signature: string; keyId: string; signedAt: ISODateTime; instanceId: string; alg: "Ed25519"; payloadVersion: 2; dev: boolean }
export interface TrialRecord {
  id: Id; applicationId: Id; firmId: Id; facilityId: Id; productId: Id; testId: Id;
  slotRequestId?: Id; windowId?: Id;            // set when created from a published placement
  date: ISODate;
  names: { firm: string; facility: string; product: string; test: string }; // frozen at creation; part of the seal
  requiredSignoffs: SignoffRole[];              // copied from the test at creation
  acceptanceCriterion?: string;                 // copied from the test at creation
  files: EvidenceFile[];
  result?: { outcome: Outcome; remarks: string; notConductedReason?: string; enteredBy: ActorStamp; at: ISODateTime };
  signoffs: Signoff[];
  seal?: Seal;
  verifications: { status: VerifyStatus; at: ISODateTime; by: ActorStamp | null }[]; // append-only
  createdAt: ISODateTime; createdBy: ActorStamp;
}
export type VerifyStatus = "valid" | "tampered" | "unknown_key" | "revoked_key" | "outside_validity" | "bad_signature" | "dev_key";

// ---------- access log and audit ----------
export interface AccessEvent {
  id: Id; at: ISODateTime;
  viewer: ActorStamp;
  viewerKind: "facility_staff" | "platform_admin" | "mod_oversight";
  firmId: Id;                                   // owner of the file
  file: { sha256: string; name: string };
  context: { kind: "application_line" | "document_request" | "trial_record" | "registration_evidence" | "slot_milestone"; id: Id; label: string };
  action: "open" | "download";
}

export interface AuditEntry {
  seq: number;                                  // 1, 2, 3 ... from counter AUD
  at: ISODateTime;
  actor: ActorStamp | null;                     // null only for "restored on an empty browser"
  action: AuditAction;                          // code, rendered via AUDIT_TEXT
  target: { kind: "account" | "org" | "membership" | "checklist" | "test" | "document" | "product" | "application" | "request" | "rule" | "window" | "slot" | "record" | "backup"; id: Id };
  params: Record<string, string | number>;      // ids, counts, short codes; never another firm's name
  scope: { firmId?: Id; facilityId?: Id; windowId?: Id; applicationId?: Id }; // drives visibility (section 4.4)
}
export type AuditAction = string; // the full list is the keys of AUDIT_TEXT in lib/domain/audit.ts

// ---------- the database ----------
export interface Db {               // schemaVersion is stored only in the IndexedDB meta record (2.2)
  counters: Record<string, number>;
  accounts: Account[];
  orgs: Org[];
  memberships: Membership[];
  checklistLayers: ChecklistLayer[];
  facilityTests: FacilityTest[];
  priorityRules: PriorityRule[];
  firmDocuments: FirmDocument[];
  schemeLinks: SchemeLink[];
  products: Product[];
  applications: Application[];
  docRequests: DocumentRequest[];
  windows: ReservedWindow[];
  slotRequests: SlotRequest[];
  records: TrialRecord[];
  accessLog: AccessEvent[];
  audit: AuditEntry[];
  meta: { createdAt: ISODateTime; instanceId: string /* crypto.randomUUID() at emptyDb */; lastBackupAt?: ISODateTime };
}
```

### 3.1 Checklist condition language (`lib/core/condition.ts`)

A condition is a small JSON tree. It is data, built by a form, stored as JSON, evaluated by a switch statement. No parsing of text, no `eval`, no `Function`.

```ts
export type BoolFact = "funded_scheme" | "energetic_item" | "first_time_here";
export type SetFact = "test_family" | "product_category" | "scheme" | "firm_type";
export type Condition =
  | { op: "always" }
  | { op: "fact"; fact: BoolFact }                              // true when the fact is true
  | { op: "in"; fact: SetFact; values: string[] }               // any of the values
  | { op: "answer"; question: string; equals: boolean }         // question = `${layerId}:${questionKey}`
  | { op: "not"; arg: Condition }
  | { op: "all"; args: Condition[] }
  | { op: "any"; args: Condition[] };

export type Tri = true | false | "unknown";
export function evaluateCondition(c: Condition, f: ConditionFacts): Tri;
export function validateCondition(c: unknown, opts: { knownQuestions: Set<string> }): string[]; // [] = valid
export function describeCondition(c: Condition, labels: { question: (qid: string) => string }): string;
export type ConditionInput = { kind: "question"; qid: string } | { kind: "fact"; fact: BoolFact | SetFact };
export function inputsIn(c: Condition): ConditionInput[]; // lets blockers point at the exact input (a question, or the energetic yes/no)
```

**Semantics** (three-valued, Kleene logic):

- `always` is `true`.
- `fact`: `funded_scheme` reads `f.fundedScheme`, `energetic_item` reads `f.energeticItem`, `first_time_here` reads `f.firstTimeHere`. `undefined` gives `"unknown"`.
- `in`: compares with `norm()` (trim, lower-case, collapse spaces). `test_family` reads `f.testFamilies` (true if any chosen test's family is in `values`); the others read the single value. `undefined` gives `"unknown"`.
- `answer`: `f.answers[question]` compared with `equals`; missing gives `"unknown"`.
- `not`: `true`↔`false`, `"unknown"` stays.
- `all`: any `false` → `false`; else any `"unknown"` → `"unknown"`; else `true`.
- `any`: any `true` → `true`; else any `"unknown"` → `"unknown"`; else `false`.

**Validation** (run at publish, at backup import, and in the builder):

- Unknown `op` or `fact`: error. Extra properties are ignored.
- Depth at most 4, total nodes at most 25.
- `in.values`: 1 to 20 strings, each 1 to 80 characters after trim.
- `all`/`any`: 1 to 10 arguments.
- `answer.question` must be in `knownQuestions` (questions of the same layer version or the platform layer, **including retired ones**, so a facility condition never dangles when a platform question is retired).

**Describe** produces English: `always` → "Always"; `fact energetic_item` → "the item is energetic"; `not(fact ...)` → "the item is not energetic"; `in test_family [rocket, fuze]` → "test family is rocket or fuze"; `answer` → `"<question text>" is yes`; `all` → joined with " and "; `any` → joined with " or "; `not(in …)` → "neither … nor …"; nested groups in parentheses.

**Builder UI** (`components/ConditionBuilder.tsx`) supports one level: a mode select "Always / When all of these / When any of these", then rows of `[fact] [is | is not] [value]`, where value is a yes/no for boolean facts and answers, or a multi-select for set facts (`test_family` options come from the facility's own test families, `scheme` from `SCHEMES`, `firm_type` from `FIRM_TYPES`, `product_category` free text with suggestions). Rows with "is not" are wrapped in `not`. The engine supports deeper nesting for later; the builder never produces it.

**Facts are computed by** `factsFor(db, application)` in `lib/domain/views/application.ts`:

- `fundedScheme`: the application's scheme link exists and `SCHEMES[scheme].funded`.
- `energeticItem`: `application.answers.energeticItem` (null → undefined).
- `firstTimeHere`: no sealed trial record for this firm at this facility.
- `testFamilies`: families of the chosen tests.
- `productCategory`, `scheme`, `firmType` from the product, scheme link (or `"own"`), firm.
- `answers`: `application.answers.custom`.

Tests (`tests/condition.test.ts`): each op true/false/unknown; Kleene tables for `all`/`any`/`not`; normalisation ("Rocket " matches "rocket"); test-family set intersection; validation rejects unknown op, depth 5, 26 nodes, empty `values`, unknown question; describe strings for each op.

### 3.2 Checklist merge (`lib/core/checklist.ts`)

```ts
export interface LayerInput { kind: LayerKind; id: string; label: string; version: number; content: ChecklistContent }
export interface RequestInput { id: string; what: string; why: string; responseType: "file" | "text"; required: boolean; raisedByLabel: string; visibleToRoles: FacilityRole[] }
export function mergeChecklist(args: { platform?: LayerInput; owner?: LayerInput; facility?: LayerInput; requests?: RequestInput[]; facts: ConditionFacts }): MergedLine[];
export function validateFacilityLayer(content: ChecklistContent, upper: { platform?: ChecklistContent; owner?: ChecklistContent }): string[];
export function validatePlatformLayer(content: ChecklistContent): string[];
export function lineSatisfied(line: MergedLine, r: LineResponse | undefined): "satisfied" | "waiver_pending" | "waived" | "missing";
export function submitBlockers(lines: MergedLine[], responses: Record<string, LineResponse>, openedStages: Stage[]): { mergedKey: string; reason: string }[];
```

Rules:

1. Lines are taken from each layer's **published** content (drafts are never merged into what firms see).
2. Overrides from lower layers apply to the target line: `effectiveRequirement` becomes the override's requirement if it is tighter (`optional < waivable < required`); `visibleToRoles` replaced if given. A lower layer **cannot drop** an upper line (there is no "remove" override) and **cannot loosen** it: `validateFacilityLayer` returns "‘Unclassified data declaration’ is a platform default and cannot be made optional" and publish is refused. An override whose target no longer exists is ignored and listed by `validateFacilityLayer` as a warning (not an error).
3. Requests become lines with `source: "request"`, `stage` = the earliest stage currently open, `type` = responseType, `requirement` = required ? "required" : "optional", `condition` = always. They are a **read-only projection** of the `DocumentRequest`: answered only through `respondToRequest` on the thread, never through `respondToLine`, and the apply-stage freeze (3.4) does not apply to them. For a submitted application the lines are `bound.lines` plus live request lines. On the firm side they are rendered once, under "Asked by the facility" (6.5), not again under "Needed now".
4. `applies` = `evaluateCondition(line.condition, facts)`.
5. Order: by `STAGE_ORDER`, then layer (platform, owner, facility, request), then position in the layer.
6. `lineSatisfied`: file/payment needs at least one file; text needs non-empty trimmed text; declaration needs `declaration`; a waiver request with no decision → `waiver_pending`; accepted waiver → `waived`; declined waiver falls back to the content check.
7. `submitBlockers`: for every line with `stage` in `openedStages` (at submit: only `apply`) and `applies !== false`: if `applies === "unknown"` → a blocker naming its exact input from `line.inputs` ("Answer: Does the item contain energetic material?" or "Answer: {question text}"), linked to that input; if `effectiveRequirement === "required"` and status is `missing` or `waiver_pending` → "Required"; if `waivable` and `missing` → "Provide it or request a waiver with a reason". Optional lines never block.

Tests (`tests/checklist.test.ts`): platform line appears with source "Platform default"; facility override tightening works; loosening refused with the message; no way to drop; ordering by stage then layer; conditions hide lines (`applies false`); unknown answers block submit; waivable with waiver request does not block; later-stage lines never block submit; requests merge as lines.

### 3.3 Document status (`lib/core/docStatus.ts`)

`documentStatus(doc, today, leadDays = 30)`: no `expiryDate` → `no_expiry`; `expiryDate < today` → `expired`; `expiryDate <= today + leadDays` → `expiring`; else `valid`. Dates compared as ISO strings. Tests for each branch and the boundary days.

### 3.4 Application lifecycle

| From | Action | Who | To | Guard |
| --- | --- | --- | --- | --- |
| (none) | `createDraft` | firm_admin | `draft` | facility verified, has an active test; product belongs to the firm; at least one test chosen (also on `updateDraft`); returns `{ applicationId }` |
| `draft` | `updateDraft`, `respondToLine`, `requestWaiver` | firm_admin | `draft` | |
| `draft` | `deleteDraft` | firm_admin | removed | only drafts can be deleted; the ID is never reused |
| `draft` | `submitApplication` | firm_admin | `submitted` | firm verified ("Your firm is awaiting verification. You can prepare drafts but not submit." otherwise); `submitBlockers` empty; binds checklist and snapshots |
| `submitted` | first reviewer action (`raiseRequest`, `decideWaiver`, `openStage`, approve, reject) | facility reviewer | `under_review` | |
| `submitted`/`under_review` | `approveApplication` | facility_owner, operator | `approved` | no open `required` request unless `overrideReason` given; actor is not a member of the applicant firm; opens `after_approval` and `before_trial` |
| `submitted`/`under_review` | `rejectApplication` | facility_owner, operator | `rejected` | category + note (note at least 10 characters) |
| `submitted`/`under_review`/`approved` | `openStage(stage)` | facility_owner, operator | unchanged | adds a stage to `openedStages` early |
| `approved` | first `createRecord` | facility staff | `approved` | opens `after_trial` |
| `approved` | `sealRecord` for every test in `testIds` | facility staff | `completed` | |

After submit, the firm keeps responding to lines in opened stages and to requests; those responses are added to `responses` and are visible to the facility according to tiers (section 4.2). Responses to `apply`-stage lines are frozen after submit (the firm answers new needs through requests); this guarantees T-017 acceptance 3. One exception: when `decideWaiver(accepted: false)` declines a skip request on a submitted application, that single line is re-opened (`responses[k].reopenedAt = now`, add `reopenedAt?: ISODateTime` to `LineResponse`) so the firm can provide it.

Audit scope while a draft: entries written while `status === "draft"` (`application.drafted`, `application.deleted`, draft-time `application.waiver_requested`) carry **only** `firmId`. `submitApplication` writes the first entry with `facilityId`. Otherwise the facility would learn of drafts through its audit view (tier 0).

### 3.5 Document requests

- `raiseRequest`: any active facility role on the application's facility; application status in `submitted`, `under_review`, `approved`. Fields: what (required), why (required), due date (today or later), response type, required (default true), visible-to roles (default: empty = all). Thread starts with a `raise` message.
- `respondToRequest`: firm_admin of the firm; status `open` → `supplied`; message `response` with text or files matching `responseType`.
- `reopenRequest`: raiser, operator or owner; `supplied` → `open` with a text message ("not readable, please resend").
- `waiveRequest`: raiser, operator or owner; `open`/`supplied` → `waived`; reason required; the firm sees the reason.
- `withdrawRequest`: raiser only; `open` → `withdrawn`.
- Every action appends a thread message and an audit entry. Requests never overwrite each other (the old single `query` field is gone).

### 3.6 Slot requests and allocation

- `requestSlot(windowId, applicationId, testId, calibre, milestone?)`: firm_admin; window `open` and `today <= closesOn`; application `approved`, same facility, `testId` in `testIds`; window facility is a verified proof range; at most one request per (application, test, window) ("This test already has a request in this window"); calibre must be in `facility.batching.calibres`; if milestone claimed, evidence file required, status `pending`.
- `reviewMilestone(requestId, accept, note)`: range_authority or operator of the facility; `pending` → `accepted`/`rejected`.
- Inputs for allocation are built by `allocInputs(db, window)` in `views/windows.ts`: `trialHours`, `setupHours`, `family`, `instrumentation`, `safetyTemplate` from the test (empty instrumentation/template become `"-"`), `calibre` from the request, `funded` from the application's scheme link, `firstTime` = no sealed record for this firm at this facility with `date < window.closesOn`, `milestoneAccepted` = `milestone.status === "accepted"`, `waitingSince` = application `approvedAt` date, `retest` false.
- `addProposal({ windowId, inputs, excluded })`: window `closed` or `proposed`. The browser computes `allocInputs` and `allocate()` locally to show the result; the **command** then recomputes `allocInputs(draft, window)` and the currently bumped set, refuses with "Inputs changed since the allocation ran. Run it again." if either differs (compared as JSON) from the posted values (for example a milestone accepted in another tab), and stores the result of `allocate()` it computes itself. Status becomes `proposed`; `bumpSeqAtRun` = highest bump seq. Who computed it no longer matters because the stored result always matches the stored inputs. `/api/v1/allocate` remains for API consumers; the UI does not call it.
- Re-check: on a published window anyone who can see it may run `recheck(proposal)` (a view): `allocate(proposal.inputs, rule v{proposal.ruleVersion}, proposal.asOf, proposal.excluded)` deep-equals `proposal.result` → "Matches the published rule v{n}", else the first difference.
- `firstTime` uses the single helper `isFirstTimeAt(db, firmId, facilityId, before)` (also used by `factsFor`).
- `bump(requestId, reason)` / `reinstate(requestId, reason)`: window `proposed`; reason at least 5 characters; append a `BumpEntry`. A request is bumped when its latest entry is `bump`. Nothing is ever removed. The current proposal is shown as "Out of date: N bump changes since this proposal. Re-run the allocation."
- `publishWindow`: window `proposed`; the latest proposal's `bumpSeqAtRun` equals the highest bump seq; sets `publishedProposalNo`, `publishedAt`, `publishedBy`. After publish there is no action that changes the window (no reopen).

### 3.7 Trial records, sign-offs and sealing

- `createRecord`: facility_owner, operator or range_officer. Application `approved`. For a proof-range facility, the record must come from a placement in a **published** window (`slotRequestId` given, the request is placed, `date` = the placement's day). For other facility kinds, `date` is entered (any date). All `before_trial` lines that apply and are `required` must be satisfied or waived, else "Before-trial requirements outstanding: <names>". One record per (application, test) in P0.
- `addRecordFiles`: facility staff (owner, operator, range_officer, safety_officer) any time before sealing; firm_admin if `facility.settings.firmMayAddRecordFiles`. `kind` is free text with suggestions ("Instrument data", "Photo", "Video", "Report", "Calibration certificate").
- `enterResult`: range_officer or operator; outcome; remarks; reason required for `not_conducted`. Editable until sealed (each change audited).
- `signRecord(role)`: allowed only if the signer holds `role` actively at the record's facility, or `role === "firm_representative"` and the signer is firm_admin of the record's firm; `role` is in `requiredSignoffs`; not yet signed for that role; record not sealed; a result is entered. A person may sign several roles if they hold them (separation of duties is P1).
- Sealing (client): `c = buildCanonical(record, db.meta.instanceId)` (in `views/records.ts`), `s = canonicalString(c)` → `POST /api/v1/seal { record: c }` → check `seal.digest === await sha256Hex(s)` (else "Server and browser computed different fingerprints. Nothing was sealed.") → dispatch `sealRecord({ recordId, canonical: s, seal })`. The **command** rebuilds `canonicalString(buildCanonical(draftRecord, draft.meta.instanceId))` synchronously and refuses with "The record changed while it was being sealed. Seal it again." if it differs from `input.canonical` (for example a file added in another tab during the fetch). Other guards: every required role signed, result entered, at least one file, not sealed. Once sealed, every record command refuses with "This record is sealed and cannot change".
- `canonicalV2` (field order fixed):

```ts
{ v: 2, issuer: "AstraTest Bharat prototype", instanceId, id, applicationId, firmId, facilityId, productId, testId, date,
  names: { firm, facility, product, test },
  acceptanceCriterion: string | null,
  result: { outcome, remarks, notConductedReason: string | null },
  files: [{ name, size, sha256, kind, side }],   // in insertion order
  signoffs: [{ role, accountId, name, at }] }     // in signing order
```

  Version 1 canonical records are not supported: the only v1 records ever made were the seeded demo records, which are deleted. (Corrects T-026.)
- Sealed-record export: `{ format: "astratest-sealed-record", formatVersion: 1, prototype: true, record: CanonicalRecordV2, seal: Seal }` downloaded as `<record id>-<instance 8>-sealed.json`. The field order and builder are defined once in `lib/core/seal.ts` (2.6) and used by browser and server.

### 3.8 Separation guards in P0

- `decideVerification` refuses if the admin has any membership in the target org: "You are a member of this organisation, so another admin must verify it."
- `confirmRoleGrant` refuses if the admin is a member of that facility or is the grantee.
- `approveApplication`, `rejectApplication`, `decideWaiver` refuse if the actor is also a member of the applicant firm.
- `bootstrapPlatform` refuses if any `platform_admin` grant exists.

### 3.9 Audit (`lib/domain/audit.ts`)

- `appendAudit(db, ctx, action, target, params, scope, opts?: { actorOverride?: { accountId: Id; orgId: Id } })`: `seq = nextSeq(db, "AUD")`, `actor = actorStamp(db, opts?.actorOverride ?? ctx.actor)`, push. Bootstrap, registration and sign-in pass `actorOverride` with the created or signing-in account and its first membership's org (the platform org for bootstrap). There is **no** function that removes or edits an entry and **no cap**.
- `assertAuditAppendOnly(before, after)`: `after.audit.length >= before.audit.length` and `after.audit[i] === before.audit[i]` for every earlier index (immer structural sharing keeps untouched entries identical, so any edit or removal is caught); otherwise throw (bug guard in the dispatcher).
- `AUDIT_TEXT: Record<AuditAction, string>`: English templates with `{placeholders}` referencing params, e.g. `"application.approved": "Approved application {app}"`. Render with `fill()` after resolving IDs to names through the viewer's redaction (`displayName(db, viewer, kind, id)`).

Action codes (complete list for P0): `platform.bootstrapped`, `account.created`, `auth.signed_in`, `auth.signed_out`, `auth.passcode_changed`, `member.added`, `role.granted`, `role.revoked`, `role.confirmed`, `role.refused`, `org.registered`, `org.verified`, `org.rejected`, `org.resubmitted`, `facility.profile_updated`, `facility.batching_updated`, `facility.custom_role_added`, `test.saved`, `test.deactivated`, `checklist.published`, `firm.profile_updated`, `document.added`, `document.archived`, `scheme_link.saved`, `product.saved`, `application.drafted`, `application.deleted`, `application.submitted`, `application.waiver_requested`, `application.waiver_decided`, `application.review_started`, `application.stage_opened`, `application.approved`, `application.rejected`, `application.completed`, `request.raised`, `request.responded`, `request.reopened`, `request.waived`, `request.withdrawn`, `rule.versioned`, `window.created`, `window.opened`, `window.closed`, `slot.requested`, `slot.milestone_reviewed`, `allocation.proposed`, `allocation.bumped`, `allocation.reinstated`, `window.published`, `record.created`, `record.files_added`, `record.result_entered`, `record.signed`, `record.sealed`, `record.verified`, `backup.exported`, `backup.imported`, `backup.imported_history_changed`.

File opens are not audit entries; they are access events (section 4.3).

---

## 4. Permissions, visibility tiers and redaction

### 4.1 Permissions matrix

Abbreviations: **PA** platform_admin, **MO** mod_oversight, **FA** firm_admin, **FO** facility_owner, **OP** operator, **SO** safety_officer, **RO** range_officer, **QL** qa_liaison, **RA** range_authority (only once confirmed by an admin), **CR** custom facility role. "Y" = allowed; "-" = not allowed. All facility columns apply only to the actor's own facility; FA only to the actor's own firm.

| Resource / action | PA | MO | FA | FO | OP | SO | RO | QL | RA | CR |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Add platform admin or MoD oversight account | Y | - | - | - | - | - | - | - | - | - |
| Verify / reject firm or facility registration | Y (not own org) | - | - | - | - | - | - | - | - | - |
| Confirm / refuse range-authority appointment | Y (not own facility) | - | - | - | - | - | - | - | - | - |
| Edit and publish platform checklist layer | Y | - | - | - | - | - | - | - | - | - |
| Export / import backup | Y | - | - | - | - | - | - | - | - | - |
| Open firm registration evidence (logged) | Y | - | Y | - | - | - | - | - | - | - |
| View MoD aggregates (`/ministry`) | Y | Y | - | - | - | - | - | - | - | - |
| View any window queue with names | Y | Y | - | - | - | - | - | - | - | - |
| View audit log | all | all | own firm scope | own facility scope | same | same | same | same | same | same |
| Edit firm identity (while pending/rejected), resubmit | - | - | Y | - | - | - | - | - | - | - |
| Manage firm documents, scheme links, products | - | - | Y | - | - | - | - | - | - | - |
| Find facilities, view facility public page | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| Create/edit/delete draft, respond to lines, request waiver | - | - | Y | - | - | - | - | - | - | - |
| Submit application | - | - | Y (firm verified) | - | - | - | - | - | - | - |
| Respond to document request | - | - | Y | - | - | - | - | - | - | - |
| View own firm's access log | - | - | Y | - | - | - | - | - | - | - |
| Edit facility profile and settings | - | - | - | Y | - | - | - | - | - | - |
| Edit tests and batching lists | - | - | - | Y | - | - | - | - | Y | - |
| Add staff, grant/revoke roles, add custom role, appoint RA | - | - | - | Y | - | - | - | - | - | - |
| Edit and publish facility checklist | - | - | - | Y | Y | - | - | - | - | - |
| View application inbox and workspace (by tier and line roles) | - | - | - | Y | Y | Y | Y | Y | Y | Y |
| Raise document request | - | - | - | Y | Y | Y | Y | Y | Y | Y |
| Reopen / waive a request | - | - | - | Y | Y | raiser | raiser | raiser | raiser | raiser |
| Withdraw a request | - | - | - | raiser | raiser | raiser | raiser | raiser | raiser | raiser |
| Approve / reject / open stage early / decide waiver | - | - | - | Y | Y | - | - | - | - | - |
| Edit priority rule (new version) | - | - | - | - | - | - | - | - | Y | - |
| Create / open / close window, run allocation, bump, reinstate, publish | - | - | - | - | - | - | - | - | Y (proof range only) | - |
| Review milestone evidence | - | - | - | - | Y | - | - | - | Y | - |
| Request a slot | - | - | Y (approved application) | - | - | - | - | - | - | - |
| Create trial record | - | - | - | Y | Y | - | Y | - | - | - |
| Add record files | - | - | Y (if facility allows) | Y | Y | Y | Y | - | - | - |
| Enter result | - | - | - | - | Y | - | Y | - | - | - |
| Sign a record as role R (R in the test's sign-off roles) | - | - | `firm_representative` only | if holds R | if holds R | if holds R | if holds R | if holds R | if holds R | if holds R |
| Seal a record | - | - | - | Y | Y | - | Y | - | - | - |
| Verify a record / sealed JSON | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y (also signed out, on `/verify`) |

Implementation (`lib/domain/permissions.ts`):

```ts
export type Cap =
  | "platform.manage_people" | "platform.verify_orgs" | "platform.confirm_roles" | "platform.edit_checklist" | "platform.backup"
  | "oversight.view" | "audit.view_all"
  | "firm.edit_profile" | "firm.apply" | "firm.respond" | "firm.request_slot" | "firm.view_access_log" | "firm.add_record_files"
  | "facility.edit_profile" | "facility.edit_tests" | "facility.manage_staff" | "facility.edit_checklist"
  | "facility.review" | "facility.raise_request" | "facility.decide" | "facility.edit_rule" | "facility.manage_windows"
  | "facility.review_milestone" | "facility.create_record" | "facility.add_record_files" | "facility.enter_result" | "facility.seal";
export const ROLE_CAPS: Record<StdFacilityRole | PlatformRole | FirmRole | "custom", Cap[]>; // exactly the matrix above
export function activeRoles(db: Db, accountId: Id, orgId: Id): RoleKey[];
export function can(db: Db, actor: { accountId: Id; orgId: Id }, cap: Cap): boolean; // role caps of the actor in actor.orgId
export function assertCan(db, actor, cap, message?): void; // throws DomainError("forbidden")
```

Every command uses one combined helper that checks the capability **and** ownership in one call and returns the membership: `assertPlatformCap(db, actor, cap)`, `assertFacilityCap(db, actor, facilityId, cap)`, `assertFirmCap(db, actor, firmId, cap)` (for example `assertFacilityCap(db, ctx.actor, app.facilityId, "facility.decide")`). `tests/permissions.test.ts` calls every command in `COMMANDS` with an actor from a different organisation of the right kind and expects `forbidden`. The UI hides controls the actor cannot use, but the command check is the real one. Tests (`tests/permissions.test.ts`) take one account per role (built in the test) and assert every row of the matrix both ways.

Range authority without confirmation: `grants` contains `range_authority` with status `pending_confirmation`, so `activeRoles` excludes it and every RA capability is refused ("Your range authority appointment is waiting for admin confirmation").

### 4.2 Visibility tiers (`lib/domain/access.ts`, M3)

Tier of an application for its facility:

| Tier | Reached when | Facility staff can see |
| --- | --- | --- |
| 0 | status `draft` | nothing; the application does not exist for them |
| 1 | status `submitted` or later | `firmSnapshot`, `productSnapshot`, `schemeSnapshot`, `testSnapshot`, answers, and files on `apply`-stage lines and on document requests |
| 2 | status `approved` or `completed` | plus files on `after_approval` and `before_trial` lines, slot milestone evidence |
| 3 | a trial record exists for the application | plus files on `after_trial` lines and the trial records |

On top of tiers, per-line and per-request role restrictions: a staff member sees a line's files only if `visibleToRoles` is empty, or contains one of their active roles, or they are facility_owner. Lines they cannot open show "Restricted to: Safety officer".

Functions:

```ts
export function applicationTier(db, app): 0 | 1 | 2 | 3;
export function canSeeApplication(db, viewer, app): boolean;         // firm members of app.firmId; active members of app.facilityId when tier >= 1
export function canOpenLineFiles(db, viewer, app, line: MergedLine): { ok: true } | { ok: false; reason: string };
export function canOpenRequestFiles(db, viewer, req): { ok: true } | { ok: false; reason: string };
export function canOpenRecordFiles(db, viewer, rec): boolean;
export function canOpenRegistrationEvidence(db, viewer, firmId): boolean; // PA and the firm's members
```

What the facility never sees (enforced structurally, not by filtering): drafts, other facilities' applications, the firm's other products (only `productSnapshot` is shared), documents not attached to its application (financials included), the firm's live profile.

Staff of facility B have no path to facility A's applications: every facility view filters by `app.facilityId === viewer.orgId` first.

### 4.3 Access log (T-028)

- Every file open/download goes through `openFile(fileRef, context)` in `lib/client/files.ts`. Order, all started from the click handler: (1) `const w = window.open("about:blank")` **synchronously, before any `await`** (otherwise Safari blocks it); (2) the relevant `canOpen*` check (refusal closes `w` and shows the reason); (3) dispatch `logFileAccess`; (4) read the bytes; (5) if `openMode(mime)` is `inline` (only PDF, PNG, JPEG, GIF, WebP, plain text) set `w.location` to an object URL; otherwise close `w` and download as `application/octet-stream`. HTML, SVG, XML and unknown types are **never** opened inline (a `blob:` URL runs in the app's origin). If `w` is null, download instead and say "Your browser blocked the new tab; the file was downloaded instead."
- `logFileAccess` appends an `AccessEvent` when the viewer is not a member of the file's owning firm. Viewer kinds: facility staff, platform admin (registration evidence), MoD oversight (no path in P0, kept for T-080).
- Firm members opening their own files are not logged.
- `/firm/access-log` lists the firm's events: when, who (name), role(s), organisation, file name, context label, action. Newest first. Visible only to the firm's members.

### 4.4 Queue privacy and audit redaction (T-024, M4; enforced in `lib/domain/redact.ts`)

**Who sees names in a window's queue:** active members of the window's facility, PA and MO. Everyone else (firms) sees a redacted view.

**Firm view of a queue** (`queueView(db, viewer, windowId)`):

- Own requests: full detail (product, test, calibre, priority breakdown, placement/waitlist and reason).
- Other firms' requests: `"Firm {n} · {test family} · {calibre}"` with position, priority breakdown (milestone, waiting, funded, first-time points and total), and placement day or waitlist position. No product name, firm name, firm type, application ID or request ID (rows get a view-local key).
- `{n}` is a **global** pseudonym within the window: every firm with a request in the window is numbered 1, 2, 3 ... by its first slot request's `createdAt`, the same for every viewer (so firms comparing screens see the same label for a third firm, and T-024's "Firm 2" holds). The viewer's own rows show "You" instead of their number. Outside a window context `displayName` returns "Another firm".
- The rule (version, weights, cap, batching) is shown in full to everyone who can see the window.

**Audit redaction** (`visibleAudit(db, viewer)`):

- PA, MO: every entry.
- Firm member: entries with `scope.firmId === viewer.orgId` only.
- Facility member: entries with `scope.facilityId === viewer.orgId` only.
- Rendering resolves names through `displayName(db, viewer, kind, id)`, which returns `"Firm n"` for firms the viewer may not name (should a param ever reference one) and the real name otherwise.
- Commands must put the right `scope` on every entry: application-, request-, slot- and record-related entries carry both `firmId` and `facilityId`, **except entries written while the application is a draft, which carry only `firmId`** (3.4); window-level entries (created, opened, closed, proposed, published) carry only `facilityId` and `windowId` and their params contain counts only, never names. Bump entries carry the bumped request's `firmId` and the facility.

**Feeds and exports:** overview pages' "Recent activity" panels call `visibleAudit`. The only export in P0 is the full backup (PA only) and the sealed-record JSON (the firm's own record). CSV exports are P1 and must use the same selectors.

**Prototype limit (shown in the footer of every console page):** "Prototype: all data is stored in this browser. Privacy rules are applied by the interface; anyone with access to this browser's developer tools can read everything."

---

## 5. Authentication and registration flows

### 5.1 Prototype authentication (T-004)

- **Banner** on every page (public and console), full width, above the header: "Prototype authentication: accounts and data live only in this browser. Do not use real passcodes."
- **Passcode hashing** (`lib/core/passcode.ts`, works in browser and Node 20): PBKDF2 with SHA-256, 600,000 iterations, 16-byte random salt, 32-byte output, base64. `hashPasscode(passcode, iterations = 600_000)` and `verifyPasscode(passcode, hash)`; the iteration count is stored in the record so tests can use 1,000. Passcode rule: at least 8 characters. The plain passcode is never stored, logged or put in component state longer than the form submission.
- **Email**: trimmed, lower-cased, basic shape check (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), unique across accounts ("An account with this email already exists in this browser").
- **Sign-in** (`/sign-in`, `searchParams.next`): accounts in this browser grouped by organisation, each with name, email and roles; a filter box when there are more than 8; accounts that must change their passcode are marked "First sign-in: you will choose a new passcode". Choosing one asks for its passcode; the button reads "Checking passcode…" while hashing. Wrong passcode: "Passcode does not match." under the field, field cleared, focus back in it (no lockout in P0). Success: `verifyPasscode` → set session `{ accountId, orgId }` (`orgId` null when the account has several memberships) → dispatch `recordSignIn` (audit `auth.signed_in`, stamped with the account via `actorOverride`) → if `mustChangePasscode` go to `/change-passcode`, else if `orgId` is null go to `/choose-organisation`, else `next` or `/home`.
- **Iterations bounds:** `verifyPasscode` refuses records whose `iterations` are outside 1,000 to 2,000,000 (a hostile backup could otherwise hang the tab).
- **Switching account** always goes through sign-out and the chooser, so account B needs B's passcode.
- **Sign-out**: dispatch `recordSignOut`, clear session, go to `/`.
- **Change passcode** (`/change-passcode` and `/account`): current passcode, new passcode twice. Forced mode (after first sign-in of an account created by someone else) hides the rest of the app until done.
- **Organisation context**: `/choose-organisation` lists memberships with organisation name, kind and active roles. The header shows `Name · Organisation · role labels` and a "Switch organisation" menu when there are several.

### 5.2 First admin bootstrap (T-006)

- `/` on an empty browser (no account holds `platform_admin`): the only actions are "Set up the platform (first admin)" and "Restore from a backup file". No firm or facility registration is offered (T-093).
- `/setup`: name, email, passcode, confirm passcode, platform organisation name (input, required, placeholder "Platform (MoD)"). Command `bootstrapPlatform` creates the account (`createdBy: null`), the `platform` org (verification `verified` with history `bootstrapped`, note "Created at platform set-up"), a membership with an active `platform_admin` grant (granted by the new admin's own stamp), the empty `platform` checklist layer, and audit `platform.bootstrapped`. Then sign in and go to `/admin`. The page states: "In this prototype, whoever sets up a browser becomes its platform admin. In production this account is issued by the Ministry."
- Visiting `/setup` once an admin exists shows "The platform is already set up. Sign in instead." with a link.
- Further admins: `/admin/people` → "Add a platform admin" (name, email, initial passcode) → `addPlatformMember({ role: "platform_admin" })` creates the account with `mustChangePasscode: true` and `createdBy` = the admin. Same form with role "MoD oversight" creates oversight accounts (T-007). Audit `account.created` and `member.added`. After creation a handover panel says: "Account created for {name} ({email}). Give them their email and the initial passcode you chose, in person. They will choose a new passcode the first time they sign in." The passcode is never shown again. The forced-change page says: "{creator} created this account for you. Choose a passcode only you know." The same handover applies to staff created by a facility owner (5.5).

### 5.3 Firm registration and verification (T-008)

- `/register/firm` (offered on `/` only after an admin exists). If signed in, step 1 offers "Register with my current account (<name>)" or sign out first; otherwise step 1 creates the account (name, email, passcode ×2).
- The wizard shows "Step {n} of 4" (Account, Details, Evidence, Check and register); nothing is saved until "Register" on the last step ("Registering…" while busy). Success shows "Registration sent for verification. A platform admin will check your documents. Meanwhile you can build your profile and prepare drafts."
- Step 2 firm details: legal name, firm type (incl. proprietorship, other + text), address, PAN (required; if it does not match `^[A-Z]{5}[0-9]{4}[A-Z]$` after upper-casing, the hint "This does not look like a PAN (5 letters, 4 digits, 1 letter). You can still continue." appears; it never blocks), CIN (optional), GST (optional), signatory name and designation. Facility kind help (5.4): "Proof range: you can open the reserved three-day quarterly window and appoint a range authority. Labs and other ranges agree trial dates directly with approved firms."
- Step 3 evidence: at least one file (FilePicker) with a document type (PAN, incorporation, GST, address proof, other). Stored as `FirmDocument`s with `evidenceDocIds`.
- Command `registerFirm` creates account (if new), firm org with verification `pending` (history `registered`), membership with active `firm_admin`, documents, audit `org.registered`. The registrant is signed in and lands on `/firm`.
- Pending firm: `/firm` shows "Awaiting verification by a platform admin. You can build your profile and prepare drafts; you cannot submit applications yet." Submit buttons are disabled with that text.
- Admin `/admin/verifications`: pending firms with identity fields, evidence files (opening logs an access event as platform admin), and two actions: **Verify** with a required "What was checked" note (prefilled "Registration documents checked by a person; no registry lookup") and **Reject** with a required reason. Guard 3.8. Audit `org.verified` / `org.rejected` scoped to the firm.
- Verified badge (`VerificationBadge`): "Verified: documents checked by {verifier name} on {date}; no registry lookup. Note: {note}".
- Rejected firm sees the reason, can edit identity and evidence, and press "Resubmit for verification" with a short "What changed" note → status `pending`, history `resubmitted`. The admin screen shows the full history including the previous rejection.

### 5.4 Facility registration and verification (T-009)

- `/register/facility`: account step as above; facility name, owning body (DRDO, DGQA, DGAQA, DTIS, Army, Navy, IAF, Other + text), kind (lab, proof range, field firing range, test range), location, nodal officer (name, designation, email, phone optional), authorising letter (required file), short description.
- Command `registerFacility` creates the facility org `pending`, membership with active `facility_owner`, the facility's empty checklist layer, priority rule version 1 with defaults (`createdBy: null`, note "AstraTest defaults, not SOP"), `settings.firmMayAddRecordFiles: true`, audit `org.registered`.
- Pending facility: can edit profile, tests, checklist and staff. It is not listed in `/facilities` and firms cannot create applications to it.
- Admin verifies or rejects exactly as for firms; the authorising letter is opened from the admin screen (no access event: it is the facility's own file, not a firm's).

### 5.5 Staff, range authority, oversight (T-010, T-007)

- `/facility/staff` (facility_owner only): members table (name, email, roles with status, granted by/when). "Add staff": either "New account" (name, email, initial passcode; `mustChangePasscode: true`) or "Existing account in this browser" (email lookup). Roles: multi-select of operator, safety officer, range officer, QA liaison, co-owner (`facility_owner`), range authority (only offered when the facility kind is `proof_range`), and custom roles.
- "Add a role name" creates a custom role `custom:<slug>` with a label (e.g. "Instrumentation engineer"); custom roles get the CR column of the matrix.
- Granting `range_authority` creates the grant with `pending_confirmation` and shows "Waiting for admin confirmation". The admin's `/admin/verifications` has a section "Range authority appointments" with Confirm / Refuse (reason). Only a verified proof-range facility's appointment can be confirmed ("Verify the facility first").
- "Remove role" sets the grant `revoked` with date and actor; a facility must keep at least one active owner ("You are the only owner").
- Operators and other roles do not see the staff page in navigation; visiting it shows the no-access panel; the command refuses too.
- MoD oversight accounts are created by an admin (5.2). They sign in to `/ministry`, can open `/windows` and `/audit`, and have no verify buttons anywhere (the command refuses as well).

### 5.6 Guards in the UI

`components/Guard.tsx`:

- `RequireSession`: used by `app/(console)/layout.tsx`. While `sessionStatus` is `"unknown"` it renders the loading screen (no redirect flash on reload). Then: no session → `router.replace("/sign-in?next=<path>")` in an effect; `mustChangePasscode` → `/change-passcode`; `orgId` null → `/choose-organisation`.
- `RequireCap cap="..."`: if the current org context lacks the capability, render the no-access panel instead of the page: title "No access", body "Your current organisation ({org}, {roles}) cannot open this page." and buttons "Go to my home" and "Switch organisation" (if more than one membership). This replaces the redirect in T-005 acceptance; the message is clearer and keeps the URL.

---
---

## 6. Screens, routes, design system

### 6.1 Route inventory with empty states

All console pages use `Shell`. Every list renders its empty state when empty; every overview renders `NextSteps` or "Waiting for you" computed from data. `document.title` is "{Page} · AstraTest Bharat".

**Public (`app/(public)/`; prototype banner, simple header, no rail)**

| Route | Purpose | States |
| --- | --- | --- |
| `/` | Landing (document layout, no hero) | **No admin yet:** h1 "AstraTest Bharat"; sentence "A prototype portal for testing at Ministry of Defence ranges and labs. Nothing has been set up in this browser yet."; heading "How this prototype works" with three bullets: "Everything is stored in this browser only." / "Each person signs in with their own account; nobody is pre-loaded." / "To act as different people, use a separate browser tab for each."; primary "Set up the platform (first admin)"; secondary "Restore from a backup file"; note "Expected data here? Browsers can delete site data. Restore your latest backup." **Admin exists, signed out:** the same heading and bullets, then a list: "Sign in" / "Register a firm: for companies that want to test a product." / "Register a facility: for a lab or range that tests products." / "Verify a sealed record: check a trial record file someone sent you." / "Walk-through guide: what has been set up so far." **Signed in:** `router.replace("/home")`. |
| `/setup` | Bootstrap | Already set up: "The platform is already set up. Sign in instead." |
| `/sign-in` (`searchParams.next`) | Account chooser + passcode | No accounts: "No accounts in this browser yet." + link to `/` |
| `/register/firm`, `/register/facility` | Wizards | No admin: "The platform has not been set up yet. Ask the platform administrator to set it up first." |
| `/change-passcode`, `/choose-organisation` | Account steps | |
| `/later` (`searchParams.feature`) | Parked | "Not part of this prototype. {Feature} is planned for a later release." + "Go to my home"; qa → "QA inspection", buyer → "Buyer matching", programme → "Programme body confirmation", order → "Prototype-to-order tracking", other → "This feature" |
| `/verify` | Verify a sealed record file (M4-10) | Drop zone "Choose a sealed record file (.json) exported from a trial record."; signed in: list of visible sealed records, empty "No sealed records visible to you yet." |
| `/guide` | Walk-through from real data (readable signed out) | Every stage shown as not started with who acts first; creates no data |
| `app/not-found.tsx` | 404 | "Page not found." + "Go to my home" |

**DbGate screens:** loading "Loading data stored in this browser…"; `insecure_context` "Open this prototype over HTTPS or on localhost. This browser blocks the encryption it needs on plain http."; `storage_unavailable` "This browser is blocking local storage (IndexedDB), so the prototype cannot run. Try a normal (not private) window or another browser."; `close_other_tabs`; `newer_schema`; `migration_failed` (2.2).

**Console (`app/(console)/`)**

| Route | Who | Empty state (title / body / action) |
| --- | --- | --- |
| `/home` | signed in | `router.replace`: platform org with PA → `/admin`, MO only → `/ministry`; firm → `/firm`; facility → `/facility` |
| `/account` | anyone | name, email, memberships, change passcode |
| `/audit` | anyone (scoped) | "No activity yet" / "Actions you are allowed to see appear here, newest first." |
| `/admin` | PA | `NextSteps`: add a second admin; add a MoD oversight account; publish platform lines (optional); export a backup. Strip: pending verifications, appointments waiting, sealing key ("Development key: set SEAL_SECRET" warn when dev), storage use, last backup ("Never backed up" warn). Actions: Export backup, Import backup, Export diagnostics |
| `/admin/verifications` | PA | "Nothing to verify" / "Firms and facilities appear here when they register from the sign-in page. Range-authority appointments appear here when a facility owner makes one." |
| `/admin/people` | PA | lists the signed-in admin; forms: add admin, add MoD oversight |
| `/admin/checklist` | PA | "No platform-wide lines" / "Lines published here apply to every facility's checklist and cannot be removed or relaxed by a facility. Add one only if every applicant everywhere must provide it." / "Add a line" |
| `/ministry` | MO, PA | Until a verified proof range exists, one page-level state: heading "No data yet", body "Nothing to report yet. Figures appear once a proof range is verified and opens a reserved window. Every figure here is computed from records in this browser." Afterwards panels with specific empty bodies (M4-11) |
| `/firm` | FA | Verification banner; `NextSteps`: add documents (optional), add a product, find a facility; "Waiting for you": open requests; applications summary empty "No applications yet. Find a facility to start one." |
| `/firm/profile` | FA | identity form (editable while pending/rejected; read-only once verified: "Changes to verified identity are not supported in this prototype") |
| `/firm/documents` | FA | "No documents yet" / "Upload recognitions, scheme sanction letters and other documents once and reuse them in applications. None of them is required by the platform; each facility decides what it needs." / "Add a document" |
| `/firm/products` | FA | "No products yet" / "Add the item you want to test. Facilities see only the product named in an application, never your other products." / "Add a product" |
| `/firm/access-log` | FA | intro "Recorded each time someone outside your firm opens or downloads one of your files."; empty "No one outside your firm has opened your files yet." |
| `/facilities` | signed in | "No verified facilities with tests yet" / "Facilities appear here after a platform admin verifies them and they define at least one test." With a search: "No facility runs a test matching “{q}”." |
| `/facilities/[id]` | signed in | non-members, unverified or no tests: "This facility is not accepting applications yet."; members of a pending facility: banner "Preview: firms cannot see this page until your facility is verified and has a test." |
| `/applications` | FA (own), facility roles (inbox) | Firm: "No applications yet" / "Find a facility, pick your product and tests, and the facility's checklist appears." / "Find a facility". Facility: "No applications yet" / "Your facility is awaiting verification; firms cannot apply until a platform admin verifies it." or "Add at least one test so firms can apply." or "Firms can now find your facility. Make sure your checklist is published." |
| `/applications/new` (`searchParams.facility`) | FA | no products: "Add a product first" + link |
| `/applications/[id]` | FA, facility roles (tier ≥ 1) | layouts 6.5 |
| `/applications/[id]/print` | FA, facility roles | printable pack |
| `/facility` | facility roles | owner: `NextSteps` (profile, a test, publish checklist, staff, appoint a range authority for proof ranges); every role: "Waiting for you" (M2-06) |
| `/facility/profile` | FO | form |
| `/facility/tests` | FO, RA | "No tests defined" / "Firms cannot apply until you define at least one test. Each test sets its hours, standards and who must sign the trial record." / "Add a test". Calibres empty: "No calibres listed. Slot requests choose calibre from this list, so add the calibres you accept." |
| `/facility/checklist` | FO, OP (others read-only) | "No facility lines yet" / "Firms will see only platform defaults. Add the documents and declarations your facility needs, choose when each is needed, then publish." / "Add a line". Draft differs: warn "Unpublished changes: firms still see version {n}." |
| `/facility/staff` | FO | lists the owner; "Add staff" |
| `/facility/rule` | RA (others read-only) | shows the current version |
| `/windows` | RA manage; facility roles read; FA eligible; MO/PA all | RA: "No reserved windows yet" / "Create one window per quarter. The SOP reserves three days per quarter at proof ranges for developmental projects." / "Create a window". Non-proof range: "Reserved windows apply to proof ranges only (SOP). Agree trial dates directly with approved applicants." Firm: "No reserved windows available to you" / "Windows appear here once a proof range has approved one of your applications and opened a window." MO: "No reserved windows created yet." |
| `/windows/[id]` | as above | layout 6.5 |
| `/records` | FA (own), facility roles | Firm: "No trial records yet. The facility opens a record when your trial runs." Facility: "No trial records yet. Open one from a published placement or an approved application." |
| `/records/[id]` | FA (own), facility roles | layout 6.5 |

**Navigation rail** (`views/nav.ts`; items hidden without the capability; counts have accessible names, e.g. "Applications, 2 need your action"):

- Platform admin: Overview, Verifications (count), People, Platform checklist, Insights, Reserved windows, Audit log, Guide, Verify a record.
- MoD oversight: Insights, Reserved windows, Audit log, Guide, Verify a record.
- Firm: Overview, Profile, Documents, Products, Find a facility, Applications (count of things needing the firm), Reserved windows, Trial records, Access log, Audit log, Guide, Verify a record.
- Facility: Overview, Applications (count), Reserved windows and Priority rule (proof ranges), Trial records, Tests, Checklist, Profile (FO), Staff (FO), Audit log, Guide, Verify a record.
- Rail footer: name (truncated at 32 characters, full name in `title`), organisation, roles, Account, Sign out, and the privacy line (4.4) at 13 px `--muted`.

### 6.2 Light theme tokens and type (`app/globals.css`)

Rewrite the file. Remove login, rings, role switcher, journey, ticker, persona, `.next`, gradient `.banner`, `.bar-r .d`, `.board`, `.tr.ghost`, `.toast` and `.k` styles. Keep and re-tone: `.shell`, `.bar`, `.rail` (with `aria-current` and the active left marker), `main`, `.view`, `.panel`, `.ph`, `.pb`, `.grid`, `.g2`, `.g3`, `.g-73`, `.strip`, `.tag`, `.btn`, tables in `.tw`, `.li`, `.kv`, `.empty`, `.notice`, `.drop`, `.check`, `.pill-tabs`, `tr.you`, `.stack`, `.row`, `.spread`, `.mono`, `.muted`, `.small`, `@media print`. Add `.field`, `.input`, `.select`, `.textarea`, `.hint`, `.error`, `.alert`, `.banner.warn/.danger/.ok`, `.stepper`, `.proto-banner`, `.source-tag`, `.stage-group`, `.sheet`, `.skip-link`, `.visually-hidden`.

```css
:root{
  color-scheme: light;
  --bg:#E8E6E1; --rail:#DEDBD4; --panel:#F4F3EF; --panel-2:#ECEAE4; --raise:#FFFFFF;
  --line:rgba(21,23,26,.14);      /* decorative dividers only */
  --line-2:rgba(21,23,26,.26);    /* panel borders only */
  --line-strong:#7A7F87;          /* every input, select, textarea, checkbox, radio, drop zone, disabled button */
  --ink:#15171A; --ink-2:#2B2F35;
  --muted:#4A4F57;                /* 6.6:1 on --bg */
  --faint:#5A606A;                /* 5.1:1 on --bg, 4.6:1 on --rail */
  --hazard:#EE7B1A;               /* fills only; never text, never a sole boundary */
  --hazard-strong:#B4530A;        /* borders; large text only on --panel/--raise; not text on --bg */
  --hazard-ink:#9A4708;           /* hazard-toned text, 5.1:1 on --bg */
  --hazard-dim:rgba(238,123,26,.16);
  --steel:#2E5E8C; --steel-dim:rgba(46,94,140,.12);   /* links, info, focus ring (5.4:1 on --bg) */
  --red:#B42318; --red-dim:rgba(180,35,24,.10);
  --ok:#2F6B2F;  --ok-dim:rgba(47,107,47,.12);
  --display:"Barlow Condensed","Arial Narrow",sans-serif;
  --sans:"IBM Plex Sans",-apple-system,"Segoe UI",Arial,sans-serif;
  --mono:"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace;
}
body{background:var(--bg);color:var(--ink);font:400 15px/1.55 var(--sans)}
:focus-visible{outline:2px solid var(--steel);outline-offset:2px}
@media (prefers-reduced-motion: reduce){.view{animation:none}}
```

**Computed contrast (WCAG relative luminance):** ink 14.4 on bg; ink-2 10.8; muted 6.6; faint 5.1 (4.6 on rail); hazard-ink 5.1; steel 5.4; red 5.3; ok 5.2; ink on hazard (primary button) 6.4; tag text on its dim fill over panel 4.9 to 5.1; `--line-strong` 4.0 on raise, 3.6 on panel, 3.2 on bg (meets 3:1 for control boundaries); `--hazard` 2.3 (fill only); `--hazard-strong` 4.0 on bg (large text on panel only).

**Type scale:** body 15 px Plex Sans; inputs, selects, textareas 16 px; table cells 14 px; minimum 13 px for `.small`, `.notice`, `.hint` and source lines; tags 11.5 px Plex Mono 500 uppercase, letter-spacing .04em; `.h1` 28 px Barlow Condensed 700 (not uppercase); panel titles 16 px Plex Sans 600; `.eyebrow` 12 px Plex Mono uppercase .08em in `--ink-2`; `th`, `.field label`, `.kv dt`, `.strip .l` sentence-case Plex Sans 500 in `--ink-2` (13 px for `th`, 14 px for labels). No 15 px monospace uppercase labels anywhere.

**Surfaces:** radius 4 px panels, 3 px buttons and inputs, 2 px tags; no shadows; no gradients; minimum button height 36 px (44 px on coarse pointers).

**Tags:** `.t-a` hazard (`--hazard-dim` fill, `--hazard-ink` text), `.t-i` info (steel), `.t-r` danger, `.t-ok` ok, `.t-s` neutral (`--panel-2`, `--ink-2`). Status is never colour-only: the tag text always says it.

**Buttons:** `.btn` (`--raise` fill, `--line-strong` border, `--ink`); `.btn.p` primary (`--hazard` fill, `--hazard-strong` border, `--ink` text); `.btn.danger` (`--red` text and border); disabled: `--faint` text, dashed `--line-strong` border.

**Banners:** `.banner` info (`--steel-dim`, 1 px `--steel` border), `.banner.warn` (`--hazard-dim`, `--hazard-strong`), `.banner.danger` (`--red-dim`, `--red`), `.banner.ok` (`--ok-dim`, `--ok`). Each starts with a bold plain word. Mapping: pending verification = info; dev key, stale write, out-of-date allocation, never backed up, low storage = warn; rejected registration, tampered = danger; sealed, valid = ok. `.proto-banner`: `--ink` fill, `#F4F3EF` text, 13 px, `role="note"`.

**Fonts** (`app/layout.tsx`): `@fontsource/barlow-condensed/700.css`, `@fontsource/ibm-plex-sans/400.css`, `500.css`, `600.css`, `@fontsource/ibm-plex-mono/400.css`, `500.css`. `viewport = { themeColor: "#E8E6E1", colorScheme: "light" }`; metadata description "Prototype portal for testing at Ministry of Defence ranges and labs."

### 6.3 Shared patterns (`components/ui.tsx` and friends; new components use only these primitives and tokens)

**Status vocabulary** (`components/StatusTag.tsx`, label and tone per viewer):

| Thing | Firm sees | Facility sees |
| --- | --- | --- |
| Application `draft` | Draft (neutral) | (never visible) |
| `submitted` | Submitted (info) | New (hazard) |
| `under_review` | Under review (info) | Under review (info) |
| derived awaiting firm | Action needed (hazard) | Waiting for firm (neutral) |
| `approved` / `rejected` / `completed` | Approved (ok) / Rejected (danger) / Completed (ok) | same |
| Request `open` | Action needed (hazard) | Waiting for firm (neutral) |
| Request `supplied` | Sent (info) | Check reply (hazard) |
| Request `waived` / `withdrawn` | Skipped (neutral) / Withdrawn (neutral) | same |
| Window | Draft / Open for requests / Closed / Allocation proposed / Published | same |
| Verification | Awaiting verification / Verified / Rejected | same |
| Role grant | Active / Waiting for admin confirmation / Refused / Removed | same |
| Document | Valid / Expires in {n} days / Expired / No expiry date | n/a |
| Record | Open / Ready to seal / Sealed | same |

**Formats** (`lib/client/format.ts`, built on `lib/core/dates.ts`): date "3 Nov 2026"; date-time "3 Nov 2026, 10:15 IST"; due "Due 11 Nov (in 7 days)" / "Due today" / "Overdue by 2 days" (display only); size "1.2 MB"; IDs in mono, with the instance suffix where 2.2 says so; fingerprint: label "Fingerprint (SHA-256)", first 12 hex characters + "…" + Copy button; full value under "Technical details".

**Feedback:** success is an inline `role="status"` line next to the triggering action (e.g. "Published version 2. Firms applying from now see it; existing applications keep their version."), kept until the next action; no toasts. A `DomainError` or `AppError` renders as an `.alert` (`role="alert"`) directly above the action bar and receives focus. Field errors sit under the field with `aria-describedby` and `aria-invalid`; a failed submit focuses an error summary at the top of the form that links to each field. `StaleError` is a warn banner at the top of `main`.

**Busy:** every async button changes its label, is disabled, sets `aria-busy`, and ignores repeat clicks: "Checking passcode…", "Registering…", "Fingerprinting file… 40%", "Saving…", "Publishing…", "Sending…", "Approving…", "Running allocation…", "Sealing…", "Verifying…", "Restoring…".

**Confirm dialogs** (`ConfirmDialog`: native `<dialog>` with `showModal()`, focus on the heading, Esc cancels, focus returns to the trigger). Required for: publish checklist ("Firms applying from now will see version {n}. Applications already submitted keep their version." plus the change summary); approve; reject; waive request; delete draft; revoke role; bump / reinstate (reason field inside); publish window ("Publishing is final. {n} firms see confirmed dates now; the window cannot be reopened."); sign record ("Your name and the time are added as {role}. You cannot remove a signature."); seal record ("After sealing, nothing on this record can change."); save priority rule ("Creates rule v{n}. Past allocation runs keep the version they used."); import backup.

**`NextSteps`:** an ordered list, not tiles. Each item is done (tick and date) or not; the first undone item carries the primary button; when all are done it collapses to "Set-up complete".

**Input limits** (counters shown): line name 80, reason 300, request "what" 120, "why" 500, remarks 2000, firm/facility name 120, product name 120. Tables clamp text to 2 lines with the full text in `title` and on the detail view.

### 6.4 Responsive and accessibility

| Viewport | Layout |
| --- | --- |
| ≥ 1100 px | rail 232 px + main; workspaces 7:4 two columns; the decision/attention column is sticky |
| 900–1099 px | rail + one column; the right column moves above the checklist |
| < 900 px | rail replaced by a "Menu" button in the header opening the full list as a focus-trapped `.sheet` (Esc closes); one column; sticky submit bar stays at the bottom |
| < 600 px (minimum 360 px) | must fully work: `/verify`, `/sign-in`, both registration wizards, firm workspace (answer lines and requests), records list; tables scroll inside `.tw` with a sticky first column; checklist lines are list rows, never tables |
| `(pointer: coarse)` | buttons, checkboxes and rail items at least 44 px tall |
| print | full fingerprints shown; disclosures printed expanded; `.bar`, `.rail`, `.proto-banner` and buttons hidden |

Accessibility contract (built into `ui.tsx`, `FilePicker`, `ConfirmDialog`, `ConditionBuilder`, tables):

- Landmarks: `header`, `nav aria-label="Main"`, `main id="main"`; "Skip to main content" link is the first focusable element.
- One `h1` per page.
- Every field has a visible `<label>` with "(required)" or "(optional)"; placeholders are hints only, never labels.
- Radio groups and ConditionBuilder rows use `fieldset`/`legend`.
- FilePicker: a real `<button>` "Choose files" plus a visually hidden (not `display:none`) labelled input; the drop zone is an enhancement. The "This file is unclassified" checkbox comes before the button in tab order.
- One `role="status"` live region per page for busy and success; `role="alert"` for errors.
- Tables: `th scope`, visually hidden `caption`.
- No colour-only status: own queue row says "You", bumped rows "Bumped", overdue "Overdue".
- 200% zoom reflows without page-level horizontal scroll.
- Links inside prose (ruling sources, help text) are underlined and show a visited state.

### 6.5 Screen layouts (reading order is mandatory)

**Firm application workspace** `/applications/[id]`:

```
+---------------------------------------------------------------+-------------------------+
| Proof Range A  >  APP-0001                       [status]     | What the rules say      |
| product · tests · scheme                                      |  (RulingsList)          |
| Checklist used: Platform defaults v1 and Proof Range A v1,    | Facility contact        |
|   fixed when you submitted on {date}   (after submit)         |  (nodal officer)        |
+---------------------------------------------------------------+ Activity (timeline)     |
| 1 Attention line: "2 things need you now" | "Nothing needed   |                         |
|   from you. Proof Range A is reviewing."                      |                         |
| 2 Questions this checklist depends on (yes/no, energetic item)|                         |
| 3 Asked by the facility (open requests, thread + reply inline)|                         |
| 4 Needed now ("Needed now: 2 of 4 done")                      |                         |
|     line: name · requirement · source tag · Applies because … |                         |
|           reason · template · response control · status       |                         |
|   > "{n} more lines in this checklist do not apply to your    |                         |
|      application. Show them." (each with why)                 |                         |
| 5 Later stages (collapsed per stage, "Opens when …")          |                         |
| 6 Closed requests (history)                                   |                         |
+---------------------------------------------------------------+-------------------------+
| Sticky submit bar (draft): "2 items still needed: Trial plan, Sanction letter" [Submit]  |
+------------------------------------------------------------------------------------------+
```

Open requests appear **once**, in "Asked by the facility"; the merge engine's request lines are not rendered a second time in "Needed now" (they count toward the attention line).

**Staff application workspace** (same route, facility viewer):

```
+------------------------------------------------------+------------------------------+
| Alpha Defence Pvt Ltd > APP-0001   [Under review]    | Decision (owner/operator)    |
| Submitted {date} · Checklist PRA v1 · tests          |  Approve | Reject            |
+------------------------------------------------------+  Open a stage early         |
| Needs your attention (only if any):                  |  (disabled + reason when     |
|   1 reply to check · 1 skip request to decide        |   self-member or blocked)    |
+------------------------------------------------------+------------------------------+
| Requests (open first)              [Ask for a document] | Firm (snapshot at submit) |
| Checklist by stage, with files or restricted notes       |  identity, recognitions,  |
|                                                          |  verified note; product   |
|                                                          | Activity (timeline)       |
+----------------------------------------------------------+---------------------------+
```

**Window page** `/windows/[id]`: a stepper `Draft → Open for requests → Closed → Allocation proposed → Published` with one primary action for the current step. Header: facility · quarter label · days · hours per day · "requests close {date} (in {n} days)"; rule in force with weights and "How the order is decided". Per status: draft = settings + "Open for requests"; open = provisional queue, milestone evidence to review, firm "Request a slot"; closed = final inputs + "Run allocation"; proposed = out-of-date warning, batching gain line, schedule by day, waitlist, bump history, "Publish", past runs collapsed; published = read-only schedule, "Re-check this schedule", staff "Open trial record" per placement, firm confirmation banner.

**Trial record** `/records/[id]`: top status line ("Open: result entered, 2 of 3 sign-offs. Waiting for: Firm representative." / "Sealed on {date-time}"), then Files → Result → Sign-offs → Seal (with the "Ready to seal" checklist) → Verification. Fingerprints, key ID and payload version under "Technical details". The honest-limit note (2.6) sits under the seal panel at 13 px `--muted`.

**MoD** `/ministry`: quarter selector first, then demand table, then the other panels as tables (optional bars next to numbers, no animation); footer "Computed at {time}".

### 6.6 Copy glossary and language

English only; `lib/i18n*.ts`, the language switch and the Devanagari font are deleted (Hindi returns later via `next-intl`, T-083). Sentence case everywhere; second person for firms ("you", "your application"). Words that never appear in the UI and their replacements:

| Schema word | UI words |
| --- | --- |
| waivable | "Required unless you agree to skip it" (editor) / "You can ask to skip this" (firm) |
| waiver | "skip request" |
| stage | "when it is needed": "When they apply / After you approve / Before the trial / After the trial" |
| tier, merged, mergedKey, canonical, payload | not shown (except "Technical details") |
| bound | "fixed" |
| digest, SHA-256 | "fingerprint" |
| proposal | "allocation run {n}" |
| custom role | "role" |
| line type file / text / declaration / payment | "A file / A written answer / A declaration to accept / Proof of payment" |

IDs other than APP, REQ, WIN, REC are not shown.

### 6.7 Redirects (`next.config.mjs`)

```js
async redirects() {
  return [
    { source: "/qa", destination: "/later?feature=qa", permanent: false },
    { source: "/buyer", destination: "/later?feature=buyer", permanent: false },
    { source: "/programme", destination: "/later?feature=programme", permanent: false },
    { source: "/order", destination: "/later?feature=order", permanent: false },
    { source: "/book", destination: "/windows", permanent: false },
    { source: "/evidence", destination: "/records", permanent: false },
    { source: "/find", destination: "/facilities", permanent: false },
    { source: "/apply", destination: "/applications", permanent: false },
    { source: "/check", destination: "/facilities", permanent: false },
    { source: "/operator", destination: "/facility", permanent: false },
    { source: "/operator/:path*", destination: "/applications", permanent: false },
    { source: "/range", destination: "/windows", permanent: false },
    { source: "/record/:id", destination: "/records/:id", permanent: false }
  ];
}
```

---

## 7. Milestones

**Conventions for every task.** One task = one coding session. Create, modify and delete exactly the listed files (small helper edits to files named in earlier tasks are allowed). End every task with `npm run build` and `npm test` green. Tests build all data through commands (`tests/helpers.ts`: `newHarness()` returns a dispatcher on a fresh `fake-indexeddb` database with a settable clock and session; `as(accountId, orgId)`; `hashPasscode(p, 1000)`). Fixed clock default `"2026-11-03T05:00:00.000Z"`. Every test file that touches IndexedDB starts with `import "fake-indexeddb/auto"`. Test files are type-checked by `next build` (tsconfig includes them).

### M1 Clean slate, identity, trust core (16 tasks)

**M1-01 Safe clean slate.** In this order: (1) create `tests/hygiene.test.ts` with the demo-identifier ban (case-sensitive and word-bounded: `Ananya`, `SkyVeer`, `Itarsi`, `LM-7`, `LM7`, `dtis-kanpur`, `\bPEOPLE\b`, `\bFIRMS\b`, `\bFACILITIES\b`, `APPLICANT_FIRM`, `OPERATOR_FACILITY`, `RANGE_FACILITY`, `DEMO_TODAY`, `otherRangeDemand`, `setRole`, `data/seed`, `seed-files`, `seed-seals`, `seal-seed`, `SOP §`, `Reopen (demo)`, `Reset demo data`, `/\bdemo\b/i`) over `app/`, `components/`, `lib/`, plus "`lib/data/` does not exist"; (2) delete every path in 1.4; (3) write the 1.4 stubs; (4) update `package.json` (1.4) and run `npm install`. Accept: build and tests green; a scan of imports finds no import of a deleted path.

**M1-02 Reference enums, dates, domain types.** Create `lib/core/reference.ts` (types `SchemeId`, `FirmType`, `OwningBody`, `FacilityKind` and label lists; `SCHEMES` as in today's catalog (iDEX, TDF, Make-I, Make-II, other MoD developmental: funded; own initiative: not funded); `STANDARD_SUGGESTIONS = ["MIL-STD-461G", "MIL-STD-810H", "JSS 55555", "DEF STAN 00-35"]`; `TEST_FAMILY_SUGGESTIONS`; `PRODUCT_CATEGORY_SUGGESTIONS`; `FIRM_DOC_TYPES` labels), `lib/core/dates.ts` (`istDate(iso)` → `YYYY-MM-DD` in Asia/Kolkata, `addDaysISO`, `daysBetween`), `lib/domain/types.ts` (section 3, re-exporting the four enums), `lib/domain/errors.ts`, `lib/domain/roles.ts` (`ROLE_LABELS`, `ROLE_DESCRIPTIONS` from 4.1). Tests: `tests/dates.test.ts` (IST midnight boundaries).

**M1-03 Final scheduler and quarters.** Create `lib/core/scheduler.ts` and `lib/core/quarter.ts`:

```ts
export const DEFAULT_WEIGHTS: PriorityWeights = { milestone: 40, waitingMax: 30, waitingDaysPerPoint: 3, funded: 20, firstTime: 10, retest: 0 };
export interface RuleInput { version: number; weights: PriorityWeights; perFirmCap: number | null; batching: boolean }
export function validateRule(r: RuleInput): string[];   // integers 0..100; waitingDaysPerPoint 1..30; cap null or 1..50
export function priorityOf(r: AllocRequestInput, rule: RuleInput, asOf: ISODate): PriorityBreakdown;
export function batchKeyOf(r: AllocRequestInput, rule: RuleInput): string;  // batching off -> `solo:${r.id}`
export function allocate(w: { days: ISODate[]; dayHours: number }, reqs: AllocRequestInput[], rule: RuleInput, asOf: ISODate, excluded?: Id[]): AllocationResult;
```

- Arithmetic in **integer minutes** internally (`Math.round(hours * 60)`).
- `waitingDays = max(0, daysBetween(waitingSince, asOf))`; `waiting = min(waitingMax, floor(waitingDays / waitingDaysPerPoint))`; other parts equal the weight when the factor is true.
- Sort: total desc, `waitingSince` asc, `createdAt` asc, `id` asc.
- Batches: group by batch key, ordered by their best member. For each request: if a day already hosts this batch and has room for `trialMinutes + max(0, ownSetup − daySetup[batch])`, place it there and raise `daySetup[batch]` to the maximum; otherwise open the set-up on the day with the most time left that fits `setup + trial`; else waitlist `no_capacity`.
- Per-firm cap counts **placements** during placement: a request whose firm already has `perFirmCap` placements goes to the waitlist with `per_firm_cap`.
- `withoutBatching` = trials that fit if every trial needed its own set-up (same order). `withBatching` = placements. Batch letters A, B, … for batches with more than one placed member. No English strings in the result.
- `fyQuarterOf(date)` → `{ fy: "2026-27", q: 4, label: "Q4 FY2026-27 (Jan–Mar 2027)", start, end }` with Q1 = Apr–Jun.

Tests `tests/scheduler.test.ts`, `tests/quarter.test.ts`: breakdown with default and changed weights (funded 35); determinism under reordering; day minutes never exceeded counting per-batch maximum set-up; mixed set-ups (2 h, 3 h) in one batch charge 3 h; batching on fits at least as many as off; batching off gives each its own set-up; cap 1 counts placements (a firm whose top request does not fit still gets its second placed); excluded absent from both lists; sixteen 0.25 h trials plus a 4 h set-up exactly fill an 8 h day; quarter boundaries 31 Mar/1 Apr, 30 Jun/1 Jul, 30 Sep/1 Oct, 31 Dec/1 Jan.

**M1-04 Seal and key-registry stack.** Create `lib/core/sha256.ts`, `lib/core/seal.ts` (2.6), rewrite `lib/server/keys.ts` (`signPayload`, `verifyPayload(publicKeyB64, payload, sigB64)`), create `lib/server/registry.ts`, `lib/server/sealService.ts` (`sealCanonical(c): Seal`, `verifySeal(c, seal): VerifyResult` with the 2.6 ladder and log lines), `lib/server/validate.ts` (`parseCanonicalV2` strict: string lengths ≤ 200, `sha256` 64 hex, 1–200 files, 1–20 sign-offs, outcome enum, `v === 2`; `parseSeal`; `parseAllocateInput` with max 500 requests and numeric ranges). Tests `tests/seal.test.ts`: valid; one byte of a file name changed → tampered; a fresh Ed25519 key signing with the platform key ID → bad_signature; made-up key ID → unknown_key; edited `signedAt` → bad_signature; revoked entry → revoked_key; `signedAt` before `validFrom` → outside_validity; unset secret → dev; 31-character secret → dev; `VERCEL_ENV=production` with dev key → `sealingEnabled()` false; `__resetKeysForTests()` between cases; changing the result changes the digest; the instance ID is in the payload (a seal moved to a record with another instance ID fails).

**M1-05 API routes.** Create `app/api/v1/{seal,verify,key,allocate}/route.ts` as thin wrappers (`export const dynamic = "force-dynamic"` on `key`). Tests `tests/routes.test.ts` (import `POST`/`GET` and call with a real `Request`): seal then verify a canonical record built in the test → valid; a `publicKey` field added to the posted seal is ignored; malformed bodies → 400; 501 allocation requests → 400; production without a real secret → seal 503, verify answers; `GET /api/v1/key` shape. Accept: the live forged-key bug is gone.

**M1-06 Theme and fonts.** Rewrite `app/globals.css` (6.2) and `app/layout.tsx` (fonts, viewport, metadata). Accept: build green; a page shows the light palette.

**M1-07 Schema, IDs, migrations, validation, audit core.** Create `lib/domain/schema.ts` (`emptyDb(now)` with every collection empty, `counters: {}`, `meta: { createdAt: now, instanceId: crypto.randomUUID() }`), `migrations.ts` (2.2), `validateDb.ts`, `ids.ts`, `stamp.ts`, `audit.ts` (3.9 with `AUDIT_TEXT` for every code), `files.ts` (`collectFileRefs`), `firstTime.ts` (`isFirstTimeAt(db, firmId, facilityId, before?)`). Tests: `tests/ids.test.ts`, `tests/migrations.test.ts` (no-op `targetVersion + 1` migration keeps an account; missing step throws; `validateDb` catches a counter behind an ID), `tests/audit.test.ts` (pure part: 250 appends keep 250 in order; `assertAuditAppendOnly` throws on removal and on a replaced middle entry).

**M1-08 IndexedDB loader and blob store.** Create `lib/client/idb.ts` (2.2, 2.3: `loadDb`, `reloadDb`, `idbStorage(name)` implementing `DbStorage`) and `lib/client/blobs.ts` (`putBytes(bytes, mime)` computes SHA-256 and stores if absent; `getBytes(sha256)` → bytes or null). Tests `tests/idb.test.ts`: first load creates one empty document; two concurrent `loadDb()` calls → one document; two connections booting empty → one document; stale `rev` commit throws `StaleError` and stored data is unchanged; stored `schemaVersion` different from code refuses the commit; migration on load writes one snapshot, keeps only 3 after repeated bumps; a throwing migration leaves the stored document byte-identical; `blocked` maps to `close_other_tabs`; 10 MB `putBytes`/`getBytes` round trip with the same SHA-256.

**M1-09 Dispatcher and store.** Create `lib/domain/commands/types.ts`, `lib/domain/commands/index.ts` (registry, initially empty plus later additions), `lib/client/store.ts` (`createDispatcher`, `useApp`, `useDb`, browser `dispatch`), `lib/client/diagnostics.ts` (ring buffer). Tests `tests/dispatch.test.ts`: two queued dispatches serialise and the second sees the first; a `DomainError` writes nothing; a command result is returned; two dispatchers on one database: the second's stale write throws and the first's data is intact; a stubbed commit throwing `QuotaExceededError` becomes `storage_full`; a command editing an old audit entry fails the append-only check; inputs round-trip through `JSON.stringify`. `tests/perf.test.ts`: one dispatch on a db with 20,000 audit entries and 2,000 access events finishes under 250 ms in node (log the time).

**M1-10 Passcodes, auth and platform commands, permissions core.** Create `lib/core/passcode.ts` (5.1), `lib/domain/permissions.ts` (4.1 full table, `can`, `assertCan`, `assertPlatformCap`, `assertFacilityCap`, `assertFirmCap`), `commands/auth.ts` (`bootstrapPlatform`, `recordSignIn`, `recordSignOut`, `changePasscode`; shared `createAccount` helper), `commands/platform.ts` (`addPlatformMember`, `backupExported`, `backupImported`), `lib/client/session.ts`. Register them in `COMMANDS`. Tests: `tests/passcode.test.ts`, `tests/auth.test.ts` (bootstrap creates admin, platform org, membership, empty platform layer and audit stamped with the new admin; second bootstrap refused; duplicate email refused; only PA adds admins; created account has `mustChangePasscode`; sign-in audit stamps the signing-in account; a two-membership session has `orgId` null), `tests/permissions.test.ts` (platform rows).

**M1-11 DbGate, guards and UI primitives.** Create `components/DbGate.tsx` (checks `window.isSecureContext && globalThis.crypto?.subtle` first, then `loadDb`, then reads the session, sets `sessionStatus`; subscribes to the broadcast; renders the 6.1 gate screens), `components/Guard.tsx` (`RequireSession`, `RequireCap` with the 5.6 no-access panel), rewrite `components/ui.tsx` (Panel, Head, Tag, Strip, EmptyState, Banner, Alert, Field, Input, Select, Textarea, Checkbox, RadioGroup, Button with busy state, Disclosure), `components/StatusTag.tsx`, `components/ConfirmDialog.tsx`, `components/NextSteps.tsx`, `lib/client/format.ts`. Rewrite `app/(console)/layout.tsx` (`DbGate` → `RequireSession` → children) and create `app/(public)/layout.tsx` (`DbGate`, prototype banner, header).

**M1-12 Shell and navigation.** Rewrite `components/Shell.tsx`: skip link, prototype banner, header with identity (truncated at 32 characters), organisation switcher, breadcrumbs on detail pages, rail from `views/nav.ts`, "Menu" sheet below 900 px, footer with privacy line. Create `lib/domain/views/session.ts`, `views/nav.ts`.

**M1-13 Files and backup.** Create `lib/core/filePolicy.ts` (`MAX_FILE_BYTES = 25 * 1024 * 1024`; `openMode(mime)`: inline only `application/pdf`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `text/plain`; everything else download), `lib/client/files.ts` (`hashFile(file)` → `{ ref, bytes }` with 25 MB and `NotReadableError` messages; `openFile(ref, { onBeforeOpen })`: call `window.open("about:blank")` **synchronously in the click handler**, then run the access check and logging (M2-02 adds them), read bytes, then set the new tab's location to an object URL for inline types, or close it and download for others (always download as `application/octet-stream` for non-inline types); if the tab is null, download and say "Your browser blocked the new tab; the file was downloaded instead."; missing bytes: "This file's contents are not in this browser. Restore the backup it came from."), `lib/client/backup.ts` (2.2). Tests `tests/files.test.ts` (MIME decisions for pdf, png, jpeg, gif, webp, txt, html, svg, xml, unknown; 25 MB accepted, 25 MB + 1 byte refused), `tests/backup.test.ts` (round trip restores accounts, orgs and a blob with the same SHA-256; altered blob refuses everything with nothing changed; counters behind IDs refused; older schema migrates; newer refused; 30 MB blob through chunked base64 round-trips; `iterations: 1e9` refused).

**M1-14 Public pages and redirects.** Create `app/(public)/page.tsx` (landing, 6.1), `setup/page.tsx` (5.2), `sign-in/page.tsx` (5.1), `change-passcode/page.tsx`, `choose-organisation/page.tsx`, `later/page.tsx`, `guide/page.tsx` (stub listing stages as not started, filled in M2-16), `app/not-found.tsx`, `app/(console)/home/page.tsx`, `app/(console)/windows/page.tsx` (placeholder with the RA empty state so `/book` does not 404); add `redirects()` to `next.config.mjs` (6.7).

**M1-15 Admin and account pages.** Create `app/(console)/admin/page.tsx` (6.1 row; storage warning above 80% of quota: "This browser is running low on storage for the prototype. Export a backup now."; Export diagnostics JSON: schema version, rev, collection counts, storage estimate, user agent, last 50 error codes), `admin/people/page.tsx` (add admin, add oversight; handover panel 5.2), `app/(console)/account/page.tsx`, `app/(console)/audit/page.tsx` (`views/audit.ts` `visibleAudit`; columns #, when, who (name, organisation, roles), action, target; 100 per page, newest first).

**M1-16 Hygiene rules and e2e steps 1 to 4.** Extend `tests/hygiene.test.ts`: no `useSearchParams` in `app/` or `components/`; `lib/core/**` imports nothing from `lib/domain`, and `lib/core/**` and `lib/domain/**` import none of `react`, `next`, `zustand`, `idb`, `immer`, `@/lib/client`; no `app/**` or `components/**` file matches `db\.(applications|slotRequests|audit|accessLog|docRequests|records|firmDocuments)`; every `app/**/page.tsx` begins with `"use client"`; no import path contains `seed` or `lib/data`. Create `tests/e2e.test.ts` with section 8 steps 1 to 4 through `newHarness()`: assert the created IDs, the audit actors, and after every step `JSON.parse(JSON.stringify(db))` deep-equals `db` and `validateDb(db)` is empty.

**M1 acceptance**

1. `npm run build` and `npm test` pass, including hygiene, routes, seal, scheduler, idb, dispatch, backup, e2e (steps 1 to 4).
2. Empty browser (DevTools → Application → Clear site data): `/` shows the "How this prototype works" bullets and offers only set-up and restore. No role switcher anywhere.
3. Bootstrap "Admin One". Hard reload: still signed in, no flash of the sign-in page; `/setup` says already set up.
4. Add admin "Admin Two"; the handover panel appears. Sign out; `/sign-in` lists both grouped by organisation; wrong passcode refused with focus back in the field; correct passcode forces `/change-passcode`, then `/admin`.
5. `/audit` shows bootstrap, sign-ins, account creation and passcode change with real names, organisation and role.
6. Export a backup (the passcode-hash warning shows). Clear site data. Restore from `/`; sign in as Admin Two.
7. `/qa` shows "Not part of this prototype. QA inspection is planned for a later release."; `/book` lands on `/windows`.
8. Two tabs as Admin One: add an admin in tab A, then in tab B; tab B shows the "changed in another tab" banner, refreshes, nothing is lost.
9. Open `http://<your LAN IP>:3000` from another device: the secure-context screen appears, not a crash.
10. Light theme everywhere; Tab shows the steel focus ring; at 360 px `/sign-in` works and the rail becomes a Menu button.

### M2 Organisations and definitions (16 tasks)

**M2-01 Registration and verification commands.** `commands/registration.ts` (`registerFirm`, `registerFacility` (also creates the facility checklist layer and priority rule v1 with `note: "AstraTest defaults, not SOP"`), `resubmitRegistration`), `commands/platform.ts` additions (`decideVerification`, `confirmRoleGrant`) with 3.8 guards. Tests `tests/registration.test.ts` (firm without CIN registers; reject reason visible; verify sets the badge note and verifier; resubmit keeps history; an admin member of the org cannot verify; pending facility absent from the directory view, present after verification; rejected facility shows the reason).

**M2-02 File picker, file link, access logging.** `components/FilePicker.tsx` (6.4 rules; per-file busy "Fingerprinting… n%", then "Saving…"; unclassified tick required before files are accepted; failed rows do not block others), `components/FileLink.tsx` (name, size, short fingerprint; lock and "Only {roles} can open this" when restricted), `commands/access.ts` (`logFileAccess`), and wire the check-then-log step into `openFile`. Tests: `tests/access.test.ts` (registration evidence: PA open creates an access event; another firm cannot).

**M2-03 Registration wizards.** `components/Wizard.tsx` ("Step {n} of 4": Account, Details, Evidence, Check and register; Back keeps data; "Nothing is saved until you press Register at the end"; leaving after step 1 confirms), `app/(public)/register/firm/page.tsx`, `register/facility/page.tsx` (5.3, 5.4).

**M2-04 Admin verifications, oversight accounts, MoD placeholder.** `app/(console)/admin/verifications/page.tsx` (list left oldest first with "waiting {n} days", detail right with identity, evidence, full history, actions; notes "Opening a firm's file is recorded in that firm's access log." and "The firm sees this reason exactly as written."; appointments section), MoD oversight option on `/admin/people`, `components/VerificationBadge.tsx`, `app/(console)/ministry/page.tsx` (page-level "No data yet" state only).

**M2-05 Staff.** `commands/staff.ts` (`addFacilityMember`, `grantRole`, `revokeRole`, `addCustomRole`), `app/(console)/facility/staff/page.tsx` (5.5; one plain description per role from `ROLE_DESCRIPTIONS`; handover panel; revoke confirm). Tests `tests/staff.test.ts` (owner adds operator and safety officer; operator cannot add staff; pending RA has no RA capabilities with the waiting message; admin confirms; confirmation refused for non-proof-range or unverified facility; last owner cannot be removed; audit actor is the owner).

**M2-06 Facility profile, batching lists, overview.** `lib/core/norm.ts`, `commands/facility.ts` (`updateFacilityProfile`, `saveBatchingLists` refusing loose duplicates: "‘155mm’ duplicates ‘155 mm’"), `app/(console)/facility/page.tsx` (owner `NextSteps`; "Waiting for you" per role: operator = new applications and skip requests to decide; raiser = their requests now supplied; restricted roles = lines restricted to them with new files; signers = records waiting for their role; RA = rule version, current window status and next action, milestone evidence to review; unconfirmed RA = info banner "Your appointment as range authority is waiting for a platform admin to confirm it."; sections with no data yet are hidden), `facility/profile/page.tsx`, `views/facility.ts`. Tests `tests/facility.test.ts` (batching duplicates).

**M2-07 Facility tests.** `saveTest`, `deactivateTest`; `app/(console)/facility/tests/page.tsx` (form fields from `FacilityTest`; standards chip input with suggestions; sign-off roles from standard + custom roles + "Firm representative"; instrumentation and safety template selects from the lists; messages "Name is required", "Trial hours must be between 0.25 and 24", "Choose at least one sign-off role"). Tests in `tests/facility.test.ts` (test saved appears only on its facility; no active test → not in directory).

**M2-08 Condition language.** `lib/core/condition.ts` (3.1). Tests `tests/condition.test.ts`.

**M2-09 Merge engine.** `lib/core/checklist.ts` (3.2). Tests `tests/checklist.test.ts`.

**M2-10 Checklist commands and definition files.** `commands/checklist.ts`: `editChecklistDraft` (assigns keys to new lines and questions from the layer counters; refuses keys not in the draft or any published version; questions are retired, never removed), `publishChecklist` (validators; appends a version; returns `{ version, summary: { added, changed, removed } }`), `discardChecklistDraft`, `importChecklistDraft` (validates a definition file `{ format: "astratest-checklist", formatVersion: 1, layerKind, lines, questions, overrides, templates: { sha256, mime, base64 }[] }`, writes only the draft, never publishes; new keys are assigned); `lib/domain/views/checklist.ts` `exportDefinition`. Tests `tests/checklist-publish.test.ts` (unpublished edits not merged; platform line on every facility; loosening refused with the message; key reuse and invented keys refused; retired platform question still resolves), `tests/checklist-io.test.ts` (round trip; invalid condition refused; import leaves published versions untouched).

**M2-11 Checklist editor components.** `components/ConditionBuilder.tsx` (3.1 builder), `components/ChecklistEditor.tsx` (line list with add, edit, move, remove-from-draft; plain labels: "What the firm must provide", "Why you need it (the firm sees this)", type, "Required / Required unless you agree to skip it / Optional", when it is needed, "When does it apply?", "Who at your facility can open it?" with "Everyone at the facility" default; sentence preview per line, e.g. "Firms using a funded scheme must upload Sanction letter when they apply."; platform lines shown locked "Platform default: cannot be removed or made optional" with a "Make stricter" control writing an override; questions editor; template file via FilePicker).

**M2-12 Checklist pages, preview, export and print.** `components/ChecklistView.tsx` (merged list grouped by when it is needed, source tags, "Applies only if …"), pages `app/(console)/facility/checklist/page.tsx` and `app/(console)/admin/checklist/page.tsx` (editor; "Preview as a firm" over the **draft** of the edited layer with fact toggles Yes / No / Not chosen: "Funded scheme?", "Energetic item?", "First trial at this facility?", "Test family", custom questions; publish with change summary in the confirm; "Export definition", "Import into draft", "Print checklist" with a print stylesheet).

**M2-13 Firm profile and documents.** `lib/core/docStatus.ts`, `commands/firm.ts` (`updateFirmProfile`, `addFirmDocument`, `archiveFirmDocument`, `saveSchemeLink`, `saveProduct`), pages `/firm/profile` (resubmit when rejected) and `/firm/documents` (table with status tags; add, replace (new doc with `replacesDocId`, old one archived), archive; scheme links section), `views/firm.ts`. Tests `tests/firm.test.ts` (status branches and boundaries; another firm cannot read or edit).

**M2-14 Products and firm overview.** `/firm/products` and `/firm` (6.1 rows).

**M2-15 Facility directory.** `lib/core/search.ts`, `views/directory.ts`, `/facilities` and `/facilities/[id]` (profile, tests, exclusions, limits, nodal officer, ChecklistView preview with unknown facts showing "Applies only if …", "Start an application" for firm admins (pending firms included; the workspace shows the submit restriction)). Tests `tests/search.test.ts`.

**M2-16 Guide stages 1 to 6, permission sweep, e2e steps 5 to 12.** `views/guide.ts` and `/guide`: twelve stages (platform set up; MoD oversight account; facility registered and verified; staff and confirmed range authority; tests and published checklist; firm verified with a product; application submitted; request raised and answered; application approved; window published; record sealed and verified; MoD shows demand), each "Done" / "Next" / "Not yet", who acts next by role and registered name, and a link; stages 1 to 6 computed now. Complete `tests/permissions.test.ts` (every matrix row both ways; every registered command called with a foreign-org actor → `forbidden`). Extend `tests/e2e.test.ts` with steps 5 to 12. Tests `tests/guide.test.ts` (empty db: stage 1 next; after step 12 stages 1 to 6 done).

**M2 acceptance:** build and tests green; walk section 8 steps 1 to 12; T-007 (oversight sees the `/ministry` "No data yet" state and gets "No access" on `/admin/verifications`); T-008 (no-CIN firm; pending banner; rejection "PAN document unreadable" shown; resubmit and verify; badge names verifier and date); T-009 (pending facility absent from `/facilities`, present after verify; audit has both); T-010 (operator sees no Staff item; `/facility/staff` shows "No access"); T-012 ("No tests defined"; "Static firing" appears only on that facility); T-013/T-014 (version 1 published; making the platform line optional refused with the reason; preview with energetic No hides MSDS, Yes shows it under "Before the trial"; exported definition re-imports into a draft); T-016 (10 MB document; reload; its fingerprint unchanged; past expiry shows "Expired"); `/guide` shows stages 1 to 6 done.

### M3 Application and review (11 tasks)

**M3-01 Application commands: draft to submit.** `commands/application.ts`: `createDraft` (returns `{ applicationId }`; at least one test), `updateDraft`, `deleteDraft`, `respondToLine` (refused after submit for apply-stage lines and for request lines), `requestWaiver`, `submitApplication` (binding, snapshots, first audit entry carrying `facilityId`); `views/application.ts` (`factsFor` using `isFirstTimeAt`, live lines for drafts, `bound.lines` + live request lines for submitted, `displayStatus`, needed-now / later / not-applicable split, blockers naming their input). Tests `tests/application.test.ts` (3.4 rows for these commands both ways; later-stage lines never block; pending firm refused with the message; replacing a profile document after submit leaves the application's fingerprint unchanged; only its facility sees it; delete then create: no ID reuse; facility v2 after submit: still v1, no new blocker; new draft binds v2; zero tests refused; energetic "not stated" blocker points at the energetic input).

**M3-02 Decision commands.** `decideWaiver` (declined after submit re-opens that line: `responses[k].reopenedAt`), `openStage`, `approveApplication`, `rejectApplication` with guards. Tests `tests/decision.test.ts` (override reason needed with an open required request; approval opens before-trial lines; rejection category and note visible to the firm; member of the applicant firm refused; declined waiver re-opens exactly one line).

**M3-03 Request commands.** `commands/requests.ts` (3.5; `raiseRequest` returns `{ requestId }`). Tests `tests/requests.test.ts` (T-018 acceptance 1 to 4; who may act; thread append-only; audit actors; answered after submit through `respondToRequest`).

**M3-04 Access policy and access log.** `lib/domain/access.ts` (4.2), views gate every file and section through it, `views/accessLog.ts`, `/firm/access-log` (intro, grouped by date, filter by application). Tests `tests/access.test.ts` additions (T-028 acceptance 1 to 4; operator without the line's role refused) and `tests/redaction.test.ts` (facility viewer sees no audit entry for a draft; sees entries after submit).

**M3-05 Eligibility rulings.** `lib/core/eligibility.ts` (texts below), `components/RulingsList.tsx` (outcome word "Yes" / "No" / "Note" in text; source line 13 px `--muted`: "Source: SOP (public statement): {citation}" / "Source: {facility} rule, checklist v{n}" / "Source: Platform default v{n}"), shown on `/facilities/[id]` now and in the workspace in M3-07. Tests `tests/eligibility.test.ts` (no "SOP §"; funded waiver cites `SOP_PUBLIC_CITATION` with kind `sop_public`; capability ruling carries facility name and checklist version; no rupee amounts).

```ts
export const SOP_PUBLIC_CITATION = "Ministry of Defence statement on the revised SOP, 7 Oct 2026 (as reported by IANS)";
export function rulings(input: { facilityKind: FacilityKind; facilityName: string; checklistVersion: number; funded: boolean | null; testsKnown: boolean; excludedItems: string }): Ruling[];
```

Texts: funded → "Testing charges waived" / "The revised SOP waives proof and testing charges for iDEX, TDF, Make and other MoD developmental projects. The facility checks your sanction letter." Not funded → "Charges may apply" / "The SOP sets out a procedure for calculating and paying charges wherever applicable. {facility} has not published a rate card on AstraTest." Unknown → "Waiver depends on your scheme". Proof range → "Eligible to request the reserved quarterly slot" / "The SOP reserves three days per quarter at proof ranges for government-sponsored developmental projects and for developmental projects industry runs on its own initiative." Other kinds → "Booked with the facility directly" / "The reserved quarterly slot applies to proof ranges only. The trial date is agreed with the facility after approval." Capability (facility rule) → "Runs the selected tests" or "Runs {n} tests". Exclusions (facility rule, when set) → "Items this facility does not accept" / text. Disputes (SOP) → "Disputes go to conciliation" / "The revised SOP replaces arbitration with a conciliation agreement clause."

**M3-06 New application wizard and lists.** `/applications/new` (reads `searchParams.facility`; product, tests, scheme, energetic; "Create draft" → `router.push` to the returned ID), `/applications` (firm list; facility inbox sorted oldest submitted first with filter chips by facility-view status; columns ID, firm, product, tests, submitted, status, open requests), `views/inbox.ts`.

**M3-07 Firm workspace: lines.** `/applications/[id]` firm view per 6.5 sections 1, 2, 4, 5 and the right column: header with the fixed-version line; attention line; questions; Needed now with progress, per-line source tag, "Applies because …" (e.g. "you chose iDEX, a funded scheme"), override note ("Made required by Proof Range A"), template, response control; the "do not apply" disclosure with each line's reason ("Only for energetic items. You answered No."); later stages collapsed with "Opens when Proof Range A approves your application"; `components/AttachDialog.tsx` (firm documents with type, title, number, status; likely types first; expired allowed with "Expired on {date}. The facility may ask for a current copy."; attached files show name, size, fingerprint, Remove in drafts); "Ask to skip this" with reason and the three states ("Waiting for the facility's decision" / "Skip agreed by {name}: {note}" / "Skip refused by {name}: {note}. Please provide it."); sticky submit bar with blockers as links that move focus to the line; delete draft with confirm.

**M3-08 Firm workspace: requests.** Section 3 "Asked by the facility" and section 6 "Closed requests" with `components/RequestThread.tsx` (header "{what}" bold, then "Asked by {name} ({role}) on {date} · Due {date} (in {n} days) · Required | If you can · Only {roles} and the facility owner can see your reply."; "why" as a quote; messages oldest first; reopen reason highlighted; overdue tag; inline reply with file or text matching the response type); activity panel from `visibleAudit` scoped to the application.

**M3-09 Staff workspace: review.** Facility view per 6.5: header, "Needs your attention", firm snapshot panel, checklist by stage with FileLinks (restricted lines show the lock text), skip-request decisions, "Open a stage early".

**M3-10 Staff workspace: requests and decision.** "Ask for a document" form (what, why, due date, response type, required, who can see the reply, with a "What the firm will see" preview and the visibility sentence), RequestThread staff actions (reopen, skip with reason, withdraw), decision panel (approve with override reason when required requests are open: "2 required requests are still open. Approve anyway?"; reject with "Outside our capability / Incomplete / Safety reasons / Not eligible / Other" and note; disabled with reason when the viewer is a member of the firm: "You are also a member of Alpha Defence, so another person must decide."), timeline.

**M3-11 Printable pack, overviews, guide 7 to 9, e2e 13 to 20.** `/applications/[id]/print` (header with `APP-0001 · {instance}`, bound versions, firm and product snapshots, bound checklist with each response's file names, sizes and full fingerprints, requests with status, decision; "Print" calls `window.print()`); firm and facility overview updates ("Waiting for you" now includes requests and decisions); `/guide` stages 7 to 9; `tests/e2e.test.ts` steps 13 to 20.

**M3 acceptance:** build and tests green; walk section 8 steps 13 to 20; T-017 (later stages visible and not blocking; submit refused while "Trial plan" is empty; replacing the profile trial plan after submit leaves the operator's copy unchanged; only that facility's inbox shows it); T-015 (v2 with a new required apply line: the submitted application still says v1 with no blocker; a new draft shows the line); T-018, T-019, T-028, T-031 as in the tickets; keyboard only for steps 13 to 20; at 360 px the firm answers REQ-0001; the facility's audit view never showed the draft.

### M4 Window, trial, seal, oversight (13 tasks)

**M4-01 Priority rule.** `saveRuleVersion` (RA; `validateRule`; appends version n+1; audit `rule.versioned`), `/facility/rule` (each weight with its meaning: "Milestone accepted by the range: +40 points", "Waiting since approval: +1 point per 3 days, up to 30"; tag "AstraTest defaults, not SOP" when equal to defaults; version history; save confirm). Tests `tests/rule.test.ts`.

**M4-02 Windows.** `commands/windows.ts` `createWindow` (returns `{ windowId }`; verified proof range only: "Reserved windows are for proof ranges only (SOP)"; start date + count (default 3) consecutive days, editable; all days in one FY quarter: "All days must fall in one financial-year quarter (Q4: Jan–Mar)."; `closesOn` before the first day; `dayHours` 1..24), `openWindow`, `closeWindow`; `/windows` (context lists) and `/windows/[id]` skeleton with the stepper and header (6.5); the create form shows the quarter label and dates live. Tests `tests/windows.test.ts` (lab refused; quarter crossing refused; status transitions; firm sees only windows of facilities where it has an approved application).

**M4-03 Slot requests and milestone review.** `requestSlot`, `reviewMilestone` (3.6); `views/windows.ts` `allocInputs(db, window)`; firm "Request a slot" form with "What counts toward your priority" (each factor with its points under the rule in force: "Milestone: pending review, 0 points until accepted (40 if accepted)", "First time at this facility: yes (+10)", "Funded scheme: iDEX (+35)", "Waiting counted from approval on {date}"); staff milestone review (evidence via FileLink, logged). Tests in `tests/windows.test.ts` (approved only; one per application+test+window; calibre from the list; `today <= closesOn`; first-time cleared after a sealed record).

**M4-04 Allocation commands.** `addProposal({ windowId, inputs, excluded })` (recomputes `allocInputs(draft, window)` and the bumped set; refuses on any difference with "Inputs changed since the allocation ran. Run it again."; stores `allocate(...)` computed in the command), `bump`, `reinstate`, `publishWindow` (latest run after the latest bump entry). Tests in `tests/windows.test.ts` (stale inputs refused after a milestone review in between; stored result equals `allocate(inputs)`; bump, rerun, reinstate append-only; publish refused when out of date; no command changes a published window).

**M4-05 Allocation screens.** > **Note (review S8, do not change the scheduler):** batching can place fewer trials than no batching in about 1.7% of random cases (priority order inside batches), so a trials-gained count can be negative. Show **set-up hours saved** (sum of set-ups avoided by sharing) and the trials fitted by the published schedule. Never show a "batching gain" trial count or the line "{withoutBatching} would fit" as a gain. `/windows/[id]` closed/proposed/published states: "Run allocation" (computes `allocInputs` and `allocate` locally for display, then dispatches `addProposal`); success "Allocation run 3 ready: 5 placed, 1 on the waitlist."; ~~batching gain line "This schedule fits {withBatching} trials; {withoutBatching} would fit if every trial needed its own set-up."~~ (superseded by the S8 note above: show set-up hours saved); `components/ScheduleTables.tsx` (one table per day: Order, Item, Batch, Set-up h, Trial h, Priority as "85 (milestone 40 + waiting 0 + funded 35 + first time 10)", Notes; "6.5 of 8 h used" under each day; "Shares set-up with batch A"); waitlist ("No day has {h} h left after higher-priority set-ups" / "Per-firm cap of {n} reached" / "Bumped: {reason}"); bump history (seq, request, action, reason, by, when); bump/reinstate dialogs; publish confirm; past runs collapsed; "Re-check this schedule" (re-runs `allocate` on the published run's frozen inputs, rule and excluded set: "Matches the published rule v{n}" or the first difference).

**M4-06 Queue privacy.** `lib/domain/redact.ts`, `views/windows.ts` `queueView` (4.4), `components/QueueTable.tsx` (own rows labelled "You" and highlighted; "How the order is decided" disclosure; "Other firms are shown as Firm 1, Firm 2 … to protect their identity."; before allocation "Provisional order. Final places are set when the range authority publishes the allocation."); firm confirmation banner after publish ("Confirmed on {date}: {test}, {batch}. {reason}" or "Waitlist position {n}: {reason}"). Tests `tests/redaction.test.ts` additions (4.4 acceptance with two firms; global pseudonyms consistent across viewers).

**M4-07 Rule queue preview.** On `/facility/rule`, a preview table for the facility's open or closed windows recalculated with the edited weights before saving, with a "Position change" column (↑2, ↓1).

**M4-08 Record commands.** `commands/records.ts` (`createRecord` returning `{ recordId }`, `addRecordFiles`, `enterResult`, `signRecord`, `sealRecord({ recordId, canonical, seal })` comparing `canonicalString(buildCanonical(draftRecord, db.meta.instanceId))` with `canonical` and refusing "The record changed while it was being sealed. Seal it again.", `recordVerification`); `views/records.ts` (`buildCanonical`). Tests `tests/records.test.ts` (3.7 guards; held role only; seal refused until all roles signed, a result and a file; differing canonical refused and the record stays unsealed; sealed record refuses every edit; application completed when every test's record is sealed).

**M4-09 Record page.** `components/RecordView.tsx`, `/records`, `/records/[id]` per 6.5: files (add for allowed roles), result form (outcome, remarks, reason when not conducted; "Observed result against the facility's criterion. This is not a certificate."; when the record date is after today: "Trial date {date} is in the future."), sign-off rows ("Signed by {name} ({role}) at {time}" or "Sign as {role}" for holders only, else "Waiting for a {role}"; confirm), "Ready to seal" checklist, seal (busy, errors "Could not reach the sealing service. Nothing was sealed. Try again." and "Server and browser computed different fingerprints. Nothing was sealed."; 503 → "Sealing is switched off on this server because it has no SEAL_SECRET."), dev-key warn banner above the Seal button, "Verify integrity" with `VerdictBlock`, "Test with a tampered copy" (one character of the first file name changed; must say Tampered), "Download sealed record to share with a QA body or buyer" (2.6 file format), "Check a file against this record" ("Matches file '{name}' added by {who} on {date}" / "No file on this record matches.").

**M4-10 Public verify page.** `app/(public)/verify/page.tsx` and `components/VerdictBlock.tsx`: upload → parse ("This file is damaged or is not JSON." / "This is not a sealed record file exported from AstraTest.") → `POST /api/v1/verify` (network failure: "Could not reach the verification service. Nothing was checked."; **never** a verdict on failure) → verdict block (word, sentence, "What this does not prove", details: record ID with instance, firm, facility, product, test, date, outcome, criterion, sign-offs with roles and names, files with sizes and fingerprints, signed at, key) → "Check a file against this record" → "Check another file". Signed in: list of visible sealed records with "Verify".

**M4-11 MoD view.** > **Note (review S8):** in panel (1) replace "added by batching" with "set-up hours saved by sharing" and the trials fitted; never show a possibly negative "batching gain" count, and drop the test line "batching gain equals `withBatching − withoutBatching`" in favour of "set-up hours saved equals the sum of avoided set-ups". `views/ministry.ts` `ministryAggregates(db, quarter, now)` and `/ministry` (6.5): quarter selector (quarters of all windows plus the current; default current if it has windows, else the latest); panels as tables, each with a specific empty body (e.g. "No slot requests in Q4 FY2026-27"): (1) demand against reserved capacity per verified proof range with a window: requests, placed (published run, else latest run marked "proposed", else "not allocated"), waitlisted, unmet, "added by batching" and totals; (2) slot requests by scheme ("Own initiative" when none) and by firm type; (3) applications submitted in the quarter by status; (4) bumps with reasons and names ("Firm names are visible to MoD oversight only."); (5) sealed records in the quarter, total and per facility; (6) verified proof ranges with no window this quarter; (7) requests raised after submission: count by facility and stage, share of applications with at least one; (8) time to decision (median and maximum days, submit to decision) and approval to trial (approval to record date). Tests `tests/ministry.test.ts` (empty db: page-level state; one request → exactly 1 at that facility and 1 under that scheme; bump listed; sealed record counted; no-window range listed; batching gain equals `withBatching − withoutBatching`; median of 1, 3, 10 days is 3).

**M4-12 Guide final stages and e2e steps 21 to 31.** `/guide` stages 10 to 12; facility "Waiting for you" now includes records to sign; `tests/e2e.test.ts` steps 21 to 31 (seal, verify and allocate through the route handlers; views asserted: `queueView` redaction, access log with Admin Two and Safety One, `ministryAggregates`; step 31 export → fresh database → import → record still verifies valid and the 10 MB file's fingerprint is unchanged).

**M4-13 README and deploy-readiness check (no deployment).** Rewrite the demo sections of `README.md` (what the prototype is, prototype labels, how to run, `SEAL_SECRET` of at least 32 characters, pointer to section 8) and `.env.example` ("development key: anyone can forge seals made with it; production refuses to seal without a real secret"). Run and record in the M4 hand-off: `npm run build` passes; `vercel.json` reviewed (applies to the Next deployment; `cleanUrls` and the `/assets` header are harmless; no change made); `GET /api/v1/key` locally shows `dev: true` without a secret and `dev: false` with one; with `VERCEL_ENV=production` and no secret, `POST /api/v1/seal` returns 503. Write the runbook in 9.6 into the README. Do not deploy or publish anything.

**M4 acceptance:** build and tests green; walk section 8 end to end; T-020 (lab cannot create a window; firm sees only eligible windows); T-021 (funded 35 → "Rule v2", preview recalculates, firm sees "Rule v2"; rerun records v2, earlier run still v1; cap 1 → "Per-firm cap of 1 reached"); T-023 (bump, rerun: still bumped and listed; reinstate needs a reason; nothing removed; no reopen); T-024 (two firm tabs; Beta shown as "Firm 2 · rocket · 122 mm" to Alpha; RA sees names; Alpha's audit has no Beta entry); T-026/T-027 (as M4-08/09; tampered copy says Tampered; exported JSON verifies signed out and shows its contents); T-030 (one request shows 1 at that facility and 1 under that scheme); keyboard only for steps 26 to 29; at 360 px `/verify` works; 200% zoom has no page-level horizontal scroll; with the dev server stopped `/verify` says "Nothing was checked"; Lighthouse or axe on `/`, `/admin`, `/applications/[id]`, `/windows/[id]`, `/records/[id]` reports no contrast or form-border failures.

### 7.1 Task counts and dependencies

| Milestone | Tasks | Tickets |
| --- | --- | --- |
| M1 | 16 | 9 (+ server half of T-021, T-026, T-027) |
| M2 | 16 | 9 |
| M3 | 11 | 6 |
| M4 | 13 | 10 |
| **Total** | **56** | **34** |

Order inside each milestone is the dependency order. Notable dependencies: types (M1-02) before everything; final scheduler and seal stack (M1-03 to M1-05) before routes are used; `openFile` skeleton (M1-13) before access logging (M2-02) before registration evidence (M2-04); rulings (M3-05) before the workspace (M3-07) and on `/facilities/[id]`; rule preview (M4-07) after allocation inputs (M4-03) and screens (M4-05); backup (M1-13) before the landing restore (M1-14).

---

## 8. End-to-end acceptance script (T-092)

Run `npm run dev` on `http://localhost:3000` (a secure context). Set `SEAL_SECRET` (at least 32 characters) in `.env.local` first. Use a fresh browser profile or Clear site data. Passcodes of at least 8 characters. Names are what the tester types; none exist in code. Use one tab per person where convenient (sessions are per tab). IDs assume a fresh browser and this order. `tests/e2e.test.ts` runs the same steps through the real dispatcher on `fake-indexeddb` and the real route handlers.

| # | Who | Do | Creates / checks |
| --- | --- | --- | --- |
| 1 | (nobody) | `/`: only set-up and restore offered. Set up: "Admin One", `admin1@example.test`, platform name "Platform (MoD)". | `ACC-0001`; `ORG-0001` platform (verified, bootstrapped); `MEM-0001` platform_admin; platform layer (no versions); audit `platform.bootstrapped`, `auth.signed_in`. Lands on `/admin`. |
| 2 | Admin One | `/admin/people`: add admin "Admin Two" (`admin2@example.test`); add MoD oversight "Oversight One" (`mod1@example.test`). Handover panel each time. | `ACC-0002`+`MEM-0002`, `ACC-0003`+`MEM-0003`, both must change passcode; audit `account.created` ×2, `member.added` ×2. |
| 3 | Admin One | `/admin/checklist`: line "Unclassified data declaration", declaration "All information and files I provide are unclassified.", required, when they apply, always. Publish (summary "1 line added"). | Platform version 1, line `P-1`; audit `checklist.published`. |
| 4 | Admin One | Sign out. `/` now lists Sign in, Register a firm, Register a facility, Verify a sealed record, Walk-through guide. `/guide`: stage 1 done, stage 2 done. | |
| 5 | (new) | Register a facility: "Owner One" (`owner1@example.test`); "Proof Range A", DRDO, proof range, location, nodal officer, authorising letter (small PDF, unclassified ticked). | `ACC-0004`; `ORG-0002` pending; `MEM-0004` facility_owner; facility layer; rule v1 defaults; audit `org.registered`. |
| 6 | Owner One | `/facility/tests`: calibre "122 mm", instrumentation "Thrust stand", safety template "RK-1"; "122mm" refused as duplicate. Test "Static firing", family rocket, a standard, 1.5 h trial, 2 h set-up, sign-off roles Range officer + Safety officer + Firm representative, criterion "Thrust curve recorded for full burn", Thrust stand, RK-1. | `TST-0001`; audit `facility.batching_updated`, `test.saved`. |
| 7 | Owner One | `/facility/checklist`: `F-1` "Trial plan" (file, required, when they apply); `F-2` "Sanction letter" (file, required, when they apply, funded scheme); `F-3` "MSDS for energetic material" (file, required, before the trial, energetic item, Safety officer only). Making `P-1` optional is refused with the reason. Preview: energetic No hides F-3; Yes shows it. Publish. Export definition (a `.json` downloads). | Facility version 1; audit `checklist.published`. |
| 8 | Owner One | `/facility/staff`: new accounts "Operator One" (operator), "Safety One" (safety officer), "Range Officer One" (range officer), "Authority One" (range authority). | `ACC-0005`..`0008`, `MEM-0005`..`0008`; RA grant waiting for confirmation. |
| 9 | (new) | Sign out. Register a firm: "Firm Admin A" (`firma@example.test`); "Alpha Defence Pvt Ltd", startup, no CIN, PAN, address, signatory; evidence: PAN copy. | `ACC-0009`; `ORG-0003` pending; `MEM-0009`; `DOC-0001`. `/facilities`: "No verified facilities with tests yet". |
| 10 | Firm Admin A | `/firm/documents`: sanction letter (`DOC-0002`), a 10 MB "other" file (`DOC-0003`), a milestone schedule (`DOC-0004`, type milestone schedule); scheme link iDEX with the sanction letter (`SCH-0001`). `/firm/products`: "Rocket motor demonstrator", category Rocket motor, energetic yes (`PRD-0001`); "Ground sensor" (`PRD-0002`). | audit `document.added` ×3, `scheme_link.saved`, `product.saved` ×2. |
| 11 | Admin Two | Sign in (forced change). `/admin/verifications`: open the PAN copy; verify the firm (default note); verify the facility; confirm Authority One. | `ORG-0003`, `ORG-0002` verified; RA active; `ACX-0001`; audit `org.verified` ×2, `role.confirmed`. |
| 12 | Oversight One | Sign in (forced change). `/ministry`: "No data yet" page state (no window yet). `/admin/verifications`: "No access". `/guide`: stages 1 to 6 done. | |
| 13 | Firm Admin A | `/facilities`, search "static": Proof Range A. Open: tests, preview with sources, rulings with sources. Start an application: Rocket motor demonstrator, Static firing, iDEX, energetic yes. | `APP-0001` draft; audit `application.drafted` (firm scope only). |
| 14 | Firm Admin A | Workspace: Needed now P-1 (Platform default), F-1, F-2 (Proof Range A v1); later stage F-3; submit bar lists F-1 and F-2. Accept the declaration, upload a trial plan, attach the sanction letter from documents. Submit. | `APP-0001` submitted; bound to platform v1, facility v1; snapshots; audit `application.submitted`. |
| 15 | Safety One | Sign in (forced change). `/applications`: APP-0001 (New). Ask for a document: "MSDS for the propellant", why "Range safety review", due in 7 days, file, required, Safety officer only. | `REQ-0001`; APP-0001 under review; audit `request.raised`. |
| 16 | Operator One | Sign in (forced change). Ask "Confirm the item's mass in kg", text, not required. | `REQ-0002`; both open; firm sees "Action needed". |
| 17 | Firm Admin A | "Asked by the facility": answer REQ-0001 with an MSDS file. | `REQ-0001` supplied; audit `request.responded`. |
| 18 | Safety One | Open the MSDS file (PDF opens in a new tab). | `ACX-0002` (Safety One, Safety officer, MSDS, request). |
| 19 | Operator One | Skip REQ-0002 with reason "Mass is in the trial plan". Approve APP-0001. | `REQ-0002` waived; `APP-0001` approved; before-trial lines open; audit `request.waived`, `application.approved`. |
| 20 | Firm Admin A | Workspace: F-3 under Needed now; **upload the MSDS file again** for F-3 (the step 17 file is a request reply, not a profile document). `/firm/access-log`: Admin Two opened the PAN copy, Safety One opened the MSDS. The second product never appears to the facility. | |
| 21 | Authority One | Sign in (forced change). `/facility/rule`: funded 20 → 35; preview recalculates; save. `/windows`: create a window of 3 days starting in the next quarter, 8 h per day, closing before day 1; open it. | Rule v2; `WIN-0001` open; audit `rule.versioned`, `window.created`, `window.opened`. |
| 22 | Firm Admin A | `/windows/WIN-0001`: "Rule v2". Request a slot: APP-0001, Static firing, 122 mm, milestone claimed with `DOC-0004` (milestone schedule). Second attempt for the same test refused. | `SLR-0001`; factors with points shown; audit `slot.requested`. |
| 23 | (privacy) | Register firm "Beta Systems" in a new tab; Admin Two verifies it; Beta adds a product, applies to Proof Range A (declaration, trial plan; own initiative so no sanction line); Operator One approves; Beta requests a slot (122 mm, no milestone). | `ORG-0004`, `APP-0002`, `SLR-0002`. Alpha's window page: own row "You", Beta "Firm 2 · rocket · 122 mm" with score; Authority One sees both names; Alpha's `/audit` has no Beta entry. |
| 24 | Authority One | Open the milestone evidence (`ACX-0003`), accept it. Close the window. Run allocation (batching gain line shown). Bump SLR-0002 "Service trial needs day 1", re-run: still bumped and in history; reinstate with a reason, re-run; publish (confirm). "Re-check this schedule": matches rule v2. | Runs 1 to 3 with rule v2; bump entries 1 and 2; window published; audit `slot.milestone_reviewed`, `window.closed`, `allocation.proposed` ×3, `allocation.bumped`, `allocation.reinstated`, `window.published`. |
| 25 | Firm Admin A | Window page: "Confirmed on {day}: Static firing, … {reason}". | |
| 26 | Range Officer One | Sign in (forced change). From the placement, open the trial record. Add two files. Firm Admin A adds one file. Enter result Passed with remarks (future-date note shown). Sign as Range officer. No "Sign as Safety officer" button for this account. | `REC-0001`; after-trial stage open; audit `record.created`, `record.files_added` ×2, `record.result_entered`, `record.signed`. |
| 27 | Safety One, Firm Admin A | Safety One signs as Safety officer; Firm Admin A as Firm representative. | Two sign-offs. |
| 28 | Operator One | Seal (confirm). Verify: Valid (with "What this does not prove"). Test with a tampered copy: Tampered. Download the sealed record. | `REC-0001` sealed; APP-0001 completed; audit `record.sealed`, `record.verified`, `application.completed`. |
| 29 | (signed out) | `/verify`: upload the file: Valid, contents shown with `REC-0001 · {instance}`. Edit one character of a file name in the JSON: Tampered. | |
| 30 | Oversight One | `/ministry` for the window's quarter: Proof Range A 2 requests, placed, batching gain; iDEX 1 and own initiative 1; firm types; statuses; bumps with reasons and names; 1 sealed record; requests after submission; time to decision. `/windows/WIN-0001` shows names. `/guide`: all stages done. | |
| 31 | Admin One | `/admin`: export backup. Clear site data. `/`: restore; sign in as Firm Admin A; open `DOC-0003`: fingerprint unchanged; `REC-0001` still verifies Valid. | |

---

## 9. Risks, decisions, changes, open questions

### 9.1 Top risks (highest first)

1. **The seal does not prove authorship in browser-local mode.** Anyone can post a record to `/api/v1/seal`. Mitigated by instance-tagged seals, "What this does not prove" on every verdict, server log lines, and fail-closed sealing on production without a real secret. Fixed only by T-095 (9.5).
2. **Data loss from browser eviction or clearing** (Safari can delete storage after 7 days without a visit). Mitigated by `storage.persist()`, "Never backed up" and low-storage warnings, pre-migration snapshots, backup and the landing restore note. Tell pilot users to export a backup after each session.
3. **UI volume in M2 and M3** (checklist editor, two workspaces) against an unknown submission date. Mitigated by the task split, the cut list (9.4) and the trigger in 9.6.
4. **The write path is the foundation** (singleton loader, revision guard, immer, error mapping). A bug here corrupts everything. Mitigated by M1-08/M1-09 integration tests on `fake-indexeddb`, the growing e2e, and the perf budget.
5. **Demo-environment failures**: plain-http LAN access (secure-context screen), missing `SEAL_SECRET` (dev warnings; production refuses to seal), popup blockers (synchronous open with download fallback). The deploy-readiness check (M4-13) and runbook (9.6) cover what the user must do.

Lower: whole-document writes slow past about 20k audit entries (measured by the perf test); PBKDF2 sign-in takes up to 1 s on slow laptops ("Checking passcode…"); cross-tab "changed in another tab" messages during multi-tab walks (intended).

### 9.2 Decisions made where the PM or reviews left it open

| Topic | Decision |
| --- | --- |
| Persistence | One versioned JSON document in IndexedDB + content-addressed bytes; zustand mirror; immer drafts; named pure commands with JSON inputs |
| IDs | Per-prefix monotonic counters, restored with backups; shown with the instance suffix outside their browser |
| Session | Per tab; `orgId` null until chosen |
| Quarter | Indian financial-year quarters |
| Set-up hours | On the test; a shared batch on a day is charged its members' maximum set-up |
| Per-firm cap | Counts placements |
| `asOf` for priority | Window closing date |
| Allocation trust | Computed by the browser and recomputed by the command; publish needs the latest run after the latest bump; anyone can re-check a published schedule |
| Queue names | Facility members, MoD oversight and platform admins see names; firms see "You" and global pseudonyms "Firm n" per window |
| Owner and restricted lines | Owner sees every line's files |
| Awaiting firm | Derived |
| Stages | Submit opens "when they apply"; approval opens "after you approve" and "before the trial"; first record opens "after the trial"; staff may open any stage early |
| Apply-stage responses after submit | Frozen except a line whose skip request was declined; requests are answered only in their thread |
| Firm requests display | Once, under "Asked by the facility" |
| Non-applicable lines | Collapsed list with each line's reason |
| Slot request uniqueness | One per (application, test, window) |
| Record creation | Required before-trial lines satisfied or skipped; proof ranges need a published placement |
| Lab trials | Record created from the approved application with a date entered by staff |
| Sealing without a real secret | Allowed locally with dev warnings; refused on Vercel production |
| Backup import with bad counters or iterations | Refused |
| Eligibility route | None; rulings are client-side and pure |
| Typography and shape | 15 px body, 16 px inputs, 14 px tables, radius 4/3/2 px, no shadows or gradients |
| Feedback | Inline status lines and alerts; no toasts |
| Hindi | Removed |
| Fonts | Self-hosted via `@fontsource` |
| Browser automation | None required; optional local headless walk |

### 9.3 Changes to tickets

| Ticket | Change |
| --- | --- |
| T-094 | Parked console code deleted (cannot build), recoverable from `f3b30d1`; routes redirect to `/later`. |
| T-026 | No v1 compatibility (only seeded records were v1). Canonical v2 adds names, result, criterion, application and firm IDs, file kind and side, signer account IDs, issuer and instance ID. |
| T-027 | Signature covers digest, key ID, time and instance; posted public keys ignored; dev key flagged; `outside_validity` and `bad_signature` statuses; production refuses to seal without a real secret. |
| T-020 | No set-up hours on the window (on tests); FY quarters. |
| T-021 | Server-side scheduler built in M1; per-firm cap counts placements. |
| T-022 | One request per (application, test, window). |
| T-023 | No server-only publish gate: the command recomputes the allocation; "Re-check this schedule" added. |
| T-019 | Stages tracked as `openedStages`; awaiting firm derived. |
| T-024 | All active facility members see names in their facility's queue; pseudonyms are global per window ("Firm 2" in the acceptance stays valid). |
| T-005 | Missing permission shows an in-place "No access" panel. |
| T-013 | Validity-check stage stored, not enforced. |
| T-014 | Owner layer engine-only. |
| T-030 | Page-level "No data yet" until a verified proof range exists; adds T-073 list, batching gain, requests after submission and time to decision. |
| T-031 | No eligibility API route. |
| T-086 (partial) | Generic "This data changed in another tab" message instead of a per-entity one. |
| T-092 | Node integration test through the dispatcher, fake IndexedDB and route handlers, grown per milestone, plus the manual script; no Playwright. |
| Pulled in | 1.2 list. |

### 9.4 Cut list if time runs short (in this order)

Rule queue preview (M4-07); storage estimate and low-storage banner; resubmission (keep rejection with reason); "Check a file against this record" on the record page (keep it on `/verify`); MoD panels 7 and 8. **Do not cut:** printable pack, backup/import, stale-write guard, access logging, queue redaction, registry verification, canonical-string seal check, allocation recompute, hygiene test, `/guide`, checklist export.

### 9.5 Pilot exit (recommendation; not built in P0)

Browser-local data cannot connect a facility in one city with firms in others. The pilot needs T-095, which this plan recommends moving to P1: Indian-hosted server (NIC Cloud or a MeitY-empanelled provider), server-side sessions and authentication, `POST /api/v1/command { name, input }` running the same `COMMANDS` against a database, files in object storage, seals issued only for records the server holds (which turns the seal into proof of provenance), IndexedDB kept as a cache. Because every write is already a named command with JSON input and every read is a view, this is a persistence swap, not a rewrite.

### 9.6 Delivery sequence and deploy runbook (for the user)

- Sequence: M1 → M2 → M3 → M4. Minimum demo for a facility officer: end of M3 (checklist, application, requests, approval). For judges and MoD: end of M4.
- Cut trigger (works without a date): when M3 starts, if less than 40% of the time to the submission remains, apply the cut list from the top until the estimate fits.
- Deploy runbook (the user runs it; the implementer never deploys): create a Vercel project for the Next app; set `SEAL_SECRET` (at least 32 random characters) for Production and Preview; deploy; check `/api/v1/health`, `/api/v1/key` (`dev: false`, `sealingEnabled: true`), that IndexedDB works and fonts load, and section 8 steps 1 to 4 in a fresh browser profile; retire any old deployment of the persona demo. Rehearse the full script once and keep the rehearsal backup privately as a recovery net; it is the owner's own working data and is never shipped, committed or presented as sample data. Record a short screen video of the walk for evaluators.

### 9.7 Post-prototype follow-ups (outside this build)

- Pitch page `index.html`: replace "with demo data" with the prototype's real status, add an "Open the prototype" link, mark the PostgreSQL/S3 stack "planned for the pilot", replace "auto-filled application packs" with "one profile, reused in every application". Owner decision; not part of this build.
- T-095 server persistence (9.5); Hindi for public pages with `next-intl`; blob garbage collection; CSV exports; key rotation UI.

### 9.8 Open questions (no task depends on the answers)

1. Seva Innovation Challenge submission date and demo format (live, video, hosted link).
2. Hosting: one domain for the pitch page and the app, or two projects.
3. Is a private rehearsal backup acceptable to the product owner as a demo-day safety net?
4. First pilot facility: a proof range (reserved windows) or a lab (dates agreed directly)?
5. From the brief: staged or all-at-once requirements in real facilities; who maintains checklists; whether a central owner wants one common list; who verifies registrations in production; which registries could verify Udyam, GST, CIN, DPIIT.

### 9.9 Not in scope

Server persistence and real auth (T-095); signed published schedules; Hindi; any shipped sample backup; buyer matching, QA inspection, order tracking; withdrawal, waitlist promotion, closures, carry-forward; charges, quotes, payments, refunds; disputes; notifications and SLA clocks; owner-layer checklist UI; MoD drill-down; Playwright; rate limiting on public routes; session timeout and lockout; observer sign-offs and dissent; blob garbage collection; editing `index.html`; deploying.
