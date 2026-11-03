# Engineering review of `docs/plan.md` (P0 prototype slice)

Reviewed 3 Nov 2026 on branch `prototype/real-flow` at commit `f3b30d1` (working tree: `docs/`, `assets/`, `index.html`, `vercel.json` untracked).
Method: gstack `plan-eng-review` (Step 0 scope challenge, architecture, code quality, tests, performance, required outputs). It ran non-interactively: every decision is made here and marked **MECHANICAL** (one correct answer) or **TASTE** (a judgment call with a recommendation). Scope is not reduced.
Inputs read: `docs/plan.md` (all 1,615 lines), `docs/research-brief.md`, `docs/tickets.md` (foundation, E7 and T-092 tickets in full, the rest by heading), `docs/workshop.md` (relevant sessions), and the real code in `package.json`, `next.config.mjs`, `tsconfig.json`, `vitest.config.ts`, `app/`, `components/`, `lib/`, `tests/`, `scripts/`.

Finding format: `[P1|P2|P3] (confidence n/10) location — finding`. P1 blocks the milestone, P2 should land in the same milestone, P3 is a follow-up.

---

## Verdict

The plan is good. Its foundation is sound: a pure synchronous command layer over one versioned document, views that do the permission work, a content-addressed blob store, and a server that stays stateless. That is the right shape for a browser-only prototype that has to move server-side later (T-095). The domain model is thorough, and the plan is honest about what the prototype does not secure.

It is not yet safe to build as written. There are five critical gaps (silent, untested and unhandled) and a broken build sequence in M1:

1. **Seal race.** `sealRecord` stores whatever seal the client hands it. If another tab changes the record while the seal request is in flight, the record is sealed against contents it no longer has. It then reports "Tampered" for ever.
2. **Allocation race.** `addProposal` has the same flaw for allocation inputs, such as a milestone accepted in another tab.
3. **Draft leak through the audit log.** Audit entries for drafts carry `facilityId`, so the facility sees drafts it must not know exist (tier 0).
4. **Silent file opens.** Opening a file in a new tab after `await` gets popup-blocked in Safari (and sometimes Firefox), and nothing happens. Uploaded HTML or SVG would run in the app's own origin.
5. **Scheduler overbooking.** Moving set-up hours onto the test lets a batch hold members with different set-up hours. The algorithm charges only the first member's set-up, so the planned "never exceeds day hours" invariant can be broken without anyone noticing.

On top of those, the M1 delete list leaves **9 surviving files that import deleted modules or packages**. The build is red from M1-01 until M1-13, and `vitest run` exits non-zero once the old tests are gone. The full dry check is in section 6.

There are **33 proposed plan changes**, listed at the end.

---

## Step 0. Scope challenge

**What already exists (verified in code):**

| Sub-problem | Existing code | Plan reuses it? |
| --- | --- | --- |
| Ed25519 sealing key from `SEAL_SECRET` | `lib/server/keys.ts` (derive seed = SHA-256(secret), PKCS8/SPKI prefixes, cached key) | Yes; renamed, then extended with a registry in M4. Correct. |
| Isomorphic SHA-256 | `lib/core/seal.ts` `sha256Hex` via `globalThis.crypto.subtle` | Yes; moved to `lib/core/sha256.ts`. Correct. |
| Strict input validation for posted records | `lib/server/validate.ts` `parseRecord` | Pattern reused; rewritten for canonical v2. Correct. |
| Deterministic batching scheduler | `lib/core/scheduler.ts` `allocate` (batch by four-field key, place on the day with most time left, waitlist) | Kept in M1 with local types, then rewritten in M4. **Doing it twice is waste** (change 3). |
| Template filling | `lib/core/text.ts` `fill` | Kept. Correct. |
| IST date formatting | `components/ui.tsx` `fmtDate`/`fmtDay`/`fmtTime` (with `timeZone: "Asia/Kolkata"`) | The plan moves formatters to `lib/client/dates.ts`. The **IST "today" calculation must be pure and in `lib/core`**, because commands need it (change 22). |
| Server-only guard in tests | `vitest.config.ts` aliases `server-only` to `tests/empty.ts` | Kept. Correct. |
| Security headers | `next.config.mjs` `headers()` (nosniff, DENY, referrer, permissions) | Kept; `redirects()` added. Correct. |
| Reactive store | `zustand` 4.5.5 already a dependency | Kept without `persist`. Correct. |
| Light palette | `index.html` pitch page tokens | Copied into `globals.css` (6.2). Correct. |
| Allocation input cap | `app/api/v1/allocate/route.ts` (max 500 requests) | Kept and made strict. Correct. |

**Minimum change set.** The 34 P0 tickets require everything in M1 to M4. Nothing in the plan is gold-plating except the seven P1 items it pulls in (1.2). Each of those is small and closes a hole the acceptance walk would otherwise hit (forced passcode change, stale-write guard, the unclassified tick, resubmission, the self-approval guard, T-073, sealed-record export). **Decision: accept scope as-is (TASTE; follows the instruction not to reduce scope).**

**Complexity check.** The plan touches about 150 files and introduces about 20 modules. That trips the skill's smell threshold. It is still not overbuilt: the size is driven by the ticket count, not by abstraction. The new layers (`core` / `domain` / `client` / `server`) are the minimum separation that keeps commands pure and testable. **Decision: proceed (TASTE).** Mitigation: add mechanical layering tests (change 24) so the separation cannot erode.

**Built-ins and boring technology** (search unavailable; this is in-distribution knowledge):

- `idb` over raw IndexedDB: boring and correct. [Layer 1]
- `structuredClone` of the whole document per dispatch is a hand-rolled immutable update. **Immer** (a zustand-endorsed pattern) gives structural sharing and auto-freeze, which also turns "do not edit old audit entries" into a runtime error. [Layer 1] Recommended in change 16 (TASTE).
- WebCrypto PBKDF2 for passcodes: right for a prototype. [Layer 1]
- `BroadcastChannel` plus a revision number: the standard cross-tab pattern. [Layer 1]
- `next-intl` deferred: correct.

**TODOS cross-reference.** There is no `TODOS.md` in the repo. Deferred work is captured in plan 1.3 and 9.4, and in "NOT in scope" below.

**Distribution.** No new artifact type; the app deploys to Vercel as today. `vercel.json` (untracked, cleanUrls plus an assets cache header) sits at the repo root, so it also applies to the Next deployment. That is harmless, but the plan's statement that it is "not served by the Next app" is only half true.

---

## 1. Architecture review

### 1.1 Dependency graph (target state, as planned plus the changes proposed here)

```
                        ┌──────────────────────────── app/ (all pages "use client") ───────────────────────────┐
                        │ (public)/layout ─ DbGate      (console)/layout ─ DbGate ─ RequireSession ─ Shell     │
                        │ pages ──read──▶ lib/domain/views/*          pages ──write──▶ lib/client/store.dispatch│
                        └───────┬───────────────────────────────────────────────┬──────────────────────────────┘
                                │                                               │
              components/ (FilePicker, FileLink, ChecklistEditor, ConditionBuilder, RecordView, QueueTable …)
                                │                                               │
                                ▼                                               ▼
   lib/domain/views/* ──▶ access.ts, redact.ts, permissions.ts      lib/client/store.ts  (createDispatcher)
          │                         │                                 │   │        │          │
          ▼                         ▼                                 │   │        │          └─▶ BroadcastChannel
   lib/domain/types.ts ◀── lib/domain/commands/* ◀───────(pure call)──┘   │        │
          ▲                  │   (sync, throw DomainError)                │        └─▶ lib/client/session.ts (sessionStorage)
          │                  ▼                                            ▼
          │        lib/domain/{ids,audit,stamp,roles,errors,files,       lib/client/idb.ts ── IndexedDB meta/blobs/snapshots
          │                   migrations,schema}                         lib/client/blobs.ts, files.ts, backup.ts
          │                  │                                            │
          ▼                  ▼                                            ▼
   lib/core/* (pure: condition, checklist, docStatus, search, eligibility, quarter, scheduler, seal, sha256,
               passcode, norm, reference, text, dates*)                   *proposed: pure IST date helpers
          ▲                                                                ▲
          │                                                                │ fetch
   lib/server/{keys, registry, sealService, validate}  ◀── app/api/v1/{seal,verify,key,allocate,eligibility,health}
           (server-only, node:crypto)

   Allowed edges only: app/components → views/commands/client; client → domain → core; server → core.
   Forbidden (enforced by test, change 24): core/domain → client|react|next|zustand|idb; app/components → db.<collection>.
```

### 1.2 Data flow of one write (with the fixes proposed here)

```
click ─▶ (async pre-work: hash passcode | hash+putBytes file | fetch seal/allocate)   [outside the command]
      ─▶ dispatch(cmd, input)
           queue.then(async () => {
             base = state.db (rev R)                     ◀── taken INSIDE the queued task (change 15)
             draft = produce(base, d => cmd(d, ctx, input))   ◀── immer, auto-freeze (change 16)
             assertAuditAppendOnly(base, draft)
             tx = idb.transaction([meta], "readwrite")
               stored = tx.get("db")
               if stored.rev !== R or stored.schemaVersion !== SCHEMA_VERSION → abort → reloadViaLoadDb() → StaleError
               tx.put({schemaVersion, rev: R+1, data: draft})       (no await on non-IDB work inside tx)
             await tx.done          ── QuotaExceededError → "Browser storage is full …" (change 19)
             setState({db: draft, rev: R+1}); channel.postMessage({type:"db-changed", rev: R+1})
             return result                               ◀── commands return ids (change 4)
           })
```

### 1.3 Findings

**A1. [P1] (9/10) `plan.md:919` and `plan.md:240`: `sealRecord` cannot detect that the record changed while it was being sealed.** Quote: "The command recomputes nothing (it is sync); the client checks `seal.digest === await recordDigest(canonical)` before dispatching." The client builds `canonical` from the in-memory db at time T and awaits `POST /api/v1/seal`. If a `BroadcastChannel` reload arrives during that await, for example because the firm added a record file in another tab, the in-memory `rev` advances and the dispatch's revision check passes. The seal is then stored on a record whose canonical form differs. Later verification reports "Tampered", which is silent until someone verifies. **Fix (MECHANICAL):** the `sealRecord` input carries the canonical JSON string that was sealed. The command rebuilds `canonicalV2(draftRecord)` synchronously and refuses with "The record changed while it was being sealed. Seal it again." if the strings differ. String comparison is synchronous, so the command stays pure. The canonical builder must be a pure function returning a string; it already is in today's code (`canonicalRecord` returns `JSON.stringify(...)`).

**A2. [P1] (8/10) `plan.md:909` and M4-05: `addProposal` stores whatever inputs and result the client posts.** Between `allocInputs(db, window)` and the dispatch, a milestone review or a bump in another tab can change the factors. The publish guard (`bumpSeqAtRun`) catches bumps but not milestone reviews. **Fix (MECHANICAL):** `addProposal` recomputes `allocInputs(draft, window)` and the current excluded set, compares them with the posted `inputs`/`excluded` (as JSON), and recomputes `allocate()` synchronously; the scheduler is pure and deterministic. On mismatch it refuses with "Inputs changed since the allocation ran. Run it again." Recomputing also guarantees the stored result matches the stored inputs, whoever computed it.

**A3. [P1] (9/10) `plan.md:1069`: draft-stage audit entries leak to the facility.** Quote: "application-, request-, slot- and record-related entries carry both `firmId` and `facilityId`", together with `visibleAudit`'s "Facility member: entries with `scope.facilityId === viewer.orgId`". `application.drafted` and `application.deleted`, and any `application.waiver_requested` raised while the application is a draft, become visible to the facility. That contradicts tier 0 at `plan.md:1023`: "nothing; the application does not exist for them". The M3-04 timeline ("timeline from `visibleAudit` scoped to the application") would show it too. **Fix (MECHANICAL):** entries written while `status === "draft"` carry only `firmId`. `submitApplication` writes the first entry that carries `facilityId`. Add a redaction test for a facility viewer before submit.

**A4. [P1] (9/10) `plan.md:237` and `plan.md:227`: commands return `void` and `dispatch` returns `Promise<void>`.** M3-02 needs the new application ID ("Create draft → `/applications/[id]`"). Registration needs the new account and org IDs to set the session. Looking them up afterwards ("the latest application of this firm") breaks under concurrency. **Fix (MECHANICAL):** `type Command<I, R = void> = (db, ctx, input: I) => R`, and `dispatch<I, R>(...) : Promise<R>`.

**A5. [P1] (8/10) `plan.md:235` and `plan.md:943`: actor stamps for unauthenticated commands are undefined.** `Ctx.actor` is "null only for bootstrap/registration/sign-in", yet `appendAudit` stamps `actor = actorStamp(db, ctx)`, and `AuditEntry.actor` may be null "only for 'restored on an empty browser'". So `platform.bootstrapped`, `org.registered` and `auth.signed_in` have no defined actor. Separately, `ActorStamp.orgId` is required, but at sign-in an account with several memberships has not chosen an org yet. **Fix (MECHANICAL):** `appendAudit(db, ctx, …, { actorOverride?: { accountId, orgId } })`. Bootstrap, registration and sign-in stamp the created or target account. Sign-in stamps the account's first membership, or the platform org, and the session holds `{ accountId, orgId: Id | null }` until `/choose-organisation`.

**A6. [P1] (8/10) Next.js 14.2: `useSearchParams` without a Suspense boundary fails `next build`.** The plan uses query strings on `/later?feature=`, `/sign-in?next=` and `/applications/new?facility=ID`, and every page is a client component. In Next 14.1+ a client page that calls `useSearchParams()` without a `<Suspense>` boundary errors at prerender ("useSearchParams() should be wrapped in a suspense boundary"). Section 9.1 risk 8 lists prerender hazards but not this one. **Fix (MECHANICAL):** the rule is "never call `useSearchParams`; read the `searchParams` prop that App Router passes to `page.tsx`". That makes those pages dynamic, which is fine. Add the rule to 0.2 and to the hygiene test.

**A7. [P1] (8/10) `plan.md:255` and `plan.md:1128`: guard flicker on reload.** Rule 0.2 forbids touching `sessionStorage` during render, so on the first client render `useSession()` has nothing. `RequireSession` would then redirect to `/sign-in` on every hard reload, which fails M1 acceptance 3 ("Reload: still signed in"). **Fix (MECHANICAL):** `DbGate` reads the session in the same effect as `loadDb()`. The store holds `sessionStatus: "unknown" | "ready"`, and `RequireSession` renders the loading screen until it is ready. `/home` redirects with `router.replace` in an effect, never `redirect()` during render.

**A8. [P1] (8/10) `plan.md:168` to `plan.md:175`: `loadDb` is not idempotent, and `reactStrictMode: true` runs effects twice in development.** Two concurrent `loadDb()` calls can each create an empty db, or run the migration twice: once on data read in step 3, then a second write. The second can overwrite the first and leave two pre-migration snapshots. "Blocked" is also lumped in with "unavailable". **Fix (MECHANICAL):**
- A module-level singleton promise.
- Read, migrate and write inside one readwrite transaction.
- `add` (not `put`) for the first create, so two first-boot tabs cannot both write.
- Handle `blocked`/`versionchange` with "Close other tabs of this app", not "Storage unavailable".
- Every reload after a `StaleError` or a broadcast goes through the same checks, so a tab running older code sees "newer version" instead of loading a document it does not understand.
- The write transaction also refuses when the stored `schemaVersion` differs from the code's.

**A9. [P1] (7/10) `plan.md:1047`, `lib/client/files.ts` `openFile`: silent popup blocking, and active content in the app origin.** `openFile` dispatches `logFileAccess` (two IndexedDB transactions), reads the bytes, then opens "a new tab (`URL.createObjectURL`)". Safari blocks `window.open` after an `await` once the user activation has been spent; `window.open` returns `null` and nothing visible happens. The access event is logged although the file never opened. A `blob:` URL also inherits the app's origin, so an uploaded `.html` or `.svg` runs script with full access to IndexedDB and `sessionStorage`, and can dispatch commands as the viewer. **Fix (MECHANICAL):**
- Call `const w = window.open("about:blank")` synchronously in the click handler, then set `w.location` once the bytes are ready, and fall back to a download if `w` is null.
- Open inline only an allow-list of MIME types (`application/pdf`, `image/png|jpeg|gif|webp`, `text/plain`).
- Download everything else as `application/octet-stream`. Never inline `text/html`, `image/svg+xml` or XML.

Confidence is 7 because Chrome's 5-second transient activation usually allows it; Safari does not.

**A10. [P2] (9/10) `lib/server/keys.ts:10`: the repo-embedded fallback secret.** Quote: `const secret = process.env.SEAL_SECRET || "astratest-bharat-demo-seal-v1";`. The plan changes the string to `"astratest-bharat-development-key"`, which is still public, and adds `dev: true` and warnings. That is honest. Two gaps remain:
- **Fail closed in production.** When `process.env.VERCEL_ENV === "production"` (or `NODE_ENV === "production"` with no override flag) and `SEAL_SECRET` is unset, `/api/v1/seal` should return 503 "Sealing key not configured on this server" while verify keeps working. A deployment without the secret then cannot mint forgeable "valid" seals. **TASTE**; recommended.
- Require `SEAL_SECRET` to be at least 32 characters, otherwise treat it as dev.
- The module-level `cached` key (`let cached … key = () => (cached ??= load())`) makes `tests/seal.test.ts` order-dependent when one file tests both "dev flag when unset" and "SEAL_SECRET set". Export `__resetKeysForTests()` or read `process.env` in `registry()` on each call. **MECHANICAL.**

Separately, I confirmed the forgery bug the workshop found. `app/api/v1/verify/route.ts:15` does `verifyDigest(seal.digest, seal.signature, seal.publicKey)` with the public key taken from the request, and `valid: digestMatches && signatureValid`, so anyone can sign with their own key and get `valid: true`. That bug is **live today** and the plan only fixes it in M4 (change 3 moves the fix to M1).

**A11. [P2] (8/10) `plan.md:1440` (M4-01): batches with mixed set-up hours, and the per-firm cap counted on the wrong thing.**
- "Set-up cost is the request's own `setupHours` … joining an existing batch on a day costs only `trialHours`." The batch key is family|calibre|instrumentation|safetyTemplate, so two tests with different `setupHours` (2 h and 3 h) share a key. The second joins for its trial hours only and its extra hour of set-up disappears, so the day is overbooked. **Fix (TASTE):** a batch's set-up on a day is the maximum `setupHours` of the members placed there. Joining costs `trialHours + max(0, own.setupHours − daySetup[batch])`.
- "Per-firm cap: walk the sorted list; a firm's request beyond `perFirmCap` goes to the waitlist." Counting ranked requests, not placements, means a firm whose top request did not fit (no capacity) also loses its second request to the cap, and ends with zero placements while capacity was free. **Fix (MECHANICAL):** count placements during placement.
- Hours are floats (`0.25..24`). Convert to integer minutes inside `allocate` so day-capacity comparisons are exact. **MECHANICAL.**

**A12. [P2] (7/10) `plan.md:240`: `dispatch` is hard-wired to zustand, `sessionStorage` and IndexedDB.** T-092 then bypasses it entirely ("runs section 8 at command level"), so the real revision guard, queue, append-only check and serialisation are never exercised end to end. **Fix (MECHANICAL):** `createDispatcher({ storage, getCtx, onCommitted })`, with the browser instance wired in `lib/client/store.ts` and a node instance in tests using `fake-indexeddb`.

**A13. [P2] (8/10) `plan.md:1013`: every command must remember two checks.** Quote: "Every command calls `assertCan` first, then checks that the target resource belongs to `actor.orgId`." Forgetting the second check in one of roughly 45 commands is a cross-organisation write. **Fix (MECHANICAL):** add `assertFacilityCap(db, actor, facilityId, cap)` and `assertFirmCap(db, actor, firmId, cap)`, which do both checks and return the membership. `tests/permissions.test.ts` also runs every command with an actor from a different org and expects `forbidden`.

**A14. [P2] (7/10) Secure context.** WebCrypto (`crypto.subtle`) exists only on secure origins. `http://localhost` qualifies, but a reviewer opening `http://192.168.x.x:3000` from a phone or second laptop gets a `TypeError` at sign-in and on every upload. **Fix (MECHANICAL):** `DbGate` checks `window.isSecureContext && crypto?.subtle` and shows "Open this prototype over HTTPS or on localhost." Also `package.json` has `"engines": { "node": ">=18.18" }`, while the plan assumes Node 20 (`plan.md:310`, `plan.md:1082`), and `globalThis.crypto` is not on by default in Node 18. Set `>=20`.

**A15. [P3] (6/10) Medium confidence, verify this is actually an issue.** Whole-document writes plus the revision guard mean any write anywhere (including `recordSignIn` audit) makes another tab's in-flight action stale. That is safe, but T-086's acceptance asks for "This application changed; reload". Keep the generic message (the plan's choice) and note the ticket deviation in 9.3.

**Production failure scenario per new integration point:**

| Integration point | Realistic failure | Plan accounts for it? |
| --- | --- | --- |
| IndexedDB open | Private mode / enterprise policy blocks it | Yes ("Storage unavailable") |
| IndexedDB upgrade | Old tab holds connection, `blocked` | **No** (A8) |
| Dispatch write | Quota exceeded on 25 MB file + doc | **No** (change 19) |
| Cross-tab | Stale write | Yes (rev guard) |
| Seal fetch | Record changes during fetch | **No** (A1) |
| Allocate fetch | Factors change during fetch | **No** (A2) |
| Allocate fetch | Server unreachable | Yes (client preview) |
| File open | Popup blocked | **No** (A9) |
| Backup export | 300 MB backup string | **No** (P2 below) |
| Backup import | Corrupt / counters behind IDs | Partly (blob hashes only) (change 20) |
| Migration | Throws | Yes (abort + raw download) |
| Deploy skew | Old code tab writes after new code migrated | Partly (rev guard; add schemaVersion check, A8) |
| `/verify` signed out | Malformed JSON | Yes (400) |

---

## 2. Code quality review

**Q1. [P1] (9/10) `plan.md:59` to `plan.md:100` (M1-01): the delete list is incomplete, so the build is red for 12 tasks.** Section 6 has the full dry-check output. Nine survivors import deleted modules or removed packages. The plan's convention says "keep `npm run build` and `npm test` green at the end of each task where possible". It is possible, but only if M1-01 replaces those files with minimal stubs. **Fix (MECHANICAL):** M1-01 also:
1. Deletes `app/(console)/admin/page.tsx` and `app/(console)/audit/page.tsx` (both rewritten later anyway).
2. Replaces `app/(console)/layout.tsx`, `components/Shell.tsx`, `components/ui.tsx` and `app/layout.tsx` with stubs that compile.
3. Adds `tests/hygiene.test.ts`, because `vitest run` exits 1 with "No test files found" after `tests/core.test.ts` and `tests/i18n-keys.test.ts` are deleted.

**Q2. [P1] (9/10) `plan.md:1290`: M1-02 depends on M1-04.** Quote: "(`SchemeId` is imported from `lib/domain/types.ts`, created in M1-04; do M1-04 first if needed.)" It is always needed. Renumber so types come first (MECHANICAL).

**Q3. [P2] (8/10) M1-02, M1-14 and M4-01/M4-09: doing the work twice.**
- M1 makes the old scheduler compile with copied local types (`SlotRequest`, `Placement`, `WaitItem`, `Allocation`, `Why`).
- It makes the old `seal.ts`/`validate.ts` compile with a local `CanonicalV1Input`.
- It renames `demo` to `dev` in `keys.ts`.
- It writes a temporary `tests/core.test.ts`.
- M4 then rewrites all four modules and their routes.

The new scheduler and seal stack are pure or server-only and depend only on `lib/domain/types.ts` (M1-04). **Fix (TASTE, recommended):** in M1, write the final `lib/core/scheduler.ts` (M4-01), `lib/core/seal.ts` v2, `lib/server/{keys,registry,sealService,validate}.ts` and the `seal`/`verify`/`key`/`allocate` routes, with their final tests. M4 keeps the commands and UI. This removes the throwaway code, fixes the live verify forgery bug (A10) in M1, and gives `/admin` (M1-12) the final `/api/v1/key` shape (`{ algorithm, keys: RegistryKey[] }`) instead of one that changes in M4. Today the M1 rename of `demo` breaks `app/api/v1/key/route.ts:7` (`demoKey: k.demo`), despite the plan's "no behaviour change".

**Q4. [P2] (8/10) `plan.md:893` and `plan.md:866`: request lines are frozen.** Rule 3 at `plan.md:866` puts request lines at "`stage` = the earliest stage currently open". `openedStages` always contains `apply`, so every request line is an apply-stage line. `plan.md:893` says "Responses to `apply`-stage lines are frozen after submit (the firm answers new needs through requests)". Read literally, request lines are frozen too. The plan also offers two answer paths for the same need (`respondToLine` on the merged line and `respondToRequest` in the requests panel). **Fix (MECHANICAL):** merged request lines are a read-only projection of the `DocumentRequest`. They are answered only through `respondToRequest`, and the freeze applies to `source !== "request"`. For submitted applications, the workspace's lines are `bound.lines + live request lines`; state that explicitly.

**Q5. [P2] (8/10) `plan.md:869` and the apply-stage freeze: a declined waiver is a dead end.** A waiver on a waivable apply-stage line, declined after submit, "falls back to the content check". The line is then `missing`, but the firm cannot respond because apply responses are frozen. **Fix (MECHANICAL):** `decideWaiver(accepted: false)` unfreezes that one line (`responses[k].reopenedAt`). An alternative is to auto-raise a required request; prefer the unfreeze, which is simpler.

**Q6. [P2] (8/10) `plan.md:833` and `plan.md:870`: questions can disappear.** A facility condition may reference platform questions ("questions of the same layer version or the platform layer"). If a later platform version removes question Q-1, the line evaluates to `unknown` for ever. `submitBlockers` then says "Answer the question(s) this line depends on", but no question is shown, so it can never be cleared. Separately, `energetic_item` unknown (product "not stated") also yields "Answer the question(s)", but `MergedLine.questions` lists only qids, so the UI cannot point to the energetic yes/no input. **Fix (MECHANICAL):**
- Questions are append-only per layer, as line keys already are: they can be retired but their text stays resolvable.
- `questionsIn` returns `{ kind: "question", qid } | { kind: "fact", fact }`, so blockers name the exact input.

**Q7. [P2] (7/10) `plan.md:1358`: `editChecklistDraft` "replaces the draft content".** If the client sends whole content including line keys, it can reuse or invent keys, which breaks "never reused inside its layer" (`plan.md:496`) and therefore provenance. **Fix (MECHANICAL):** the command assigns keys to new lines (lines sent without `key`) from `nextLineNo`/`nextQuestionNo`, and refuses keys that are neither in the current draft nor in any published version.

**Q8. [P2] (7/10) `plan.md:944`: `assertAuditAppendOnly` checks length and the last `seq` only.** Quote: "`after.audit.length >= before.audit.length` and the last `before` entry has the same `seq` at the same index". That cannot detect an edit to a middle entry, yet M1-14 expects it to throw "on removal or edit". **Fix:** with immer auto-freeze (change 16, TASTE), committed entries are frozen and any edit throws. Without immer, compare `JSON.stringify` of the prefix (O(n) per dispatch, a few ms at 20k entries).

**Q9. [P2] (7/10) DRY and dates.**
- "First time" is defined twice: `factsFor.firstTimeHere` is "no sealed trial record for this firm at this facility" (`plan.md:843`), while `allocInputs.firstTime` is "no sealed record … with `date < window.closesOn`" (`plan.md:908`). Use one function, `isFirstTimeAt(db, firmId, facilityId, before?)`.
- `todayIST()` lives in `lib/client/dates.ts`, but pure commands need "today" (`requestSlot` "today <= closesOn", `raiseRequest` due date, `documentStatus`). Put `istDate(iso)` in `lib/core/dates.ts`; commands derive today from `ctx.now`, and views take `today` as an argument, so tests stay deterministic.
- `schemaVersion` is stored twice (`meta.schemaVersion` and `Db.schemaVersion`). Keep one; I recommend `meta`, and assert equality on load if both stay.
- M4-11's import-graph check duplicates the hygiene test's `data/seed`/`seed-files` bans. Fold it into hygiene.

**Q10. [P2] (7/10) Hidden ordering dependencies:**
- M2-02 says `FileLink` needs "no logging" until M3, but M2-03 logs registration-evidence opens with `logFileAccess`. The check-then-log `openFile` skeleton must arrive in M2-02.
- M2-04 says "the five panels of M4-10", but M4-10 lists six.
- Section 8 step 13 expects rulings on `/facilities/[id]`. M2-12 builds that page without rulings and M3-08 adds `RulingsList` only to the workspace, so M3-08 must also add it to `/facilities/[id]`.
- M4-02's "Queue preview" needs windows (M4-03), slot requests (M4-04) and `allocInputs` (M4-05). Move the preview after M4-05.
- M1-11's "Restore from a backup file" needs `lib/client/backup.ts`, which is created in M1-12.
- M1-09's "assert every row of the matrix both ways" needs facility and firm role holders, which only exist once the M2 commands do. In M1, test the platform rows; complete the matrix in M2-14.

**Q11. [P3] (6/10) Medium confidence.** `createDraft`/`updateDraft` do not require `testIds.length >= 1`. A draft with no tests evaluates `test_family` conditions to `false` (an empty set), which hides lines instead of reporting `unknown`. Require at least one test.

**Q12. [P3] (6/10) Pseudonyms in the queue.** `plan.md:1060` numbers other firms relative to the viewer: "firms other than the viewer, numbered 1, 2, 3", so B is "Firm 1" to A. T-024's acceptance says "Firm 2 · ..." for B. Viewer-relative numbers also mean two firms comparing screens see different labels for the same third firm. **TASTE:** number every firm in the window globally by first request and show the viewer's own as "You". This matches the ticket and the MO/RA screens. Outside a window, `displayName` returns "Another firm".

**Q13. [P3] (5/10) Medium confidence.** For proof ranges, trial records are dated on the placement day, which in the walk-through is next quarter, while results and sign-offs are entered "now". The manual walk depends on this, so do not block it. Show "Trial date {date} is in the future" on the result form instead (TASTE).

**Stale diagrams.** None of the files being touched carry ASCII diagrams today. The step comment at `lib/core/scheduler.ts:57` ("1. Score each request … 4. Anything that does not fit…") becomes stale when set-up moves to the test and the cap is added; rewrite it with the M4-01 rewrite. **Diagrams to add in code:** the dispatch pipeline (1.2) in `lib/client/store.ts`; the application state machine (3.4) in `lib/domain/commands/application.ts`; window statuses (draft → open → closed → proposed → published) in `commands/windows.ts`; the visibility tiers table in `lib/domain/access.ts`; the verify decision ladder in `lib/server/sealService.ts`.

---

## 3. Test review

**Framework detected:** Node runtime, Vitest 2.1.3 (`vitest.config.ts`, `include: ["tests/**/*.test.ts"]`, `environment: "node"`, `server-only` aliased). No Playwright or Cypress. There is no CLAUDE.md, so detection is automatic. Existing tests: `tests/core.test.ts` and `tests/i18n-keys.test.ts`, both deleted by the plan.

**Decision on browser automation (TASTE).** Keep the plan's decision of no Playwright in P0. Close the resulting gaps instead with:
- the real dispatcher under `fake-indexeddb` (change 15);
- route-handler calls in node, importing `POST` from `app/api/v1/*/route.ts` with a real `Request`;
- `next build` as the prerender test;
- the manual script in section 8.

The [→E2E] gaps that only a browser can catch (popup blocking, hydration, focus ring, contrast) stay in the manual script and the Lighthouse step.

Legend: ★★★ behaviour plus edge plus error | ★★ happy path | ★ smoke. "PLANNED" means the plan already specifies the test. "GAP" means a test this review adds. [→E2E] means it needs a real browser (manual script). [→INT] means an integration test in node (dispatcher plus fake-indexeddb, or a route handler).

```
CODE PATHS                                                        USER FLOWS
[+] lib/core/passcode.ts                                          [+] Bootstrap & sign-in
  ├─ hash/verify right/wrong, salts, no plaintext  PLANNED ★★★     ├─ empty browser → setup → /admin           PLANNED (e2e step 1) ★★
  ├─ iterations from record                        PLANNED ★★      ├─ second bootstrap refused                PLANNED ★★★
  └─ iterations clamp (hostile backup)             GAP             ├─ reload keeps session (no flicker)       GAP [→E2E] (A7)
[+] lib/client/idb.ts                                               ├─ forced passcode change gate             PLANNED ★★
  ├─ first load creates empty                      PLANNED ★★      ├─ multi-membership → choose org           GAP
  ├─ two concurrent loadDb (StrictMode)            GAP [→INT]      └─ non-secure origin message               GAP [→E2E] (A14)
  ├─ two first-boot connections (`add`)            GAP [→INT]    [+] Cross-tab
  ├─ stale rev → StaleError, no overwrite          PLANNED ★★★     ├─ tab B stale write refused, nothing lost PLANNED (M1 acc 8) [→E2E]
  ├─ stored schemaVersion ≠ code → refuse write    GAP [→INT]      ├─ broadcast reload of higher rev          GAP [→INT]
  ├─ newer schema → screen, no write               PLANNED ★★      └─ blocked upgrade message                 GAP [→INT]
  ├─ migrate throws → tx aborted, data intact      GAP [→INT]    [+] Backup
  ├─ snapshots: keep newest 3                      PLANNED ★★      ├─ export→clear→import round trip          PLANNED ★★★
  └─ QuotaExceeded → friendly message              GAP             ├─ blob hash mismatch → nothing changed    PLANNED ★★★
[+] lib/domain/migrations.ts                                        ├─ counters behind max id → refused        GAP
  ├─ no-op v+1 keeps account, passcode verifies    PLANNED ★★      ├─ older schemaVersion backup migrates     GAP
  ├─ missing migration throws                      PLANNED ★★      ├─ newer schemaVersion backup refused      GAP
  └─ golden fixture db-v1.json migrates            GAP (needed at first bump)  └─ 30 MB blob export uses chunked base64 GAP
[+] lib/client/store.ts createDispatcher                          [+] Registration & verification
  ├─ queue serialises; clone inside task           GAP [→INT]      ├─ firm without CIN; pending banner        PLANNED ★★
  ├─ DomainError → nothing written                 GAP [→INT]      ├─ reject → resubmit keeps history         PLANNED ★★★
  ├─ returns command result (ids)                  GAP             ├─ admin member of org cannot verify       PLANNED ★★★
  └─ audit middle-entry edit throws                PLANNED (weak, Q8) → GAP      └─ RA confirm: proof range + verified only PLANNED ★★★
[+] lib/core/condition.ts                                         [+] Checklist
  ├─ every op T/F/unknown, Kleene tables           PLANNED ★★★     ├─ publish v1, preview energetic yes/no    PLANNED ★★
  ├─ norm, test-family intersection                PLANNED ★★★     ├─ loosen platform line refused            PLANNED ★★★
  ├─ validate depth/nodes/values/unknown q         PLANNED ★★★     ├─ draft key reuse refused                 GAP (Q7)
  ├─ describe strings                              PLANNED ★★      ├─ platform question retired, facility ok  GAP (Q6)
  └─ questionsIn returns fact refs                 GAP (Q6)        └─ preview uses draft content              GAP
[+] lib/core/checklist.ts                                         [+] Application (firm)
  ├─ merge order, sources, overrides, requests     PLANNED ★★★     ├─ blockers listed; submit after fixing    PLANNED ★★★
  ├─ dangling override → warning                   GAP             ├─ pending firm cannot submit              PLANNED ★★★
  ├─ lineSatisfied 4 states                        PLANNED ★★      ├─ bound to v1 after facility v2           PLANNED ★★★
  └─ submitBlockers (unknown/required/waivable)    PLANNED ★★★     ├─ createDraft returns id → workspace     GAP (A4)
[+] lib/domain/commands/application.ts                              ├─ request line answered after submit     GAP (Q4)
  ├─ lifecycle guards (3.4 table, every row)       PARTIAL → GAP    ├─ declined waiver → line re-opens       GAP (Q5)
  ├─ self-approval (firm member) refused           PLANNED ★★★     └─ draft without tests refused             GAP (Q11)
  └─ snapshots frozen; profile change after submit PLANNED ★★★   [+] Review (facility)
[+] lib/domain/commands/requests.ts (5 actions × roles)            ├─ raise/respond/reopen/waive/withdraw     PLANNED ★★★
  └─ status transitions + who may                   PLANNED ★★★     ├─ approve with open required → override  PLANNED ★★★
[+] lib/domain/access.ts + views                                   └─ facility never sees drafts (incl. audit) GAP (A3)
  ├─ tiers 0..3 × line roles × owner override      PLANNED ★★★   [+] Files
  ├─ facility B no path                            PLANNED ★★★     ├─ 10 MB upload, reload, same SHA-256      PLANNED ★★
  └─ registration evidence PA only                 GAP             ├─ open logs ACX before bytes              PLANNED ★★★
[+] lib/client/files.ts openFile                                    ├─ popup blocked → download fallback      GAP [→E2E] (A9)
  ├─ MIME allow-list (html/svg → download)         GAP (A9)        └─ 26 MB file refused with message         GAP
  └─ size limit 25 MB                              GAP           [+] Windows & allocation
[+] lib/core/scheduler.ts                                           ├─ lab cannot create window                PLANNED ★★★
  ├─ breakdown default/changed weights             PLANNED ★★★     ├─ rule v2, proposal keeps v1              PLANNED ★★★
  ├─ determinism under reorder                     PLANNED ★★★     ├─ bump/rerun/reinstate append-only        PLANNED ★★★
  ├─ never exceeds day hours (per-batch max setup) GAP (A11)       ├─ publish refused when out of date/preview PLANNED ★★
  ├─ mixed setupHours in one batch                 GAP (A11)       ├─ addProposal refused when inputs changed GAP (A2)
  ├─ cap counts placements not requests            GAP (A11)       ├─ server down → client preview banner     GAP [→INT]
  ├─ excluded absent; batching off solo            PLANNED ★★★     └─ queue redaction firm/RA/MO              PLANNED ★★★
  └─ quarter-hour arithmetic exact                 GAP           [+] Records & seal
[+] lib/core/quarter.ts boundaries                 PLANNED ★★★     ├─ guards: approved, placement, before-trial PLANNED ★★★
[+] lib/server/validate.ts parse* strictness       PARTIAL → GAP    ├─ sign only with held role                PLANNED ★★★
[+] lib/server/sealService.ts verify ladder                         ├─ seal after all roles + result + file    PLANNED ★★★
  ├─ valid/tampered/unknown/bad_sig/revoked        PLANNED ★★★     ├─ record changed during seal → refused    GAP (A1)
  ├─ outside_validity                              GAP             ├─ sealed record refuses all edits         PLANNED ★★★
  ├─ dev flag + key cache reset                    PLANNED (flaky, A10) → GAP  ├─ exported JSON verifies signed out PLANNED [→E2E]
  └─ prod without secret → 503                     GAP (A10)       └─ completed when every test sealed         PLANNED ★★★
[+] app/api/v1/* route handlers (Request → Response)              [+] Oversight
  ├─ seal/verify accept client canonicalV2         GAP [→INT]      ├─ empty db → every panel empty            PLANNED ★★
  ├─ allocate accepts allocInputs output (0.25 h, "-") GAP [→INT]  ├─ counts by facility/scheme/type          PLANNED ★★★
  └─ 400 on malformed / >500 requests              GAP             └─ no-window proof range listed            PLANNED ★★
[+] lib/domain/views/audit.ts visibleAudit                        [+] Build & hygiene
  ├─ PA/MO all; firm/facility by scope             PLANNED ★★      ├─ next build (prerender all pages)        PLANNED (acceptance) ★
  ├─ draft entries hidden from facility            GAP (A3)        ├─ no useSearchParams                      GAP (A6)
  └─ rendered text has no other-firm names         PLANNED ★★★     ├─ layering (core/domain purity)           GAP (change 24)
[+] lib/domain/permissions.ts                                       ├─ pages never read db.<collection>       GAP (change 24)
  ├─ matrix both ways                              PLANNED ★★★     └─ demo/seed identifiers banned            PLANNED ★★★
  └─ every command × foreign-org actor             GAP (A13)
[+] T-092 e2e (steps 1..30)                        PLANNED ★★ (command-level only) → upgrade [→INT] via dispatcher + routes + views

COVERAGE (planned vs needed): code paths 41/66 planned (62%) | user flows 38/57 planned (67%)
QUALITY of planned: ★★★: 44  ★★: 30  ★: 1 | GAPS: 44 (6 [→E2E] manual, 11 [→INT])
REGRESSIONS: none (every behaviour is new or deliberately replaced; old tests are deleted with the code they covered)
```

**Regression rule.** One existing behaviour survives and changes: the M1 scheduler and seal kept "with local types". If change 3 is not adopted, the temporary `tests/core.test.ts` is the regression guard for them, and it must use inputs built in the test, as the plan says. With change 3 that question disappears.

**Missing tests to add to the plan.** These are new test files, or additions to the plan's files, with their assertions. They are also listed in `docs/test-plan.md`.

1. `tests/dispatch.test.ts` [→INT] (new):
   - The queue serialises two dispatches, and the second sees the first's result.
   - A `DomainError` writes nothing (`rev` unchanged in IndexedDB).
   - `createDraft` returns the new ID.
   - Two dispatchers on one fake IndexedDB (two "tabs"): B's write after A's throws `StaleError`, and A's data is intact.
   - The stored `schemaVersion` bumped by another "tab" refuses the write and surfaces `newer_schema`.
   - A stubbed `put` throwing `QuotaExceededError` yields the friendly message.
   - Editing an old audit entry inside a command throws.
2. `tests/idb.test.ts` (add):
   - Two concurrent `loadDb()` calls produce one document and one snapshot.
   - Two connections booting an empty database produce one document (`add` semantics).
   - A migration that throws leaves the stored document byte-identical.
   - `blocked` on open maps to the "close other tabs" state.
3. `tests/migrations.test.ts` (add): from the first schema bump onward, `tests/fixtures/db-v{n}.json`, generated by the e2e test at version n and committed, migrates to the current version and passes `validateDb`. This needs an exception to "no fixtures": frozen version fixtures are generated output, not hand-written business data.
4. `tests/backup.test.ts` (add):
   - Counters behind the maximum ID suffix are refused (or repaired; pick one).
   - An older `schemaVersion` migrates on import.
   - A newer one is refused.
   - A 30 MB blob is exported through chunked base64 and round-trips with the same SHA-256.
   - A hostile `iterations: 1e9` is clamped or refused.
5. `tests/application.test.ts` (add):
   - A request line answered after submit via `respondToRequest`.
   - `respondToLine` on an apply line after submit is refused.
   - A declined waiver re-opens exactly that line.
   - A draft with zero tests is refused.
   - Every row of the 3.4 lifecycle table, both the allowed and the refused direction.
6. `tests/redaction.test.ts` (add): a facility viewer's `visibleAudit` has no entry for a draft, then has entries after submit. Pseudonym numbering follows the chosen rule (Q12).
7. `tests/scheduler.test.ts` (add):
   - Two tests in one batch with set-ups of 2 h and 3 h: day usage counts 3 h of set-up.
   - Cap 1: a firm whose top request does not fit still gets its second request placed if it fits.
   - Quarter-hour sums are exact; for example, sixteen 0.25 h trials plus set-up exactly fill an 8 h day.
8. `tests/records.test.ts` (add): `sealRecord` with a canonical string that differs from the draft record's is refused, and the record stays unsealed.
9. `tests/windows.test.ts` (new): `addProposal` with stale inputs (a milestone accepted after inputs were built) is refused; with matching inputs it stores a result equal to `allocate(inputs)`.
10. `tests/routes.test.ts` [→INT] (new):
    - Import `POST` from `app/api/v1/{seal,verify,allocate,eligibility}/route.ts`.
    - The client-built `canonicalV2` from the e2e record seals and verifies; `allocInputs` output is accepted.
    - Malformed bodies return 400; 501 requests return 400.
    - With `VERCEL_ENV=production` and no secret, seal returns 503 and verify still answers.
11. `tests/seal.test.ts` (add): `outside_validity` via an injected registry window; key cache reset between the dev and secret cases; a `SEAL_SECRET` shorter than 32 characters is treated as dev.
12. `tests/permissions.test.ts` (add): every exported command is called with an actor from a different organisation of the right kind and returns `forbidden`. A registry of commands makes "every" checkable.
13. `tests/hygiene.test.ts` (add):
    - No `useSearchParams` in `app/` or `components/`.
    - `lib/core/**` and `lib/domain/**` import none of `react`, `next`, `zustand`, `idb`, `@/lib/client`.
    - No file under `app/` or `components/` matches `db\.(applications|slotRequests|audit|accessLog|docRequests|records|firmDocuments)`.
    - Every `app/**/page.tsx` starts with `"use client"`.
    - The ban list is case-sensitive for `PEOPLE`/`FIRMS`/`FACILITIES`, so `/admin/people` and `FACILITY_KINDS` pass; say so in the test.
14. `tests/files.test.ts` (new): the MIME decision function (`inline` vs `download`) for pdf, png, html, svg and octet; the 25 MB boundary.
15. `tests/e2e.test.ts` (upgrade):
    - Runs through `createDispatcher` on fake IndexedDB, not raw commands.
    - Calls the route handlers for seal, verify and allocate.
    - Asserts views (`queueView`, `visibleAudit`, access log, `ministryAggregates`) as well as the "creates" column.
    - After every step: `JSON.parse(JSON.stringify(db))` deep-equals `db` (no `Date`, `Map` or `undefined` in arrays), and `validateDb(db)` passes.
    - Built incrementally: steps 1 to 4 in M1, 5 to 12 in M2, 13 to 20 in M3, 21 to 30 in M4.
16. Performance budget (`tests/perf.test.ts`, TASTE): a db with 20,000 audit entries and 2,000 access events. One dispatch through the node dispatcher completes in under 250 ms on CI hardware; log the number. That makes risk 9.1-4 measurable.

---

## 4. Performance review

**P1. [P2] (7/10) `plan.md:240`: `structuredClone(state.db)` on every dispatch, including every file open (`logFileAccess`).** At the plan's own ceiling (about 20k audit entries, 8 to 10 MB), a clone plus an IndexedDB structured-clone write is roughly 50 to 150 ms per action on a mid laptop. A burst of file opens queues behind it. **Fix (TASTE):** immer `produce` (structural sharing: only the touched collections are copied) cuts the clone cost to near zero. The IndexedDB write of the whole document remains, and is acceptable. Add the perf budget test (test 16).

**P2. [P2] (8/10) `plan.md:194` to `plan.md:203`: backup export as one JSON string with base64 blobs.** 25 MB files are allowed. A pilot browser with 15 such files gives about 500 MB of base64, which is near V8's maximum string length (about 2^29 characters) and doubles memory in `JSON.stringify`. The usual `btoa(String.fromCharCode(...bytes))` also overflows the call stack on large arrays. **Fix (MECHANICAL):** build the export as a `Blob` from parts (the header JSON, then each blob's chunked base64, 3 MB of input per chunk, then the footer). Show the projected size before export, and warn above 200 MB. Import reads with `file.text()`; state the limit in the UI.

**P3. [P3] (6/10) Views recompute on every store change.** `useDb(select)` with a view that builds a new view model re-renders every subscriber on any change. Zustand v4's `useSyncExternalStoreWithSelector` memoises on snapshot identity, so there is no render loop, just recomputation. At P0 scale that is fine. Pattern: `const db = useDb(d => d); const vm = useMemo(() => view(db, viewer, args), [db, viewer, args])`. Paginating audit at 100 per page is already planned.

**P4. [P3] (6/10) Blob store growth.** Blobs are never deleted, so archives and orphans accumulate. Show storage use on `/admin` (already planned). A garbage-collection pass (`collectFileRefs` minus stored keys) can come in P1.

**P5. [P3] (5/10) PBKDF2 at 600k iterations** is asynchronous in WebCrypto and does not block the main thread, so the "Checking…" state will paint. No change.

**P6. Scheduler** is O(n·days) with n ≤ 500. No issue.

---

## 5. Stress-test notes on the specific areas requested

- **One versioned document plus a synchronous dispatcher.**
  - Scales as planned to a few MB. Use immer for the clone (P1).
  - The multi-tab revision guard is correct in principle. It needs: the snapshot taken inside the queued task, the schemaVersion check on write, reloads through `loadDb`'s checks, a singleton load, and `add` on first boot (A8, change 14).
  - Migrations that preserve data need golden fixtures (test 3) and `validateDb` after each migration.
  - The counters never reuse within a document, but an imported backup can carry counters behind its IDs (change 20), and `editChecklistDraft` can reuse line keys (Q7).
  - Content-addressed blobs are sound; orphans are harmless.
  - Export and import need chunked encoding (P2) and structural validation (change 20).
- **Next.js 14 App Router.**
  - SSR is covered by DbGate's loading state.
  - Hydration needs the session read inside the gate (A7).
  - The `"use client"` boundaries are fine, provided `idb` is imported only by `lib/client` (its import is lazy and server-safe).
  - Suspense around `useSearchParams` is a build breaker (A6).
  - API routes on `node:crypto` run on the default Node runtime; never set `runtime = "edge"`. `engines` must be `>=20` (A14).
  - The `next build` type check includes `tests/**` through `tsconfig.json` (`"include": ["**/*.ts"]`), so test files must type-check, including the `fake-indexeddb/auto` import.
- **WebCrypto passcodes.** PBKDF2-SHA256 at 600k is fine. Clamp `iterations` read from data (a hostile backup), and require a secure context (A14). Per-tab sessions in `sessionStorage` are copied into tabs opened via "Duplicate tab" or links with an opener, and signing out in one tab does not sign out the others. Document both in 2.5; they are acceptable.
- **Condition language.**
  - The Kleene semantics are correct (verified against the tables at `plan.md:819` to `plan.md:825`).
  - The only sources of `unknown` in a real application are `energetic_item` (product "not stated") and custom answers. Make blockers point at the input (Q6).
  - Make questions append-only (Q6).
  - Require tests at draft (Q11).
  - `describe(not(in …))` should read "neither … nor …".
- **Permissions and redaction through views.** Sound. Leaks: the draft audit scope (A3), helpers that combine capability and ownership checks (A13), and a mechanical test that pages never read raw collections (change 24). PA's "every entry" audit visibility conflicts mildly with "Platform admin access: no application content" (9.2), but params are IDs and counts only, so it is acceptable.
- **Seal, verify and key registry.**
  - The v2 payload (`astratest-seal-v2\n{digest}\n{keyId}\n{signedAt}`) fixes the unsigned `signedAt`/`keyId` (verified: `lib/server/keys.ts:28` signs only the digest bytes).
  - Registry-only verification fixes the forgery (verified at `app/api/v1/verify/route.ts:15`).
  - Remaining: the seal race (A1), fail-closed in production, the secret length check and the test cache (A10).
  - When `SEAL_SECRET` is first set, dev-key seals become `unknown_key` ("Not issued by this platform"). Note that in the UI copy for dev-sealed records.
- **Scheduler.** Configurable weights are straightforward. Moving set-up hours to the test needs per-batch maximum set-up, cap-on-placements and integer minutes (A11).
- **Ordering and dependencies across M1 to M4:** Q1, Q2, Q3, Q10.
- **Underestimated tasks** (TASTE re-sizing). Rough sizes with Claude Code assistance:

  | Task | Plan treats as | Realistic |
  | --- | --- | --- |
  | M1-06 and M1-07 (IndexedDB, dispatcher, cross-tab, gate) | one task each | L together: the concurrency details in A8 and A12 are the hard part |
  | M1-10 (Shell, nav, guards, UI kit) | one task | M-L |
  | M2-10 (checklist commands, validation, editor, condition builder, questions, overrides, preview, two pages) | one task | **XL; split into 3** |
  | M3-03 and M3-04 (two workspaces) | one task each | L each |
  | M4-05 (allocation, bumps, publish UI and route) | one task | L |
  | M4-09 (seal stack, routes, record page, public verify) | one task | L; half moves to M1 under change 3 |
  | M4-11 (T-092) | one task at the end | M, and it must grow per milestone, otherwise it becomes an XL debugging session at the end |
- **T-092 command-level test.** Necessary but not sufficient: it bypasses the dispatcher, routes and views. Upgrade it (test 15).
- **Deletion list.** Not provably safe as written; see section 6.

---

## 6. Deletion dry check (run against the real tree)

Method: a script (`drycheck.mjs`, kept in the session scratchpad, not in the repo) walked `app/`, `components/`, `lib/`, `tests/` and `scripts/`. It resolved every `import … from` and side-effect import (`@/`, relative, and the removed packages `geist` and `@fontsource/noto-sans-devanagari`), and listed every file that survives the plan's 1.4 delete list but imports a deleted path. Output:

| Surviving file | Imports that will be gone | When the plan fixes it | Fix proposed |
| --- | --- | --- | --- |
| `app/(console)/admin/page.tsx` | `@/lib/store`, `@/lib/i18n`, `@/lib/data/catalog`, `@/lib/nav`, `@/lib/select`, `@/components/reasons`, `@/lib/core/eligibility` (`SOP_RULES_VERSION`) | M1-12 rewrite | Delete in M1-01 |
| `app/(console)/audit/page.tsx` | `@/lib/store`, `@/lib/i18n`, `@/lib/nav` | M1-13 rewrite | Delete in M1-01 |
| `app/(console)/layout.tsx` | `@/lib/useHydrated`, `@/lib/i18n` | M1-10 rewrite | Stub in M1-01 |
| `components/Shell.tsx` | `@/lib/store`, `@/lib/i18n`, `@/lib/nav`, `@/lib/data/catalog`, `@/lib/types` | M1-10 rewrite | Stub in M1-01 |
| `components/ui.tsx` | `@/lib/store`, `@/lib/i18n` | M1-10 rewrite | Stub in M1-01 (keep `Panel`, `Head` without `DemoTag`, `Tag`) |
| `app/layout.tsx` | `geist/font/sans`, `geist/font/mono`, `@fontsource/noto-sans-devanagari/400.css` and `/600.css` (packages removed in M1-01) | M1-03 rewrite | Do M1-03 inside M1-01 or keep the packages until M1-03 |
| `lib/core/scheduler.ts` | `../types`, `../data/catalog` | M1-02 | Final rewrite in M1 (change 3) |
| `lib/core/seal.ts` | `../types` | M1-02 | Final rewrite in M1 (change 3) |
| `lib/server/validate.ts` | `../types` | M1-02 | Final rewrite in M1 (change 3) |
| `app/api/v1/allocate/route.ts` | `@/lib/types` | M1-02 | Final rewrite in M1 (change 3) |

Coupling that is not an import: `app/api/v1/key/route.ts:7` reads `k.demo`. The M1-02 rename to `dev` breaks it, despite "no behaviour change" (`plan.md:112`).

Deleted modules that nothing else imports once their importers are deleted: `lib/data/*`, `lib/i18n*.ts`, `lib/nav.ts`, `lib/select.ts`, `lib/store.ts`, `lib/types.ts`, `lib/useHydrated.ts`, `lib/core/eligibility.ts`, `lib/core/match.ts`, `components/Journey.tsx`, `components/reasons.ts`, `components/RecordView.tsx`, `scripts/*`, `tests/core.test.ts`, `tests/i18n-keys.test.ts`. All of their importers are inside the delete list (the `apply`, `book`, `buyer`, `check`, `evidence`, `facility/[id]`, `find`, `home`, `ministry`, `operator`, `order`, `programme`, `qa`, `range`, `record` and `verify` pages, plus `app/page.tsx`).

**Provably safe deletion order (proposed M1-01):**

1. Add `tests/hygiene.test.ts`, so vitest has a test file.
2. Delete the plan's 1.4 list, plus `app/(console)/admin/page.tsx` and `app/(console)/audit/page.tsx`.
3. Replace `app/layout.tsx` (no Geist or Devanagari), `app/(console)/layout.tsx`, `components/Shell.tsx` and `components/ui.tsx` with stubs that import nothing deleted.
4. Write `lib/domain/types.ts` (old M1-04).
5. Rewrite `lib/core/{scheduler,seal,sha256}.ts`, `lib/server/{keys,registry,sealService,validate}.ts` and `app/api/v1/{allocate,seal,verify,key}/route.ts` (change 3).
6. Edit `package.json` and run `npm install`.
7. `npm run build && npm test` pass.

Re-run `drycheck.mjs` (or the hygiene test's import scan) after step 3; it must print nothing.

---

## 7. Failure modes registry

| # | New codepath | Realistic failure | Test? | Handling? | User sees | Critical gap? |
| --- | --- | --- | --- | --- | --- | --- |
| F1 | `sealRecord` | Record changes in another tab during the seal fetch | No | No | Later "Tampered", unexplained | **CRITICAL** (A1) |
| F2 | `addProposal` | Milestone accepted in another tab during the allocate fetch | No | No (bump guard only) | Wrong published schedule | **CRITICAL** (A2) |
| F3 | Audit scope for drafts | Facility sees `application.drafted` | No | No | Privacy leak, unnoticed | **CRITICAL** (A3) |
| F4 | `openFile` new tab | Safari popup block after await | No | No | Nothing happens; access still logged | **CRITICAL** (A9) |
| F5 | Scheduler mixed set-up hours | Day overbooked by unpaid set-up | No (the invariant test would mis-compute) | No | A published schedule that cannot be run | **CRITICAL** (A11) |
| F6 | `openFile` HTML/SVG | Script runs in the app origin | No | No | Silent | High (A9) |
| F7 | `loadDb` under StrictMode | Double migration or snapshot | No | No | Usually nothing; rare data loss | High (A8) |
| F8 | `RequireSession` | Redirect to sign-in on reload | No | No | Visible, annoying | High (A7) |
| F9 | `useSearchParams` | `next build` fails | Build | No | Build error | High, visible (A6) |
| F10 | Request lines after submit | Firm cannot answer via the line | No | Refused | Visible error | Medium (Q4) |
| F11 | Declined waiver | Line cannot be fixed | No | No | Stuck application | Medium (Q5) |
| F12 | Removed platform question | Permanent blocker | No | No | Stuck application | Medium (Q6) |
| F13 | Quota exceeded | Write fails | No | No | Cryptic DOMException | Medium (change 19) |
| F14 | Non-secure origin | `crypto.subtle` undefined | No | No | TypeError | Medium (A14) |
| F15 | Backup import with low counters | ID reuse later | No | No | Silent, much later | Medium (change 20) |
| F16 | Backup export of large files | String or stack overflow | No | No | Export crash | Medium (P2) |
| F17 | Blocked IndexedDB upgrade | Tab hangs or wrong message | No | Partly | "Storage unavailable" (wrong) | Low (A8) |
| F18 | Dev key in production | Forgeable valid seals | Planned (dev flag) | Warning | Warning banner | Low with fail-closed (A10) |
| F19 | Key cache in tests | Flaky seal tests | n/a | No | CI flake | Low (A10) |
| F20 | Migration throws | Upgrade failed | Planned | Abort + raw download | Clear screen | Covered |
| F21 | Stale write | Lost update | Planned | StaleError | Clear message | Covered |
| F22 | Blob hash mismatch on import | Corrupt restore | Planned | Refuse all | Clear message | Covered |
| F23 | Allocate server down | No official run | Planned (UI) | Client preview, publish disabled | Banner | Covered |

**Critical gaps: 5** (F1 to F5).

---

## 8. NOT in scope (considered and deferred, with rationale)

- **Playwright or Cypress browser automation.** The plan's decision stands. The node integration tests (dispatcher, routes, views) plus the manual script cover the integration seams. Browser-only failures (popups, hydration, focus, contrast) stay manual. Revisit with T-095.
- **Signing allocation results with the platform key.** This would make "computed by the server" verifiable. With change 7 the command recomputes the allocation itself, so integrity no longer depends on who computed it. Defer to P1, with T-049 two-person publish.
- **Blob garbage collection.** Harmless growth at pilot scale; P1.
- **Server-side rate limiting and body-size caps on public `/api/v1/verify` and `/api/v1/seal`.** Stateless routes with strict parsers; P1 with T-095.
- **Session timeout and lockout after wrong passcodes.** T-042 (P1); the prototype label covers it.
- **Key rotation UI (T-064).** The registry parser exists in P0.
- **Per-entity IndexedDB stores.** One document is right at this scale (9.1-4); revisit only when the perf test shows a cost.
- **Observer sign-offs and dissent (workshop G-58, G-64).** P1.
- **CSV exports.** P1; they must reuse the same views.
- **Hindi (T-083).** P2 with `next-intl`.

## 9. What already exists

See the Step 0 table. In short, the plan correctly reuses the key derivation, isomorphic SHA-256, the strict-validator pattern, `fill()`, the IST formatters, the `server-only` alias, the security headers, zustand and the batching algorithm. It unnecessarily rebuilds the scheduler and seal stack twice (Q3). It drops the old `eligibility.ts` and `match.ts`, which is correct because both are welded to the seed catalog (`lib/core/eligibility.ts:2` imports `../data/catalog`).

## 10. Worktree parallelisation

| Step | Modules touched | Depends on |
| --- | --- | --- |
| S1 Clean slate, types, final core/server (M1-01, 02, 04, change 3) | `lib/core`, `lib/server`, `lib/domain/types`, `app/api`, stubs | — |
| S2 Theme and fonts (M1-03) | `app/globals.css`, `app/layout.tsx` | S1 |
| S3 Persistence and dispatcher (M1-05 to 07) | `lib/domain/{schema,ids,audit,migrations}`, `lib/client` | S1 |
| S4 Identity, permissions (M1-08, 09) | `lib/core/passcode`, `lib/domain/{commands/auth,platform,permissions}` | S1 |
| S5 Shell and pages (M1-10 to 13) | `components`, `app/(public)`, `app/(console)` | S2, S3, S4 |
| S6 Condition and merge engines (M2-08, 09) | `lib/core/{condition,checklist}` | S1 |
| S7 M2 commands | `lib/domain/commands` | S4 |
| S8 M2 pages | `app`, `components` | S5, S6, S7 |
| S9 Eligibility rulings and docStatus/search/quarter (M3-08 core, M2-11 core, M2-12 core, M4-03 core) | `lib/core` | S1 |

Lanes:
- Lane A: S1, then S3, then S5, then S8 (sequential; the spine).
- Lane B: S2 (after S1; touches only theme files).
- Lane C: S4 (after S1, in `lib/domain/commands`, alongside S3's `lib/domain` core files; coordinate on `lib/domain/audit.ts`).
- Lane D: S6 and S9, pure `lib/core` modules (after S1; fully independent).

Execution order: S1 first. Then launch B, C and D in parallel worktrees, alongside A's S3. Merge, then S5, then S7 and S8.

Conflict flags: C and A's S3 both touch `lib/domain/`. Split ownership by file: S3 owns `schema`, `ids`, `audit`, `migrations`, `files`; C owns `commands/*` and `permissions`. M3 and M4 UI work is sequential on `app/` and `components/`.

---

## 11. Implementation tasks (from this review's findings)

- [ ] **T1 (P1, human ~2h / CC ~20min)** M1-01 complete the delete and stub list, plus a hygiene test first. Source: Q1 and section 6. Files: `app/(console)/{admin,audit}/page.tsx`, `app/(console)/layout.tsx`, `components/{Shell,ui}.tsx`, `app/layout.tsx`, `tests/hygiene.test.ts`. Verify: `npm run build && npm test` after M1-01.
- [ ] **T2 (P1, ~15min / ~5min)** Reorder M1-04 before M1-02. Source: Q2. File: `docs/plan.md`.
- [ ] **T3 (P2, ~1d / ~1.5h)** Final scheduler and seal stack in M1. Source: Q3, A10, A11. Files: `lib/core/{scheduler,seal,sha256}.ts`, `lib/server/*`, `app/api/v1/{allocate,seal,verify,key}/route.ts`. Verify: `tests/{scheduler,seal,routes}.test.ts`.
- [ ] **T4 (P1, ~2h / ~20min)** Commands return results; actor override; session `orgId: null`. Source: A4, A5. Files: `lib/domain/commands/types.ts`, `lib/domain/audit.ts`, `lib/client/{store,session}.ts`.
- [ ] **T5 (P1, ~2h / ~20min)** Canonical-string check in `sealRecord`. Source: A1. Files: `lib/domain/commands/records.ts`, `tests/records.test.ts`.
- [ ] **T6 (P1, ~3h / ~30min)** `addProposal` recomputes inputs and allocation. Source: A2. Files: `lib/domain/commands/windows.ts`, `tests/windows.test.ts`.
- [ ] **T7 (P1, ~1h / ~10min)** Draft-only audit scope. Source: A3. Files: `lib/domain/commands/application.ts`, `tests/redaction.test.ts`.
- [ ] **T8 (P1, ~1h / ~10min)** No `useSearchParams`; use the `searchParams` prop. Source: A6. Files: `/later`, `/sign-in`, `/applications/new`, `tests/hygiene.test.ts`.
- [ ] **T9 (P1, ~2h / ~20min)** Session read in the gate; `sessionStatus`. Source: A7. Files: `components/{DbGate,Guard}.tsx`, `lib/client/session.ts`.
- [ ] **T10 (P1, ~4h / ~40min)** Idempotent `loadDb`, in-transaction migration, `add` on first create, blocked/versionchange handling, schemaVersion check on write, reload via loader. Source: A8. Files: `lib/client/idb.ts`, `tests/idb.test.ts`.
- [ ] **T11 (P1, ~2h / ~20min)** Safe `openFile`: synchronous `window.open`, download fallback, MIME allow-list. Source: A9. Files: `lib/client/files.ts`, `tests/files.test.ts`.
- [ ] **T12 (P2, ~3h / ~30min)** `createDispatcher` factory and node harness. Source: A12. Files: `lib/client/store.ts`, `tests/dispatch.test.ts`.
- [ ] **T13 (P2, ~2h / ~20min)** Scheduler: per-batch maximum set-up, cap on placements, integer minutes. Source: A11. Files: `lib/core/scheduler.ts`, `tests/scheduler.test.ts`.
- [ ] **T14 (P2, ~3h / ~30min)** `assertFacilityCap`/`assertFirmCap` and the foreign-org command sweep. Source: A13. Files: `lib/domain/permissions.ts`, `tests/permissions.test.ts`.
- [ ] **T15 (P2, ~3h / ~30min)** Request-line projection, waiver re-open, append-only questions, fact references in blockers, tests required at draft. Source: Q4, Q5, Q6, Q11. Files: `lib/core/{checklist,condition}.ts`, `commands/application.ts`.
- [ ] **T16 (P2, ~3h / ~30min)** `validateDb`, counter checks, chunked backup, iteration clamp, quota mapping. Source: changes 19 and 20, P2. Files: `lib/client/backup.ts`, `lib/domain/validateDb.ts`, `lib/core/passcode.ts`.
- [ ] **T17 (P2, ~1d / ~2h)** Incremental T-092 through the dispatcher, routes and views, plus version fixtures. Source: test review. Files: `tests/e2e.test.ts`, `tests/routes.test.ts`, `tests/fixtures/`.
- [ ] **T18 (P2, ~1h / ~10min)** Secure-context gate; `engines >=20`; fail-closed seal in production; secret length; key cache reset. Source: A10, A14. Files: `components/DbGate.tsx`, `package.json`, `lib/server/{keys,registry}.ts`.
- [ ] **T19 (P3, ~2h / ~20min)** Immer drafts and the perf budget test. Source: P1, Q8. Files: `lib/client/store.ts`, `tests/perf.test.ts`.
- [ ] **T20 (P3, ~1h)** Plan text fixes: dependency moves (Q10), pseudonym rule (Q12), future-date warning (Q13), task splits. File: `docs/plan.md`.

(The JSONL artifact for `/autoplan` was not written: this run had no gstack project slug, and the caller asked for the doc outputs only.)

## 12. Completion summary

- Step 0, scope challenge: scope accepted as-is (complexity smell noted; justified by the ticket count; layering tests added).
- Architecture review: 15 issues (A1 to A15), 9 of them P1.
- Code quality review: 13 issues (Q1 to Q13).
- Test review: diagram produced; 44 gaps (6 [→E2E] manual, 11 [→INT]); 16 test additions specified; no regressions.
- Performance review: 6 notes, 2 actionable (P1 clone cost, P2 backup size).
- NOT in scope: written (10 items).
- What already exists: written.
- TODOS.md updates: none created (no TODOS.md in the repo; deferrals live in "NOT in scope" and plan 1.3/9.4).
- Failure modes: 23 listed, **5 critical gaps** (F1 to F5).
- Outside voice: skipped (the caller asked for it to be skipped).
- Parallelisation: 4 lanes; 3 can run in parallel after S1, and 1 spine lane is sequential.
- Lake score: 31 of 33 recommendations chose the complete option. The two exceptions are both deferrals with a stated reason: allocation signing, and generic stale messages instead of per-entity ones.

---

## PROPOSED PLAN CHANGES

Numbered. Each gives the task or section, what to change, why, and effort with Claude Code assistance (XS < 15 min, S < 1 h, M 1 to 3 h, L 3 h+). Decision type in brackets.

1. **M1-01 / 1.4.** Add to the delete list `app/(console)/admin/page.tsx` and `app/(console)/audit/page.tsx`. In the same task, replace `app/layout.tsx`, `app/(console)/layout.tsx`, `components/Shell.tsx` and `components/ui.tsx` with compiling stubs, and create `tests/hygiene.test.ts` first. Why: nine survivors import deleted modules or removed packages (section 6), and `vitest run` fails with no test files. Effort: S. [MECHANICAL]
2. **M1 task order.** Renumber so domain types (M1-04) come before M1-02. Why: M1-02 imports `SchemeId` from `lib/domain/types.ts`. Effort: XS. [MECHANICAL]
3. **M1-02, M1-14, M4-01, M4-09.** Write the final `lib/core/scheduler.ts`, `lib/core/seal.ts` (v2), `lib/server/{keys,registry,sealService,validate}.ts` and the `allocate`/`seal`/`verify`/`key` routes in M1, with their final tests. Drop the "local types" interim and the temporary `tests/core.test.ts`. M4 keeps only the commands and UI. Why: removes throwaway work, fixes the live verify-with-posted-public-key forgery (`app/api/v1/verify/route.ts:15`) at M1, and gives `/admin` the final `/api/v1/key` shape. Today's rename of `demo` breaks `key/route.ts:7`. Effort: M (moved, not added; net saving of about S). [TASTE]
4. **2.4 `Command` type.** Change to `Command<I, R = void>` returning a result, with `dispatch` returning `Promise<R>`. `createDraft`, `registerFirm`, `registerFacility`, `createWindow`, `createRecord` and `raiseRequest` return their IDs. Why: the UI must navigate to created entities and set the session after registration. Effort: XS. [MECHANICAL]
5. **2.4 / 3.9 actor stamps.** Add `appendAudit(..., { actorOverride })` for bootstrap, registration and sign-in. Session becomes `{ accountId, orgId: Id | null }` until an org is chosen, and sign-in stamps the account's first membership. Why: these entries otherwise have no defined actor, and `ActorStamp.orgId` is required. Effort: XS. [MECHANICAL]
6. **3.7 `sealRecord`.** The input includes the canonical JSON string that was sealed. The command rebuilds `canonicalV2(draftRecord)` and refuses on mismatch ("The record changed while it was being sealed. Seal it again."). Add a test. Why: closes critical gap F1. Effort: S. [MECHANICAL]
7. **3.6 / M4-05 `addProposal`.** The command recomputes `allocInputs(draft, window)` and the excluded set, refuses if they differ from the posted ones, and stores `allocate(inputs)` recomputed synchronously. Add a test. Why: closes critical gap F2, and the stored result is guaranteed to match its inputs. Effort: S. [MECHANICAL]
8. **4.4 audit scope.** Entries written while an application is `draft` (`application.drafted`, `application.deleted`, draft-time `application.waiver_requested`) carry only `firmId`. Add a redaction test for a facility viewer before and after submit. Why: closes critical gap F3 (tier 0 leak), including the M3-04 timeline. Effort: XS. [MECHANICAL]
9. **M3-06 / 4.3 `openFile`.** Call `window.open("about:blank")` synchronously in the click handler and navigate it after the bytes load, falling back to a download if it returns null. Open inline only pdf, png, jpeg, gif, webp and txt; download everything else as `application/octet-stream`; never inline HTML, SVG or XML. Why: critical gap F4 (silent popup block) and F6 (script in the app origin). Effort: XS. [MECHANICAL]
10. **M4-01 scheduler.** A batch's set-up on a day is the maximum `setupHours` of its members there; joining costs `trialHours + max(0, own − current)`. Count the per-firm cap on placements during placement. Use integer minutes internally. Add tests. Why: critical gap F5 (overbooking) and an unfair zero-placement outcome under the cap. Effort: S. [MECHANICAL for the cap and minutes; TASTE for max-set-up versus putting `setupHours` in the batch key]
11. **0.2 / 6.1 query strings.** Rule: never call `useSearchParams`; pages read the `searchParams` prop (`/later`, `/sign-in`, `/applications/new`). Add it to the hygiene test. Why: Next 14.1+ fails `next build` on `useSearchParams` without Suspense. Effort: XS. [MECHANICAL]
12. **2.5 / 5.6 session.** DbGate reads the session in the same effect as `loadDb`. Add `sessionStatus: "unknown" | "ready"`; `RequireSession` waits for it; `/home` uses `router.replace` in an effect. Why: otherwise every reload redirects to sign-in (fails M1 acceptance 3). Effort: XS. [MECHANICAL]
13. **2.2 / 2.3 `loadDb` and the write path.**
    - A singleton promise.
    - Read, migrate and write in one readwrite transaction.
    - `add` for the first create.
    - Map `blocked`/`versionchange` to "Close other tabs of this app".
    - The write transaction also checks the stored `schemaVersion`.
    - Every reload (after a `StaleError` or a broadcast) goes through the loader's checks.
    - `loadDb({ targetVersion, migrations })` is injectable, so T-003 acceptance 1 is automated.

    Why: StrictMode double effects, first-boot races, deploy skew, testability. Effort: S. [MECHANICAL]
14. **2.4 dispatcher.** Implement `createDispatcher({ storage, getCtx, onCommitted })`, with the base state taken inside the queued task. The browser instance is in `lib/client/store.ts`; node tests use `fake-indexeddb`. Why: T-092 and the cross-tab tests must exercise the real write path. Effort: S. [MECHANICAL]
15. **2.4 drafts.** Use immer `produce` with auto-freeze instead of `structuredClone(state.db)`. `assertAuditAppendOnly` keeps the length and `seq` checks, and edits to old entries throw because they are frozen. Add immer as a dependency. Why: the planned check cannot detect middle-entry edits (`plan.md:944`), and cloning the whole document per action (including every file open) is the main cost. Effort: S. [TASTE]
16. **DbGate / package.json.** Show "Open this prototype over HTTPS or on localhost" when `!isSecureContext || !crypto.subtle`. Set `"engines": { "node": ">=20" }`. Why: WebCrypto is undefined on LAN HTTP and in default Node 18, which the current engines field allows. Effort: XS. [MECHANICAL]
17. **2.6 / M4-09 keys.**
    - In production (`VERCEL_ENV === "production"`) without `SEAL_SECRET`, `/api/v1/seal` returns 503 and verify still works.
    - Treat a `SEAL_SECRET` shorter than 32 characters as dev.
    - Add `__resetKeysForTests()` or read the env on each `registry()` call.
    - The dev-sealed record copy also says these seals will read "Not issued by this platform" once a real secret is set.

    Why: the fallback secret is in the repo (`lib/server/keys.ts:10`); the module cache makes seal tests order-dependent. Effort: XS. [TASTE for fail-closed; MECHANICAL for the rest]
18. **2.2 dispatch errors.** Map `QuotaExceededError` (dispatch and `putBytes`) to "Browser storage is full. Export a backup and remove large files." Add a test with a stubbed `put`. Why: currently a cryptic DOMException. Effort: XS. [MECHANICAL]
19. **2.2 backup.**
    - Add `lib/domain/validateDb.ts`: a structural check, run at import and after every migration (collections are arrays; for every prefix, counter ≥ the maximum numeric ID suffix, else refuse; conditions validated; passcode `iterations` clamped to 1,000 to 2,000,000).
    - Export builds a `Blob` from parts with chunked base64 (no single giant string, no `fromCharCode(...spread)`), and warns above 200 MB.
    - The UI notes that backups contain passcode hashes.

    Why: an imported backup could otherwise reuse IDs or crash views, and large backups overflow string limits. Effort: S. [MECHANICAL]
20. **3.2 / 3.4 request lines.** Merged request lines are a read-only projection of the `DocumentRequest`, answered only through `respondToRequest`. The apply-stage freeze excludes `source: "request"`. For submitted applications, lines = `bound.lines` + live request lines. Why: rule 3 places request lines in the apply stage, which `plan.md:893` freezes, and two answer paths would diverge. Effort: XS. [MECHANICAL]
21. **3.4 waivers.** `decideWaiver(accepted: false)` after submit re-opens that one line for the firm. Add a test. Why: otherwise a declined apply-stage waiver is an unfixable dead end. Effort: XS. [MECHANICAL]
22. **3.1 / 3.2 questions and blockers.** Questions are append-only per layer (retire, never delete; text stays resolvable). `questionsIn` returns `{ kind: "question" } | { kind: "fact" }`, so "unknown" blockers point at the energetic yes/no input or the exact question. Why: a removed platform question creates a permanent blocker, and energetic "not stated" gives a blocker with no target. Effort: S. [MECHANICAL]
23. **M2-10 `editChecklistDraft`.** The command assigns keys to new lines and questions from `nextLineNo`/`nextQuestionNo`, and refuses keys that are neither in the draft nor in any published version. Add a test. Why: keeps "never reused inside its layer" (`plan.md:496`) when the client sends whole content. Effort: XS. [MECHANICAL]
24. **Section 2.7 dates and DRY.**
    - Move `istDate(iso)`/`todayIST` into `lib/core/dates.ts`; commands derive today from `ctx.now`; views take `today` as an argument.
    - One `isFirstTimeAt(db, firmId, facilityId, before?)` serves both `factsFor` and `allocInputs`.
    - One `schemaVersion` (in `meta`).

    Why: pure commands cannot import `lib/client`; duplicated definitions drift. Effort: XS. [MECHANICAL]
25. **4.1 permissions.** Add `assertFacilityCap(db, actor, facilityId, cap)` and `assertFirmCap(db, actor, firmId, cap)` (capability plus ownership in one call), and a command registry. `tests/permissions.test.ts` runs every command with a foreign-org actor and expects `forbidden`. The M1-09 test covers platform rows; complete the matrix in M2-14. Why: roughly 45 commands each re-implementing the ownership check is the likeliest cross-org bug; the full matrix needs M2 role holders. Effort: S. [MECHANICAL]
26. **M1-14 hygiene (architecture tests).** Add checks:
    - `lib/core/**` and `lib/domain/**` import nothing from `react`, `next`, `zustand`, `idb`, `@/lib/client`.
    - `app/**` and `components/**` never match `db\.(applications|slotRequests|audit|accessLog|docRequests|records|firmDocuments)`.
    - Every `app/**/page.tsx` starts with `"use client"`.
    - No `useSearchParams`.
    - The ban list is case-sensitive; say so.

    Fold M4-11's import-graph check in here. Why: rules 0.2, 0.4 and 2.4 are otherwise convention only. Effort: XS. [MECHANICAL]
27. **M4-11 / T-092.**
    - Create `tests/e2e.test.ts` in M1 (section 8 steps 1 to 4) and extend it per milestone (5 to 12 in M2, 13 to 20 in M3, 21 to 30 in M4).
    - Run it through `createDispatcher` on `fake-indexeddb`.
    - Call the real route handlers (`POST` from `app/api/v1/{seal,verify,allocate,eligibility}/route.ts`) instead of library functions.
    - Assert views (`queueView`, `visibleAudit`, access log, `ministryAggregates`).
    - After each step, JSON round-trip and `validateDb`.
    - At each schema bump, emit `tests/fixtures/db-v{n}.json` for migration tests, with an explicit exception to the "no fixtures" rule for these generated version fixtures.

    Add `tests/routes.test.ts`. Why: the command-only e2e bypasses the revision guard, the client/server canonical and allocate contracts, and the views; migrations need old documents that current commands can no longer produce. Effort: M. [MECHANICAL]
28. **Hidden dependencies (section 7 tasks).**
    - The `openFile` skeleton (check, then `logFileAccess`) moves from M3-06 to M2-02, because M2-03 logs evidence opens.
    - M2-04 says "six panels".
    - M3-08 also adds `RulingsList` to `/facilities/[id]` (section 8 step 13).
    - M4-02's queue preview moves after M4-05.
    - `lib/client/backup.ts` is created before M1-11's landing restore.

    Why: each task otherwise depends on later work. Effort: XS. [MECHANICAL]
29. **4.4 queue pseudonyms.** Number all firms in a window globally by first slot request; the viewer's own rows show "You"; `displayName` outside a window context returns "Another firm". Why: matches T-024's "Firm 2 · ..." acceptance and makes firm, RA and MO screens consistent; viewer-relative numbering is undefined for audit. Effort: XS. [TASTE]
30. **7.1 estimates.**
    - Split M2-10 into M2-10a (commands and validation), M2-10b (ChecklistEditor and ConditionBuilder) and M2-10c (ChecklistView preview, which uses the draft content of the layer being edited).
    - Split M3-03 and M3-04 each into lines and requests versus decision and timeline.
    - Mark M1-06/07, M4-05 and M4-09 as L.

    Why: they are underestimated, and one giant task hides progress and risk. Effort: XS (plan edit). [TASTE]
31. **3.4 draft guard.** `createDraft`/`updateDraft` require `testIds.length >= 1`. Why: a draft with no tests evaluates `test_family` conditions to false and hides lines instead of reporting unknown. Effort: XS. [MECHANICAL]
32. **9.1 risk 4.** Add `tests/perf.test.ts`: one dispatch on a db with 20,000 audit entries and 2,000 access events completes in under 250 ms in node, and the time is logged. Why: makes "revisit only if measured" actually measured. Effort: XS. [TASTE]
33. **M4-08 result form.** When `record.date` is after today, show "Trial date {date} is in the future" above the result form, without blocking. Separately, add to 9.3: T-086's per-entity "This application changed; reload" is replaced by the generic whole-document stale message, and T-024's pseudonym is now as in change 29. Why: the walk-through enters results for next-quarter placements, and the ticket deviations should be recorded. Effort: XS. [TASTE]

**Count: 33 proposed changes** (MECHANICAL 25, TASTE 6, mixed 2).

NO UNRESOLVED DECISIONS
