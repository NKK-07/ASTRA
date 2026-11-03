# CEO / strategy review of `docs/plan.md` (P0 prototype slice)

Reviewed 3 Nov 2026 on branch `prototype/real-flow` (HEAD `f3b30d1`, plus untracked `docs/`, `index.html`, `assets/`, `vercel.json`).
Inputs read: `docs/plan.md` (all 1,615 lines), `docs/research-brief.md`, `docs/tickets.md`, `docs/workshop.md`, the current code (`lib/store.ts`, `lib/core/*`, `lib/server/*`, `app/api/v1/*`, `components/*`), `README.md`, `package.json`, `next.config.mjs`, `vercel.json` and the pitch page `index.html`.
Method: gstack `plan-ceo-review` (premise challenge, leverage map, dream state, alternatives, mode SELECTIVE EXPANSION, temporal interrogation, 11 review sections, registries). Non-interactive: every decision below was made by the reviewer and is marked **MECHANICAL** (one right answer) or **TASTE** (reasonable people differ; the product owner may overrule).

---

## 0. Verdict in one paragraph

The plan is unusually strong engineering: requirements as data, a clean pure-command core, honest prototype labels, append-only audit and bumps, a key-registry verify, and a 31-step acceptance script that creates every object through the UI. It builds the right *product*. It under-plans the *proof*: the three audiences (a facility officer, MoD, Seva judges) will meet this app on a URL, in a fresh browser, with minutes to spare, and the plan has no path that shows them the working flow in under 30 minutes, no deployment task, a pitch page that still says "with demo data", and a public seal endpoint that will put "Valid: signed by this platform" on anything anyone posts. None of these needs demo data to fix. With the 20 changes in section 14 (16 of them size S), P0 proves the idea to all three audiences. Without them, P0 risks being a correct app that nobody outside the builder ever sees working.

---

## 1. Pre-review system audit

| Check | Finding |
| --- | --- |
| History | Two commits (29 Oct 2026). No stashes. No TODO/FIXME in code. No CLAUDE.md, no TODOS.md, no design doc. |
| Current app | Next.js 14 persona demo: `lib/store.ts` (226 lines, zustand + localStorage, role switcher), seed data in `lib/data/`, 21 console pages, 780 lines of Hindi strings. Every page reads the persona store, so the plan's "delete and rebuild" is justified (section 3). |
| Server | `/api/v1/verify` trusts the public key sent inside the request (`verifyDigest(seal.digest, seal.signature, seal.publicKey)`), so a self-signed forgery verifies. The plan fixes this (key registry). `/api/v1/seal` signs any well-formed record from anyone; the plan keeps that (inherent to browser-local data) and only labels it on the record page. |
| Keys | Fallback secret `"astratest-bharat-demo-seal-v1"` is in the repo; every seal without `SEAL_SECRET` is forgeable. Plan flags `dev: true`. Good. |
| Deployment | `vercel.json` (static-site `cleanUrls` + asset headers) and `index.html` sit at the repo root beside the Next app. With the Next.js preset the root `index.html` is not served. The plan says "leave untouched" but never says where the pitch page and the app are each deployed. |
| Pitch page | `index.html` says "Clickable prototype done, with demo data; MVP in build", "One profile, auto-filled application packs", "QA verifies, no re-tests", spec "PostgreSQL and S3", and promises "reach a buyer" and a "M3 pilot at one DTIS facility". It has no link to the app. |

---

## 2. Step 0A: Premise challenge

### 2.1 Premise table (stated vs assumed)

| # | Premise | Stated by user / brief, or assumed by plan | Holds? | Why |
| --- | --- | --- | --- | --- |
| S1 | No demo data; the app starts empty | Stated | **Yes** | Correct for credibility with MoD; the plan enforces it with a hygiene test. |
| S2 | No demo profiles; every account is registered in the flow | Stated | **Yes** | Correct. The plan's bootstrap → register → verify chain satisfies it. |
| S3 | Real SOP formats are not public, so checklists are data | Stated | **Yes, strongest premise** | This is the product's core insight and the plan's best part (layers, conditions, stages, versions, requests). |
| S4 | Accounts and data are local to the browser (no backend yet) | Stated | **Yes for P0, time-bounded** | Not contradictory for a prototype. It is incompatible with a real multi-party pilot (a facility in Chandipur and 15 startups cannot share one browser). The plan must state the exit, not challenge the constraint. See change 3. |
| S5 | Light theme | Stated | Yes | Token set and contrast rules are concrete. |
| S6 | Keep SHA-256 in browser plus Ed25519 seal on the server | Stated | **Yes as a mechanism; the claim around it is partly wrong** | With S4, anyone can POST any record to `/api/v1/seal`. The seal proves "unchanged since sealing", never "this trial happened". The plan says so on the record page but the verdict text "signed by this platform" (plan 2.6) will be read by a third party as provenance. Internally inconsistent wording. See change 1. |
| S7 | Priority weights and batching key are ours, configurable | Stated | Yes | Versioned rule, "AstraTest defaults, not SOP". |
| S8 | Unclassified data only | Stated | Yes | Upload tick (T-087). |
| S9 | "Done means" acceptance list | Stated | Yes | Section 8 script covers every clause. |
| A1 | Judges and officers will run the flow themselves from an empty browser | Assumed | **Probably false** | 31 steps, 9 accounts, 6 forced passcode changes, two firms for the privacy check: 30 to 45 minutes for a practised tester. A judge gives 3 to 5. See change 2. |
| A2 | Parking buyer, QA and order tracking does not hurt the story | Assumed | **Partly false** | The brief's own product definition ends "and reach a buyer"; the challenge track is "testing, certification and prototype-to-procurement access"; the pitch says "reach a buyer". A minimal bridge exists already in the plan (sealed JSON + signed-out `/verify`) but is framed as a technical check, not as the hand-off. See change 5. |
| A3 | Server-computed allocation adds trust | Assumed (plan 3.6, M4-05) | **False in browser-local mode** | Inputs are built in the browser and the result is stored in the browser; the "server" gate adds a network dependency and a second code path, not trust. See change 10. |
| A4 | Per-browser monotonic IDs (`REC-0001`) are unique enough | Assumed (plan 2.2) | **False once records leave the browser** | Every fresh browser produces `APP-0001` and `REC-0001`. Exported sealed records from two browsers collide. See change 1. |
| A5 | Deployment "just works" | Assumed (no task) | Unverified | No task deploys, sets `SEAL_SECRET`, or smoke-tests IndexedDB on the real domain. See change 6. |
| A6 | Demos run on a secure origin | Assumed (unstated) | **Risky** | `crypto.subtle` is undefined on `http://192.168.x.x:3000`. A laptop-to-tablet demo over LAN breaks sign-up and hashing with no message. See change 7. |
| A7 | Removing Hindi is acceptable | Assumed (plan 6.3) | Yes, with note | Rationale is sound (all copy is rewritten). GIGW bilingual expectation is real for a government audience; record as a P1 item, not a P0 change. TASTE. |
| A8 | A solo builder finishes 53 tasks before the submission date | Assumed | Unknown | No date appears anywhere in the plan. See change 16. |
| A9 | Facility officers will type their checklist into the app | Assumed (brief open question) | Unknown | The plan supports it, but the work an officer does in a pilot conversation is trapped in one browser. See change 13. |

### 2.2 Internal contradictions found

1. **Seal wording vs honest limit.** Plan 2.6 says the seal "does not prove who entered it" but renders `valid` as "signed by this platform", and `/verify` (signed-out, third-party page) does not show the limit. Fix in change 1.
2. **Request lines vs frozen apply responses.** Plan 3.2 rule 3 puts request lines at "the earliest stage currently open" (which is `apply` after submit), and plan 3.4 freezes `apply`-stage responses after submit. Read literally, a firm cannot answer a request through its line. Plan 3.5 has `respondToRequest` on the thread, so the intent is clear, but an implementer will hit this. Also staff views read `bound.lines` only (M3-07), and requests raised after submit are not in `bound.lines`. Fix in change 9.
3. **Pitch page vs brief.** `index.html` says "with demo data"; the brief forbids demo data. The pitch page is outside the app, but judges read both. Fix in change 8.
4. **Script step 20** says "attach the MSDS from step 17 (upload again or pick)"; the step-17 file was a request response, not a profile document, so it cannot be picked. **Step 22** uses the sanction letter as milestone evidence, while the plan offers a `milestone_schedule` document type for exactly this. Fix in change 19.
5. **Layering.** Plan 2.7 says `lib/core` has "no Db knowledge", but M1-02 makes `lib/core/reference.ts` import `SchemeId` from `lib/domain/types.ts`. Harmless if types-only, but it inverts the stated direction. Fix in change 20.

Nothing in the user's premises is clearly wrong. S4 and S6 are correct constraints whose *claims* need honest framing.

### 2.3 What if we did nothing?

The current app is a persona demo with seeded data, a forgeable verify endpoint and invented "SOP §" labels. Shown to a defence facility officer, the first question ("where did these firms come from?") ends the conversation. The pain is real and the plan is the right response.

---

## 3. Step 0B: Existing-code leverage map

| Sub-problem | Existing code | Plan reuses? | Assessment |
| --- | --- | --- | --- |
| SHA-256 in browser | `lib/core/seal.ts` `sha256Hex` | Yes, moved to `lib/core/sha256.ts` | Right. |
| Ed25519 key from secret | `lib/server/keys.ts` | Yes, renamed, extended with registry | Right. |
| Seal / verify routes | `app/api/v1/seal`, `verify` | Rewritten as thin wrappers | Right; current verify is broken (trusts posted key). |
| Batching scheduler | `lib/core/scheduler.ts` (priority, batch key, with/without batching) | Rewritten in M4-01 with configurable weights, cap, per-test set-up | Right; current one hardcodes 40/30/20/10 and reads `SCHEMES` from the catalog. The **with-vs-without batching** comparison survives into `AllocationResult` but the plan never puts it on a screen (change 4). |
| Eligibility rules | `lib/core/eligibility.ts` (invented SOP refs, rupee estimates) | Rewritten from scratch | Right. |
| Store / persistence | `lib/store.ts` (localStorage, wipes on version bump, single overwritten query) | Replaced by IndexedDB document + commands | Right; refactoring would keep the persona shape. |
| UI kit and shell | `components/ui.tsx`, `Shell.tsx`, `app/globals.css` class names | Kept class vocabulary, rewritten tokens | Right; keeps layout knowledge, drops dark theme. |
| Record page | `components/RecordView.tsx` (hardcoded signers, tamper demo, file check) | Rewritten; keeps the tamper demo and "check a file" ideas | Right; the tamper demo is the best 20 seconds of any pitch. |
| Pitch page palette | `index.html` light "range-paper" palette | Adopted as app tokens | Right. |
| Printable pack | `app/(console)/apply/[id]` | Recreated as `/applications/[id]/print`, but first on the cut list | Disagree with the cut order (change 12). |
| Hindi | `lib/i18n-hi.ts` | Deleted | Accepted (TASTE, A7). |

Rebuild-over-refactor is justified: every kept page imports the persona store, seed or catalog.

---

## 4. Step 0C: Dream state

```
  CURRENT STATE                     THIS PLAN (P0)                        12-MONTH IDEAL
  ------------------------------    ----------------------------------    ------------------------------------
  Persona demo, seeded firms,       Empty browser-local app, real         Server-hosted (India) pilot at one
  dark theme, one overwritten       registrations, facility-defined       DTIS facility, 10-20 iDEX/TDF firms,
  query, forgeable verify,          checklists with versions, requests,   each on their own device; facilities
  invented SOP refs, fixed          tiers and access log, configurable    self-onboard and clone checklists by
  weights, MoD figures partly       rule, append-only bumps, sealed       owner body; sealed records verified
  fake                              records verified against a key        by DGQA and buyers by link; MoD sees
                                    registry, MoD aggregates from real    demand, turnaround, waiver value and
                                    data                                  batching gain per range per quarter
```

Direction: **toward** the ideal on domain model, rules-as-data, audit, privacy and sealing (all reusable server-side). **Neutral-to-away** on persistence and identity (browser-local is a dead end for a pilot). Changes 1, 3 and 13 keep the away-moving parts cheap to reverse.

**Dream-state delta after P0 + proposed changes:** domain, rules, permissions, views and commands carry over unchanged; persistence, auth and the seal's provenance are the remaining distance (T-095, now proposed as P1).

---

## 5. Step 0C-bis: Implementation alternatives

| | A. Plan as written (browser-local rebuild) | B. Minimal retrofit of `lib/store.ts` | C. Server-first now (Postgres + server auth) |
| --- | --- | --- | --- |
| Summary | Delete persona code; pure commands over one IndexedDB document; stateless server for seal/verify/allocate | Strip seed and role switcher, add sign-up and a checklist editor on the existing zustand/localStorage store | Same domain model, but commands run on the server against Postgres (Neon is available in this workspace), real sessions, files in object storage |
| Effort | L (53 tasks) | M | XL |
| Risk | Medium (UI volume in M2/M3) | High (localStorage ~5 MB cannot hold files; migration wipes data; persona shape everywhere) | High (deadline; hosting, auth, file storage) |
| Pros | Meets every stated constraint; runs offline; zero hosting; clean seam to C | Smallest diff | Enables a real pilot; seals can prove provenance; two browsers see one record |
| Cons | Single-browser; seal proves integrity only; judges must self-drive | Cannot meet T-003 (files, safe migration); rebuild needed anyway | **Violates the user's explicit constraint** "no backend yet"; delays the challenge build |
| Reuses | `lib/core`, server keys, CSS vocabulary | Most of the current code | Everything in A |

**Recommendation: A, plus the seam in change 3** (command registry, JSON inputs) so that C becomes a persistence swap rather than a rewrite. MECHANICAL: C is ruled out by the user's constraint; B cannot meet T-003. Completeness: A 8/10 with changes, B 4/10, C 9/10 but out of bounds.

---

## 6. Step 0D: Mode SELECTIVE EXPANSION

### 6.1 Hold-scope analysis

- **Complexity check.** The plan touches far more than 8 files and introduces many modules. That is justified: it is a rebuild with a written module map (2.7), and each module is small and pure. No challenge.
- **Minimum set that achieves the stated goal.** Everything in M1 to M4 maps to a "Done means" clause or a brief decision, except the items in 6.3 (over-built).

### 6.2 Expansion scan (candidates, decided below)

- **10x version:** "the verifiable range". Every published schedule and every sealed record is checkable by anyone from a link or file: re-run the allocation from frozen inputs and get the same schedule; open a record and see exactly what was proven. Fairness and evidence become things a firm, a QA body and MoD can check themselves, not claims. Most of the machinery is already in the plan (deterministic pure scheduler, frozen inputs, canonical records). Changes 5 and 10 get 80% of this for S effort.
- **Platform potential:** the checklist definition as a portable artefact (change 13) is the seed of T-044 clone and of an owner-body common list (brief open question 3).
- **Delight items (each under an hour with CC):** batching-gain line on the window page (change 4); "Re-check this schedule" (change 10); `/verify` showing what was sealed plus "check a file" (change 5); a `/guide` progress page (change 2); MoD "requests raised after submit" panel, which tells you whether facility checklists are complete (change 14); "Open the prototype" button on the pitch page (change 8).

### 6.3 What is over-built for a prototype

| Item | Plan ref | Call | Decision |
| --- | --- | --- | --- |
| Server-required allocation before publish, plus `client_preview` fallback path and banner | 3.6, M4-05 | Adds a network failure mode and a second code path; adds no trust (A3) | Simplify (change 10). TASTE |
| Recreated `/api/v1/eligibility` route | M3-08, 2.6 | No screen calls it; rulings are computed client-side by the same pure function | Do not recreate (change 11). MECHANICAL |
| Key-registry env parser for retired keys (returns `[]`) | 2.6 | Tiny, tested, prevents a migration later | Keep |
| Pre-migration snapshots (keep 3) with `SCHEMA_VERSION = 1` | 2.2 | Cheap insurance against wiping real registrations | Keep |
| Custom facility roles | 4.1, 5.5 | Consistent with "data not code"; real facilities have role names we do not know | Keep |
| Kleene three-valued conditions, depth 4 | 3.1 | Pure, tested, needed for "unknown until the firm answers" | Keep |
| Queue preview on the rule page | M4-02 | Nice, not needed to prove fairness | Cut first (agree with plan 9.4) |

### 6.4 What is missing (ranked)

1. A way for a judge or officer to see the flow working without 45 minutes of self-driving (change 2) and a deployed, smoke-tested URL (change 6).
2. Honest seal semantics for third parties, and record identity that survives leaving the browser (change 1).
3. An explicit pilot exit from browser-local (change 3).
4. The pitch's core claim, batching gain, on a screen (change 4).
5. The procurement/QA hand-off framed as a feature (change 5).
6. Pitch page brought in line with the build (change 8).
7. Named failure handling for the browser-only error classes (change 7).
8. A delivery calendar against the challenge date (change 16).

### 6.5 Cherry-pick decisions (made by the reviewer, non-interactive)

| # | Expansion | Effort | Decision | Why |
| --- | --- | --- | --- | --- |
| E1 | `/guide` progress page from real data | M (CC: S) | **Accepted** (change 2) | Directly answers A1 for all three audiences, no demo data. TASTE |
| E2 | Batching gain on window page and MoD view | S | **Accepted** (change 4) | It is the pitch's headline; data already computed. MECHANICAL |
| E3 | `/verify` shows record contents, framed as QA/buyer hand-off | S | **Accepted** (change 5) | Covers the challenge's procurement leg minimally. TASTE |
| E4 | "Re-check this schedule" (deterministic re-run) | S | **Accepted** (change 10) | Fairness you can check; replaces a server gate that adds nothing. TASTE |
| E5 | Checklist definition export/import + print | S to M | **Accepted** (change 13) | Keeps the officer's own checklist work; seed of T-044. TASTE |
| E6 | MoD learning panels (requests after submit; time to decision) | S | **Accepted** (change 14) | Answers the brief's open questions with real data. TASTE |
| E7 | Automated browser walk with existing gstack browse/qa tooling | S to M | **Accepted** (change 18) | 31 manual steps per milestone will not be repeated; no new npm dependency. TASTE |
| E8 | Hindi for the public landing page only | S | **Deferred (P1)** | Copy is still moving; do it once with `next-intl` (plan 6.3). TASTE |
| E9 | Signed published schedules (server signature over proposal) | S | **Skipped** | Same oracle problem as seals in browser-local mode; E4 gives the real value (reproducibility). TASTE |
| E10 | Server persistence now (approach C) | XL | **Skipped for P0** | User constraint. Proposed as P1 with a seam (change 3). MECHANICAL |

---

## 7. Step 0E: Temporal interrogation

| When | Decision the implementer needs now | Resolution |
| --- | --- | --- |
| Hour 1 (foundations) | Is `dispatch` called with a function or a name? Can inputs contain `File`, `Blob`, `Date`? | Name + JSON-only input (change 3). A `File` in the Db would also throw `DataCloneError` in `structuredClone`. |
| Hour 1 | Where do `SchemeId`, `FirmType`, `FacilityKind` live? | In `lib/core/reference.ts`; `lib/domain/types.ts` re-exports (change 20). |
| Hour 1 | What is the record's identity outside this browser? | `db.meta.instanceId` (random UUID created in `emptyDb`) included in canonical v2 (change 1). |
| Hours 2-3 (core logic) | How is a request answered after submit if apply-stage responses are frozen? | Only through the thread; request lines always render under "Needed now"; staff views list `docRequests`, not `bound.lines`, for requests (change 9). |
| Hours 2-3 | Does publish need a server proposal? | No; local pure `allocate()` plus re-check (change 10). |
| Hours 4-5 (integration) | `openFile` dispatches `logFileAccess` and then opens a tab; after `await`, `window.open` is blocked by popup blockers. | Open the tab synchronously in the click handler, then navigate it; or use a download link (change 7). |
| Hours 4-5 | What if the page is on `http://<LAN IP>`? | `DbGate` refuses with a clear screen when `!window.isSecureContext` (change 7). |
| Hours 4-5 | Which URL do judges get, and where does the pitch page live? | Decided in change 6. |
| Hour 6+ (polish/tests) | Who re-runs the 31-step walk after every fix? | Automated headless walk (change 18). |
| Hour 6+ | What happens on a phone or tablet at a range? | Minimum responsive rules (change 17). |

Effort scale note: human-team hours above compress roughly 10x with Claude Code; the decisions are the same.

---

## 8. Does P0 prove the idea?

| Audience | What they must believe | P0 as written | P0 with proposed changes |
| --- | --- | --- | --- |
| **Facility officer** (DTIS/DRDO range or lab) | "My own forms and stages fit without code; my staff see only what they should; nothing moves the goalposts; I can still put it on the file." | **Mostly yes.** Checklist builder with conditions, stages, role-restricted lines, versions, free-form requests, staff roles and access log are exactly the right demo. Gaps: the printable pack is the first thing cut; the officer's checklist work cannot leave the PO's browser; the honest answer to "can my team use this across our computers?" is "not yet", with no stated path. | **Yes**, with change 12 (keep print pack), change 13 (export/print checklist), change 3 (pilot exit stated). |
| **MoD / DDP** | "Demand against the reserved 3 days is visible and real; allocation is fair and explainable; bumps leave a trail; ranges without windows are flagged." | **Mostly yes.** Real aggregates, unmet demand, bumps with reasons, rule versions, the T-073 list. Gaps: the batching gain (the efficiency argument for "same 3 days, more firms") is computed but never shown; no turnaround figure, which is MoD's second need in the workshop. | **Yes**, with changes 4 and 14. |
| **Seva judges** | "It works end to end, it is honest, and it covers testing, certification and the path to procurement." | **At risk.** The flow works, but only after 45 minutes of self-driving in a fresh browser; there is no deployment task; the pitch page contradicts the app; the procurement leg is invisible; "Valid: signed by this platform" can be minted by anyone with `curl`. | **Yes**, with changes 1, 2, 5, 6, 8. |

---

## 9. The 6-month regret scenario (May 2027)

The Seva jury likes the deck. A DTIS facility officer, impressed by the checklist builder, says: "Run it next quarter with our iDEX cohort." Then:

1. **The pilot needs a backend nobody planned.** Browser-local data cannot connect an officer in one city with 15 startups in others. T-095 is a P2 "L" ticket; the pilot waits while persistence and auth are written from scratch, under a three-month promise already on the pitch page.
2. **A forged seal surfaces.** A firm posts a record ("Static firing: Passed at Proof Range A") straight to the public `/api/v1/seal`, exports it, and shows a buyer a page that says "Valid: signed by this platform". When the officer asks "can a firm fake this?", the honest answer is yes. Credibility with MoD is gone.
3. **The officer's checklist is lost.** The lines typed in with the officer during the first meeting lived in one laptop's IndexedDB, cleared by a browser update or Safari's 7-day eviction. It has to be rebuilt from memory.
4. **The judges never saw it work.** Most stopped at "Set up the platform (first admin)" in their own browser and scored the video, if there was one.
5. **Two exported records called `REC-0001`** from two different demo browsers confuse the first QA reviewer who sees both.

Each one is prevented by an S-sized change: 3 (seam + pilot exit), 1 (honest seal + instance identity), 13 (checklist export), 2 and 6 (guide + deployed, rehearsed URL), 1 again (instance ID).

---

## 10. Review sections

### Section 1: Architecture

```
  Browser tab (secure context required)                         Next.js server (stateless)
  ┌──────────────────────────────────────────────────────┐      ┌─────────────────────────────────┐
  │ pages ──read──▶ views (pure) ──▶ Db mirror (zustand)  │      │ /api/v1/seal    sign payload v2 │
  │   │                                    ▲              │      │   + log {recordId, instanceId,  │
  │   └─write─▶ dispatch(NAME, jsonInput) ─┤ [change 3]   │ POST │      digest, keyId}  [change 1] │
  │              │  COMMANDS[NAME](draft, ctx, input)     │─────▶│ /api/v1/verify  registry only   │
  │              ├─ IDB write (rev check) ──▶ meta/"db"   │      │ /api/v1/key     registry list   │
  │              ├─ zustand set                           │      │ /api/v1/allocate (API only;     │
  │              └─ BroadcastChannel "db-changed"         │      │   UI runs pure allocate locally)│
  │ blobs: IDB "blobs" keyed by sha256                    │      │   [change 10]                   │
  │ meta.instanceId (UUID)  [change 1]                    │      │ /api/v1/health                  │
  │ /guide reads views only [change 2]                    │      │ (no /eligibility) [change 11]   │
  └──────────────────────────────────────────────────────┘      └─────────────────────────────────┘
        later (T-095): same COMMANDS run server-side behind POST /api/v1/command; IDB becomes a cache
```

Findings:
- **1.1 Seal provenance (High).** Architecture makes the seal an open signing service. Accepting that for P0 is fine only if every surface that shows a verdict says what it means, and the payload says "prototype" and which instance sealed it. Change 1. MECHANICAL.
- **1.2 Seam to server (Medium).** Commands are pure but dispatched by reference; inputs are not constrained to JSON. Change 3. MECHANICAL.
- **1.3 Allocation trust model (Low/Medium).** Server-required publish adds a failure mode without trust. Change 10. TASTE.
- **1.4 Single points of failure.** One IndexedDB document per browser (accepted; backup mitigates); the seal route (no seal if the server is down; the record stays unsealed with a visible error, acceptable); `SEAL_SECRET` (dev flag mitigates).
- **1.5 Scaling.** Whole-document clone per write is fine to a few MB (plan 9.1 risk 4). No change.
- **1.6 Rollback.** Vercel instant rollback; an older build meeting a newer `schemaVersion` shows "saved by a newer version" and does not write (plan 2.2 step 4). Good.

### Section 2: Error & Rescue Map

See the registry in section 12. Gaps: `QuotaExceededError` on writes and blob puts, `DataCloneError`, insecure context (`crypto.subtle` undefined), popup blocked after `await`, blob missing after a partial import, `BroadcastChannel` missing (older Safari), seal digest mismatch on the client, non-`DomainError` exceptions reaching a form that only renders `DomainError.message`. Change 7. MECHANICAL.

### Section 3: Security and threat model

| Threat | Likelihood | Impact | Plan mitigates? | Change |
| --- | --- | --- | --- | --- |
| Anyone mints a "valid" seal via public `/api/v1/seal` | High (one `curl`) | High (credibility with MoD, buyers) | Partly (label on record page only) | 1 |
| Cross-browser record ID collision passes as the same record | Medium | Medium | No | 1 |
| Uploaded HTML/SVG opened via `blob:` URL runs script in the app origin and can read IndexedDB and dispatch commands | Low in P0 (same browser), High once server-backed | High | No | 7 |
| Backup file contains every passcode hash and every file; shared by email | Medium | Medium (8-character passcodes crack offline) | Partly (banner says do not use real passcodes) | 15 |
| Whoever opens the public URL in a fresh browser becomes "platform admin (MoD)" | Certain | Low (local), but confusing to a judge reading "MoD" | No explicit copy | 15 |
| Forged self-signed seal | Was High | High | **Yes** (registry-only verify) | none |
| Development key in repo | High if `SEAL_SECRET` unset | High | **Yes** (dev flag) + change 6 sets the secret | 6 |
| Privacy by interface only (DevTools reads all) | Certain | Medium | **Yes** (footer label) | none |
| Validation of posted records/inputs | | | **Yes** (strict parsers, max 500 requests) | none |
| New dependencies (`idb`, `@fontsource/*`, `fake-indexeddb`) | Low | Low | Widely used, pinned majors | none |

### Section 4: Data flow and interaction edge cases

Seal flow with shadow paths:

```
  record (browser) ─▶ canonicalV2 + instanceId ─▶ POST /seal ─▶ sign payload ─▶ client checks digest ─▶ dispatch sealRecord
        │                     │                       │               │                   │                      │
   [no result /           [file list empty →      [offline /      [dev key →         [mismatch → refuse,    [StaleError → reload,
    missing sign-off →     refuse, list missing]   500 → error     dev:true warning]   "server and browser    repeat; seal kept in
    button disabled                                banner, record                       disagree" error]       memory, not lost]
    with reasons]                                  stays unsealed]
```

| Interaction | Edge case | Handled? | Fix |
| --- | --- | --- | --- |
| Any form submit | Double click | Partly (promise queue serialises; second may duplicate a create) | Disable button while the dispatch is pending (change 7) |
| Open a firm file | Popup blocked after `await` | **No** | Change 7 |
| Open a file | Blob missing (imported backup without bytes, or eviction of blobs) | **No** | Change 7 |
| Upload | Quota exceeded | **No** | Change 7 |
| Request answered after submit | Frozen apply responses vs request line | Ambiguous | Change 9 |
| Two tabs | Stale write | Yes (rev check) | none |
| Window page | Zero requests / allocation not run | Yes (empty states) | none |
| Audit | Thousands of entries | Yes (pagination 100) | none |
| Sign-in | 600k PBKDF2 on a slow laptop | Yes ("Checking…") | none |
| Fresh browser after eviction | Looks like a brand-new install, silently | **No** | Landing copy: "Expected data here? Restore your latest backup." (change 7) |

### Section 5: Code quality

- Module plan is clear and DRY (one merge engine reused by firm, staff and preview; one `ChecklistView`).
- **5.1** Layering inversion `core → domain` (change 20). MECHANICAL.
- **5.2** The hygiene test's banned list (`PEOPLE`, `FIRMS`, `FACILITIES`) must be case-sensitive whole-word matches or it will flag ordinary copy and identifiers such as `FACILITIES_PAGE`. Note for the implementer; no plan change needed beyond saying "case-sensitive, word-bounded" in M1-14 (folded into change 7's edit list).
- **5.3** Views returning new objects from zustand selectors will re-render every subscriber on every dispatch; use `useDb(select, shallow)` or memoised views. Implementation note, not a plan change.
- Over-engineering: see 6.3. Under-engineering: browser error classes (section 2).

### Section 6: Tests

```
  NEW UX FLOWS: bootstrap, sign-in/out, forced passcode change, org switch, firm/facility registration,
                verification, staff + RA appointment, tests, checklist build/publish/preview, firm profile,
                directory, application wizard + workspace, requests, decision, access log, rule edit,
                windows, slot request, allocation/bump/publish, record/result/sign/seal/verify, /verify,
                MoD view, backup export/import, [/guide, checklist export/import, schedule re-check]
  NEW DATA FLOWS: dispatch→IDB→broadcast; file→hash→blob; seal; verify; allocate; backup round trip
  NEW ERROR PATHS: see section 12
```

- Command-level E2E (M4-11) is the right backbone and the pyramid is healthy (many pure unit tests, one E2E).
- **Gap:** nothing exercises the UI between milestones except a 31-step manual walk. Change 18 (headless walk with the gstack browse/qa tooling already installed, no new dependency).
- **Gap:** no test that command inputs are JSON-serialisable (change 3), no test for instance ID in canonical v2 (change 1), no test for batching-gain numbers on the MoD view (change 4), no test for schedule re-check (change 10).
- Hostile-QA test to add: sealed JSON from browser A verifies on browser B and shows A's instance; a record posted directly to `/api/v1/seal` (not via the app) still verifies "valid" and the verdict text says "contents not checked by the platform" (documents the limit as a test).
- Flakiness: tests inject `now`; `todayIST()` must be injectable too.

### Section 7: Performance

No blocking issues. Slow paths: PBKDF2 sign-in (0.3 to 1 s, labelled); backup export base64 of all blobs (a 25 MB file becomes ~34 MB of JSON in memory; acceptable for a prototype, note in the export dialog); whole-document clone (fine at prototype scale). No change.

### Section 8: Observability and debuggability

Browser-local means there are no logs when a judge's browser breaks.
- **8.1** `/admin` "Export diagnostics" (schema version, rev, collection counts, storage estimate, user agent, last 50 errors with codes and command names, no personal data). Change 7. MECHANICAL.
- **8.2** Server routes log one structured line per seal and verify (`recordId`, `instanceId`, `keyId`, `digest`, `status`). This is the only server-side evidence of what the prototype sealed, and the only way to notice oracle abuse. Change 1. MECHANICAL.

### Section 9: Deployment and rollout

- **9.1** No task deploys the app, sets `SEAL_SECRET`, or smoke-tests on the real domain. Change 6. MECHANICAL.
- **9.2** Deploy topology is undecided: root `index.html` + `vercel.json` (static) next to a Next.js app. Decide: two Vercel projects from the same repo (pitch: static, root = repo with framework "Other"; app: Next.js) or move the pitch page into `public/pitch/`. Recommendation: two projects, documented in README, because it leaves the user's pitch files where they are. Change 6. TASTE.
- **9.3** Deploy a preview at the end of every milestone so that if time runs out there is always a working URL. Change 6/16.
- **9.4** The old deployment (if live) serves the persona demo and the public demo key; replace it, do not leave both live.
- Rollback: Vercel instant rollback plus the "newer schema" guard. Adequate.

### Section 10: Long-term trajectory

- Reversibility **4/5**: domain, commands, views and `lib/core` move server-side unchanged; IndexedDB layer becomes a cache or is dropped.
- Debt introduced: browser-local identity (by constraint), per-browser IDs (change 1 mitigates), seal provenance gap (change 1 labels it; T-095 fixes it).
- Path dependency: commands dispatched by reference would make T-095 a refactor of every caller; change 3 removes that.
- Phase 2 (pilot) needs: T-095 server persistence and auth (propose P1), T-050 withdrawal, T-055 waitlist promotion, T-070 notifications, T-044 clone checklist (change 13 seeds it), T-079 turnaround (change 14 seeds it).
- Knowledge: the plan is self-contained and readable by a new engineer; the review adds no doc burden beyond two short sections (pilot exit, calendar).

### Section 11: Design and UX

```
  [/ empty] ─set up─▶ [/setup] ─▶ [/admin next steps] ─▶ … ─▶ [/guide: stage 1..10 done/next, who acts]
      │                                                          ▲            (readable signed out)
      └─(admin exists)─▶ [Sign in | Register firm | Register facility | Verify a record | Walk-through guide]
  firm: /firm ─▶ /facilities ─▶ /applications/new ─▶ /applications/[id] (needed now / upcoming / requests) ─▶ /windows/[id] ─▶ /records/[id]
  facility: /facility ─▶ tests ─▶ checklist (preview as firm, export/print) ─▶ staff ─▶ inbox ─▶ review/decide ─▶ records
  MoD: /ministry (demand, batching gain, schemes, statuses, bumps, sealed, no-window ranges, requests-after-submit, time to decision)
```

- Empty states are specified page by page; this is rare and excellent.
- **11.1** No responsive intention at all (range staff and officers will open this on tablets and phones). Change 17. MECHANICAL.
- **11.2** First screen for each audience: facility owner lands on "Next steps" (good); judges have no first screen that explains the whole journey (change 2).
- **11.3** Interaction state coverage: loading and empty are specified; error states for the browser classes are not (change 7); partial state for "allocation proposed but out of date" is specified (good).
- Recommend running `/plan-design-review` on sections 6.1 and 6.2 of the plan before M2 UI work.

---

## 11. NOT in scope (considered, deferred, with reason)

| Item | Reason |
| --- | --- |
| Server persistence and real auth (T-095) | User constraint for P0. Proposed to move from P2 to P1 with a written pilot exit (change 3). |
| Signed published schedules | Same oracle limit as seals in browser-local mode; deterministic re-check gives the value (E9). |
| Hindi interface | Copy still moving; add with `next-intl` once stable (E8, P1). |
| Shipping a pre-made backup as a "sample" | Would be demo data by another name; violates S1/S2. The PO's own rehearsal backup is a private safety net only (change 6). |
| Buyer matching, QA inspection workflow, order tracker | Parked per plan; change 5 covers the hand-off minimally with real sealed records. |
| Withdrawal, waitlist promotion, closures, carry-forward | First P1 block (tickets). |
| Charges, quotes, payment proof | SOP formula unknown; `payment` line type exists. |
| Disputes and conciliation | Process and conciliator unknown in the SOP. |
| Notifications, SLA clocks | Need volume; change 14 adds only measurement from timestamps. |
| Owner-layer checklist UI | Engine only (plan); change 13's export/import is the stepping stone. |
| Queue preview on the rule page | Cut first (agree with plan 9.4). |
| Playwright as a new dependency | Use the existing gstack headless tooling instead (change 18). |

## 12. What already exists (and reuse)

| Existing | Reused by plan | Note |
| --- | --- | --- |
| `sha256Hex`, canonical record idea, tamper demo, file check (`lib/core/seal.ts`, `components/RecordView.tsx`) | Yes | Extend canonical v2 with `instanceId` and `issuer` (change 1). |
| Ed25519 key derivation (`lib/server/keys.ts`) | Yes | Registry wraps it. |
| Scheduler with/without batching (`lib/core/scheduler.ts`) | Rewritten; result keeps both counts | Surface them (change 4). |
| Strict record parser (`lib/server/validate.ts`) | Rewritten | Good. |
| CSS layout vocabulary, pitch palette | Yes | |
| Printable pack (`app/(console)/apply/[id]`) | Recreated but first cut | Keep it (change 12). |
| Security headers (`next.config.mjs`) | Kept, plus redirects | Add `Content-Security-Policy` later with T-095. |
| Pitch page (`index.html`) | Untouched | Sync copy and link (change 8). |

---

## 13. Registries

### 13.1 Error & Rescue Registry

| Codepath | What can go wrong | Error class | Rescued in plan? | Rescue action (proposed where gap) | User sees |
| --- | --- | --- | --- | --- | --- |
| `DbGate` start | Not a secure origin | `TypeError` (`crypto.subtle` undefined) | **N ← GAP** | Check `isSecureContext` first; refuse | "Open this prototype on https or localhost. This browser blocks the encryption it needs on plain http." |
| `loadDb` | IndexedDB blocked (private mode, policy) | `InvalidStateError` / `UnknownError` | Y | Storage-unavailable screen | Plan copy (6.1) |
| `loadDb` | Newer schema | (check) | Y | Refuse to write | Plan copy |
| `loadDb` | Migration throws | any | Y | Abort txn, download raw | Plan copy |
| `dispatch` | Business rule | `DomainError` | Y | Inline message | `error.message` |
| `dispatch` | Other tab wrote | `StaleError` | Y | Reload, ask to repeat | Plan copy |
| `dispatch` | Disk full | `QuotaExceededError` | **N ← GAP** | Abort, keep memory state unchanged, banner | "This browser is out of storage for the prototype. Export a backup, free space, then retry." |
| `dispatch` | Non-cloneable value in input/draft | `DataCloneError` | **N ← GAP** | JSON-only inputs (change 3) + global error banner | "Something went wrong saving this change (code DATA_CLONE). Nothing was saved." |
| `dispatch` | IDB transaction closed by an `await` inside it | `TransactionInactiveError` | **N ← GAP** | Rule: no `await` of non-IDB promises inside the write txn; test it | Generic banner with code |
| `dispatch` | Any other exception | `Error` | **N ← GAP** | Global error boundary + banner; record in diagnostics | "Unexpected error (code …). Nothing was saved." |
| `putBytes` | Disk full | `QuotaExceededError` | **N ← GAP** | Refuse the file | "Not enough browser storage for this file." |
| `hashFile` | File unreadable (moved, permission) | `NotReadableError` | **N ← GAP** | Skip that file | "Could not read {name}. Choose it again." |
| `hashFile` | Too large | (check) | Y | Refuse | Plan copy (25 MB) |
| `openFile` | Popup blocked after `await` | none (null window) | **N ← GAP** | Open tab synchronously, then navigate; fallback download | File opens, or "Your browser blocked the new tab; the file was downloaded instead." |
| `openFile` | Bytes missing | (null from `getBytes`) | **N ← GAP** | Show reason | "The file's bytes are not in this browser. Restore the backup that contains them." |
| `openFile` | Active content (HTML/SVG) | XSS | **N ← GAP** | Inline only PDF/PNG/JPEG/TXT; force download otherwise | Download prompt |
| BroadcastChannel | Not supported | `ReferenceError` | **N ← GAP** | Feature-detect; rev check still protects | Nothing (stale writes still refused) |
| `api.seal` | Offline / 5xx | `TypeError` (fetch) / HTTP | Partly | Error banner; record stays unsealed | "Sealing needs the server. Nothing changed; try again." |
| `api.seal` | Digest mismatch | (check) | Partly (check exists, copy missing) | Refuse | "Server and browser computed different digests; not sealed." |
| `api.verify` | Offline | `TypeError` | **N ← GAP** | Banner, do not append a verification | "Verification needs the server; try again." |
| `api.allocate` | Offline | `TypeError` | Y (client preview) | Replaced by local compute (change 10) | n/a |
| `importBackup` | Bad JSON / wrong format / hash mismatch / migration error / quota | `SyntaxError` / check / check / any / `QuotaExceededError` | Y except quota | Refuse whole import | Specific message per class |
| `hashPasscode` | Very slow device | none | Y | "Checking…" | Spinner |

### 13.2 Failure Modes Registry

| Codepath | Failure mode | Rescued? | Test? | User sees? | Logged? |
| --- | --- | --- | --- | --- | --- |
| `/api/v1/seal` | Anyone mints a valid seal for an invented trial | N (by design) | N | **Silent: "Valid, signed by this platform"** | N | **CRITICAL GAP** → change 1 |
| Exported record | Two browsers both issue `REC-0001` | N | N | **Silent confusion** | N | **CRITICAL GAP** → change 1 |
| `DbGate` | Plain-http LAN demo | N | N | **Broken page, no message** | N | **CRITICAL GAP** → change 7 |
| `dispatch` | Quota exceeded / unknown error | N | N | **Silent or unhandled rejection** | N | **CRITICAL GAP** → change 7 |
| `openFile` | Popup blocked after access log | N | N | **Silent (access logged, nothing opens)** | access event only | **CRITICAL GAP** → change 7 |
| Browser eviction | All data gone after 7 days (Safari) | Partly (persist + backup nag) | N | Looks like a fresh install | N | Gap → landing copy (change 7) |
| Request lines after submit | Firm cannot answer through the line | Ambiguous | N | Disabled control | n/a | Gap → change 9 |
| Demo day | URL not deployed / `SEAL_SECRET` unset | N | N | Dev-key warning on every record | N | Gap → change 6 |
| Allocation | Server unreachable on demo day | Y (preview, but cannot publish) | Y | Banner | N | Removed by change 10 |
| Two tabs | Stale write | Y | Y | Message | N | OK |
| Migration | Bad migration | Y | Y | Upgrade-failed screen | N | OK |
| Backup | Corrupt blob | Y | Y | Import refused | N | OK |
| Verify | Forged key / tampered | Y | Y | Specific status | after change 1 | OK |

Critical gaps: **5** (all closed by changes 1 and 7).

---

## 14. PROPOSED PLAN CHANGES (ranked)

Effort: S = under a day for a human (under an hour with CC), M = 2 to 4 days (a few hours with CC).

| # | Change | Touches | Why | Effort | Type |
| --- | --- | --- | --- | --- | --- |
| **1** | **Honest seal semantics and record identity.** Add `db.meta.instanceId` (random UUID created in `emptyDb`). Canonical v2 gains `instanceId` and `issuer: "AstraTest Bharat prototype"`; seal payload becomes `astratest-seal-v2\n{digest}\n{keyId}\n{signedAt}\n{instanceId}`. Exported JSON carries `prototype: true`. Verdict copy everywhere, **including `/verify`**: "Valid: unchanged since it was sealed by the AstraTest Bharat prototype (instance {first 8 chars}). The prototype does not check who entered the contents or sign-offs." Record IDs are displayed as `REC-0001 · {instance short}` on record, print and verify pages. `/api/v1/seal` and `/verify` log one structured line per call. Add tests: cross-instance verify shows the other instance; a record posted directly to `/seal` verifies with the limit text. | M1-05 (`emptyDb`), 2.6, 3.7 (`canonicalV2`), M4-09, `tests/seal.test.ts` | Closes two critical gaps; makes the strongest feature safe to show MoD and buyers; costs one field and copy. | S | MECHANICAL |
| **2** | **Walk-through guide `/guide` from real data.** A public page (readable signed out) listing the ten "Done means" stages (platform set up, oversight account, facility registered and verified, staff and confirmed RA, tests and published checklist, firm verified with a product, application submitted, request raised and answered, approved, window published, record sealed and verified, MoD shows demand). Each stage shows done / next, who must act next by role and real registered name, and a link. Linked from `/` and the rail footer. Creates no data. Add M2-15 (stages 1 to 6) and extend in M3-12 and M4-15. | New `app/(public)/guide/page.tsx`, `lib/domain/views/guide.ts`, `tests/guide.test.ts`; 6.1 route table; M2/M3/M4 task lists | Judges and officers cannot self-drive 31 steps; this turns the acceptance script into a product feature without demo data. | M (CC: S) | TASTE |
| **3** | **Server seam and pilot exit.** `dispatch(name, input)` over a `COMMANDS` registry; inputs must be JSON (test: every command test round-trips its input through `JSON.stringify`/`parse`); `Ctx` built by an adapter (session now, server auth later). Add plan section 9.5 "Pilot exit": T-095 moves to P1; one page naming hosting (India), server auth, `POST /api/v1/command` running the same commands, files to object storage, IndexedDB as cache. | 2.4, M1-07, M1-08, all command call sites, 9.3, `tickets.md` T-095 priority | Prevents regret 1: the pilot becomes a persistence swap, not a rewrite. | S | MECHANICAL |
| **4** | **Show the batching gain.** `/windows/[id]` header after each proposal: "This schedule fits {withBatching} trials; {withoutBatching} would fit if every trial needed its own set-up." MoD panel 1 adds "Added by batching" per range and in total. Test in `tests/ministry.test.ts` and `tests/scheduler.test.ts`. | M4-05, M4-10, M4-13 | It is the pitch's headline claim ("Same three days. More firms through the gate.") and the data is already computed. | S | MECHANICAL |
| **5** | **`/verify` shows what was proven; frame export as the QA/buyer hand-off.** After verifying an uploaded file, show the canonical contents (facility, test, date, outcome, acceptance criterion, sign-offs with roles and names, files with sizes and hashes, instance) and "Check a file against this record". Rename the export button "Download sealed record to share with a QA body or buyer". | M4-09, 6.1 `/verify` row, M4-07 | Covers the challenge's certification/procurement leg with real records only. | S | TASTE |
| **6** | **Deployment, smoke test and demo runbook.** New M4-16 and a convention in section 7: deploy a Vercel preview at the end of every milestone. Decide topology: two Vercel projects from this repo (pitch: static, framework "Other"; app: Next.js), documented in README. Set `SEAL_SECRET` (production and preview). Smoke checklist on the deployed URL: `/api/v1/health`, `/api/v1/key` returns `dev: false`, IndexedDB works, fonts load, plan section 8 steps 1 to 4. Runbook: fresh browser profile, full rehearsal, export the rehearsal backup and keep it privately outside the repo as a recovery net (never presented as sample data), record a 3-minute screen video for judges. Retire the old persona deployment. | Section 7 conventions, new M4-16, `README.md` (M4-14), 9.1 risk list | No working URL means no proof; the dev-key warning on every record is the default without it. | S | MECHANICAL |
| **7** | **Browser failure handling.** (a) `DbGate` refuses on `!isSecureContext` with the copy in 13.1. (b) `dispatch` maps `QuotaExceededError`, `DataCloneError`, `TransactionInactiveError` and unknown errors to a global banner with a code; nothing is written; buttons disable while a dispatch is pending. (c) `openFile` opens the tab synchronously in the click handler, inlines only PDF/PNG/JPEG/plain text, forces download for everything else, and explains missing bytes. (d) Feature-detect `BroadcastChannel`. (e) Landing copy on an empty browser: "Expected data here? Browsers can delete site data. Restore your latest backup." (f) `/admin` "Export diagnostics" (counts, versions, storage estimate, last 50 error codes; no personal data). (g) M1-14 hygiene test is case-sensitive and word-bounded. Tests for (b) and (c) with `fake-indexeddb`. | M1-06, M1-07, M1-12, M1-14, M2-02, M3-06, 6.1 | Closes three critical gaps; demo-day failures become visible and recoverable. | S | MECHANICAL |
| **8** | **Sync the pitch page with the build** (overrides plan 1.4 "leave untouched"). Readiness: "Working prototype: no demo data; every account is registered in the app; data stays in your browser." Add an "Open the prototype" button (and "Walk-through guide"). Mark the tech spec "planned for the pilot" (PostgreSQL, S3, hosting). Replace "auto-filled application packs" with "one profile, reused in every application". Keep the scheduler illustration with its existing "Illustrative" label. | `index.html`, plan 1.4 | Judges read both; "with demo data" contradicts the build and the brief. | S | TASTE |
| **9** | **Clarify request lines after submit.** Request lines render under "Needed now" whatever their stage; they are answered only through `respondToRequest` on the thread; staff and firm views list requests from `docRequests` (never from `bound.lines`); frozen apply responses do not apply to request lines. | 3.2 rule 3, 3.4 last paragraph, M3-01, M3-05, M3-07 | Removes an internal contradiction an implementer will hit in M3. | S | MECHANICAL |
| **10** | **Simplify allocation trust; add "Re-check this schedule".** Compute proposals in the browser with the shared pure `allocate()`; drop `computedBy`, the `client_preview` path and the server-only publish guard. On a published window, anyone who can see it gets "Re-check this schedule": re-run `allocate(frozen inputs, rule, asOf, excluded)` and show "Matches the published rule v{n}" or the first difference. Keep `/api/v1/allocate` for API consumers. | 3.6 `addProposal`/`publishWindow`, M4-05, `AllocationProposal` type, M4-11, `tests/scheduler.test.ts` | Removes a demo-day network failure mode that adds no trust; replaces it with fairness anyone can check. | S (net less code) | TASTE |
| **11** | **Do not recreate `/api/v1/eligibility`.** Rulings stay a pure client-side function with tests. | 1.4, 2.6 table, M3-08 | No screen calls it; one less endpoint to validate and keep stable. | S (saves work) | MECHANICAL |
| **12** | **Keep the printable pack; reorder the cut list.** New order in 9.4: queue preview on the rule page, storage estimate, resubmission, "check a file" on the record page (it stays on `/verify`). Printable pack (M3-09) moves to "do not cut", and also prints the instance ID and bound versions. | 9.4, M3-09 | Facilities work on paper files; the pack is how an officer puts an application "on file". It is the adoption bridge. | S | TASTE |
| **13** | **Facility checklist export, import and print.** On `/facility/checklist` (and `/admin/checklist`): "Export definition" (JSON: lines, questions, overrides, template files base64, format version) and "Print checklist"; "Import into draft" validated by `validateFacilityLayer` and `validateCondition`, never auto-published. Tests: round trip; invalid condition refused; import never touches published versions. | M2-10, `lib/domain/commands/checklist.ts`, new `tests/checklist-io.test.ts` | Keeps the officer's own checklist from a pilot conversation; lets the officer review it on paper; seeds T-044 clone and an owner-body common list. Facility-entered data, not demo data. | S to M | TASTE |
| **14** | **MoD learning panels from real timestamps.** Panel 7 "Requests raised after submission" (count by facility and stage; share of applications with at least one; tells whether facility checklists are complete). Panel 8 "Time to decision" (median and max days submit → decision) and "Approval to trial" (approval → record date), "No data yet" when empty. Tests in `tests/ministry.test.ts`. | M4-10, M4-13 | Answers the brief's open questions and MoD's turnaround need without SLA machinery. | S | TASTE |
| **15** | **Honesty copy at bootstrap and backup.** `/setup`: "In this prototype, whoever sets up a browser becomes its platform admin. In production this account is issued by the Ministry." Backup export dialog: "This file contains every account's passcode hash and every uploaded file. Share it only with someone allowed to see everything." | 5.2, 2.2 (Backup), M1-11, M1-12 | A judge becomes "MoD admin" in their own browser; backups leak hashes. Two sentences. | S | MECHANICAL |
| **16** | **Delivery calendar.** New section 10: the Seva submission date (to be supplied by the product owner), target date per milestone, the minimum demo per audience (facility officer: end of M3; judges and MoD: end of M4), preview deploy per milestone, and the cut list's trigger date. | New plan section 10, 9.4 | 53 tasks with no dates is the largest schedule risk for a solo builder. | S | MECHANICAL |
| **17** | **Minimum responsive layout.** Below 900 px the rail becomes a top menu; tables scroll horizontally inside panels; forms stack; check `/applications/[id]`, `/windows/[id]`, `/records/[id]` at 768 px in M1/M4 acceptance. | 6.2, M1-10, M1/M4 acceptance | Range staff and officers will open it on tablets and phones. | S | MECHANICAL |
| **18** | **Automated browser walk using existing tooling.** Use the installed gstack browse/qa headless tooling (no new npm dependency) to run plan section 8 steps 1 to 14 against the preview deploy at the end of M3, and steps 1 to 30 at the end of M4; keep the script in `docs/`. | M3 and M4 acceptance, M4-11, 1.3 "Browser automation" row | A 31-step manual walk per fix will not be repeated; UI regressions would surface on demo day. | S to M | TASTE |
| **19** | **Acceptance-script corrections.** Step 20: upload the MSDS again (the step-17 file is a request response, not a profile document) or first save it to documents. Step 22: add a `milestone_schedule` document in step 10 and use it as milestone evidence. Add steps for changes 2, 4, 5, 10, 13, 14. | Plan section 8, M4-11 | The script is the contract; it must be literally runnable. | S | MECHANICAL |
| **20** | **Fix the core → domain dependency.** Define `SchemeId`, `FirmType`, `FacilityKind`, `OwningBody` in `lib/core/reference.ts`; `lib/domain/types.ts` re-exports them. | M1-02, M1-04, 2.7 | Keeps the stated layering (core knows nothing of the domain) true from day one. | S | MECHANICAL |

**Count: 20 proposed changes** (12 MECHANICAL, 8 TASTE). Sizes: 16 S, 4 S-to-M or M. None reduces the user's stated scope; changes 10 and 11 remove plan-invented machinery only.

Tally by type: MECHANICAL = 1, 3, 4, 6, 7, 9, 11, 15, 16, 17, 19, 20 (12); TASTE = 2, 5, 8, 10, 12, 13, 14, 18 (8).

Suggested placement by milestone: M1 gets 3, 7, 15, 17, 20; M2 gets 2 (first part), 13; M3 gets 9, 11, 12; M4 gets 1, 4, 5, 10, 14, 18, 19; across all: 6, 16; outside the app: 8.

---

## 15. Questions only the product owner can answer (do not block)

1. What is the Seva Innovation Challenge 2026 submission date and demo format (live, video, hosted link)? Needed for change 16.
2. Will the pitch page and the app share one domain? (Change 6 recommends two Vercel projects.)
3. Is the product owner comfortable keeping a private rehearsal backup as a demo-day safety net, given the no-demo-data rule? The review treats it as the owner's own working data, never shipped or labelled as a sample.
4. Which facility is the first pilot conversation with, and is it a proof range (reserved windows) or a lab (dates agreed directly)? It changes which half of M4 the officer sees.

---

## 16. Completion summary

```
  +====================================================================+
  |            MEGA PLAN REVIEW — COMPLETION SUMMARY                   |
  +====================================================================+
  | Mode selected        | SELECTIVE EXPANSION                         |
  | System Audit         | Persona demo to be rebuilt; verify trusts   |
  |                      | posted key (plan fixes); seal is an open    |
  |                      | oracle; pitch page stale; no deploy task    |
  | Step 0               | Approach A + server seam; 7 expansions      |
  |                      | accepted, 1 deferred, 2 skipped             |
  | Section 1  (Arch)    | 3 issues (seal provenance, seam, alloc gate)|
  | Section 2  (Errors)  | 23 error paths mapped, 13 GAPS              |
  | Section 3  (Security)| 5 issues open, 1 High (seal oracle)         |
  | Section 4  (Data/UX) | 10 edge cases mapped, 6 unhandled           |
  | Section 5  (Quality) | 3 issues (layering, hygiene test, renders)  |
  | Section 6  (Tests)   | Diagram produced, 5 gaps                    |
  | Section 7  (Perf)    | 0 blocking issues                           |
  | Section 8  (Observ)  | 2 gaps (no client diagnostics, no seal log) |
  | Section 9  (Deploy)  | 4 risks (no deploy task, topology, previews,|
  |                      | old deployment live)                        |
  | Section 10 (Future)  | Reversibility: 4/5, debt items: 3           |
  | Section 11 (Design)  | 3 issues (responsive, judge entry, errors)  |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (12 items)                          |
  | What already exists  | written                                     |
  | Dream state delta    | written                                     |
  | Error/rescue registry| 23 paths, 13 gaps                           |
  | Failure modes        | 13 total, 5 CRITICAL GAPS                   |
  | Scope proposals      | 10 surfaced, 7 accepted, 1 deferred,        |
  |                      | 2 skipped                                   |
  | Proposed plan changes| 20 (12 MECHANICAL, 8 TASTE)                 |
  | Outside voice        | skipped (per instruction)                   |
  | Diagrams produced    | 4 (architecture, seal data flow, user flow, |
  |                      | dream state)                                |
  | Stale diagrams found | 0 (plan 2.1 diagram stays accurate after    |
  |                      | change 3 renames dispatch arguments)        |
  | Unresolved decisions | 4 product-owner questions (section 15)      |
  +====================================================================+
```

VERDICT: build the plan, with changes 1, 3, 6 and 7 as non-negotiable before any external demo, and changes 2, 4, 5 and 8 before the Seva submission.
