# AstraTest Bharat: tickets from the stakeholder workshop

Source: `docs/workshop.md` (gap register G-01 to G-91) and `docs/research-brief.md`. Branch `prototype/real-flow`.

## Conventions

- **ID** T-nnn. **Priority:** P0 = required for the working prototype, P1 = next, P2 = later. **Size:** S (up to 1 day), M (2 to 4 days), L (a week or more).
- **Acceptance criteria use only data created in the app during the test.** Every test starts from an empty browser (cleared localStorage and IndexedDB). "Given" steps create the data through the UI or the store actions the UI calls. No fixtures, seed files or canned personas.
- Shorthand used in criteria: *a verified firm* = a firm registered in the test and approved by an admin registered in the test; *a verified facility* = the same for a facility, with its owner; *an approved application* = submitted by that firm to that facility and approved by its staff in the test.
- "Configurable" means stored as data editable by the named role, shown to affected users with its version, never a constant in code.

## Totals

| Priority | Tickets |
| --- | --- |
| P0 | 34 |
| P1 | 41 |
| P2 | 23 |
| **Total** | **98** |

## Epics

| Epic | Name | Tickets |
| --- | --- | --- |
| E1 | Foundations: clean slate, theme, local data layer | T-001, T-002, T-003, T-086, T-092, T-093, T-094, T-095 |
| E2 | Identity, registration and verification | T-004, T-006, T-007, T-008, T-009, T-032, T-033, T-034, T-035, T-042 |
| E3 | Organisations, staff and roles | T-005, T-010, T-011, T-036, T-037, T-039, T-040, T-041, T-043 |
| E4 | Facility definition: profile, tests, checklist | T-012, T-013, T-014, T-015, T-044, T-045, T-083, T-090, T-097 |
| E5 | Firm profile and documents | T-016, T-038, T-046, T-047, T-048, T-087, T-088 |
| E6 | Application lifecycle and reviews | T-017, T-018, T-019, T-031, T-050, T-051, T-052, T-072, T-089, T-096 |
| E7 | Reserved windows, allocation, queue | T-020, T-021, T-022, T-023, T-024, T-049, T-053, T-073, T-098 |
| E8 | Changes after publication | T-054, T-055, T-056, T-057, T-077, T-078, T-091 |
| E9 | Trial conduct and evidence | T-025, T-026, T-027, T-058, T-059, T-060, T-061, T-062, T-063, T-064, T-065, T-085 |
| E10 | Confidentiality and access | T-028, T-080 |
| E11 | Oversight, audit and reporting | T-029, T-030, T-069, T-071, T-079, T-081, T-082 |
| E12 | Charges, payment, refunds | T-066, T-067, T-068 |
| E13 | Disputes and conciliation | T-074, T-075, T-076 |
| E14 | Notifications and accessibility | T-070, T-084 |

---

## The prototype slice (all P0, 34 tickets)

The slice is the minimum that delivers, from an **empty browser**: register MoD admin, register a firm, register a facility and its staff with verification, define the facility checklist and tests, firm profile and documents, apply against the merged checklist, document requests from any reviewing role answered with a file, approval, reserved window with configurable weights, allocation and publish, trial record with files, sealing and verification, queue privacy, MoD aggregate view from real data, access log, light theme, no seed data.

Suggested milestones:

| Milestone | Tickets | Done when |
| --- | --- | --- |
| M1 Clean slate and identity | T-001, T-002, T-003, T-004, T-005, T-006, T-093, T-094, T-029 | App boots empty in the light theme; the first admin can be created; audit shows real actors |
| M2 Organisations and definitions | T-007, T-008, T-009, T-010, T-012, T-013, T-014, T-016, T-096 | MoD oversight account exists; a firm and a facility are registered and verified; facility staff and a confirmed range authority exist; the facility has tests and a checklist; the firm has a profile with documents |
| M3 Application and review | T-017, T-015, T-018, T-019, T-028, T-031 | Firm applies against the merged checklist; any reviewing role raises a request; the firm answers with a file; approval; firm sees the access log |
| M4 Window, trial, seal, oversight | T-020, T-021, T-022, T-023, T-024, T-025, T-026, T-027, T-030, T-092 | Window allocated with configured weights and published with privacy; record created, signed by real role holders, sealed, verified; MoD view is real; the end-to-end test passes |

### What we cut from P0, and why

| Cut | Why it can wait | Ticket |
| --- | --- | --- |
| Withdrawal, cancellation, waitlist promotion, closures after publish, carry-forward | The slice ends at a published schedule and one sealed trial; these need the slice first and are the first P1 block | T-050, T-054, T-055, T-056 |
| Charges, quotes, payment proof, refunds | Not in the done criteria; the SOP formula is unknown; the checklist already supports a "payment" line type so a facility can ask for proof manually | T-066 to T-068 |
| Per-test decisions, multi-product applications | One product and one decision per application is enough to prove the flow; data model leaves room (tests stored as lines) | T-051, T-089 |
| Safety gate, custody, visitors, observers beyond sign-off roles | The trial record with real sign-offs proves sealing; site logistics are P1/P2 | T-058, T-059, T-061 |
| Amendments, key rotation UI | Verification against a key registry is in P0 (T-027) so no forged seal passes; rotation and supersession come next | T-063, T-064 |
| Disputes and conciliation | Process and conciliator are unknown in the SOP; a bump already carries a logged reason in P0 | T-074 to T-076 |
| Notifications, SLA clocks, reporting beyond aggregates | Useful only with real volume; MoD aggregates in P0 come from real data | T-070, T-071, T-079 |
| QA inspection, buyer matching, programme body, order tracker | Existing pages depend on seed data and personas not in the slice; parked, not deleted (T-094) | T-038, T-094 |
| Server persistence | Brief fixes local-browser accounts for the prototype | T-095 |
| Offline capture, bilingual facility content, bulk onboarding | Pilot scale and connectivity needs are not yet measured | T-085, T-083, T-034 |

---

## Assumptions where reality is unknown (and the ticket that keeps us flexible)

| Unknown | What the app assumes for now | Flexibility built in |
| --- | --- | --- |
| The real application forms and document checklists ("requisite formats" not public) | Nothing; facilities define every line | Checklist as data, four layers, conditions, stages (T-013, T-014); free-form requests (T-018) |
| Whether facilities ask for everything at once or in stages | Either | Stage per line; one stage or four; open a stage early (T-013, T-019) |
| Whether a central owner (DRDO HQ, DGQA) wants a common list | May or may not | Owner-organisation layer, optional (T-014); clone (T-044) |
| Who verifies firm and facility registrations in production | The platform admin role (MoD-controlled) | Verifier is a role, not a named body; the label states what was checked (T-008, T-009) |
| Who verifies scheme sanctions | The reviewing facility, via a checklist line | Programme-body organisation type later (T-038) |
| Priority between Services and industry, allocation rule | Our defaults 40/30/20/10 and a four-field batching key, labelled as ours | Weights, cap, re-test weight, batching attributes configurable and versioned (T-021, T-012) |
| Bump policy (notice, limits) | No limit, reason mandatory | Configurable bump policy (T-098); objection path (T-074) |
| Charges formula and rate cards | None shown unless a facility enters one | Versioned rate card per facility (T-066); "payment" line type (T-013) |
| Which date governs the waiver if a sanction expires | Submit date | Facility setting (T-047) |
| Conciliation clause text and conciliator | Not modelled in P0 | Generic dispute case with an assigned conciliator role (T-075) |
| Retention periods for records and logs | Keep everything | Retention policy per record type (T-082) |
| Registry integrations (GST, Udyam, CIN, DPIIT) | None; human check of uploaded documents | Verification records evidence and checker; no integration promised (T-008) |
| Sign-off roles per test | Facility defines them per test | Required sign-off roles are test data (T-012, T-026) |
| No-show penalty | None | Configurable, default zero (T-057) |
| Whether facilities will maintain lists themselves | Yes for the pilot | Bulk onboarding and clone reduce data entry if not (T-034, T-044) |

---

## Tickets

### E1. Foundations

#### T-001 Remove all seed data, demo personas and the role switcher
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** none
- **Problem.** `lib/data/seed.ts`, `seed-files.json`, `seed-seals.json`, `scripts/seal-seed.mjs`, `PEOPLE`, `FIRMS`, `FACILITIES`, `APPLICANT_FIRM`, `OPERATOR_FACILITY`, `RANGE_FACILITY`, `LM7_REQUEST`, `DEMO_TODAY`, `otherRangeDemand`, the hardcoded ministry sparkline and hardcoded sign-off names in `components/RecordView.tsx` make the app a demo. The brief forbids all of it.
- **Build.** Delete those files and constants; remove `setRole` persona switching from the top bar; replace every reference with data from the store. Keep a standards-name list (e.g. MIL-STD-461G) only as optional suggestions. Remove "Reopen (demo)" and "Reset demo data".
- **Acceptance.**
  1. A repository search for the listed identifiers and for "Ananya", "SkyVeer", "Itarsi", "LM-7", "dtis-kanpur" returns no matches in `app/`, `components/`, `lib/` (docs excluded).
  2. On an empty browser every page renders without errors and shows empty states, not sample rows.
  3. No UI element lets a user become a role without signing in to a registered account.
  4. `npm run build` and `npm test` pass.

#### T-002 Light theme for the whole app
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** none
- **Problem.** `app/globals.css` uses dark Console tokens; brief requires the light range-paper palette.
- **Build.** Replace tokens: bg #E8E6E1, panel #F4F3EF, ink #15171A, hazard orange #EE7B1A/#B4530A, steel blue #2E5E8C; fonts Barlow Condensed, IBM Plex Sans, IBM Plex Mono. Remap status tones (ice, amber, red) for contrast on light panels.
- **Acceptance.**
  1. Every page has a light background; no dark panel remains.
  2. Body text, tags and buttons meet 4.5:1 contrast (3:1 for large text) measured with an automated checker on pages populated with data created in the test.
  3. Focus outlines are visible on every interactive element.

#### T-003 Local data layer: safe migrations, file store, stable IDs, backup
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** none
- **Problem.** `migrate` in `lib/store.ts` replaces the whole state with `{ lang }` on a version change, which would wipe real registrations. localStorage (~5 MB) cannot hold uploaded files. IDs (`APP-2026-` + 440 + length, `TR-2026-` + 1120 + length) collide after any removal.
- **Build.** Split the store into versioned slices with step-wise migrations that keep data. Store file bytes in IndexedDB keyed by SHA-256; the store holds metadata only. IDs from a persisted counter per prefix that never reuses, or random IDs. Admin "Export backup" / "Import backup" (JSON plus files).
- **Acceptance.**
  1. Register an account, bump the schema version with a no-op migration, reload: the account still signs in.
  2. Upload a 10 MB file to a profile document; reload; the file downloads with the same SHA-256.
  3. Create two applications, delete the draft one, create another: no ID is reused.
  4. Export a backup, clear the browser, import it: accounts, organisations and files are restored.

#### T-086 Cross-tab consistency
- **Priority** P1 · **Size** S · **Persona** Operator, Range Authority · **Depends on** T-003
- **Problem.** Two tabs can act on stale state (approve in one, reject in the other).
- **Build.** Listen to storage/BroadcastChannel events and refresh; each mutating action checks the record's `updatedAt` and refuses stale writes with a message.
- **Acceptance.** Open an application in two tabs, approve in tab A; in tab B the status updates within 2 s and "Reject" is refused with "This application changed; reload".

#### T-092 End-to-end test of the prototype slice
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** T-001 to T-031, T-093, T-094, T-096
- **Build.** One automated test (store-level, plus a browser test if the harness allows) that runs the done-criteria script from an empty store.
- **Acceptance.** The test registers an admin, MoD oversight account, firm, facility (proof range), facility staff and range authority; verifies firm and facility; defines tests and a checklist; builds the firm profile; applies; a safety officer raises a request; the firm answers with a file; approval; window, weights changed from default, request, allocation, publish; record with files, sign-offs, seal, verify; MoD aggregate shows 1 request; the firm's access log lists the reviewer's file opens. It fails if any seed module is imported.

#### T-093 First-run guidance and empty states
- **Priority** P0 · **Size** S · **Persona** All · **Depends on** T-001
- **Build.** On a fresh browser the landing page offers "Set up the platform (first admin)". Each console shows what to do next when empty (e.g. operator: "No applications yet. Make sure your checklist is published").
- **Acceptance.** On an empty browser, "Set up the platform" is the only registration offered until an admin exists; after that, firm and facility registration appear. Every list page shows an explanatory empty state.

#### T-094 Park consoles outside the slice
- **Priority** P0 · **Size** S · **Persona** All · **Depends on** T-001
- **Problem.** `/qa`, `/buyer`, `/programme`, `/order` depend on seed inspections, needs and personas.
- **Build.** Remove them from navigation and redirect their routes to a "Coming later" page; keep code in place for P1/P2 work. Remove the hardcoded inspection bodies from `share()` in the slice.
- **Acceptance.** No nav link reaches those routes; visiting them directly shows "Not part of this prototype"; build passes.

#### T-095 Server persistence and real authentication
- **Priority** P2 · **Size** L · **Persona** All · **Depends on** T-003
- **Build.** Replace the local store with API calls to a database on Indian-hosted infrastructure; server-side auth; files in object storage. Keep `lib/core` and API contracts.
- **Acceptance.** Two different browsers see the same application; a firm cannot read another firm's records by calling the API directly (403).

### E2. Identity, registration and verification

#### T-004 Prototype authentication
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** T-003
- **Build.** Sign up with name, email and passcode (min 8 chars), hashed with WebCrypto PBKDF2 and a per-account salt; sign in; sign out; a list of accounts registered in this browser to choose from, each requiring its passcode. Persistent banner "Prototype authentication: accounts live only in this browser".
- **Acceptance.**
  1. Register account A; sign out; sign in with a wrong passcode fails; correct passcode succeeds.
  2. The stored record contains a hash and salt, never the passcode.
  3. With accounts A and B registered, switching from A to B requires B's passcode.
  4. Duplicate email registration is refused.

#### T-006 Bootstrap the first MoD/platform admin
- **Priority** P0 · **Size** S · **Persona** MoD · **Depends on** T-004, T-005
- **Build.** When no admin exists, the only setup path creates the first platform admin account inside a "Platform (MoD)" organisation. After that, the bootstrap path disappears; further admins are added by an existing admin.
- **Acceptance.** Empty browser: bootstrap creates the admin; reload: bootstrap is no longer offered; a second admin can be added only from the first admin's console; the audit log shows both events with real actor names.

#### T-007 Appoint MoD oversight accounts and range authorities
- **Priority** P0 · **Size** S · **Persona** MoD, Range Authority · **Depends on** T-006, T-009
- **Build.** Admin creates MoD oversight accounts (read-and-report role). Range authority is a role on a verified proof-range facility, appointed by the facility owner and confirmed by an admin (both actions logged).
- **Acceptance.** Admin creates an oversight account that can sign in and see `/ministry` but cannot verify registrations. A facility owner appoints a range authority; until an admin confirms, that account cannot create windows; after confirmation it can.

#### T-008 Firm registration and verification
- **Priority** P0 · **Size** M · **Persona** PM (firms), MoD · **Depends on** T-004, T-005
- **Build.** Firm sign-up: legal name, type (startup, MSME, DPSU, large, proprietorship, other), address, identifiers (CIN optional, PAN, GST optional), signatory, registrant becomes firm admin. Upload of evidence documents. Status pending → verified / rejected with reason. Pending firms can build profiles and drafts but cannot submit. The verified badge shows "Documents checked by {verifier} on {date}; no registry lookup".
- **Acceptance.**
  1. Register a firm without CIN: allowed.
  2. While pending, "Submit application" is disabled with an explanation.
  3. Admin rejects with reason "PAN document unreadable": the firm admin sees the reason.
  4. Admin verifies: the firm can submit; the badge text names the verifier and date.

#### T-009 Facility registration and verification
- **Priority** P0 · **Size** M · **Persona** Facility Owner, MoD · **Depends on** T-004, T-005
- **Build.** Owner registers a facility: name, owning organisation (DRDO, DGQA, DGAQA, DTIS, Army, Navy, IAF, other: free text), kind (lab, proof range, field firing range, test range), location, nodal officer; uploads the authorising letter. Pending facilities can define profile and checklist but are not listed to firms. Admin verifies or rejects with reason.
- **Acceptance.** A pending facility does not appear in the firm's facility directory; after verification it does; a rejected facility shows the reason to its owner; the audit log has both events.

#### T-032 Duplicate identifier detection
- **Priority** P1 · **Size** S · **Persona** MoD, Operator · **Depends on** T-008
- **Build.** On firm registration compare PAN, GST, CIN with existing firms; show a warning to the verifier (not a block) listing the matching firms.
- **Acceptance.** Register firm A with PAN X; register firm B with PAN X: B registers, and the admin's verification screen for B shows "Same PAN as firm A".

#### T-033 Debarment or suspension of a firm
- **Priority** P1 · **Size** S · **Persona** MoD · **Depends on** T-008
- **Build.** Admin sets a firm to suspended with reason and dates. Suspended firms cannot submit or request slots; open applications show a banner to the facility.
- **Acceptance.** Suspend a verified firm: its submit button is disabled with the reason; the facility sees the banner on its open application; lifting the suspension restores submission; all logged.

#### T-034 Bulk onboarding of facility shells
- **Priority** P2 · **Size** M · **Persona** MoD, Facility Owner · **Depends on** T-009
- **Build.** Admin imports a CSV of facility shells (name, owner org, kind, location, nodal email). A user registering with a matching nodal email can claim the shell; claimed shells still go through verification.
- **Acceptance.** Import 3 rows; register with one nodal email; claim; the shell is pending verification, not verified.

#### T-035 Resubmission after a rejected registration
- **Priority** P1 · **Size** S · **Persona** PM, Facility Owner · **Depends on** T-008, T-009
- **Acceptance.** A rejected firm edits and resubmits; the verifier sees the previous rejection reason and the changes; history keeps both decisions.

#### T-042 Passcode reset by org admin and session timeout
- **Priority** P1 · **Size** S · **Persona** Operator, Facility Owner · **Depends on** T-004, T-005
- **Build.** An org admin (facility owner, firm admin) sets a one-time passcode for a member; member must change it at next sign-in. Session ends after configurable inactivity (default 30 min). Signed-in identity always visible.
- **Acceptance.** Owner resets an operator's passcode; operator signs in with it and is forced to set a new one; after the timeout the session ends; resets are logged.

### E3. Organisations, staff and roles

#### T-005 Organisations, memberships and permissions
- **Priority** P0 · **Size** M · **Persona** All · **Depends on** T-004
- **Problem.** `Role` is one global string in the store; nav is chosen by it.
- **Build.** Model: Account, Organisation (platform, firm, facility), Membership (account, organisation, roles, from, to). Permissions are checked by membership, not a global role. Navigation is built from the signed-in account's memberships; an account with several memberships picks the organisation context.
- **Acceptance.** An account that is a member of two firms sees an organisation picker and only the selected firm's data; an account with no facility membership cannot open `/operator` (redirected with a message).

#### T-010 Facility staff accounts created by the owner
- **Priority** P0 · **Size** M · **Persona** Facility Owner, Operator · **Depends on** T-005, T-009
- **Build.** Only the facility owner (or a co-owner) creates staff accounts or adds existing accounts as members with roles: operator, safety officer, range officer, QA liaison, range authority (needs admin confirmation, T-007). Roles are data so a facility can add a role name.
- **Acceptance.** The owner adds an operator and a safety officer; the operator cannot add staff (control absent and action refused); each addition is logged with the owner as actor.

#### T-011 Firm members and roles
- **Priority** P1 · **Size** S · **Persona** PM (firms) · **Depends on** T-005, T-008
- **Build.** Firm admin adds members: signatory, technical lead, member. Only the signatory can submit; any member can draft.
- **Acceptance.** A member drafts; submit is refused until the signatory submits.

#### T-036 Two owners and ownership transfer
- **Priority** P1 · **Size** M · **Persona** Facility Owner, MoD · **Depends on** T-010
- **Build.** A facility can have multiple owners; warning when only one. Transfer: current owner nominates; admin approves; old owner becomes read-only for a configurable hand-over period.
- **Acceptance.** Transfer is pending until admin approval; after approval the new owner can add staff and the old owner cannot.

#### T-037 Staff deactivation, reassignment and role history
- **Priority** P1 · **Size** M · **Persona** Facility Owner, Operator · **Depends on** T-010, T-043
- **Build.** Deactivate a membership with an end date; open items assigned to the person must be reassigned before deactivation completes. Role changes are dated. Past sign-offs remain valid and show the role held on that date.
- **Acceptance.** Deactivate an operator with two assigned applications: the owner is asked to reassign both; afterwards the person cannot sign in to that facility; their earlier sign-off still verifies and shows "range officer (until 12 Nov)".

#### T-039 Separation-of-duties checks
- **Priority** P1 · **Size** S · **Persona** MoD · **Depends on** T-005
- **Build.** Refuse: an admin verifying a firm or facility they are a member of; one account holding all required sign-off roles on one record (configurable per facility); an account signing as firm representative and facility witness.
- **Acceptance.** An admin who is also a member of firm F cannot verify F; the action is refused with the reason.

#### T-040 Conflict-of-interest declaration and recusal
- **Priority** P1 · **Size** M · **Persona** Operator, PM · **Depends on** T-010, T-043
- **Build.** Staff declare a conflict with a firm (private reason). Declared staff cannot be assigned to, open files of, or sign records for that firm's applications. The firm sees "A reviewer recused" without names.
- **Acceptance.** A safety officer declares a conflict with firm F; F's application files are hidden from them; F's timeline shows a recusal entry; the reason is visible only to the owner and admins.

#### T-041 Dated delegation
- **Priority** P2 · **Size** S · **Persona** Operator · **Depends on** T-010
- **Acceptance.** An operator delegates their role to a colleague for 3 days; the colleague can act; actions show "on behalf of"; the delegation ends automatically.

#### T-043 Assignment of applications to staff
- **Priority** P1 · **Size** S · **Persona** Operator · **Depends on** T-019
- **Acceptance.** Each submitted application has an assignee (default: unassigned, highlighted); reassignment is logged; "My work" shows only my assignments.

### E4. Facility definition

#### T-012 Facility profile: tests, limits, exclusions, sign-off roles
- **Priority** P0 · **Size** M · **Persona** Facility Owner, Range Authority · **Depends on** T-009
- **Problem.** Tests are code in `lib/data/catalog.ts`; batching attributes are free text, so "155mm" and "155 mm" do not batch.
- **Build.** The facility defines its tests: name, family, standards (pick from suggestions or type), trial hours, set-up hours, required sign-off roles, acceptance criterion text (optional). Controlled lists per facility for batching attributes (calibre, instrumentation, safety template). Item types not accepted and safety limits as text plus optional numeric limits. Nodal officer contact.
- **Acceptance.**
  1. A facility with no tests shows "No tests defined" to firms and cannot receive applications.
  2. Owner adds test "Static firing" with sign-off roles "range officer, safety officer"; it appears in the firm's test picker for that facility only.
  3. Calibre is chosen from the facility's list; free text is not accepted on slot requests.
  4. No test is shared with another facility unless that facility defines it.

#### T-013 Checklist builder (facility layer)
- **Priority** P0 · **Size** L · **Persona** Facility Owner, Operator · **Depends on** T-012
- **Build.** Lines with: name, reason shown to the firm, type (file, text, declaration, payment), condition (always; funded scheme; test family in a set; energetic item; first time at this facility; product category; custom yes/no question to the firm), required / optional / waivable, template file, stage (apply, after approval, before trial, after trial), validity check stage for dated documents, roles that may open it. Publish creates a version.
- **Acceptance.**
  1. Owner adds a "file" line, condition "energetic item", stage "before trial", visible to "safety officer"; publishes version 1.
  2. A firm whose application declares "energetic item: no" does not see that line; one that says "yes" sees it as upcoming.
  3. An operator without the line's role cannot open the files attached to it.
  4. Unpublished edits are not visible to firms.

#### T-014 Checklist layers and merge engine with provenance
- **Priority** P0 · **Size** M · **Persona** MoD, Facility Owner, PM · **Depends on** T-013
- **Build.** Pure function in `lib/core/checklist.ts`: merge platform defaults (admin), owner-organisation defaults (optional), facility lines and per-application requests; evaluate conditions; return lines with source and stage. A lower layer may tighten (optional → required) but not drop a platform line. Unit tests.
- **Acceptance.**
  1. Admin adds platform line "Unclassified data declaration"; it appears on every facility's merged list tagged "Platform default".
  2. A facility marking it optional is refused with the reason.
  3. The merged list shown to the firm shows a source tag for every line.
  4. Unit tests cover conditions, overrides and ordering, with inputs built in the test.

#### T-015 Checklist version binding
- **Priority** P0 · **Size** S · **Persona** Operator, PM · **Depends on** T-014, T-017
- **Build.** On submit the application stores the merged checklist snapshot and version. Later facility changes do not alter it; the operator may push a new line only as a document request (T-018).
- **Acceptance.** Submit against version 1; owner publishes version 2 with a new required line; the submitted application still shows version 1 and is not "incomplete"; a new application uses version 2.

#### T-044 Clone a checklist or test set
- **Priority** P2 · **Size** S · **Persona** Facility Owner · **Depends on** T-013
- **Acceptance.** Owner of two facilities clones facility A's checklist into B as a draft; edits in B do not change A.

#### T-045 Per-field visibility of the facility profile
- **Priority** P1 · **Size** S · **Persona** Facility Owner · **Depends on** T-012
- **Acceptance.** Owner marks "internal safety SOP" as staff only; a firm account does not see it; an approved applicant sees fields marked "applicants after approval".

#### T-083 Bilingual facility content
- **Priority** P2 · **Size** M · **Persona** PM, Facility Owner · **Depends on** T-013
- **Acceptance.** A line with an optional Hindi name and reason shows Hindi when the interface is Hindi; lines without Hindi fall back to English with a marker.

#### T-090 Facility downtime blocks on the general calendar
- **Priority** P2 · **Size** M · **Persona** Facility Owner, Operator · **Depends on** T-012, T-078
- **Acceptance.** Mark a chamber unavailable for dates; bookings on those dates are refused or flagged.

#### T-097 Facility suspension or deactivation
- **Priority** P2 · **Size** S · **Persona** MoD, Facility Owner · **Depends on** T-009
- **Acceptance.** A deactivated facility disappears from the directory; firms with open applications are notified and can withdraw; records stay verifiable.

### E5. Firm profile and documents

#### T-016 Firm profile, documents and products
- **Priority** P0 · **Size** L · **Persona** PM (firms) · **Depends on** T-008, T-003
- **Build.** Identity; recognitions (DPIIT, Udyam/MSME, ISO 9001, DGQA/DGAQA vendor registration, DRDO partner registration, PESO licence, other) each optional; scheme links with sanction letter, reference and end date; optional financials; products with category, specs and drawings. Every document: type, file (IndexedDB), issue date, expiry date, status (valid, expiring in 30 days, expired). The profile is never a gate by itself.
- **Acceptance.**
  1. A verified firm with no ISO and no recognitions can still create a product and apply.
  2. A document with an expiry date in the past shows "expired".
  3. Financials are not shown to any facility unless a checklist line requests them and the firm attaches them.
  4. Another firm's account cannot see this profile.

#### T-038 Programme body organisation and sanction confirmation
- **Priority** P1 · **Size** M · **Persona** MoD, PM · **Depends on** T-016
- **Build.** Organisation type "programme body" (iDEX, TDF, other), registered and verified by an admin, confirms a firm's sanction once; facilities see the confirmation instead of re-checking. Replaces `setSchemeStatus` on a global product.
- **Acceptance.** A programme-body account confirms firm F's sanction; F's next application shows "Sanction confirmed by {body} on {date}".

#### T-046 Document expiry and replacement on open applications
- **Priority** P1 · **Size** M · **Persona** PM, Operator · **Depends on** T-016, T-017, T-070
- **Build.** Warnings at a configurable lead time (default 30 days). Checklist lines declare the stage at which validity is checked; an expired document blocks only that stage. Replacing a document offers "update on open applications": creates a supplied response on each, never a silent swap.
- **Acceptance.** Attach a document expiring before the trial date to a "before trial" line: the trial step is blocked with the reason, the approval is not; the firm replaces it and pushes it to the application; the reviewer sees both versions.

#### T-047 Sanction expiry and the waiver date
- **Priority** P1 · **Size** S · **Persona** Facility Owner, MoD · **Depends on** T-016, T-066
- **Acceptance.** Facility setting "waiver judged on: submit date | trial date", default submit date, shown to firms; a sanction ending between submit and trial shows the waiver outcome per that setting.

#### T-048 Legal-entity change, rename, merger
- **Priority** P2 · **Size** M · **Persona** PM, MoD · **Depends on** T-008
- **Acceptance.** Firm submits a rename with a document; after verification the new name shows with "formerly"; sealed records keep the name as sealed; a merger moves open applications to the successor only after admin approval.

#### T-087 Unclassified-only declaration on upload
- **Priority** P1 · **Size** S · **Persona** MoD · **Depends on** T-016
- **Acceptance.** Every upload requires ticking "This file is unclassified"; the tick is stored with the file and the uploader.

#### T-088 Firm data export
- **Priority** P2 · **Size** S · **Persona** PM · **Depends on** T-016
- **Acceptance.** Firm admin downloads a zip of its profile, applications, request threads and sealed records with seals.

### E6. Application lifecycle and reviews

#### T-096 Facility directory from registered facilities
- **Priority** P0 · **Size** S · **Persona** PM · **Depends on** T-009, T-012
- **Problem.** `/find` and `rankFacilities` read the static catalog.
- **Build.** Directory lists verified facilities with at least one test; search by test name and standard; reasons shown come from facility data only (no "next slot in N days" unless computed from real windows).
- **Acceptance.** With two verified facilities created in the test, searching a test defined only by the second returns only the second; a pending facility never appears.

#### T-017 Apply against the merged checklist
- **Priority** P0 · **Size** L · **Persona** PM, Operator · **Depends on** T-014, T-016, T-096
- **Build.** Firm picks product, facility and tests; answers condition questions; sees the whole merged checklist grouped "needed now" and "upcoming" by stage with the source of each line; attaches profile documents or uploads new files; submits. On submit store a snapshot of exactly the files attached. Printable pack built from the application.
- **Acceptance.**
  1. Lines for later stages are visible but not required to submit.
  2. Submit is refused while a required "apply" line is empty; waivable lines can be left with a waiver request and a reason.
  3. After submit, replacing a profile document does not change what the facility sees.
  4. The application appears in that facility's inbox only.

#### T-018 Document and information requests from any reviewing role
- **Priority** P0 · **Size** M · **Persona** Operator, Facility Owner, Range Authority, PM · **Depends on** T-017, T-010
- **Problem.** One text-only `query`/`answer` pair, overwritten each time, operator only.
- **Build.** Any facility member with a reviewing role (and the range authority on slot-related matters) raises a request: what, why, due date, response type (file or text), visible-to roles. Firm answers with a file or text. States: open, supplied, waived (with reason), withdrawn. Many requests per application, each with a thread. Each action is audited.
- **Acceptance.**
  1. A safety officer raises "MSDS for the propellant, due in 7 days, file"; the operator raises a second text request; both are open at once.
  2. The firm answers the first with a file; status becomes supplied; the safety officer opens the file; the first request is unchanged by the second.
  3. The operator waives the second with a reason; the firm sees the reason.
  4. All four actions appear in the audit log with real actors.

#### T-019 Review and decision with stages
- **Priority** P0 · **Size** M · **Persona** Operator, Facility Owner · **Depends on** T-018
- **Build.** Statuses: draft, submitted, under review, awaiting firm, approved for stage N, approved, rejected, withdrawn, completed. Approve or reject with a reason category (outside capability, incomplete, safety, eligibility, other) plus text. Approval opens the next stage's lines; staff can open a stage early. Approval blocked while required requests are open (override with reason).
- **Acceptance.** Approving with an open required request is refused unless an override reason is entered; after approval "before trial" lines become "needed now" for the firm; a rejection shows category and text to the firm.

#### T-031 Eligibility rulings state their source
- **Priority** P0 · **Size** S · **Persona** PM, MoD · **Depends on** T-014
- **Problem.** `lib/core/eligibility.ts` labels rulings with invented "SOP §..." references and placeholder rates.
- **Build.** Each verdict carries source: SOP text (quote the public statement), facility rule (with version), or platform default. Remove `RATE` placeholder estimates; charges come from T-066 or show "No rate card published".
- **Acceptance.** No string "SOP §" remains; the waiver verdict for a funded scheme cites the 7 Oct 2026 ministry statement as "SOP (public statement)"; a facility-defined rule shows the facility's name and checklist version.

#### T-050 Withdrawal and cancellation of applications
- **Priority** P1 · **Size** S · **Persona** PM, Range Authority · **Depends on** T-019, T-023
- **Acceptance.** The firm withdraws at any stage with a reason; a withdrawn application with a published slot frees the slot and triggers T-055; the facility sees the reason; the action cannot be undone (re-apply via T-052).

#### T-051 Per-test decisions
- **Priority** P1 · **Size** M · **Persona** Operator · **Depends on** T-019
- **Acceptance.** An application with three tests gets "approved" on two and "rejected: chamber too small" on one; slot requests and records can be created only for approved tests.

#### T-052 Re-apply linked to a previous application
- **Priority** P2 · **Size** S · **Persona** PM · **Depends on** T-019
- **Acceptance.** From a rejected or withdrawn application "Re-apply" creates a draft pre-filled with the same answers and documents and a link to the original visible to the facility.

#### T-072 Lapse of inactive applications
- **Priority** P2 · **Size** S · **Persona** Operator, PM · **Depends on** T-071, T-070
- **Acceptance.** With the facility setting "lapse after 30 days awaiting firm", an application idle beyond that shows a warning at day 23 and lapses at day 30 (time simulated in test); the firm can reopen once.

#### T-089 Multi-product applications
- **Priority** P2 · **Size** L · **Persona** PM, Operator · **Depends on** T-051
- **Acceptance.** One application covers two products sharing a trial plan; each product gets its own trial record and seal.

### E7. Reserved windows, allocation, queue

#### T-020 Reserved windows per facility per quarter
- **Priority** P0 · **Size** M · **Persona** Range Authority · **Depends on** T-007, T-012
- **Problem.** `s.windows[0]` is hardcoded; no way to create a window.
- **Build.** Range authority of a verified proof range creates a window: quarter (computed from dates), days (default 3, editable), range hours per day, set-up hours, request closing date. Statuses: draft, open, closed, proposed, published. Multiple facilities and quarters coexist.
- **Acceptance.** Create windows for Q1 at facility A and facility B; a firm sees only windows of facilities where it has an approved application; a lab-kind facility cannot create a reserved window (message explains "proof ranges only per SOP").

#### T-021 Configurable priority rule
- **Priority** P0 · **Size** M · **Persona** Range Authority, PM, MoD · **Depends on** T-020
- **Problem.** Weights 40/30/20/10 are hardcoded in `lib/core/scheduler.ts` and are our invention.
- **Build.** Per facility rule: weights for milestone, waiting (cap and days per point), funded scheme, first time, re-test (default 0); per-firm cap per window (default none); batching on/off. Defaults shown as "AstraTest defaults, not SOP". Each change creates a version; each allocation stores the rule version used; firms see the rule on the window page before requesting. `priorityOf` takes the rule as input.
- **Acceptance.**
  1. Change funded weight from 20 to 35: version 2 is created, the queue preview recalculates, the firm sees "Rule v2".
  2. A rerun allocation records "rule v2"; the earlier proposal still shows v1.
  3. With a cap of 1 per firm, a firm's second request goes to the waitlist with reason "per-firm cap".
  4. Unit tests for `priorityOf` with rules built in the test.

#### T-022 Slot request from an approved application, with derived factors
- **Priority** P0 · **Size** M · **Persona** PM, Range Authority · **Depends on** T-019, T-021
- **Problem.** `requestSlot` adds a fixed demo request with self-declared `milestone` and `firstTime`; no approval needed; waiting counts from submission.
- **Build.** Only an approved application can request a slot in an open window of the same facility. Test, hours, batching attributes come from the facility's test data. First-time is computed (no earlier completed record of this firm at this facility). Milestone requires an attached milestone document, accepted by a reviewer, else counts 0 and shows "unverified". Waiting counts from approval date. One request per application per window.
- **Acceptance.** An unapproved application has no request button; an approved one requests once (second attempt refused); "first time" is set for a firm with no prior records here and cleared once it has one; a milestone claim without an accepted document scores 0 with the reason shown.

#### T-023 Allocation, append-only bumps and publication
- **Priority** P0 · **Size** M · **Persona** Range Authority, PM · **Depends on** T-022
- **Problem.** `runAllocation` sets `bumps: []` and `reopenWindow` deletes allocation and bumps, so evidence of a bump can be erased by a rerun.
- **Build.** Close window → run allocation (server API, client fallback flagged as "unofficial preview") → bump with mandatory reason (stored in an append-only list across reruns, bumped requests stay excluded on rerun unless reinstated with reason) → publish. Each allocation run is kept as a numbered proposal. Publish freezes the schedule; firms see their placement or waitlist position with the reason.
- **Acceptance.**
  1. Bump request R with a reason, rerun: R is still bumped and the bump entry is still listed.
  2. Reinstating R needs a reason and adds an entry; nothing is removed from the bump history.
  3. After publish, the firm sees "Confirmed on {date}" and the reason text.
  4. No "reopen" action exists that discards proposals or bumps.

#### T-024 Queue privacy
- **Priority** P0 · **Size** M · **Persona** PM, Range Authority, MoD · **Depends on** T-023, T-005
- **Problem.** `/book` shows every firm's name and item to all roles.
- **Build.** One selector produces the redacted view: other firms appear as "Firm n · {test family} · {calibre}" with position and priority score breakdown; own requests in full. Range authority of that facility and MoD oversight see names. Redaction also applies to audit entries, activity feeds and any export viewed by a firm or facility staff of another facility.
- **Acceptance.** With two firms requesting, firm A's view shows its own item and "Firm 2 · ..." for B, with B's score; the range authority sees both names; the audit log viewed by A contains no B name or item.

#### T-049 Optional two-person publish
- **Priority** P2 · **Size** S · **Persona** MoD, Range Authority · **Depends on** T-023
- **Acceptance.** With the facility setting on, publish requires a second range-authority account to approve; the same account cannot approve twice.

#### T-053 Allocation lock
- **Priority** P1 · **Size** S · **Persona** Range Authority · **Depends on** T-023, T-086
- **Acceptance.** While account X has a proposal open for editing, account Y sees "X is editing" and cannot publish an older proposal.

#### T-073 Missing-window alert
- **Priority** P1 · **Size** S · **Persona** MoD · **Depends on** T-020, T-030
- **Acceptance.** A verified proof range with no window in the current quarter appears in the MoD view under "No reserved window this quarter".

#### T-098 Configurable bump policy
- **Priority** P1 · **Size** S · **Persona** Range Authority, PM · **Depends on** T-023
- **Acceptance.** Facility sets minimum notice (e.g. 7 days) and max bumps per window; a bump inside the notice period requires an "urgent" flag and is counted separately in MoD reports.

### E8. Changes after publication

#### T-054 Day or equipment unavailable after publication
- **Priority** P1 · **Size** M · **Persona** Range Authority, PM · **Depends on** T-023, T-056
- **Acceptance.** Mark day 2 unavailable with reason "weather"; affected trials are flagged; the app proposes moves into remaining days; trials that do not fit move to carry-forward; affected firms receive a notification (T-070).

#### T-055 Waitlist promotion by offer
- **Priority** P1 · **Size** M · **Persona** PM, Range Authority · **Depends on** T-023, T-070
- **Acceptance.** A placed firm withdraws; the top waitlisted request that fits the freed time gets an offer with a deadline (default 48 h, configurable) and minimum notice; on decline or expiry it passes to the next; acceptance places it and is logged.

#### T-056 Carry-forward priority
- **Priority** P1 · **Size** M · **Persona** PM, Range Authority, MoD · **Depends on** T-023, T-021
- **Acceptance.** A request bumped, displaced by closure or cancelled by the facility becomes a carry-forward credit; when the firm requests in the next window of that facility the credit adds the configured points and the reason "carried forward from {window}".

#### T-057 No-show and gate-refusal outcomes
- **Priority** P1 · **Size** S · **Persona** Range Authority, Operator, PM · **Depends on** T-025
- **Acceptance.** A placed trial can be closed as "no-show" or "refused at gate (safety: reason)"; a no-show applies the configured penalty (default 0) to the firm's next request at that facility unless an admin accepts a force-majeure reason.

#### T-077 Calendar export of a confirmed slot
- **Priority** P2 · **Size** S · **Persona** PM · **Depends on** T-023
- **Acceptance.** A confirmed placement downloads as an .ics file with date, facility and reference.

#### T-078 Booking at labs and non-proof facilities
- **Priority** P1 · **Size** M · **Persona** PM, Operator · **Depends on** T-019
- **Problem.** The SOP's reserved window covers proof ranges only; labs book on their own calendar, which the app does not model.
- **Acceptance.** After approval at a lab, the operator proposes a date; the firm accepts or asks for another; the agreed date appears on both sides and can carry a trial record.

#### T-091 Slot swap
- **Priority** P2 · **Size** S · **Persona** PM, Range Authority · **Depends on** T-023
- **Acceptance.** Two firms request a swap; the app checks set-up compatibility; the range authority approves; both placements change and the swap is logged.

### E9. Trial conduct and evidence

#### T-025 Trial record linked to application and slot
- **Priority** P0 · **Size** M · **Persona** Operator, Range Officer, PM · **Depends on** T-023, T-003
- **Build.** Facility staff open a record from a published placement (or an approved application at a lab). The record carries application, firm, product, facility, test, date. Files are hashed with SHA-256 in the browser and stored in IndexedDB. The firm can add its own files before sealing if the facility allows.
- **Acceptance.** A record cannot be created without an approved application; files added show name, size and hash; the same file downloads with the same hash after reload; the firm sees the record in its evidence list.

#### T-026 Sign-offs by real role holders and per-test result
- **Priority** P0 · **Size** M · **Persona** Range Officer, Safety Officer, PM · **Depends on** T-025, T-012
- **Problem.** Sign-off names are hardcoded; anyone signs any role. The canonical record (`canonicalRecord`) has no result, so a record without an outcome can be sealed.
- **Build.** Required sign-off roles come from the test definition. Only a signed-in account holding that role at the facility (or the firm's representative for "firm") can sign that role; sign-off stores account ID, name and role. Add per-test observed result (passed against criterion, failed, not conducted with reason, partial) and remarks; include result, application ID and firm ID in the canonical record (bump canonical version to v2; v1 records still verify).
- **Acceptance.** An operator without the range officer role cannot sign as range officer; sealing is refused until all required roles signed and a result is entered; the sealed digest changes if the result changes before sealing.

#### T-027 Seal and verify against a key registry
- **Priority** P0 · **Size** S · **Persona** MoD, PM, Facility Owner · **Depends on** T-026
- **Problem.** `/api/v1/verify` returns `valid: true` for any signature that matches the public key supplied inside the submitted record, so a self-signed forgery verifies.
- **Build.** Server keeps a key registry (key ID, public key, valid from, valid to, revoked). Verify succeeds only if the seal's key ID is in the registry and was valid at `signedAt`. Results: valid, tampered, unknown key, revoked key. In P0 the registry holds the current key.
- **Acceptance.** Seal a record created in the test: verify reports valid. Change one byte of a file name: "tampered". Re-sign the digest with a locally generated Ed25519 key: "not issued by this platform". Unit tests cover all three.

#### T-058 Pre-trial safety clearance gate
- **Priority** P1 · **Size** S · **Persona** Safety Officer, Range Authority · **Depends on** T-025
- **Acceptance.** For tests flagged "safety clearance required", conduct and files are blocked until a safety officer records clearance; refusal records a reason and closes the trial as "refused at gate".

#### T-059 Visitor and gate-pass list
- **Priority** P2 · **Size** S · **Persona** PM, Range Authority · **Depends on** T-025, T-028
- **Acceptance.** The firm lists visitors (name, ID type and number, vehicle); visible only to the firm and roles marked "gate"; the list is not part of the sealed record.

#### T-060 Re-test reusing the approved application
- **Priority** P1 · **Size** S · **Persona** PM, Range Authority · **Depends on** T-022, T-026
- **Acceptance.** After a "failed" or "partial" result, the firm requests a re-test on the same application with a change note; no new application is needed unless the facility requires one; the request carries the re-test weight (default 0).

#### T-061 Item custody
- **Priority** P2 · **Size** S · **Persona** Range Officer, PM · **Depends on** T-025
- **Acceptance.** Receipt and return/disposal events each require firm and facility sign; both appear on the record timeline.

#### T-062 Sign with dissent and facility report
- **Priority** P1 · **Size** S · **Persona** PM, Range Officer · **Depends on** T-026
- **Acceptance.** A signer can sign "with objection: text"; the objection is in the sealed record; a file typed "facility report" requires the facility signatory role.

#### T-063 Amendment and supersession of sealed records
- **Priority** P1 · **Size** M · **Persona** Operator, PM, MoD · **Depends on** T-027
- **Acceptance.** A sealed record cannot be edited; "Amend" creates a new record linked to the original with a reason, needs firm consent or a recorded dissent, and is sealed separately; verifying the original reports "valid, superseded by {id}".

#### T-064 Key rotation
- **Priority** P1 · **Size** M · **Persona** MoD · **Depends on** T-027
- **Acceptance.** Admin rotates the key: the registry gains a new key, the old one gets a valid-to date; old records still verify as valid; a public key list page shows all keys and dates.

#### T-065 Sharing with revoke
- **Priority** P1 · **Size** S · **Persona** PM · **Depends on** T-027, T-028
- **Acceptance.** The firm shares a sealed record with a named registered organisation; that organisation can open it; after revoke it cannot, and the UI states that copies already downloaded cannot be recalled.

#### T-085 Offline capture
- **Priority** P2 · **Size** L · **Persona** Range Officer · **Depends on** T-025, T-095
- **Acceptance.** With the network off, files added to a record are hashed and queued with capture time; when online they sync and the record shows capture and sync times.

### E10. Confidentiality and access

#### T-028 Visibility tiers and access log
- **Priority** P0 · **Size** M · **Persona** PM, Facility Owner, MoD · **Depends on** T-017, T-018, T-005
- **Build.** One access policy module: before applying a facility sees nothing about a firm; on submission identity, recognitions, scheme proof, the product, chosen tests and attached documents; after approval plan, safety, drawings, named personnel; after the trial raw files and the sealed record. Per-line role restrictions from the checklist. Never other firms' applications or the firm's other products. Every file open or download by anyone other than the firm is logged; the firm sees "who opened which file, when".
- **Acceptance.**
  1. Facility staff cannot open a drawing attached to an "after approval" line before approval.
  2. Staff of facility B cannot see the firm's application to facility A.
  3. The safety officer opens the MSDS; the firm's access log shows the safety officer's name, role, file and time.
  4. The firm's second product is not visible to the facility.

#### T-080 MoD drill-down is logged
- **Priority** P1 · **Size** S · **Persona** MoD, Facility Owner, PM · **Depends on** T-028, T-030
- **Acceptance.** MoD sees aggregates by default; opening an individual application or file is allowed and appears in the firm's access log as "MoD oversight".

### E11. Oversight, audit and reporting

#### T-029 Append-only audit log with real actors
- **Priority** P0 · **Size** S · **Persona** MoD, all · **Depends on** T-004, T-005
- **Problem.** Audit is capped at 200 entries and the actor comes from `PEOPLE[role]`.
- **Build.** No cap; entries are append-only (no edit or delete action); actor = account ID, name, organisation and role at that moment; viewers see entries filtered by T-024 and their own scope.
- **Acceptance.** Perform 250 actions in a test: all 250 are retained; each shows the real account name; no UI or store action removes an entry.

#### T-030 MoD aggregate view from real data
- **Priority** P0 · **Size** M · **Persona** MoD · **Depends on** T-023, T-029
- **Problem.** `/ministry` mixes live data with `otherRangeDemand` seed rows and a hardcoded sparkline.
- **Build.** For the selected quarter: requests vs trials fitted per proof range with a window; requests by scheme and firm type; applications by status; bumps with reasons; sealed records count. Every chart has an empty state "No data yet". No projected or illustrative figures.
- **Acceptance.** On an empty browser all MoD panels show "No data yet"; after one firm requests a slot at one facility the view shows exactly 1 request at that facility and 1 under that scheme; the sparkline and other ranges are gone.

#### T-069 Waiver-forgone metric
- **Priority** P2 · **Size** S · **Persona** MoD · **Depends on** T-066, T-030
- **Acceptance.** For waived applications at facilities with a rate card, MoD sees the total that would have been charged; facilities without a rate card are listed as "not computable".

#### T-071 Two-sided clock and SLA measurement
- **Priority** P1 · **Size** M · **Persona** MoD, Facility Owner, PM · **Depends on** T-018, T-019
- **Acceptance.** Each application shows days with the facility and days with the firm; the facility clock pauses while a request is open with the firm; facility-set targets (optional) show on time or late; nothing is enforced automatically.

#### T-079 Turnaround and reason-coded reports
- **Priority** P1 · **Size** M · **Persona** MoD · **Depends on** T-071, T-030
- **Acceptance.** MoD sees median submit-to-decision, approval-to-trial and trial-to-seal per facility split by clock holder, plus rejection categories and bump reasons, all from records created in the test.

#### T-081 CSV export with redaction
- **Priority** P1 · **Size** S · **Persona** MoD, Facility Owner · **Depends on** T-030, T-024
- **Acceptance.** MoD exports names; a facility owner's export of its queue has other facilities' data excluded and other firms redacted per T-024.

#### T-082 Retention policy and legal hold
- **Priority** P2 · **Size** M · **Persona** MoD, PM · **Depends on** T-029
- **Acceptance.** Admin sets retention per record type; a firm's deletion request removes profile data not under retention and shows which items are retained and why; legal hold blocks deletion.

### E12. Charges, payment, refunds

#### T-066 Versioned rate card and quote
- **Priority** P1 · **Size** M · **Persona** Facility Owner, PM, MoD · **Depends on** T-012, T-031
- **Acceptance.** Owner publishes a rate card (per test, unit, amount, GST note, effective date) as version 1; an approved non-waived application gets a quote bound to version 1; publishing version 2 does not change the quote unless the firm accepts a re-quote.

#### T-067 Payment proof and receipt confirmation
- **Priority** P1 · **Size** S · **Persona** PM, Operator · **Depends on** T-066
- **Acceptance.** The firm uploads a challan or UTR against the quote; the operator marks "received" with amount and date; the facility uploads its invoice; trial creation can be gated on receipt by facility setting.

#### T-068 Cancellation and refund policy
- **Priority** P2 · **Size** M · **Persona** Facility Owner, PM · **Depends on** T-067, T-050, T-054
- **Acceptance.** Facility publishes a cancellation policy (fee by notice period); firm cancellation computes the fee shown before confirming; facility-side cancellation records a refund or credit due to the firm.

### E13. Disputes and conciliation

#### T-074 Bump objection
- **Priority** P1 · **Size** S · **Persona** PM, Range Authority · **Depends on** T-023, T-070
- **Acceptance.** A bumped firm objects within the configured period (default 3 days); the range authority must respond; unresolved objections can be escalated to a dispute (T-075); the schedule is not frozen.

#### T-075 Dispute case with conciliator
- **Priority** P2 · **Size** M · **Persona** PM, Facility Owner, MoD · **Depends on** T-005
- **Acceptance.** Either party opens a case on an application, slot, bump, charge or record; an admin assigns a conciliator account; statuses raised → responded → in conciliation → settled / not settled; documents visible only to the parties and conciliator.

#### T-076 Dispute remedies
- **Priority** P2 · **Size** S · **Persona** MoD · **Depends on** T-075, T-056, T-068
- **Acceptance.** A settled case can award carry-forward priority or a refund record; it cannot alter a sealed record or a past allocation.

### E14. Notifications and accessibility

#### T-070 In-app notifications and "due from me"
- **Priority** P1 · **Size** M · **Persona** All · **Depends on** T-018, T-023
- **Acceptance.** Raising a request notifies the firm's members; publishing notifies every requesting firm; each account has an unread count and a "due from me" list sorted by due date; email/SMS out of scope.

#### T-084 Accessibility to WCAG 2.1 AA
- **Priority** P1 · **Size** M · **Persona** All · **Depends on** T-002, T-023
- **Acceptance.** The allocation board has an equivalent table view; every flow in T-092 can be completed by keyboard only; an automated accessibility checker reports no critical issues on slice pages populated with test-created data.
