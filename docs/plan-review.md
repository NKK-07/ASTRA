# Plan review record for `docs/plan.md` (revision 2)

3 Nov 2026, branch `prototype/real-flow`. Inputs: `docs/review-ceo.md` (20 changes), `docs/review-design.md` (42), `docs/review-eng.md` (33), `docs/test-plan.md`. There were three Claude reviewers and no outside voice (Codex was unavailable). The revised plan is `docs/plan.md`; its "Review changelog" lists every change in one line.

## Rules used to decide

1. Apply every MECHANICAL change.
2. For TASTE changes, adopt the reviewer's recommendation. The design picks are fixed by instruction: 15 px body and 16 px inputs; 4/3/2 px radii; requests shown once under "Asked by the facility"; a collapsed "does not apply" list.
3. When reviews conflict, prefer the option that keeps the build green and the flow honest.
4. Never go below the user's constraints:
   - no demo data or demo profiles;
   - real registrations in the flow;
   - light theme;
   - browser-local storage;
   - a working end-to-end prototype;
   - no commits and no deploying.
5. The pitch page `index.html` is outside the build.

## Score summaries

| Review | Before | After the changes | Headline |
| --- | --- | --- | --- |
| CEO / strategy | Not scored numerically. Reversibility 4/5. 5 critical gaps. 13 of 23 error paths unhandled. | Verdict: "build the plan" with changes 1, 3, 6 and 7 non-negotiable. | Right product, under-planned proof: no way for evaluators to see the flow quickly; seal wording overclaims; no deploy path. |
| Design | 6/10. Passes: IA 5, states 5, journey 6, slop 7, system 5, responsive/a11y 2. | 8.5/10. Passes: IA 8, states 9, journey 8, slop 9, system 8, responsive/a11y 8. | Strong empty states and honesty copy, but no layout order, no busy, error or success states, and no responsive rules. Form borders failed contrast. |
| Engineering | 5 critical gaps (seal race, allocation race, draft audit leak, silent or unsafe file open, scheduler overbooking). Build red through M1. Planned coverage: 62% of code paths, 67% of user flows. | "No unresolved decisions" once the 33 changes are applied. | Sound foundation; sequencing and concurrency details needed fixing; T-092 had to exercise the real write path. |

## Decision audit trail

The classification column follows the reviewer's tag. "Mixed" means the reviewer tagged part of the change MECHANICAL and part TASTE. Rows marked "Decided by rule" were not judged separately; the rules above settled them.

| # | Phase | Decision | Class | Principle | Rationale | Rejected alternative |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | CEO-1 | Add `instanceId` to canonical v2 and the seal payload; verdict text says what a seal does not prove; log every seal and verify call | MECHANICAL | Honesty, verifiability | Anyone can post a record to `/seal`; IDs like `REC-0001` collide across browsers | Keep "signed by this platform" wording |
| 2 | CEO-2 | Public `/guide` page computed from real data | TASTE | Evaluators must see progress; no demo data | Turns the acceptance script into a map without seeding anything | Ship a sample backup (demo data by another name) |
| 3 | CEO-3 | Named command registry with JSON-only inputs now; pilot exit written as 9.5; T-095 stays out of P0 | MECHANICAL | User constraint (browser-local), reversibility | A cheap seam makes T-095 a persistence swap rather than a rewrite | Build the server now (violates the constraint); edit tickets.md priorities (the PM owns them) |
| 4 | CEO-4 | Show batching gain on the window page and in the MoD view | MECHANICAL | Pitch claim shown from real data | Both numbers are already computed | Leave the gain inside the result object only |
| 5 | CEO-5 | `/verify` shows record contents; export button named for QA and buyer hand-off | TASTE | Covers the procurement leg honestly | Uses only real sealed records | A buyer console (parked) |
| 6 | CEO-6 | Deploy-readiness check and a runbook for the user; nothing is deployed | MECHANICAL (adapted) | No deploying without the user | Gets the deploy benefits (secret, topology, smoke steps) without the action | Per-milestone preview deploys by the implementer |
| 7 | CEO-7 | Handle failures: insecure context, quota and clone errors, safe file open, BroadcastChannel feature-detect, eviction copy, diagnostics, case-sensitive hygiene | MECHANICAL | Visible, recoverable failures | Closes three critical gaps | Rely on generic browser errors |
| 8 | CEO-8 | Do not edit the pitch page; list it as a follow-up | TASTE (rejected) | Out of build by instruction | `index.html` is untracked and owned by the user | Change its copy now |
| 9 | CEO-9 | Request lines are answered only in their thread and views list `docRequests`; the firm sees them once, under "Asked by the facility" | MECHANICAL | Single answer path | Resolves the conflict with frozen apply-stage lines. Placement follows DES-28 | Show requests under "Needed now" as well |
| 10 | CEO-10 | Compute allocation in the browser; the command recomputes it; add "Re-check this schedule"; drop `computedBy` and the server gate | TASTE | Determinism; fewer failure modes | Server-only publish added a network dependency without adding trust | Server-required publish with a client-preview fallback |
| 11 | CEO-11 | Do not recreate `/api/v1/eligibility` | MECHANICAL | YAGNI; build stays small | No screen calls it. Conflicts with ENG-27; CEO wins | Keep a thin route and test it |
| 12 | CEO-12 | Keep the printable pack; reorder the cut list | TASTE | Adoption (paper files) | Officers put applications "on file" | Print pack first on the cut list |
| 13 | CEO-13 | Export, import and print checklist definitions | TASTE | The facility's own work leaves the browser | Seeds T-044; facility-entered data, not demo data | Checklist trapped in one browser |
| 14 | CEO-14 | MoD panels "requests after submission" and "time to decision / approval to trial" | TASTE | Measure from real timestamps | Answers the brief's open questions | SLA machinery (P1) |
| 15 | CEO-15 | Honesty copy at bootstrap and on backup export | MECHANICAL | Honesty | A judge becomes "MoD admin"; backups hold passcode hashes | Silence |
| 16 | CEO-16 | Relative delivery sequence and a cut trigger; dates left as an open question | MECHANICAL (adapted) | No task depends on unknown answers | The submission date is unknown | Invent dates |
| 17 | CEO-17 | Minimum responsive layout, merged with DES-11 | MECHANICAL | Tablets at ranges | Merged into one breakpoint table | Desktop only |
| 18 | CEO-18 | Optional local headless walk; T-092 runs as a node integration test | TASTE (adapted) | No deploys; the tool may not be installed | Integration coverage comes from ENG-27 | gstack walk against preview deploys |
| 19 | CEO-19 | Script fixes: re-upload the MSDS; `milestone_schedule` document; new steps | MECHANICAL | The script is the contract | Old steps 20 and 22 could not be run | Leave as written |
| 20 | CEO-20 | Enums live in `lib/core/reference.ts`; `lib/domain/types.ts` re-exports them | MECHANICAL | Layering | `core` must not import `domain` | `core` imports `domain` types |
| 21 | DES-1 | 15 px body, 16 px inputs, 14 px tables, sentence-case labels | TASTE | Readability for non-technical users | Pick fixed by instruction | 14 px body with 15 px monospace uppercase labels |
| 22 | DES-2 | `--line-strong` on every control border; corrected contrast notes | MECHANICAL | WCAG 1.4.11 | `--line-2` measured 1.77:1 | Keep `--line-2` |
| 23 | DES-3 | 4/3/2 px radii; no shadows or gradients; reduced motion | TASTE | Match the square pitch palette | Pick fixed by instruction | 12 px radius everywhere |
| 24 | DES-4 | Banner tones and a mapping for each banner | MECHANICAL | Consistency | Some banners in the plan had no tone | Ad hoc tones |
| 25 | DES-5 | Status vocabulary per viewer | MECHANICAL | Plain language | Raw enums would otherwise leak; firm and facility need opposite wording | Show raw status names |
| 26 | DES-6 | Formats for dates, due dates, sizes and fingerprints | MECHANICAL | Trustworthy stamps | `fmtDate` had no format | Unspecified |
| 27 | DES-7 | Inline success line, alert block for errors, no toasts | Mixed | Predictable feedback | Says where errors appear | Toasts |
| 28 | DES-8 | Confirm dialog contract, and a list of the actions that need one | MECHANICAL | Irreversible actions | Seal, publish and sign must not be one click | Single-click actions |
| 29 | DES-9 | Busy labels on every async button; the allocation label is local | MECHANICAL (adapted) | Feedback; consistency with CEO-10 | There is no server call for allocation | "Running allocation on the server…" |
| 30 | DES-10 | Skip link, page titles, truncation, breadcrumbs, readable honesty notes | MECHANICAL | Accessibility, honesty | Long legal names break the header | 11.5 px faint notes |
| 31 | DES-11 | Breakpoint table; menu sheet below 900 px | TASTE | Mobile use | An 11-item scrolling rail is unusable | Horizontal rail scroller |
| 32 | DES-12 | Accessibility contract | MECHANICAL | WCAG AA basics | `display:none` file input is keyboard-dead | Defer all of it to T-084 |
| 33 | DES-13 | Landing page with "How this prototype works" | TASTE | First five seconds | Explains the single-browser model | Hero page |
| 34 | DES-14 | Sign-in chooser grouped by organisation, with a filter | MECHANICAL | Scale | The walk creates 12+ accounts | Flat list |
| 35 | DES-15 | Handover panel after creating an account | MECHANICAL | Clear next step | The creator needs instructions | Nothing |
| 36 | DES-16 | Next steps as an ordered list | TASTE | Avoid tile mosaics | Shows progress | Card grid |
| 37 | DES-17 | Wizard stepper, PAN hint, facility-kind help | MECHANICAL | First interaction | The command runs once at the end | Single long form |
| 38 | DES-18 | Verifications list/detail with consequence notes; default copy allowed | MECHANICAL | Informed actions | Rule 0.1 now says copy is allowed, data is not | Strip the defaults |
| 39 | DES-19 | Plain role descriptions | MECHANICAL | Correct appointments | Owners need to know what each role can do | Labels only |
| 40 | DES-20 | Role-specific "Waiting for you" overview | MECHANICAL | First screen per role | Five roles had no first screen | Owner's list for everyone |
| 41 | DES-21 | Plain editor labels, sentence preview, locked platform lines, change summary | MECHANICAL | Plain language | The novel screen used schema words | Schema field names |
| 42 | DES-22 | Preview toggles in plain words; "Applies only if" | MECHANICAL | Plain language | Fact names would become labels | Raw fact keys |
| 43 | DES-23 | Firm workspace order | TASTE | Questions first because they block submit | The most-used screen | Panels in implementation order |
| 44 | DES-24 | Per-line provenance; collapsed "does not apply" list | TASTE | Brief decision 1 (where each line came from) | Pick fixed by instruction | Hide non-applicable lines with no trace |
| 45 | DES-25 | Attach-from-profile dialog; expired documents allowed with a warning | MECHANICAL | Brief rule 7: the profile is not a gate | The facility decides | Block expired documents |
| 46 | DES-26 | Waiver shown as "Ask to skip this" with every state | MECHANICAL | Plain language | The declined state was unspecified | "Waiver" jargon |
| 47 | DES-27 | Staff workspace order and inbox | MECHANICAL | "What needs me" first | Reasons shown for disabled actions | Unordered |
| 48 | DES-28 | Requests shown once, under "Asked by the facility" | TASTE | One answer path | Pick fixed by instruction; agrees with ENG-20 | Two places |
| 49 | DES-29 | Access log intro, grouping, lock on restricted files | MECHANICAL | Trust | A restriction must not look broken | Bare table |
| 50 | DES-30 | Ruling outcome as a word; readable source line | MECHANICAL | Provenance | Tiny faint source text defeats brief rule 10 | Icon only |
| 51 | DES-31 | Plain rule labels, preview column, save confirm | MECHANICAL | Fairness is legible | The weights are our invention | Numbers only |
| 52 | DES-32 | Window page by status, with a stepper | MECHANICAL | State machine | Ten sections otherwise | One long page |
| 53 | DES-33 | Schedule and waitlist columns | MECHANICAL | Fairness is legible | The plan said "table" with no columns | Unspecified |
| 54 | DES-34 | Queue "You" label, explainer, privacy note | MECHANICAL | Redaction explained | Hidden names otherwise read as hiding something | Bare redaction |
| 55 | DES-35 | "What counts toward your priority" with points | MECHANICAL | Predictability | Firms can predict their position | Factors without points |
| 56 | DES-36 | Record page order, readiness list, technical details | MECHANICAL | Follow the work | A disabled Seal button with no reason is a dead end | Unordered panels |
| 57 | DES-37 | Verdict block; failures never show a verdict | MECHANICAL | Never a false Valid | The trust screen | Verdict on any response |
| 58 | DES-38 | Page-level MoD empty state headed "No data yet"; tables | TASTE (adapted) | Keep T-030's acceptance text | Six empty boxes look broken | Remove the literal "No data yet" |
| 59 | DES-39 | Low-storage warning | MECHANICAL | Data safety | Quota errors are plausible | No warning |
| 60 | DES-40 | Keyboard-only, 360 px, 200% zoom, server-stopped checks | MECHANICAL | Testable accessibility | Acceptance only checked the focus ring | Focus ring only |
| 61 | DES-41 | Input limits and truncation | MECHANICAL | Robust layouts | Matches the validator limits | Unlimited input |
| 62 | DES-42 | Copy glossary and sentence case | MECHANICAL | Plain language | Clerks and founders are not engineers | Schema words in the UI |
| 63 | ENG-1 | Complete delete list, compiling stubs, hygiene test first | MECHANICAL | Build stays green | Nine surviving files imported deleted modules | Build red for 12 tasks |
| 64 | ENG-2 | Types before anything that imports them | MECHANICAL | Dependency order | M1-02 needed `SchemeId` | Old order |
| 65 | ENG-3 | Final scheduler, seal, verify and key-registry stack in M1 | TASTE | Build once; fix the live forgery bug early | Removes throwaway code; gives `/api/v1/key` its final shape | Interim local types, rewritten in M4 |
| 66 | ENG-4 | Commands return results (IDs) | MECHANICAL | Correct navigation | Looking up "the latest" breaks under concurrency | `void` commands |
| 67 | ENG-5 | `actorOverride`; session `orgId` may be null | MECHANICAL | Defined actors | Bootstrap and sign-in had no actor | Null actors |
| 68 | ENG-6 | `sealRecord` compares the canonical string | MECHANICAL | Integrity | Closes the seal race | Trust the client seal |
| 69 | ENG-7 | `addProposal` recomputes inputs and refuses on mismatch | MECHANICAL | Integrity | Closes the allocation race | Store the posted result |
| 70 | ENG-8 | Draft-time audit entries carry only `firmId` | MECHANICAL | Privacy (tier 0) | The facility would see drafts | Both IDs always |
| 71 | ENG-9 | Synchronous `window.open`, MIME allow-list, download fallback | MECHANICAL | Security, visible failure | Popup blocking; script in the app origin | Open after await via blob URL |
| 72 | ENG-10 | Per-batch maximum set-up, cap on placements, integer minutes | Mixed | Correct schedules | Overbooking and unfair zeros | Charge only the first member's set-up |
| 73 | ENG-11 | `searchParams` prop; never `useSearchParams` | MECHANICAL | Build stays green | Next 14 prerender error | Wrap in Suspense ad hoc |
| 74 | ENG-12 | Session read in DbGate; `sessionStatus` | MECHANICAL | No reload flash | Acceptance 3 would fail | Read in render |
| 75 | ENG-13 | Singleton, injectable loader; in-transaction migration; `add`; blocked handling | MECHANICAL | Data safety | StrictMode double effects; first-boot races | Naive loader |
| 76 | ENG-14 | `createDispatcher` factory with a node harness | MECHANICAL | Real write path under test | T-092 bypassed the guard | Hard-wired dispatcher |
| 77 | ENG-15 | immer drafts; append-only check by reference identity | TASTE | Performance; exact guard | Corrected: immer drafts can still edit old entries, so identity is checked | `structuredClone` with a last-seq check |
| 78 | ENG-16 | Secure-context gate; `engines >=20` | MECHANICAL | Visible failure | `crypto.subtle` is missing on plain-http LAN and in Node 18 | Crash |
| 79 | ENG-17 | Fail closed in production; secret length; key reset; dev-seal copy | Mixed | Honesty | Fallback secret is public | Always allow dev seals |
| 80 | ENG-18 | Quota error mapping | MECHANICAL | Visible failure | Cryptic DOMException otherwise | Generic error |
| 81 | ENG-19 | `validateDb`, counters, chunked backup, iteration bounds (refuse) | MECHANICAL | Data safety | ID reuse; string overflow; hostile backup | Clamp silently |
| 82 | ENG-20 | Request lines as a read-only projection | MECHANICAL | Single answer path | Agrees with CEO-9 | Two paths |
| 83 | ENG-21 | Declined waiver re-opens the line | MECHANICAL | No dead ends | Frozen line otherwise | Auto-raise a request |
| 84 | ENG-22 | Append-only questions; blockers name their input | MECHANICAL | No permanent blockers | Removing a question stranded applications | Delete questions |
| 85 | ENG-23 | Editor command assigns line keys | MECHANICAL | Provenance | The client could reuse keys | Client keys |
| 86 | ENG-24 | Pure dates; one first-time helper; one schemaVersion | MECHANICAL | DRY, purity | Commands cannot import client code | Duplicated logic |
| 87 | ENG-25 | Combined capability and ownership helpers; foreign-org sweep | MECHANICAL | Least privilege | The likeliest cross-org bug | Two separate checks in each command |
| 88 | ENG-26 | Architecture hygiene tests | MECHANICAL | Enforce rules | Conventions erode | Review only |
| 89 | ENG-27 | Growing T-092 through the dispatcher and route handlers, with version fixtures | MECHANICAL (adapted) | Real integration coverage | No eligibility route (CEO-11) | Command-level test only |
| 90 | ENG-28 | Hidden dependency fixes | MECHANICAL | Task order | Tasks depended on later ones | Old order |
| 91 | ENG-29 | Global pseudonyms per window | TASTE | Consistency with T-024 | Same label for every viewer | Viewer-relative numbering |
| 92 | ENG-30 | Task splits (56 tasks) | TASTE | One session per task | Underestimated tasks hide risk | XL tasks |
| 93 | ENG-31 | Drafts need at least one test | MECHANICAL | Correct conditions | Empty sets hid lines | Allow zero tests |
| 94 | ENG-32 | Performance budget test | TASTE | Measured risk | Makes risk 4 measurable | "Revisit if slow" |
| 95 | ENG-33 | Future-date warning; record ticket deviations | TASTE | Honest UI | The walk enters results for next-quarter dates | Block future dates |

Tally: 87 applied, 7 adapted (CEO-3, CEO-6, CEO-16, CEO-18, DES-9, DES-38, ENG-27), 1 rejected (CEO-8).

## Conflicts between reviews and how they were resolved

| Conflict | Resolution | Why |
| --- | --- | --- |
| CEO-11 (drop the eligibility route) vs ENG-27 (call it in e2e) | Route dropped; e2e calls seal, verify, key and allocate | No screen uses it; fewer endpoints; the pure function is tested |
| CEO-9 (request lines under "Needed now") vs DES-28 (once, under "Asked by the facility") | Design placement; CEO's single answer path kept | A request shown twice offers two answer boxes |
| CEO-10 (no server allocation) vs DES-9 copy ("Running allocation on the server…") | "Running allocation…" | Copy follows the architecture |
| CEO-6/18 (deploy previews, walks against deploys) vs the user's "no deploying" | Readiness check, runbook, local-only optional walk | User constraint |
| DES-38 (page-level MoD state) vs T-030 ("all panels show No data yet") | Page-level state headed "No data yet" | Keeps the ticket's acceptance checkable |
| ENG-15 (immer makes old entries throw) vs how immer drafts behave | immer adopted; guard checks identity | Drafts are writable; identity comparison is exact |

## Cross-phase themes (flagged by two or more reviews)

1. **Seal honesty and integrity**: CEO-1, DES-37, ENG-6, ENG-17. Instance-tagged payload, "What this does not prove", canonical-string check, fail-closed production.
2. **Safe and visible file opening**: CEO-7, ENG-9, design FileLink states. Synchronous open, allow-list, download fallback, missing-bytes message.
3. **Allocation trust and races**: CEO-10, ENG-7, DES-9. Local compute, command recompute, re-check.
4. **Requests after submit**: CEO-9, ENG-20, DES-28. Read-only projection, one place, one answer path.
5. **Busy, error and quota states**: CEO-7, DES-9, design pass 2, ENG-18. Error mapping table, busy labels, alerts, banners.
6. **Secure context and runtime**: CEO-7, ENG-16. Gate screen; Node 20.
7. **Responsive layout**: CEO-17, DES-11. One breakpoint table.
8. **Runnable acceptance script and real integration tests**: CEO-19, CEO-18, ENG-27, ENG-28.
9. **Backup safety**: CEO-15, ENG-19, DES-39. Hash warning, chunking, validation, storage warning.
10. **Layering and hygiene enforcement**: CEO-20, CEO-7(g), ENG-2, ENG-26.
11. **MoD view from real data, not empty boxes**: CEO-4, CEO-14, DES-38.

## Open questions (no task depends on the answers)

1. Seva Innovation Challenge submission date and demo format.
2. Hosting topology: one domain or two projects for the pitch page and the app.
3. Whether the product owner accepts a private rehearsal backup as a demo-day safety net.
4. First pilot facility: a proof range or a lab.
5. From the brief: staged or all-at-once requirements; who maintains checklists; a central owner's common list; who verifies registrations in production; which registries could verify Udyam, GST, CIN or DPIIT.

## Not in scope

- Server persistence and real authentication (T-095); recommended for P1 in plan 9.5.
- Deploying or publishing anything.
- Editing `index.html`.
- Shipped sample backups.
- Hindi.
- Buyer, QA inspection and order consoles.
- Withdrawal, waitlist promotion, closures and carry-forward.
- Charges, payments and refunds.
- Disputes.
- Notifications and SLA clocks.
- Owner-layer checklist UI.
- MoD drill-down.
- Signed published schedules.
- Playwright.
- Rate limiting on public routes.
- Session timeout and lockout.
- Observer sign-offs and dissent.
- Blob garbage collection.
- CSV exports.
- Key rotation UI.
