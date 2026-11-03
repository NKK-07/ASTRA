# Review of milestones M2 to M4 (code added since 319be86)

End-of-build review of branch `prototype/real-flow` at HEAD `011d306`. Read in full: every command in `lib/domain/commands/` for M3/M4 (application, requests, slots, allocation, windows, rule, records, access) plus staff, platform and the shared permission helpers; the views that carry privacy rules (access, redact, queue, schedule, audit, inbox, pack, staffApplication, requestThread, accessLog, ministry, allocation, windows, records, sealedRecords, guide); `validateDb`; the seal and verify client paths. Skimmed: checklist/firm/facility/registration commands (every lookup is scoped by the actor's own org), UI components, `core/verdict`, `core/eligibility`. Not run: `next build`. Date 4 Nov 2026.

## Result

| Command | Result before | Result after |
| --- | --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit` | clean | clean |
| `npx vitest run` | 57 files, 791 passed, 1 skipped | 58 files, 802 passed, 1 skipped |

| Severity | Found | Fixed | Left |
| --- | --- | --- | --- |
| BLOCKER | 0 | 0 | 0 |
| SHOULD-FIX | 5 | 5 | 0 |
| NIT | 8 | 1 | 7 |

No BLOCKER. Authorization held up: every M3/M4 command checks capability and then ownership against stored data (`assertOwnFirmCap`, `assertFacilityCap`, `assertOwnFacilityCap`), never an org id from input; the 3.8 guards (applicant-firm member cannot approve, reject or decide a waiver; verifier and confirmer must not be members) are in place; `signRecord` checks the held role and the firm side; `sealRecord` rebuilds the canonical string and refuses a changed record; sealed records refuse every record command; `addProposal` recomputes inputs and the bumped set; `publishWindow` needs the latest run to be newer than the last bump; bump and reinstate are append-only; apply-stage lines freeze after submit with the waiver re-open exception; the application completes only when every test has a sealed record; every file open in the UI that crosses an organisation goes through `FileLink` with a context and `logFileAccess` re-checks tier and role from stored data.

## SHOULD-FIX

### S1. `validateDb` did not check the M3/M4 collections (fixed)
- `lib/domain/validateDb.ts` (new block before the memberships check).
- Applications, requests, windows (proposals, bumps), slot requests and trial records were only checked for unique ids and counters. A backup with `windows[0].bumps` missing, a submitted application without its bound checklist, a record whose `files` is not a list, or a sealed record with no result passed import and then threw in pages (`win.bumps.filter`, `app.bound.lines`, `rec.files.map`).
- Fix: shape checks for each collection (status enums, lists, stamps, file records, proposal numbering from 1, bump sequence strictly increasing, published window has its published proposal, sealed record has a result). It still never throws. Test: `tests/review-m2-m4.test.ts` ("validateDb covers ..."), 13 malformed cases; the e2e backup restore (step 31) still passes on a real populated database.

### S2. Printable pack leaked the text of a restricted request reply (fixed)
- `lib/domain/views/pack.ts` (request messages).
- A request limited to "Safety officer" hid the reply in `requestThreadView` (text and files) but the pack for an operator still printed the reply text; only the files were removed.
- Fix: a reply the viewer's role cannot open is hidden whole in the pack too (text empty, `restricted` set); the print page copy now says "The reply is not printed in this copy." Test: "a restricted request reply is hidden whole from the printable pack" (operator hidden, safety officer and firm see it).

### S3. Published schedule showed another firm's bump reason (fixed)
- `lib/domain/views/schedule.ts` (`runView`: `bumpedAtRun`, waitlist reason), `components/ScheduleTables.tsx`.
- Plan 4.4: a bump reason is for staff, oversight and the bumped firm only. For a firm viewer, the "Bumped at this run" list printed `Bumped: <reason>` for every excluded request, including other firms' (labelled "Firm n"). Scenario: Beta is bumped with "Service trial needs day 1" and stays bumped at publish; Alpha reads that sentence on the window page.
- Fix: reason is empty for a non-own request when the viewer is a firm (also in the waitlist reason); the list shows "Bumped" alone. Test: "another firm's bump reason stays private in the published schedule" (also asserts the sentence appears nowhere in Alpha's serialized view and does appear for Beta).

### S4. MoD "sealed records" were counted in the quarter they were sealed, not the quarter of the trial (fixed)
- `lib/domain/views/ministry.ts` panel 5, `tests/e2e.test.ts` step 30.
- Plan M4-11 panel 5 and step 30 ("`/ministry` for the window's quarter ... 1 sealed record") count the record in the quarter of its trial date (the placement's day). The code used `seal.signedAt`, so a record sealed in November for a January window showed 0 in Q4 and 1 in Q3.
- Fix: `inQuarter(r.date)`. The e2e assertion that encoded the old behaviour now asserts 1 in the window's quarter. Added the M4-11 cases (`ministryAggregates` describe in `tests/review-m2-m4.test.ts`): empty db, one request per facility and scheme, bump listed with firm name, sealed by trial date, range without window, median of 1/3/10 is 3.
- Not changed, plan is inconsistent: step 30 also lists "statuses" and "requests after submission, time to decision" for the window's quarter, but M4-11 panels 3, 7 and 8 define them by submission, request and decision time. A window in the next quarter therefore shows 0 applications. I kept panels 3, 7 and 8 as M4-11 words them (the e2e assertions on the current quarter stay). If the product owner wants step 30 literally, panel 3 needs a different definition.

### S5. The public guide named drafts (fixed)
- `lib/domain/views/guide.ts` stage 7.
- `/guide` is readable signed out and by every facility; stage 7 printed "APP-0003 is still a draft", the firm's admin names and a link to the draft. Plan 3.4/4.2: a draft does not exist for anyone but its firm.
- Fix: the draft branch says only that an application is being prepared. Test: "the guide does not name a draft".

## NIT

- N1 (fixed). `facilityApplication` in `commands/application.ts` checked "is a draft" before ownership, so staff of another facility got `not_found` for a draft and `forbidden` for a submitted application and could tell them apart. Ownership is now checked first. Test: "a foreign facility cannot tell a draft from ... a submitted application".
- N2 (left). `sealRecord` checks the seal's shape and instance, not that `seal.digest` equals the hash of the canonical string (the command is synchronous, SHA-256 is async). The browser checks it before dispatching and `/verify` reports such a record as Tampered, so nothing false is ever shown as Valid. A hand-made dispatch could still store a mismatching seal.
- N3 (left, plan-mandated). `enterResult` may change the result after sign-offs; the signatures stay, so a signer can have signed an earlier outcome. Plan 3.7 says "editable until sealed (each change audited)". Consider clearing sign-offs on a result change.
- N4 (left). `recordVerification` stores the status the browser reports; it is an audit convenience, not evidence.
- N5 (left). `reopenRequest`, `waiveRequest` and `withdrawRequest` do not check the application status, so a request on a rejected application can still be waived or reopened.
- N6 (left, by design). `resetPasscode` lets a platform admin reset another admin's passcode, which lets one admin act as another. Needs a decision before pilot.
- N7 (left). The guide still shows registered names, ids and counts of submitted applications, requests and windows (including a draft window) to every viewer. The plan asks for names ("who acts next by role and registered name"); only the draft case was removed.
- N8 (left). On a window in state "proposed", firms can see the "Out of date: n bump changes" banner count (the allocation itself stays hidden from them).

## Checked and found sound (no finding)

Slot request guards (window open, closing date, calibre list, duplicate per application/test/window, milestone needs evidence); `reviewMilestone` after a proposal correctly makes publish refuse with "Inputs changed"; `allocInputs` uses `approvedAt` and `firstTime` as of the closing date; scheme funding cannot be flipped after submit (every selectable scheme is funded and a draft's link is fixed at submit, so no change was needed); queue pseudonyms are global per window and rows carry a view-local key; audit scope for drafts is firm-only with a second lock in `visibleAudit`; access events take file name, label and firm from stored data; the form controls use the shared `Field` primitives; all `dispatch` calls are typed, so input names match (tsc clean).
