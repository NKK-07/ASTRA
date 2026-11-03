# Stakeholder workshop: loopholes in the end-to-end application lifecycle

Date: 3 Nov 2026. Format: written workshop, condensed from the full discussion. Branch `prototype/real-flow`.
Input: `docs/research-brief.md` (read first) and the current code (`lib/store.ts`, `lib/types.ts`, `lib/core/*`, `app/(console)/*`).

## Participants

| Code | Seat | Interest they defend |
| --- | --- | --- |
| **FO** | Facility Owner (head of the organisation that registers the facility, sets policy and rate card, appoints staff) | Control, liability, safety, revenue where chargeable, not being blamed for delays |
| **OP** | Facility Operator (day-to-day processing) | Workload, clear rules, not being the single point of failure |
| **RA** | Range Authority (owns reserved windows, allocation, bumps) | Range safety, Service trials first, discretion to change plans |
| **MOD** | MoD / Department of Defence Production oversight | SOP compliance, fairness, measurable outcomes, audit |
| **PM** | Product manager, chair, speaks for the applicant firms | Predictability, fairness, confidentiality, low cost of compliance |

Ground rules set by the chair: the app holds no demo data; every rule we do not know from the SOP must be data a role can configure, not code; each gap gets an ID (G-nn) and goes to the register at the end.

The product owner had already logged six gaps: extra document requests, per-facility checklists, staged requirements, firm profile, facility visibility, queue privacy. This session looked for the rest.

---

## Session 1. Registration and verification

**PM:** Today `lib/store.ts` starts with a role switcher and `PEOPLE` names. Nobody registers. In the new build, who creates the very first account, and who checks it?

**MOD:** The first account must be ours. A platform admin that MoD controls, then everyone else hangs off it. I do not want a facility to appear because someone typed "CPE" into a form.

**FO:** Fine, but I will not wait 90 days for a Delhi desk to "verify" my own range. The DGQA vendor registration target is 90 days. If facility verification looks like that, nobody will use this.

**MOD:** Then give us evidence to check: the authorising letter from the owning organisation, the nodal officer's appointment order. We approve or reject with a reason. And a facility that is pending can set up its profile but cannot receive applications.

**PM:** Agreed, and the same for firms: a pending firm can build its profile and draft an application but cannot submit. Firms will ask what "verified" means. We must say what we checked (documents seen by a person) and not pretend we checked GST or Udyam against a registry. The brief says we cannot promise integrations.

**OP:** Who stops one firm registering twice under two emails to get two queue positions? Or a promoter registering three shell firms?

**MOD:** Duplicate check on CIN, PAN and GST at registration, flagged to the verifier, not auto-blocked; group companies are legitimate. We also need a debarment flag. If a firm is debarred or suspended by MoD, it should not be able to submit anywhere.

**RA:** And a proprietorship has no CIN. Do not make CIN mandatory.

**FO:** Bulk onboarding: DRDO alone has dozens of labs. My HQ will not fill 40 forms by hand. Give the admin a CSV import that creates facility shells, and each lab's head claims theirs.

**MOD:** Claimed shells still need verification. Import is not approval.

**PM:** Rejection must not be a dead end. Rejected registrations need a reason and a way to correct and resubmit, with the history kept.

Gaps: G-01 bootstrap of the first MoD/platform admin; G-02 verification evidence and approve/reject with reason for firms and facilities; G-03 pending state limits (can draft, cannot submit/receive); G-04 duplicate detection on identifiers; G-05 debarment/suspension of a firm; G-06 bulk onboarding of facility shells and claim; G-07 resubmission after rejection; G-08 honest "verified" label (what was checked, by whom, when).

## Session 2. Staff accounts, roles, people leaving

**PM:** Who may create staff accounts for a facility?

**FO:** Only me, the owner, or a deputy I name. Not the platform, not MoD. I carry the liability for who signs on my range.

**MOD:** Then you need at least two owners. When you retire, the facility must not become an orphan with live applications in it. Ownership transfer needs our approval.

**FO:** Accepted, as long as approval is fast and the old owner can stay read-only for a hand-over period.

**OP:** People leave mid-application. If I leave, my open items must go somewhere. Today an application has no assignee at all, so nothing is "mine" and nothing is anyone's.

**PM:** And their past actions must stay valid. A sign-off made by a range officer who later left is still a valid sign-off. We disable the account; we never delete the person from history.

**RA:** Roles change. My range officer becomes safety officer next month. Role history with dates matters because a sign-off is only valid if the person held that role on that day.

**MOD:** Separation of duties. The person who reviews an application should not be the one who signs the trial off as the only witness, and a platform admin must not verify a firm they belong to. One account in two organisations is allowed by the brief ("one browser may hold several organisations"), so we must check membership conflicts.

**PM:** Conflicts of interest. A facility scientist who used to work for a competing startup, or whose relative runs one, should declare and recuse. The firm must be able to see that a recusal happened, not why.

**OP:** Leave and delegation. When I am on leave someone must cover, with a dated delegation, not by sharing my passcode.

**PM:** On passcodes: prototype auth is local. If a facility staffer forgets the passcode, the owner resets it and it is logged. No security questions theatre.

**RA:** Shared terminals at ranges. Sessions must time out and show who is signed in, loudly.

Gaps: G-09 owner-only staff creation and role assignment; G-10 minimum two owners and ownership transfer with MoD approval; G-11 staff deactivation with re-assignment of open work; G-12 role history with effective dates, sign-off validity checked against it; G-13 separation-of-duties checks; G-14 conflict-of-interest declaration and recusal; G-15 dated delegation; G-16 passcode reset by org admin, session timeout, visible signed-in identity; G-17 work assignment (an application has an owner inside the facility).

## Session 3. Defining the facility: tests, checklist, policy

**FO:** The brief says each facility defines its checklist. Good. But my HQ wants a common baseline for all its labs, and I want to add lines on top.

**MOD:** And we may want a platform default, for example the conciliation-clause agreement and the unclassified-data declaration.

**PM:** That is the four-layer model already agreed: platform, owner organisation, facility, per-application. The firm sees the merged list and where each line came from. The gap is what happens when a layer changes while applications are in flight.

**OP:** If my facility adds a mandatory line on the 10th, does the firm that submitted on the 5th fail?

**PM:** No. An application binds to the checklist version on submit. A later change reaches open applications only through an explicit document request, which is visible and dated. Otherwise the goalposts move silently.

**FO:** I also need to say what I will not accept: no liquid propellant, nothing above a given net explosive quantity, no items over a weight. Today `Facility.tests` is a list of IDs in `lib/data/catalog.ts`. That is code, not data.

**RA:** Tests need set-up hours and trial hours, plus batching attributes. The scheduler's batching key is four free-text strings: test family, calibre, instrumentation, safety template. "155mm" and "155 mm" will not batch. The facility must define controlled values for those fields.

**MOD:** Charges: the SOP says "wherever applicable". Some facilities will charge, some will not. A rate card must be data per facility with a version and an effective date, and the waiver rule must be visible on each line.

**PM:** Facilities will copy each other's checklists. Let them clone a checklist from another facility of the same owner, or from a template, instead of retyping.

**FO:** Who sees my rate card? Before applying? I am fine with that. Who sees my equipment limits? Also fine. My internal safety SOP? No.

**PM:** Then each facility field gets a visibility flag: public, applicants only, staff only.

Gaps: G-18 owner-level and platform-level checklist layers; G-19 checklist versioning, applications bind to version; G-20 excluded item types and safety limits as data; G-21 tests and batching attributes as controlled data per facility (no free-text batching); G-22 versioned rate card and waiver display; G-23 clone/copy checklist; G-24 per-field visibility of facility profile.

## Session 4. Firm profile and documents

**PM:** Firms upload documents once and reuse them. Each has issue and expiry dates. What happens when a PESO licence or ISO certificate expires mid-process?

**OP:** If it expires before the trial I cannot let the item on the range.

**PM:** Then the app must warn the firm 30 days ahead (configurable), and the checklist line must state at which stage validity is checked: on submit, on approval, on the trial day. A document valid at submit but expired on trial day blocks the trial step, not the whole application.

**MOD:** Scheme sanctions expire too. An iDEX sanction letter has an end date. The waiver depends on it. If the sanction ends before the trial, is the trial still waived?

**FO:** Not my call. I charge what the rule says on the trial date.

**PM:** Unknown in the SOP. We make the date that matters for the waiver a facility setting (submit date or trial date) with "submit date" as the default, and show it. Today `Product.schemeStatus` is a single flag set by a "programme body" that the new build has no registration for.

**MOD:** Who verifies a sanction then? The programme body (iDEX, TDF) is not in our four seats.

**PM:** For the slice, the reviewing facility checks the sanction letter as a checklist line. Later, a programme-body organisation type can confirm it once for all facilities. Logged as an open question.

**OP:** Firms change names and merge. An application under "X Pvt Ltd" when the firm is now "X Defence Ltd": I need to know they are the same legal person.

**PM:** Legal-entity change is an event on the firm with a supporting document, verified like registration. History keeps the old name. Sealed records keep the name as sealed; we never rewrite them. A merger moves applications to the successor only after the verifier approves the succession.

**MOD:** Snapshot. On submit, the facility must see exactly the documents attached then, not whatever the firm uploads later.

**PM:** Agreed and already in the brief. The gap is replacement: when a firm replaces an expired document, open applications get a "newer version available" prompt, and the firm chooses to push it, which creates a supplied response, not a silent swap.

**FO:** Financials. Some of my labs want turnover for chargeable work.

**PM:** Only when a checklist line asks, and only that line's reviewers can open it.

Gaps: G-25 expiry warnings and stage-specific validity checks; G-26 scheme sanction expiry and which date governs the waiver; G-27 who verifies a scheme sanction (programme body seat missing); G-28 legal-entity change, rename, merger, succession; G-29 document replacement on open applications without silent swap; G-30 firm members and roles (signatory, technical lead), not one account per firm.

## Session 5. The application itself

**PM:** Today an application is one product, one facility, a list of tests, a `docs` map of booleans, and one `query`/`answer` pair that is overwritten. Status is draft, submitted, query, approved, rejected. Nothing for withdrawn, lapsed, cancelled or completed.

**OP:** One-query-overwritten is the worst part. I ask for the drawing, they answer, then the safety officer asks for the MSDS and the first exchange is gone.

**PM:** Already logged by the product owner. Additional points: who can raise a request (any reviewing role), and the clock. Facilities want an SLA on firms; firms want one on facilities.

**FO:** I will not sign up to an SLA I do not control.

**MOD:** You will sign up to measuring one. We do not need penalties in the prototype. We need the clock: time with the facility versus time with the firm, paused while a request is open with the firm.

**FO:** Then the firm's clock must run too. A firm that sits on a request for 60 days should lapse, so it stops showing in my "pending" count.

**PM:** Lapse after a configurable period with a warning and the right to reopen once. Firms will accept that if the warning is real.

**OP:** Multi-test, multi-product. A drone firm wants EMI/EMC, vibration and thermal at one lab. I might approve EMC and reject thermal because the chamber is too small.

**PM:** So decisions must be per test line, not per application. And a firm with two products should not have to file one application per product when the trial plan is shared; but each product keeps its own record. For the slice we keep one product per application and per-test decisions later.

**RA:** Withdrawal. If a firm withdraws after getting a reserved-window place, I need that time back fast.

**PM:** Withdrawal must be possible at every stage with a reason; after publication it triggers waitlist promotion (Session 7).

**MOD:** Rejection reasons. For reporting I need a reason category (outside capability, incomplete, safety, eligibility, other) plus free text.

**PM:** And the firm needs to re-apply after rejection with the old application linked, without retyping.

**OP:** Applications should be assigned to a person in my team. Today they land in a shared inbox filtered by a hardcoded `OPERATOR_FACILITY = "dtis-kanpur"`.

Gaps: G-31 status model missing withdrawn/lapsed/cancelled/completed; G-32 two-sided clock with pause, SLA measurement; G-33 lapse of inactive applications with warning and one reopen; G-34 per-test decisions; G-35 multi-product applications; G-36 withdrawal at any stage; G-37 rejection reason taxonomy; G-38 re-apply linked to previous application.

## Session 6. Reserved window and allocation

**PM:** Today `requestSlot` adds a fixed `LM7_REQUEST` and does not require an approved application. A firm can queue for a proof range without the facility ever saying yes.

**RA:** Unacceptable. Only an approved application, or one approved "subject to slot", can enter my queue.

**PM:** Priority factors are self-declared: `milestone: true`, `firstTime: true`. A firm ticks "milestone" and jumps 40 points.

**MOD:** Then milestone needs evidence: the sanction's milestone schedule attached, checked by the reviewer. First-time can be computed from the platform's own records at that facility, not declared.

**RA:** And "waiting" must count from when the application was approved, not when the firm first typed something. Otherwise early drafts game the clock.

**PM:** The weights 40/30/20/10 are ours, not the SOP's. The range authority edits them, they are versioned, and each allocation stores which rule version it used. Firms see the rule before they request.

**RA:** I also need a per-firm cap. One well-funded firm files eight requests and takes a whole day.

**PM:** Configurable cap per firm per window, default none, shown in the rule.

**RA:** Now bumps. The SOP's slot is for developmental projects, but a Service trial will sometimes need the range. I bump, I give a reason. That is my prerogative.

**PM:** Bumps are not the problem; silent bumps are. In the current code, `runAllocation` sets `bumps: []` and `reopenWindow` wipes allocation and bumps. Re-running the allocation erases the evidence that a firm was bumped. That is a loophole: bump, re-run, nobody can tell.

**MOD:** Bump history must be append-only. And each bumped firm gets carry-forward priority into the next window, by rule, not by favour.

**RA:** I want a limit on how much my own discretion is questioned. I will not take an appeal on every bump.

**PM:** The firm can raise an objection within a window (say 3 days); you answer; if not settled it goes to conciliation (Session 11). No appeal is a black hole either.

**OP:** Concurrency: two range-authority staff run allocation at once in two tabs and publish different schedules.

**PM:** One proposed allocation at a time per window, with a lock and a "who is editing" marker. Publish requires the latest proposal.

**MOD:** Who approves the published schedule? One person, or a second sign?

**RA:** One. I am accountable.

**MOD:** Then at least record that it was one person and make two-person approval an option.

**PM:** The window itself: `s.windows[0]` is hardcoded and the quarter is free text. The SOP says three days per quarter for proof ranges only. The range authority must create windows per facility per quarter, and the app must warn if a proof range has no window this quarter, which is MoD's metric.

**PM (queue privacy):** Other firms' names and items are visible on `/book` today. The redaction rule is logged by the product owner; the extra gap is that redaction must also apply to the audit log and the MoD activity feed shown to non-MoD roles, and to exports.

Gaps: G-39 slot requests only from approved applications; G-40 evidence-backed milestone, computed first-time; G-41 waiting clock from approval date; G-42 versioned, configurable priority rule stored on each allocation; G-43 per-firm cap per window; G-44 append-only bump history (re-run and reopen must not erase it); G-45 carry-forward priority for bumped firms; G-46 bump objection path with deadline; G-47 allocation lock/concurrency; G-48 optional two-person publish; G-49 windows created per facility per quarter, missing-window alert; G-50 redaction in audit log, feeds and exports.

## Session 7. After the schedule is published

**PM:** The schedule is published. Now real life.

**RA:** The range closes for a day: weather, a safety incident, a VIP firing. Or the high-speed camera breaks. Today I have no way to say "day 2 is gone".

**PM:** A day can be marked unavailable with a reason; affected trials are flagged; the app proposes a re-plan inside the remaining days and moves the rest to the next window with carry-forward priority. Firms are told the same day.

**FO:** Equipment downtime also hits non-window bookings at labs. The facility calendar needs downtime blocks too.

**PM:** Firms cancel. A firm with a slot cancels a week before. The waitlist exists in `Allocation.waitlist` but nothing promotes from it.

**RA:** Promotion must be an offer, not an automatic placement. The next firm may not be ready: their item is not built, their PESO transport permit takes two weeks.

**PM:** Offer with an acceptance deadline (configurable, default 48 hours), then next in line. Minimum notice per window so we do not offer a slot that starts tomorrow to a firm 1,500 km away, unless they opt in to "short notice".

**OP:** No-shows. The firm does not turn up, or turns up with an item that fails the safety check at the gate.

**RA:** A no-show costs me a set-up. I want a penalty.

**PM:** I accept recording it. A penalty must be in the published rule, configurable, and appealable for force majeure. A safety refusal at the gate is not a no-show; it is a different outcome with the safety officer's reason.

**PM:** Swaps. Two firms want to exchange days.

**RA:** Only if both batch keys are compatible with the day's set-up and I approve.

**PM:** Mutual request, range authority approval, logged. Lower priority; P2.

**MOD:** Rescheduling across quarters: a firm that loses its slot through no fault of its own should not go to the back of the next queue.

**PM:** That is carry-forward again, one mechanism for bumps, closures and facility-side cancellations.

Gaps: G-51 day/equipment unavailability after publish with re-plan; G-52 facility downtime blocks on the general calendar; G-53 waitlist promotion by offer with acceptance deadline and minimum notice; G-54 no-show and gate-refusal outcomes, configurable penalty, force-majeure exception; G-55 slot swap with approval; G-56 one carry-forward mechanism for bumps, closures, facility cancellations.

## Session 8. Trial day

**RA:** Before an item enters the range, the safety officer clears it. That is a gate, not a sign-off at the end.

**PM:** So the trial has stages: pre-trial safety clearance, item receipt, conduct, sign-offs, sealing. The current `TrialRecord` has none of that; it has files, sign-offs and a seal, and sign-off names are hardcoded in `components/RecordView.tsx` ("Ananya Rao", "Vikram Singh", "Maj. K. Bhatt"). Anyone can sign any role.

**OP:** Sign-offs must come from the signed-in person holding that role at the facility, or from the firm's named representative. Observers (programme body, DGQA witness, firm engineer) sign as observers, which is a different weight.

**RA:** Visitors need gate passes: names, ID numbers, vehicle. That is personal data; it must stay with the facility and the firm.

**PM:** Named personnel is already in the "after approval" visibility tier. Gap: a visitor list on the trial with who may see it.

**FO:** Custody of the item. It arrives, may be stored in my magazine overnight, gets fired or destroyed, or is returned. Debris disposal costs money.

**PM:** Item receipt and return/disposal as two events on the trial, each signed by both sides.

**OP:** Partial completion. We ran two of three tests, then the weather closed in.

**PM:** The record needs a result per test: passed, failed, not conducted (with reason), partial. Right now the canonical record (`lib/core/seal.ts canonicalRecord`) has no outcome at all. You can seal a record that does not say what happened.

**MOD:** That is a serious gap. A sealed record without a result is a sealed folder of files.

**FO:** Results are observations, not certifications. My facility reports measurements. Pass or fail against a standard is QA's call.

**PM:** Then the field is "observed result" with the test's acceptance criterion if the facility defines one; certification remains with QA bodies. We will not call it a certificate.

**PM:** Re-test after failure. The firm fixes the item and comes back. Does it re-queue from zero?

**RA:** It re-queues. I am not reserving days for second attempts.

**PM:** Then at least the re-test reuses the approved application (no new paperwork unless the design changed), and the facility can choose to give re-tests a weight in the rule. Default zero, visible.

**OP:** Connectivity. Many ranges have no mobile data in the firing area. Staff photograph and log offline.

**PM:** Capture offline: hash files at capture time, queue them, sync later; the record shows capture time and sync time separately. For the prototype everything is local anyway; the gap is that the hash must be computed at capture and survive reloads.

Gaps: G-57 pre-trial safety clearance gate; G-58 sign-offs by real signed-in role holders, observer sign-offs distinct; G-59 visitor/gate-pass list with restricted visibility; G-60 item custody: receipt, storage, return/disposal; G-61 per-test result (passed, failed, not conducted, partial) in the sealed record; G-62 re-test reusing the approved application, optional weight; G-63 offline capture with hash at capture and later sync; G-64 dissent: a signer can sign with a recorded objection.

## Session 9. Evidence after the trial

**OP:** We sealed, then found the wrong calibration certificate was attached.

**PM:** A sealed record can never change. A correction is a new record that references the original, states the reason, carries its own seal, and the original then shows "superseded by". Verification of the original still succeeds (it is genuine) but shows the supersession.

**MOD:** Both parties must agree to an amendment, or the disagreement must be on file.

**PM:** Key rotation. The seal key is derived from `SEAL_SECRET` in `lib/server/keys.ts`. If the secret changes, every old record shows "older platform key". Worse, `/api/v1/verify` returns `valid: true` for any signature that matches the public key supplied *inside the record*. Someone can sign a forged record with their own key and get "valid".

**MOD:** That defeats the purpose.

**PM:** Verification must check the key against a published key registry with validity periods (key id, from, to, revoked). A signature from an unknown key is "not issued by this platform". Rotation adds a key; it never removes old ones.

**FO:** Sharing. The firm shares a sealed record with a buyer. Can they revoke?

**PM:** Revoke stops future access through the platform; it cannot recall a downloaded copy. We say so.

**MOD:** Retention. How long do we keep records, applications, audit logs? The audit log in `lib/store.ts` is capped at 200 entries (`.slice(0, 200)`). In a week of real use we lose history.

**PM:** No cap. Retention periods become configuration per record type, with legal hold. Deletion requests from a firm for its profile are honoured only where no retention rule applies, and the reason is shown.

**FO:** Test report. Beyond raw files, my facility issues a formal report.

**PM:** The report is a file on the record with a "facility report" type and the facility's signatory sign-off. We do not generate it.

Gaps: G-65 amendment/supersession of sealed records with both-party consent or recorded dissent; G-66 key registry with validity periods, verify only against registry (current verify accepts any key); G-67 share revocation with honest limits; G-68 audit log cap of 200 and retention policy with legal hold; G-69 facility report as a typed file with signatory.

## Session 10. Charges, payment, refunds

**FO:** Where charges apply I need to quote, receive, and refund. I cannot run a payment gateway on day one.

**PM:** Prototype: a quote generated from the facility's rate card and the waiver result, a "payment proof" checklist line (type payment) with a challan or UTR file, and the facility marks it received. No gateway.

**MOD:** Waiver forgone must be measurable: what the waived trials would have cost at the rate card. That is the scheme's value.

**PM:** Refunds. If the facility cancels (range closure), the firm must get its money back or a credit. If the firm cancels late, the facility may keep a fee. That is a cancellation policy per facility, versioned like the rate card, shown before payment.

**FO:** And GST invoices.

**PM:** Out of scope to generate; the facility uploads its invoice to the application.

**RA:** Charges change mid-quarter.

**PM:** Quote binds to the rate card version at approval; a later change does not apply unless the firm accepts a re-quote.

Gaps: G-70 quote from rate card and waiver; G-71 payment proof and receipt confirmation; G-72 cancellation and refund policy per facility; G-73 waiver-forgone metric; G-74 quote binds to rate-card version.

## Session 11. Disputes and conciliation

**PM:** The SOP replaced arbitration with a conciliation clause. The app currently shows one verdict: "Disputes by conciliation". That is a label, not a process.

**MOD:** We do not know the clause text or who conciliates. Do not invent a body.

**PM:** Then the app supports a dispute case: raised by either party against an application, slot, bump, charge or record; the other side responds; a conciliator (a role MoD assigns per case) records the outcome. Statuses: raised, responded, in conciliation, settled, not settled. Timeline configurable. All documents attached are visible only to the parties and the conciliator.

**RA:** Disputes must not freeze my schedule.

**PM:** They do not. Outcomes can award carry-forward priority or a refund; they cannot undo a past trial.

**FO:** Frivolous disputes?

**MOD:** We will see the counts by firm. That is enough deterrence for now.

Gaps: G-75 dispute case object with parties, conciliator role, statuses and timeline; G-76 dispute outcomes limited to remedies the platform can apply.

## Session 12. MoD oversight, audit and reporting

**MOD:** Today `/ministry` mixes live CPE figures with `otherRangeDemand` seed rows and a hardcoded sparkline (`pts = [21, 19, 17 ...]`). In the new build, every number must come from real records, and where we have no data the chart must say "no data".

**PM:** Agreed. What does MoD actually need?

**MOD:** Demand versus reserved capacity per proof range per quarter. Turnaround: submit to decision, approval to trial, trial to sealed record, split by time-with-facility and time-with-firm. Approval and rejection rates with reason categories. Bumps per window and why. Waiver value forgone. Firms served by type (startup, MSME, DPSU). Facilities with no reserved window this quarter. Open disputes. Export to CSV.

**FO:** I object to MoD reading my applications line by line.

**MOD:** The brief says MoD sees everything.

**PM:** Compromise: MoD sees aggregates by default; opening an individual application or file is allowed but logged in the same access log the firm sees. Oversight is audited too.

**MOD:** Acceptable.

**OP:** The audit log entries are English templates with an actor resolved from `PEOPLE[role]`. In the new build the actor must be the real account and organisation.

Gaps: G-77 MoD dashboard strictly from real data with empty states; G-78 turnaround metrics split by who holds the clock; G-79 reason-coded rejections and bumps in reports; G-80 CSV export with redaction rules; G-81 MoD drill-down access is logged; G-82 audit actor is the real account.

## Session 13. Cross-cutting: notifications, language, access, data safety

**PM:** Notifications. Nobody checks a portal daily. For the prototype, an in-app inbox per account with unread counts; email and SMS later, through a provider we have not chosen.

**OP:** Deadlines in one place: what is due from me today.

**PM:** Language. Hindi interface exists (`lib/i18n-hi.ts`) but facility-entered checklist text is English only. Let facilities enter an optional Hindi version per line; fall back to English with a marker.

**MOD:** Accessibility: government sites must meet GIGW and WCAG 2.1 AA. The schedule board is drag-and-colour heavy.

**PM:** Plus the light-theme contrast requirement from the brief. The board needs a table alternative.

**RA:** Data loss. The store's `migrate` replaces everything with `{ lang }` when the version changes. In a demo that was fine. With real registrations, a code update wipes every account in the browser.

**PM:** Migrations must preserve data, with a backup export and import. And files: the brief requires files as answers to requests, but localStorage is about 5 MB. File bytes must go to IndexedDB, metadata in the store.

**OP:** Two tabs open. One approves, the other still shows "submitted" and lets me reject.

**PM:** Cross-tab sync and stale-write checks.

**MOD:** IDs. `APP-2026-0440 + length` and `TR-2026-1120 + length` will collide once anything is removed, and leak volume.

**PM:** Random or monotonic IDs from a counter that never reuses.

**FO:** Classified material. People will try to upload things they should not.

**PM:** A declaration on every upload ("unclassified only") and a platform rule that classified documents are out of scope. We cannot scan content.

Gaps: G-83 in-app notifications and "due from me" list; G-84 bilingual facility content; G-85 accessibility (WCAG 2.1 AA, table alternative to the board); G-86 non-destructive migrations, backup/restore; G-87 file bytes in IndexedDB; G-88 cross-tab consistency; G-89 non-colliding IDs; G-90 unclassified-only declaration on upload; G-91 export of a firm's own data (portability).

---

## Disagreements recorded, not resolved

1. **Facility SLAs.** FO accepts measurement, rejects penalties. MOD wants targets later. App measures, does not enforce. (T-071)
2. **No-show penalty.** RA wants it; PM accepts only a configurable, published, appealable rule with default zero. (T-055)
3. **Re-test priority.** RA wants none; PM wants an option. Weight exists, default zero. (T-021, T-060)
4. **MoD line-level access.** Allowed but logged. FO still unhappy. (T-028, T-080)
5. **Two-person publish.** RA against, MOD wants the option. Option, default off. (T-049)
6. **Who verifies sanctions and firms in production.** Unknown; app keeps the verifier a role, not a named body. (T-008, T-038)

## Gap register (all 91)

Already known from the product owner (not counted below): extra document requests, per-facility checklists, staged requirements, firm profile, facility visibility, queue privacy.

| ID | Gap | Ticket |
| --- | --- | --- |
| G-01 | First MoD/platform admin bootstrap | T-006 |
| G-02 | Verification evidence, approve/reject with reason | T-008, T-009 |
| G-03 | Pending-state limits | T-008, T-009 |
| G-04 | Duplicate identifiers | T-032 |
| G-05 | Debarment/suspension of a firm | T-033 |
| G-06 | Bulk onboarding of facilities | T-034 |
| G-07 | Resubmit after rejection | T-035 |
| G-08 | Honest "verified" label | T-008, T-009 |
| G-09 | Owner-only staff creation | T-010 |
| G-10 | Two owners, ownership transfer | T-036 |
| G-11 | Staff deactivation, reassignment | T-037 |
| G-12 | Role history, sign-off validity | T-037 |
| G-13 | Separation of duties | T-039 |
| G-14 | Conflict of interest, recusal | T-040 |
| G-15 | Delegation | T-041 |
| G-16 | Passcode reset, session timeout | T-042 |
| G-17 | Work assignment | T-043 |
| G-18 | Owner/platform checklist layers | T-014 |
| G-19 | Checklist versioning | T-015 |
| G-20 | Excluded items, safety limits | T-012 |
| G-21 | Controlled batching attributes | T-012 |
| G-22 | Versioned rate card | T-066 |
| G-23 | Clone checklist | T-044 |
| G-24 | Per-field facility visibility | T-045 |
| G-25 | Document expiry, stage validity | T-046 |
| G-26 | Sanction expiry, waiver date | T-047 |
| G-27 | Who verifies sanctions | T-038 |
| G-28 | Rename, merger, succession | T-048 |
| G-29 | Document replacement on open applications | T-046 |
| G-30 | Firm members and roles | T-011 |
| G-31 | Missing statuses | T-019, T-050 |
| G-32 | Two-sided clock | T-071 |
| G-33 | Lapse of inactive applications | T-072 |
| G-34 | Per-test decisions | T-051 |
| G-35 | Multi-product applications | T-089 |
| G-36 | Withdrawal | T-050 |
| G-37 | Rejection reason taxonomy | T-019 |
| G-38 | Re-apply linked | T-052 |
| G-39 | Slot request only from approved applications | T-022 |
| G-40 | Evidence-backed milestone, computed first-time | T-022 |
| G-41 | Waiting clock from approval | T-022 |
| G-42 | Versioned priority rule | T-021 |
| G-43 | Per-firm cap | T-021 |
| G-44 | Append-only bumps | T-023 |
| G-45 | Carry-forward priority | T-056 |
| G-46 | Bump objection | T-074 |
| G-47 | Allocation lock | T-053 |
| G-48 | Two-person publish | T-049 |
| G-49 | Windows per facility per quarter | T-020 |
| G-50 | Redaction in logs, feeds, exports | T-024, T-081 |
| G-51 | Day/equipment unavailable after publish | T-054 |
| G-52 | Facility downtime blocks | T-090 |
| G-53 | Waitlist promotion by offer | T-055 |
| G-54 | No-show, gate refusal, penalty | T-057 |
| G-55 | Slot swap | T-091 |
| G-56 | Single carry-forward mechanism | T-056 |
| G-57 | Safety clearance gate | T-058 |
| G-58 | Real sign-offs, observers | T-026 |
| G-59 | Visitor list | T-059 |
| G-60 | Item custody | T-061 |
| G-61 | Per-test result in the sealed record | T-026 |
| G-62 | Re-test | T-060 |
| G-63 | Offline capture | T-085 |
| G-64 | Sign with dissent | T-062 |
| G-65 | Amendment/supersession | T-063 |
| G-66 | Key registry, verify against it | T-027, T-064 |
| G-67 | Share revocation | T-065 |
| G-68 | Audit cap, retention | T-029, T-082 |
| G-69 | Facility report | T-062 |
| G-70 | Quote | T-066 |
| G-71 | Payment proof | T-067 |
| G-72 | Cancellation/refund policy | T-068 |
| G-73 | Waiver forgone metric | T-069 |
| G-74 | Quote binds to rate version | T-066 |
| G-75 | Dispute case | T-075 |
| G-76 | Dispute remedies | T-076 |
| G-77 | MoD from real data | T-030 |
| G-78 | Turnaround split | T-079 |
| G-79 | Reason-coded reports | T-079 |
| G-80 | CSV export | T-081 |
| G-81 | MoD drill-down logged | T-080 |
| G-82 | Audit actor is real | T-029 |
| G-83 | Notifications, due list | T-070 |
| G-84 | Bilingual facility content | T-083 |
| G-85 | Accessibility | T-084 |
| G-86 | Non-destructive migrations, backup | T-003 |
| G-87 | Files in IndexedDB | T-003 |
| G-88 | Cross-tab consistency | T-086 |
| G-89 | Non-colliding IDs | T-003 |
| G-90 | Unclassified declaration | T-087 |
| G-91 | Firm data export | T-088 |
