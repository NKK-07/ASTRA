# Design review of docs/plan.md (P0 prototype slice)

Reviewer: independent senior product designer. Written 3 Nov 2026 against `docs/plan.md`, `docs/research-brief.md`, `docs/tickets.md` and the code at `f3b30d1` (`app/globals.css`, `components/Shell.tsx`, `components/ui.tsx`, `app/(console)/*`, `index.html`).

Method: gstack `/plan-design-review` (Step 0 scope, 7 passes rated 0-10, litmus scorecard, AI-slop check, state table, journey storyboard, unresolved decisions). This was a non-interactive run, so I made every decision myself using four rules: explicit over clever, complete, pragmatic, bias to action. Each decision is tagged **MECHANICAL** (one right answer: a standard, a contrast number, a pattern the plan already implies) or **TASTE** (a reasonable designer could choose differently; my choice is stated with the reason). I made no mockups and no code changes. The output is a list of plan changes at the end.

---

## Step 0. Scope assessment

### 0A. Initial rating: 6/10 on design completeness

The plan is unusually strong in four areas. It has exact copy for empty states, permission refusals, seal verdicts and prototype-honesty labels. It has a full route inventory. Privacy rules are part of the data model, not bolted on afterwards. And it gives a token palette with contrast notes. Most engineering plans never get that far.

It is a 6 because it says **what each screen contains, but not how the screen is arranged or how it behaves**:

- **Layout and order.** There is no layout or reading order for the three hardest screens: the application workspace (firm and staff sides), the reserved-window page and the trial record.
- **States.** Only empty states and the database gate are covered. The plan does not specify in-flight states (passcode hashing, which it says takes up to 1 s; file hashing of files up to 25 MB; seal, verify and allocate calls), success feedback, where errors appear, partial states, network failure on verify and seal, or long names.
- **First run by role.** This is specified only for the platform admin, the firm and the facility owner. Operator, safety officer, range officer, QA liaison and range authority all land on an overview that has only "Next steps for owner".
- **Responsive.** There is no responsive spec at all. The only viewport rule in the plan is `@media print`.
- **Accessibility.** This is limited to the focus ring and a Lighthouse contrast run. Full WCAG AA (T-084) is P1, but keyboard operation of the P0 flows is cheap only if it is specified now.
- **Copy.** Plain-language labels are missing for the schema vocabulary that will otherwise leak into the UI: "waivable", "stage", "tier", "bound", "digest", "proposal", "client preview", "SHA-256".
- **Type scale.** The new theme keeps the old classes. Those classes carry the old dark console's 15 px monospace UPPERCASE labels on every field, table header and key-value pair, which is wrong for non-technical government users.

**What 10/10 looks like for this plan:** every P0 screen has a stated hierarchy (first, second, third). Every async action has a busy, success and failure presentation. Every status has one plain label and one tone, per viewer. Every irreversible action has a confirm dialog with consequence copy. The type scale, radius and borders are fixed numbers. There is a breakpoint table. There is a keyboard and screen-reader contract for the shared components. Each role's first sign-in shows something that role can act on.

### 0B. DESIGN.md status

There is no DESIGN.md. Section 6.2 of the plan is the de facto design system: tokens, tags and buttons. I calibrate against 6.2, the pitch page `index.html` (square corners, Plex Sans body, Barlow Condensed display, range-paper palette) and the research brief's light-theme constraint. I do **not** recommend running `/design-consultation` first. The palette is decided, and the missing pieces (type scale, radius, borders, states) are small enough to add to 6.2 directly (changes 1 to 4).

### 0C. Existing design to reuse (do not reinvent)

Keep these from `app/globals.css` and `components/ui.tsx`, re-toned for light:

| Keep | Why it is good |
| --- | --- |
| `.strip` (one panel split by hairlines) | It is already the right answer to "dashboard of cards". Use it for counts on `/admin`, `/facility` and `/ministry`. |
| `.tag` with a square marker, text label and tone | Status is never colour-only, because the label is text. |
| `.panel` / `.ph` / `.pb`, `.kv`, `.li`, tables in `.tw` | A calm, dense app layout without card mosaics. |
| `.check` rows, `.drop`, `.pill-tabs` | Needed by the checklist, file picker and staff views. |
| `tr.you` (own-row highlight in a queue) | Needed for queue privacy (own row in full), but it must also carry a text "You" label (change 34). |
| Rail with `aria-current="page"` | Correct pattern. Keep it. |
| `@media print` block | Needed by `/applications/[id]/print`. |

Remove these as well as the persona and login styles the plan already lists: `.next` (radial gradient), the `.banner` gradients, `.bar-r .d` (gradient and grow animation), `.board` and `.tr.ghost` (the animated board is replaced by tables, per decision 9.2), `.toast` (see change 7), and `.k` (the fake Cmd-K search).

### 0D. Focus areas

I covered all seven passes. The weight went to the areas the brief named: the workspace and checklist provenance, requests, windows and allocation, records and seals, first run by role, theme contrast, responsive behaviour and accessibility.

---

## Pass 1. Information architecture: 5/10, 8/10 after the fixes

**Gap.** The route inventory and the nav rail per context are complete and good. They pass the trunk test: product, current page and sections are all clear. Within pages, though, the plan lists contents without order. The three screens below will be built by stacking panels in the order the engineer happens to write them, which is how the current `apply/[id]` page ended up as numbered panels 1 to 5 with documents last.

**Fixes (hierarchy per screen).**

Firm application workspace, `/applications/[id]` (firm view). Change 23. TASTE: questions come before lines because unanswered questions block submit.

```
+---------------------------------------------------------------+-------------------------+
| Proof Range A  >  APP-0001                       [Draft]      |                         |
| Rocket motor demonstrator · Static firing · iDEX              |  WHAT THE RULES SAY     |
| Checklist used: Platform defaults v1, Proof Range A v1        |  (rulings, each with    |
|   (fixed when you submitted on 4 Nov 2026)                    |   its source line)      |
+---------------------------------------------------------------+                         |
| 1  ATTENTION LINE  "2 things need you now" | "Nothing needed   |  FACILITY CONTACT       |
|    from you. Proof Range A is reviewing."                     |  nodal officer          |
+---------------------------------------------------------------+                         |
| 2  Questions this checklist depends on (yes/no)               |  ACTIVITY               |
| 3  Asked by the facility  (open requests, thread inline)      |  (timeline, scoped)     |
| 4  Needed now  (lines in opened stages)                       |                         |
|      line: name · requirement · source · applies-because      |                         |
|            reason · template · response control · status      |                         |
|    > 3 lines in this checklist do not apply to you (show)     |                         |
| 5  Later stages (collapsed per stage, "Opens when ...")       |                         |
| 6  Closed requests (history)                                  |                         |
+---------------------------------------------------------------+-------------------------+
| STICKY SUBMIT BAR: "2 items still needed: Trial plan, Sanction letter"  [Submit] (draft) |
+------------------------------------------------------------------------------------------+
```

Staff application workspace (same route, facility view). Change 27.

```
+------------------------------------------------------+------------------------------+
| Alpha Defence Pvt Ltd > APP-0001   [Under review]    | DECISION (owner/operator)    |
| Submitted 4 Nov · Checklist PRA v1 · Static firing   |  Approve | Reject            |
+------------------------------------------------------+  Open a stage early v        |
| NEEDS YOUR ATTENTION (only if any)                   |  (disabled + reason if self- |
|   1 supplied request to check · 1 waiver to decide   |   member / blocked)          |
+------------------------------------------------------+------------------------------+
| Requests (open first)            [Ask for a document]| FIRM (snapshot at submit)    |
| Checklist by stage, with files / restricted notes    |  identity, recognitions,     |
|                                                      |  verified note; product      |
|                                                      | ACTIVITY (timeline)          |
+------------------------------------------------------+------------------------------+
```

The window page, `/windows/[id]`, is laid out by status. Change 32. MECHANICAL: the window is a state machine, so the page must follow it.

```
[Draft] -> [Open for requests] -> [Closed] -> [Allocation proposed] -> [Published]
   ^ stepper, current step highlighted, ONE primary action for the current step

Header: Proof Range A · Q4 FY2026-27 (Jan-Mar 2027) · 12-14 Jan · 8 h/day · requests close 5 Jan (in 9 days)
Rule in force: v2 (funded 35, milestone 40, waiting max 30, first time 10) [How the order is decided]

draft     : settings, [Open for requests]
open      : queue (ranked, provisional) · milestone evidence to review · firm: [Request a slot]
closed    : queue (final inputs) · [Run allocation]
proposed  : out-of-date warning (if any) · schedule by day · waitlist · bump history · [Publish] · past proposals (collapsed)
published : schedule by day (read-only) · per-placement [Open trial record] (staff) · firm: confirmation banner
```

The trial record, `/records/[id]`, follows the order of the work: Files, then Result, then Sign-offs, then Seal, then Verification. A one-line status sits at the top: "Open: result entered, 2 of 3 sign-offs. Waiting for: Firm representative." or "Sealed on 13 Jan 2027, 16:40 IST". Change 36.

`/ministry` puts the quarter selector first and the demand table second, then the other panels. If nothing at all exists yet it shows one page-level empty state instead of six "No data yet" boxes. Change 38.

**Constraint test ("only 3 things").** On the firm overview: what needs me now, the status of my applications, the next set-up step. On the facility overview for staff: things waiting for my role, the inbox, the records needing my signature. Changes 16 and 20.

---

## Pass 2. Interaction state coverage: 5/10, 9/10 after the fixes

**Gap.** Empty states: 9/10. They have exact copy, an action and context ("Firms will see only platform defaults..."). That is excellent and rare. Everything else is close to 0. The plan's own risk 6 says to show "Checking..." during PBKDF2, but no screen specifies it. The verify page has no failure state, so a network error could fall through to a verdict, which would be the worst possible bug on the trust screen. Success feedback is not specified anywhere.

**Fix: state table** (what the user sees). Changes 7, 9, 28, 36 and 37 carry it into the tasks.

| Feature | Loading / busy | Empty | Error | Success | Partial |
| --- | --- | --- | --- | --- | --- |
| DbGate | "Loading data stored in this browser..." (exists) | n/a | storage, newer schema, migration failed (exist) | page renders | n/a |
| Sign-in | button reads "Checking passcode..." and is disabled; input keeps focus | "No accounts in this browser yet." (exists) | "Passcode does not match." under the field, focus returns to the field, field cleared | route to change-passcode, chooser or home | n/a |
| Registration wizard | "Registering..." on the final button | n/a | field errors under each field; command error in an alert block above the buttons; entered data kept | confirmation panel on `/firm` or `/facility`: "Registration sent for verification" plus what you can do meanwhile | step indicator "Step 2 of 4"; leaving warns "Nothing is saved until you press Register" |
| File picker | per file: "Fingerprinting... 40%", then "Saving..." | drop zone plus a "Choose files" button | ">25 MB not supported" (exists); "Tick 'This file is unclassified' first"; storage full: "This browser has no space left for the prototype. Export a backup from Admin, then remove files you no longer need."; hash failure | file row with name, size, short fingerprint, Remove (before submit) | several files: each row has its own state; a failed row does not block the others |
| FileLink | "Opening..." | n/a | restricted: lock and "Only Safety officer and the facility owner can open this"; missing bytes: "This file's contents are not in this browser (restore the backup it came from)" | opens a new tab or downloads | n/a |
| Checklist publish | "Publishing..." | "No facility lines yet" (exists) | validation list under the header, each item links to its line | "Published version 2. Firms applying from now see it; existing applications keep their version." | banner "Unpublished changes: firms still see version {n}" (exists); change summary before publish |
| Application workspace (firm) | n/a (sync) | "Nothing is needed from you right now." (exists) | submit blockers as links; DomainError in an alert block above the submit bar | status changes to Submitted; attention line "Submitted on 4 Nov. Proof Range A will review it." | progress "Needed now: 2 of 4 done"; waiver pending; declined waiver with the facility's note |
| Document request | "Sending..." | "No document requests." (exists) | type mismatch (file vs text); due date in the past | "Sent. Waiting for the facility to check it." / "Request sent to Alpha Defence" | reopened, with the reopen reason shown as the latest message; overdue tag "Overdue by 2 days" (display only) |
| Approve / reject | "Approving..." | n/a | override needed: "2 required requests are still open" (exists); self-member: disabled with the reason | status tag and decision line "Approved by Operator One on 6 Nov" | n/a |
| Allocation | "Running allocation on the server..." | "No slot requests yet." (exists) | server unreachable: client preview plus a warning banner (exists); validation errors | "Proposal 3 ready: 5 placed, 1 on the waitlist." | out of date: "2 changes since this proposal. Re-run the allocation." (exists); preview cannot publish (exists) |
| Seal | "Sealing..." | n/a | server unreachable: "Could not reach the sealing service. Nothing was sealed. Try again."; digest mismatch: "The record changed while sealing. Nothing was sealed." | lock state; "Sealed on {time}" | readiness checklist: result, files, sign-offs (n of m) |
| Verify (record page and `/verify`) | "Verifying..." | `/verify`: drop zone; signed-in list empty: "No sealed records visible to you yet." (exists) | not JSON: "This file is damaged or is not JSON."; wrong format: "This is not a sealed record file exported from AstraTest."; network: "Could not reach the verification service. Nothing was checked." **Never show a verdict on failure.** | verdict block (change 37) | dev-key warning added to a Valid verdict |
| Stale write | n/a | n/a | warning banner at top of main: "This data changed in another tab. The page has been refreshed; please repeat your last action." (copy exists) | n/a | n/a |
| Backup import | "Checking file... / Restoring..." | n/a | fingerprint mismatch: "The backup file is damaged: {n} files do not match. Nothing was changed." | "Restored backup from {exportedAt}. Sign in to continue." | n/a |
| `/ministry` | n/a | page-level empty state when there are no verified proof ranges, otherwise per-panel specific bodies | n/a | figures plus "Computed from this browser's records at {time}" | windows not yet allocated: "not allocated" (exists) |

Long-content partials (change 41): 60-character firm names in the header, rail footer, tables and pseudonym rows; 300-character line reasons; 40-line checklists; a firm with 30 documents in the attach picker.

---

## Pass 3. User journey and emotional arc: 6/10, 8/10 after the fixes

**Storyboard.** Each row is one moment for one role.

| Step | Who / does | Feels | Plan specifies? | Fix |
| --- | --- | --- | --- | --- |
| 1 | Anyone opens `/` on an empty browser | Unsure: "what is this, am I allowed to click Set up?" | two buttons and a sentence | Add 3 "How this prototype works" bullets (one browser holds every organisation; everyone signs in with their own account; use separate tabs to act as different people). Change 13 |
| 2 | First admin sets up | "Is this the real thing?" | form and banner | fine; after setup the `/admin` next steps checklist (change 16) |
| 3 | Admin creates Admin Two, Oversight One | "How does that person get in?" | nothing after creation | Handover screen: "Give {name} their email and the initial passcode in person. They choose a new one at first sign-in." Change 15 |
| 4 | Facility owner registers | "Did it work? When will I hear?" | lands on `/facility` with a banner | Confirmation panel that names what happens next and what can be done while pending. Help text on facility kind (proof range means reserved windows and a range authority). Change 17 |
| 5 | Owner builds checklist | Anxious: "what will firms see, and can I break platform rules?" | editor and preview | Plain field labels, a live sentence preview per line, a change summary before publish, platform lines shown locked. Changes 21, 22 |
| 6 | Owner adds staff | "What can a safety officer do here?" | role multi-select | One-line plain description per role, from the permission matrix. Change 19 |
| 7 | Staff first sign-in (operator, safety, range officer, RA) | Lost: the owner's set-up list is not mine | **not specified** | Role-specific "Waiting for you" overview. Change 20 |
| 8 | Firm registers and waits | Impatient | pending banner | Confirmation plus "You can build your profile and prepare drafts meanwhile" (exists). Fine |
| 9 | Firm opens a facility, then the checklist | Wary: "why do they want this? Is this all of it?" | lines with source tag | "Applies because ..." per line, a disclosure of the lines that do not apply, later stages shown with when they open. Change 24 |
| 10 | Firm submits | Relief, needs closure | status change | Attention line and the frozen checklist version in plain words. Change 23 |
| 11 | Firm gets a request | Mild alarm: "is this a rejection?" | thread | Request header that leads with why and the due date in days; "Required" vs "If you can"; whom the reply is visible to. Change 28 |
| 12 | Firm sees the access log | Trust ("I can see who looked") | page | Explanation sentence and grouping by date. Change 29 |
| 13 | RA runs the window | High stakes, needs to be fair and show it | many sections | Status stepper, one primary action, publish confirm that names its irreversibility. Changes 32, 33 |
| 14 | Firm sees the queue | Suspicion: "am I being skipped?" | redacted rows | Own row labelled "You", a "How the order is decided" explainer, provisional vs final wording, the reason for a waitlist place. Change 34 |
| 15 | Range staff seal the record | Must be sure | buttons and wording | Readiness checklist, sign and seal confirms, a sealed lock state. Change 36 |
| 16 | Third party verifies on `/verify` | Must be sure, often non-technical | wording of the verdicts | Verdict block: one word, one sentence, what it does not prove, details. Change 37 |
| 17 | MoD opens `/ministry` early | Nothing there yet; "is it broken?" | six "No data yet" boxes | Page-level state that says what will appear and when. Change 38 |

**Time horizons.** The first 5 seconds: the light range-paper look with a visible prototype banner reads as honest and governmental. Keep it, and no hero. The first 5 minutes: the next-steps lists and plain-language labels carry this. Over 5 years: plain status vocabulary and dated stamps everywhere ("by Operator One on 6 Nov") are what make records trustworthy when they are looked at again later.

---

## Pass 4. AI-slop risk: 7/10, 9/10 after the fixes

Classifier: **app UI** (workspace, data-dense, task-focused). The public `/` is a utility page, not marketing, so app rules apply there too (TASTE: a defence-ministry prototype should not have a hero).

**Hard-rejection check.** No generic card grid is planned, and decision 9.2 explicitly replaces the animated board with tables. The risks are:

- the "Next steps" lists turning into tile mosaics;
- `/ministry`'s six panels becoming equal cards with big numbers;
- `/` becoming a hero with a giant Barlow headline, as on the old login page (the 88 px `.lg-l h1` with rings).

Changes 13, 16 and 38 forbid all three.

**Slop patterns present in the current CSS that the plan would carry over:**

- Monospace uppercase tracked labels at 15 px on every `th`, `.field label`, `.kv dt`, `.strip .l`, `.eyebrow`, `.ch span`, `.seal dt`. That is "terminal cosplay", and it is larger than the 14 px body text. Change 1.
- Gradient banners (`.banner`, `.next`, ministry bars). Change 3.
- One 12 px radius on everything, against a square-cornered pitch page. Change 3.
- Coloured left-border marker on the active rail item (`.ri.on::before`). It is acceptable here, because it is a nav indicator, not card decoration. Keep it.

**Litmus scorecard** (after the fixes):

| # | Check | Plan as written | After fixes |
| --- | --- | --- | --- |
| 1 | Brand/product unmistakable on the first screen | YES (mark, banner) | YES |
| 2 | One strong visual anchor | NO (unspecified per page) | YES (page title plus attention line, or status stepper) |
| 3 | Understandable by scanning headlines only | PARTLY (panel titles not specified) | YES (section headings state the area or action; changes 23, 27, 32) |
| 4 | Each section has one job | PARTLY (requests appear in two places on the firm side) | YES (change 28) |
| 5 | Cards actually necessary | YES (panels, not cards) | YES |
| 6 | Motion improves hierarchy | NO (page fade-in and bar growth are decorative) | YES (motion limited to disclosure open/close; reduced-motion respected) |
| 7 | Premium with decorative shadows removed | YES (no shadows except the toast, which is removed) | YES |

Universal rules: CSS variables YES. No default font stack YES (Plex Sans, Barlow, Plex Mono). Body ≥16 px NO: the plan sets 14 px. Change 1 makes it 15 px for body, 16 px for inputs and 14 px for dense table cells, a TASTE trade-off for dense app UI explained there. Placeholder-as-label: the plan uses placeholders only as hints. Make it explicit (change 12). Visited-link distinction: in-app links are navigational, so this is waived for the rail and buttons but required for links inside prose (rulings sources, help text). Change 12.

---

## Pass 5. Design system alignment: 5/10, 8/10 after the fixes

There is no DESIGN.md, so the gap is assessed against 6.2.

**Contrast, computed (WCAG 2.1 relative luminance), not taken from the plan's notes:**

| Token | on `--bg` #E8E6E1 | on `--panel` #F4F3EF | on `--raise` #FFF | on `--rail` #DEDBD4 | Verdict |
| --- | --- | --- | --- | --- | --- |
| `--ink` #15171A | 14.40 | 16.17 | 17.96 | 12.99 | pass |
| `--ink-2` #2B2F35 | 10.79 | 12.12 | 13.46 | 9.73 | pass |
| `--muted` #4A4F57 | **6.61** (plan says "≥ 7:1") | 7.43 | 8.24 | 5.96 | pass AA; fix the comment |
| `--faint` #5A606A | 5.08 | 5.70 | 6.33 | 4.58 | pass AA, narrowly on the rail |
| `--hazard` #EE7B1A | 2.25 | 2.53 | 2.81 | 2.03 | fill only (as planned); never text, never a sole boundary |
| `--hazard-strong` #B4530A | 4.03 | 4.52 | 5.02 | 3.63 | large text only on panel/raise; **not** body text on bg |
| `--hazard-ink` #9A4708 | 5.14 | 5.77 | 6.40 | 4.63 | pass |
| `--steel` #2E5E8C | 5.44 | 6.11 | 6.78 | 4.91 | pass; focus ring sits on bg (5.44) |
| `--red` #B42318 | 5.27 | 5.92 | 6.57 | 4.76 | pass |
| `--ok` #2F6B2F | 5.16 | 5.79 | 6.43 | 4.65 | pass |
| `--ink` on `--hazard` (primary button) | 6.40 | | | | pass |
| tag text on its dim fill over panel | hazard 4.99 · steel 5.14 · red 5.04 · ok 4.91 | | | | pass (tags are 11.5 px+ so AA needs 4.5) |
| `--line-2` (input border) | 1.75 on panel, 1.77 on raise | | | | **FAIL** WCAG 1.4.11 (needs 3:1 for form-control boundaries) |
| `--line` | 1.33 | | | | fine for decorative dividers only |

**Fix.** Add `--line-strong:#7A7F87` (4.03 on raise, 3.63 on panel, 3.23 on bg, 3.35 on panel-2) for every input, select, textarea, checkbox, radio, drop-zone and disabled-button border. MECHANICAL. Change 2.

**Missing system pieces** (all added in change 1 to 4): a type scale, a radius scale, banner tones, a status vocabulary (change 5), formats (change 6), and the feedback, confirm and busy patterns (changes 7 to 9). New components the plan introduces (`ConditionBuilder`, `ChecklistEditor`, `ChecklistView`, `RequestThread`, `QueueTable`, `RecordView`, `RulingsList`, `VerificationBadge`, `FilePicker`, `FileLink`) must all be built from `ui.tsx` primitives and these tokens. None of them may introduce its own colours or radii (change 12 adds this to the M1-10 task text).

---

## Pass 6. Responsive and accessibility: 2/10, 8/10 after the fixes

**Gap.** The plan has no breakpoints. The current CSS has a <900 px rule that turns the rail into a horizontal scroller. The firm rail would have 11 items, which is unusable on a phone. Accessibility in the plan is limited to the steel focus ring and a Lighthouse contrast run. The current `.drop input{display:none}` makes the file picker unreachable by keyboard, and the plan's FilePicker inherits that.

**Responsive spec** (TASTE on the exact numbers, MECHANICAL on having them). Change 11:

| Viewport | Layout |
| --- | --- |
| ≥ 1100 px | Rail 232 px plus main; workspaces in 2 columns (7:4); the decision/attention column is sticky |
| 900-1099 px (1024 laptops, landscape tablets) | Rail plus a single column; the right column moves **above** the checklist (decision and attention first) |
| < 900 px | Rail is replaced by a "Menu" button in the header that opens the full list as a sheet (focus-trapped, Esc closes); single column; sticky submit bar stays at the bottom |
| < 600 px (minimum supported 360 px) | Must fully work: `/verify`, `/sign-in`, both registration wizards, firm workspace (respond to lines and requests), records list. Tables keep horizontal scroll inside `.tw` with a sticky first column; checklist lines are list rows, never tables |
| `(pointer: coarse)` | Buttons, checkboxes and rail items at least 44 px tall; inputs 16 px (prevents iOS zoom) |
| Print | As planned, plus show the full fingerprints and hide "Show more" disclosures (print expanded) |

**Accessibility contract** (MECHANICAL; most of this is P1 T-084 in the tickets, but only the parts that cost nothing when designed in are pulled forward). Change 12:

- Landmarks: `header`, `nav` (labelled "Main"), `main` with an `id` for a "Skip to main content" link (first focusable element); the prototype banner sits in a `role="note"` region.
- One `h1` per page. `document.title` is "{Page} · AstraTest Bharat".
- Every field has a visible `<label>`. Required fields carry the word "(required)" or "(optional)" in the label, not just an asterisk. Errors sit under the field, linked with `aria-describedby` and `aria-invalid`. On a failed submit, focus moves to an error summary at the top of the form that links to each field.
- Radio groups and the ConditionBuilder rows use `fieldset`/`legend`.
- FilePicker: a real `<button>` "Choose files" plus a visually hidden (not `display:none`) labelled input; the drop zone is an enhancement. The "This file is unclassified" checkbox is a labelled control that comes before the button in tab order.
- Dialogs: native `<dialog>` with `showModal()`; focus goes to the dialog heading; Esc cancels; focus returns to the trigger.
- Live regions: one `role="status"` per page for busy and success messages; `role="alert"` for command errors.
- Tables: `th scope`, a visually hidden `caption`; sort or filter state announced.
- Status is never colour-only: tags always have text; the own queue row says "You"; bumped rows say "Bumped"; overdue says "Overdue".
- Rail counts have accessible names ("Applications, 2 need your action").
- 200% zoom reflows without horizontal scrolling of the page (only tables scroll). `prefers-reduced-motion` disables the `.view` entrance animation.
- Acceptance: keyboard-only completion of section 8 steps 13 to 20 and 26 to 29, and a 360 px check of `/verify` and of answering a request. Change 40.

---

## Pass 7. Unresolved design decisions (all decided here)

| # | Decision needed | If deferred, what happens | Decision | Kind |
| --- | --- | --- | --- | --- |
| D1 | Body and label type size | 14 px body with 15 px monospace uppercase labels carried from dark theme | 15 px body, 16 px inputs, 14 px table cells, sentence-case Plex Sans labels | TASTE |
| D2 | Form-control border colour | Inputs invisible to low-vision users (1.77:1) | `--line-strong #7A7F87` | MECHANICAL |
| D3 | Corner radius | 12 px rounded console vs square pitch page | 4 px panels, 3 px controls, 2 px tags | TASTE |
| D4 | Success feedback | Each engineer invents toasts or nothing | Inline `role=status` line next to the action; no toasts | TASTE |
| D5 | Where command errors appear | `alert()` or silent console errors | Alert block directly above the action bar, focused | MECHANICAL |
| D6 | Which actions need confirmation | Irreversible publishes and seals one click away | Fixed list with consequence copy (change 8) | MECHANICAL |
| D7 | Status labels per viewer | "awaiting_firm" or "under_review" rendered raw; firm and facility see the same words for opposite meanings | Status table (change 5) | MECHANICAL |
| D8 | Requests: shown once or twice on the firm side | Same request with two response boxes | Open requests once, in "Asked by the facility" with the thread inline; closed ones in history | TASTE |
| D9 | Lines that do not apply | Firm cannot tell whether the list is complete | Collapsed disclosure with each line's reason | TASTE |
| D10 | Expired profile document attached to a line | Engineer blocks it (makes the profile a gate, against brief rule 7) or silently allows it | Allow, with a warning tag; the facility decides | MECHANICAL (brief) |
| D11 | Non-owner staff overview | Operator lands on the owner's set-up list | Role-specific "Waiting for you" (change 20) | MECHANICAL |
| D12 | Mobile nav | 11-item horizontal scroller | Menu button and sheet below 900 px | TASTE |
| D13 | Window page structure | Ten panels on one long page | Status stepper with one primary action (change 32) | MECHANICAL |
| D14 | Hash display | 64-character hex strings in tables | Short "Fingerprint" with Copy; full value under Technical details | TASTE |
| D15 | Verify on network failure | Possible false verdict | Explicit "Nothing was checked" state | MECHANICAL |
| D16 | MoD empty | Six empty boxes | Page-level empty state until a proof range is verified | TASTE |
| D17 | Plain words for schema terms | "waivable", "stage", "tier", "digest" in the UI | Copy glossary (change 42) | MECHANICAL |
| D18 | Default text in forms (verify note) vs rule 0.1 "no prefilled values" | Engineer either removes useful defaults or argues the rule | Rule 0.1 bans **data**; default **copy** in a form the user can edit is allowed | MECHANICAL |

Resolved here: 18. Deferred: 0. The product owner should still confirm D1, D3, D8 and D9 (TASTE). Each one is cheap to reverse.

---

## What already exists (reuse)

See 0C. In addition, the plan's own empty-state copy (6.1), its seal verdict wording (2.6), its honest-limit notes (2.6, 4.4, 5.1) and its no-access panel (5.6) are good. Use them verbatim.

## Not in scope for this review

Visual mockups, Hindi copy, P1 notifications, the full T-084 audit, browser automation, the pitch page `index.html`.

---

## PROPOSED PLAN CHANGES

Each entry gives the task id, what to specify, and why. Copy in quotes is the proposed exact text.

1. **M1-03 (6.2) Type scale.** Body `15px/1.55` Plex Sans. Inputs, selects and textareas `16px`. Table cells `14px`. Minimum `13px` for `.small`, `.notice`, `.hint` and the source lines. Tags `11.5px` Plex Mono 500 uppercase `.04em`. `.h1` 28 px Barlow Condensed 700 (not uppercase); panel titles (`.ph h3`) 16 px Plex Sans 600. `.eyebrow` 12 px Plex Mono uppercase `.08em` in `--ink-2`. `th`, `.field label`, `.kv dt` and `.strip .l` become sentence-case Plex Sans 13 px (th) or 14 px (labels) 500 in `--ink-2`; the old 15 px monospace uppercase is removed. *Why:* the current labels are larger than the body and uppercase, which slows reading for non-technical users. The universal "body ≥16" rule is relaxed to 15 only because this is dense app UI. (TASTE)
2. **M1-03 (6.2) Borders.** Add `--line-strong:#7A7F87` and use it for all form-control, checkbox, radio, drop-zone and disabled-button borders. Correct the `--muted` comment to "6.6:1 on --bg" and the `--hazard-strong` note to "large text only on --panel/--raise (4.5:1); not on --bg". Add the computed contrast table from Pass 5 to the plan. *Why:* `--line-2` input borders are 1.77:1, which fails WCAG 1.4.11; two of the plan's contrast notes are wrong. (MECHANICAL)
3. **M1-03 (6.2) Surface and motion.** Radius 4 px panels, 3 px buttons and inputs, 2 px tags (to match the square pitch page). No shadows; no gradients (delete the `.banner`/`.next`/`.bar-r .d` gradients); delete `.toast`, `.board`, `.tr.ghost`, `.k`. `@media (prefers-reduced-motion: reduce)` turns off the `.view` entrance animation. *Why:* removes slop patterns and visually aligns with the brief's range-paper palette. (TASTE)
4. **M1-03 (6.2) Banner tones.** `.banner` (info: `--steel-dim` fill, 1 px `--steel` border), `.banner.warn` (`--hazard-dim`, `--hazard-strong` border), `.banner.danger` (`--red-dim`, `--red`), `.banner.ok`. Every banner starts with a bold plain word. Map each banner in the plan: pending verification = info; dev key, stale write, client preview, out-of-date proposal, never backed up = warn; rejected registration, tampered = danger; sealed/valid = ok. *Why:* the plan names "hazard tone" for some banners and nothing for others. (MECHANICAL)
5. **M1-10 Status vocabulary.** Add a `StatusTag` and a table in 6.1 mapping every enum to a label and tone, per viewer. Application (firm view): Draft (neutral), Submitted (info), Under review (info), Action needed (hazard, which is `awaiting_firm`), Approved (ok), Rejected (danger), Completed (ok). Facility view: New (hazard, for `submitted`), Under review, Waiting for firm (neutral), Approved, Rejected, Completed. Request: Open → "Waiting for firm" or "Action needed" depending on viewer, Supplied → "Check reply" (facility) or "Sent" (firm), Waived, Withdrawn. Window: Draft, Open for requests, Closed, Allocation proposed, Published. Verification: Awaiting verification, Verified, Rejected. Grant: Active, Waiting for admin confirmation, Refused, Removed. Document: Valid, Expires in {n} days, Expired, No expiry date. Record: Open, Ready to seal, Sealed. *Why:* without it, raw enum values reach the UI and firm and facility see the same words for opposite responsibilities. (MECHANICAL)
6. **M1-10 (`lib/client/dates.ts`) Formats.** Date "3 Nov 2026". Date-time "3 Nov 2026, 10:15 IST". Due "Due 11 Nov (in 7 days)" / "Due today" / "Overdue by 2 days". Size "1.2 MB". IDs in mono. Hash: label "Fingerprint (SHA-256)", showing the first 12 hex characters, "…", and a Copy button for the full value. *Why:* `fmtDate` is listed in the plan without a format; consistency is what makes stamps trustworthy. (MECHANICAL)
7. **M1-10 Feedback and errors pattern.** Success: an inline `role="status"` line next to the triggering action, with the plan's own success sentences ("Published version {n}." and others), kept until the next action; never a toast. `DomainError`: an `.error` alert block directly above the action bar with `role="alert"`, receiving focus. Field errors under the field (`aria-describedby`). `StaleError`: a warn banner at the top of `main`. *Why:* section 2.4 says "shows `error.message` inline" without saying where; success is unspecified. (MECHANICAL/TASTE)
8. **M1-10 `ConfirmButton` contract and list.** Native `<dialog>`, heading focused, Esc cancels, focus returns to the trigger. Required for: publish checklist ("Firms applying from now will see version {n}. Applications already submitted keep their version."), approve, reject, waive request, delete draft, revoke role, bump/reinstate (reason field inside the dialog), publish window ("Publishing is final. {n} firms see confirmed dates now; the window cannot be reopened."), sign record ("Your name and the time are added as {role}. You cannot remove a signature."), seal record ("After sealing, nothing on this record can change."), import backup (copy exists). *Why:* these actions are irreversible by design; one click must not do them. (MECHANICAL)
9. **M1-10 Busy states.** Every async button changes its label ("Checking passcode…", "Registering…", "Fingerprinting file… 40%", "Sealing…", "Verifying…", "Running allocation on the server…", "Restoring…"), is disabled while busy, sets `aria-busy`, and ignores double submits. Storage-full (`QuotaExceededError`) message as in the Pass 2 table. *Why:* PBKDF2 takes up to 1 s and 25 MB hashing takes seconds; without feedback users click twice, and the stale-write guard turns that into confusing errors. (MECHANICAL)
10. **M1-10 Shell details.** Skip link. `document.title` per page. Header identity truncated at 32 ch with the full name in `title`. Breadcrumb on detail pages ("Applications / APP-0001"). Rail counts with accessible names. The prototype banner and the rail-footer privacy line stay; the honest-limit notes use 13 px `--muted`, not 11.5 px `--faint`. *Why:* long Indian legal names ("… Private Limited") break the header. The honesty labels are the prototype's credibility, so they must be readable. (MECHANICAL)
11. **M1-10 Responsive spec.** Add the Pass 6 breakpoint table to section 6. Below 900 px the rail becomes a "Menu" button and sheet. Minimum 360 px for `/verify`, `/sign-in`, registration and firm responding. 44 px targets on coarse pointers. *Why:* the plan has no responsive rules; the current fallback (horizontal rail scroller) fails with 11 items. (TASTE on numbers)
12. **M1-10 Accessibility contract.** Add the Pass 6 list to section 6 as rules for `ui.tsx`, `FilePicker`, `ConfirmButton`, `ConditionBuilder` and tables. This includes no placeholder-as-label, "(required)/(optional)" in labels, an error summary with focus, a visually hidden file input with a real button, live regions, and no colour-only status. New components use only `ui.tsx` primitives and tokens. *Why:* the current `.drop input{display:none}` makes upload keyboard-inaccessible; these rules cost nothing if built in from M1. (MECHANICAL)
13. **M1-11 Landing page.** Document layout, no hero. Title, the existing sentence, and three bullets under "How this prototype works": "Everything is stored in this browser only." "Each person signs in with their own account; nobody is pre-loaded." "To act as different people, use a separate browser tab for each." Admin-exists state: four actions as a list, each with one line: "Register a firm: for companies that want to test a product." "Register a facility: for a lab or range that tests products." "Sign in." "Verify a sealed record: check a trial record file someone sent you." *Why:* the first five seconds decide whether an evaluator understands the multi-account, single-browser model. (TASTE)
14. **M1-11 Sign-in chooser.** Accounts grouped by organisation with roles shown; a filter box when there are more than 8 accounts; pending-change accounts marked "First sign-in: you will choose a new passcode"; the busy state; focus returns to the passcode field on a wrong passcode. *Why:* the section 8 walk alone creates 12 accounts. (MECHANICAL)
15. **M1-12, M2-05 Handover after creating someone else's account.** A confirmation panel: "Account created for {name} ({email}). Give them their email and the initial passcode you chose, in person. They will choose a new passcode the first time they sign in." The passcode is not shown again. The forced-change page explains: "{creator} created this account for you. Choose a passcode only you know." *Why:* nothing in the plan tells the creator what to do next. (MECHANICAL)
16. **M1-12, M2-13 Next-steps component.** An ordered list (not tiles). Each item is done or not done, computed from data. Done items stay visible with a tick and a date until all are done, then collapse to "Set-up complete". The first undone item has the primary button. *Why:* with this order a new owner sees progress, not a to-do pile; it also prevents a card mosaic. (TASTE)
17. **M2-03 Registration wizards.** Stepper "Step {n} of 4" (Account, Details, Evidence, Check and register). Back keeps data. Step 1 says "Nothing is saved until you press Register at the end", and leaving after step 1 asks for confirmation. PAN hint: "This does not look like a PAN (5 letters, 4 digits, 1 letter). You can still continue." Facility kind help: "Proof range: you can open the reserved three-day quarterly window and appoint a range authority. Labs and other ranges agree trial dates directly with approved firms." Success: an info panel on the landing overview, "Registration sent for verification. A platform admin will check your documents. Meanwhile you can …". *Why:* registration is the first real interaction for two of the five stakeholders, and the command runs once at the end. (MECHANICAL)
18. **M2-03 Admin verifications layout.** List left (oldest first, "waiting {n} days"), detail right: identity, evidence, full history, actions. Under the evidence: "Opening a firm's file is recorded in that firm's access log." Under Reject: "The firm sees this reason exactly as written." Clarify in rule 0.1 that the default verify note is allowed (D18). *Why:* the admin needs to know the consequences of looking and of rejecting. (MECHANICAL)
19. **M2-05 Staff page role descriptions.** Each role checkbox has one plain line derived from 4.1, for example "Safety officer: reviews applications, asks for documents, opens files marked for safety, signs trial records as safety officer." Range authority: "Proof ranges only. Sets the priority rule and runs reserved windows. A platform admin must confirm the appointment." Revoke uses a confirm dialog. *Why:* owners cannot appoint correctly without knowing what each role can do. (MECHANICAL)
20. **M2-06, M2-13, M3-10, M4 Role-specific facility overview.** For non-owner roles, `/facility` shows "Waiting for you":
    - Operator: new applications, waivers to decide.
    - The person who raised a request: requests they raised that are now supplied.
    - Restricted roles: lines restricted to their role that have new files.
    - Signers: records waiting for a signature in a role they hold.
    - Range authority: rule version, the current window's status and its next action, milestone evidence to review.
    - RA not yet confirmed: info banner "Your appointment as range authority is waiting for a platform admin to confirm it."

    The owner keeps the set-up list above this. *Why:* five of the six facility roles currently have no specified first screen. (MECHANICAL)
21. **M2-10 Checklist editor.**
    - Field labels:
      - "What the firm must provide" (name).
      - "Why you need it (the firm sees this)" (reason).
      - Type: "A file / A written answer / A declaration to accept / Proof of payment".
      - Requirement: "Required / Required unless you agree to skip it / Optional".
      - Stage: "When they apply / After you approve / Before the trial / After the trial".
      - Condition: "When does it apply?" (ConditionBuilder).
      - Visibility: "Who at your facility can open it?" ("Everyone at the facility" is the default).
    - Each line shows a sentence preview, for example "Firms using a funded scheme must upload Sanction letter when they apply."
    - Platform lines are shown locked: "Platform default: cannot be removed or made optional".
    - Publish shows a change summary first ("2 lines added, 1 changed, 0 removed since version 1") inside the confirm dialog.

    *Why:* the editor is the product's most novel screen, and the schema words (waivable, stage, condition) mean nothing to a range clerk. (MECHANICAL)
22. **M2-10, M2-12 Preview as a firm.** Fact toggles in plain words, each with Yes, No and Not chosen: "Funded scheme?", "Energetic item?", "First trial at this facility?", "Test family", plus the custom questions. On `/facilities/[id]` the line hint reads "Applies only if: the item is energetic". *Why:* the raw fact names would otherwise become the labels. (MECHANICAL)
23. **M3-03 Firm workspace hierarchy.** Adopt the Pass 1 diagram: header with the plain version line ("Checklist used: Platform defaults v1 and Proof Range A v1, fixed when you submitted on {date}"); attention line; questions; requests; Needed now; later stages collapsed, each saying when it opens ("Opens when Proof Range A approves your application"); closed requests; right column with rulings, contact and activity. A sticky submit bar lists blockers as links that move focus to the line. A progress line reads "Needed now: 2 of 4 done". *Why:* this is the screen firms spend most time on; the plan lists contents without order. (TASTE on order)
24. **M3-03 Per-line provenance.** Every line shows:
    - its source tag ("Platform default", "Proof Range A · v1", or "Asked by Safety officer, 4 Nov");
    - "Applies because: {describeCondition rewritten for the firm}", for example "you chose iDEX, a funded scheme";
    - an override note, for example "Made required by Proof Range A".

    Below the list: "{n} more lines in this checklist do not apply to your application. Show them." Each of those lines shows why, for example "Only for energetic items. You answered No." *Why:* brief decision 1 requires that the firm sees where each line came from. Hiding non-applicable lines with no trace makes the list look arbitrary. (TASTE on the disclosure)
25. **M3-03 Attach-from-profile picker.** A dialog listing the firm's documents with type, title, number and status tag, filtered to likely types first. Expired documents can be picked, with the warning "Expired on {date}. The facility may ask for a current copy." Attached files show name, size, fingerprint and "Remove" (drafts only). *Why:* the brief says the profile must not be a gate (D10); without this, removal and expired handling are undefined. (MECHANICAL)
26. **M3-03 Waiver request.** The button on waivable lines reads "Ask to skip this". It opens a reason field ("Tell the facility why you cannot provide it"). States: "Waiting for the facility's decision"; "Skip agreed by {name}: {note}"; "Skip refused by {name}: {note}. Please provide it." *Why:* "waiver" is legal jargon, and the declined state is not specified. (MECHANICAL)
27. **M3-04 Staff workspace and inbox.** Adopt the Pass 1 diagram. The decision panel shows disabled reasons ("You are also a member of Alpha Defence, so another person must decide"). Rejection category labels: "Outside our capability / Incomplete / Safety reasons / Not eligible / Other". The inbox defaults to sorting by oldest submitted, with filter chips by facility-view status and columns ID, firm, product, tests, submitted, status, open requests. *Why:* reviewers need "what needs me" first and "why can't I" always. (MECHANICAL)
28. **M3-05 Request thread.**
    - Placement: on the firm side an open request appears once, in "Asked by the facility", with the response box inline. Closed requests move to history. The engine's request lines are not rendered a second time (D8).
    - Header: "{what}" in bold, then "Asked by Safety One (Safety officer) on 4 Nov · Due 11 Nov (in 7 days) · Required | If you can · Only Safety officer and the facility owner can see your reply."
    - "Why" is shown as a quote under the header.
    - Messages are oldest first, each with who, role and when.
    - A reopen shows its reason highlighted as the latest message.
    - Overdue is display-only, as a danger tag.
    - Staff raise form: a "What the firm will see" preview and the visibility consequence sentence.

    *Why:* this is the escape hatch for unknown requirements. It must not read as a rejection, and its privacy must be visible to both sides. (TASTE on placement)
29. **M3-06 Access log and restricted files.** Intro sentence: "Recorded each time someone outside your firm opens or downloads one of your files." Rows grouped by date, with a filter by application. A FileLink the viewer may not open shows a lock and "Only {roles} can open this". *Why:* trust screens need an explanation, and restriction must not look like breakage. (MECHANICAL)
30. **M3-08 RulingsList.** Each ruling starts with an outcome word ("Yes", "No" or "Note") in text, not an icon only. The source line is 13 px `--muted` and the citation is a plain sentence. *Why:* the brief's rule 10 is about provenance; tiny faint text defeats it. (MECHANICAL)
31. **M4-02 Priority rule page.** Each weight is labelled with its meaning ("Milestone accepted by the range: +40 points"; "Waiting since approval: +1 point per 3 days, up to 30"). A warn-neutral tag "AstraTest defaults, not SOP". The preview table has a "Position change" column (↑2, ↓1). Saving opens a confirm dialog: "Creates rule v{n}. Past proposals keep the version they used." *Why:* the weights are our invention (brief 11), so the RA must understand them and firms must be able to see them. (MECHANICAL)
32. **M4-03, M4-05 Window page by status.** Adopt the Pass 1 stepper diagram. It has one primary action per status and shows only the sections relevant to that status (past proposals collapsed). The header shows days, hours per day and "closes in {n} days". The window-creation form shows the computed quarter label and the dates live, and explains the quarter-crossing error ("All days must fall in one financial-year quarter (Q4: Jan-Mar)."). *Why:* the window is a state machine with about ten sections; without a structure the RA cannot tell what to do next. (MECHANICAL)
33. **M4-05 Schedule and waitlist display.**
    - One table per day with columns Order, Item, Batch, Set-up h, Trial h, Priority, Notes.
    - Priority shows the total and its breakdown, for example "85 (milestone 40 + waiting 0 + funded 35 + first time 10)".
    - Under each day: "6.5 of 8 h used".
    - A shared set-up shows "Shares set-up with batch A".
    - Waitlist rows carry the plan's reason sentences.
    - The proposal history is a collapsed table.

    *Why:* the plan says "table grouped by day" but no columns; fairness has to be legible to be believed. (MECHANICAL)
34. **M4-06 Firm queue view.** The firm's own rows are highlighted and labelled "You". A "How the order is decided" disclosure shows the rule in sentences. A privacy note: "Other firms are shown as Firm 1, Firm 2 … to protect their identity." Before allocation, a heading: "Provisional order. Final places are set when the range authority publishes the allocation." *Why:* redaction without explanation reads as hiding something. (MECHANICAL)
35. **M4-04 Slot request form.** Heading "What counts toward your priority", showing each factor with its points under the rule in force, for example "Milestone: pending review, 0 points until accepted (40 if accepted)". *Why:* the plan lists the factors but not their points, so a firm cannot predict its position. (MECHANICAL)
36. **M4-07, M4-08, M4-09 Record page.**
    - Order: Files, then Result, then Sign-offs, then Seal, then Verification, with the top status line from Pass 1.
    - "Ready to seal" checklist: Result entered ✓, Files (3) ✓, Sign-offs 2 of 3, waiting for Firm representative.
    - Sign and seal use confirm dialogs.
    - Sealed state: lock, "Sealed on {time}", all controls removed.
    - Fingerprint, key ID and payload version sit under a "Technical details" disclosure.
    - The dev-key warn banner sits directly above the Seal button and on the verdict.
    - The honest-limit note is at 13 px. "Check a file against this record" result: "Matches file '{name}' added by {who} on {date}" or "No file on this record matches."

    *Why:* the order follows the work. Without a readiness list, a disabled Seal button with no reason is a dead end. (MECHANICAL)
37. **M4-09 Verify page and verdict block.** Add the failure states from Pass 2 (damaged file, wrong format, service unreachable: "Nothing was checked"). They must never render as a verdict. The verdict block has:
    - one large word (Valid / Tampered / Not issued by this platform / Key not valid at that time) in its tone;
    - the plan's sentence;
    - "What this does not prove: who typed the contents (prototype)";
    - details: record ID, firm, facility, product, test, date, signed at, key;
    - a "Check another file" button.

    *Why:* this is the only screen a third party sees, and a false "Valid" after a network error would destroy trust. (MECHANICAL)
38. **M4-10 (and M2-04) MoD page.**
    - Until a verified proof range exists, show one page-level empty state: "Nothing to report yet. Figures appear once a proof range is verified and opens a reserved window. Every figure here is computed from records in this browser."
    - After that, each panel is a table with numbers. Optional bars are allowed only next to the numbers, with no animation.
    - Each panel has a specific empty body, for example "No slot requests in Q4 FY2026-27".
    - The bumps table carries the note "Firm names are visible to MoD oversight only."
    - Footer: "Computed at {time}".

    T-030 still needs the literal "No data yet" text, so keep it as the panel empty-state title. *Why:* six empty boxes look broken, and tables are accessible and honest. (TASTE)
39. **M1-12 Admin storage warning.** When `navigator.storage.estimate()` usage is above 80% of quota, show a warn banner: "This browser is running low on storage for the prototype. Export a backup now." *Why:* 25 MB uploads and whole-document writes make quota errors plausible during a pilot (plan risk 2). (MECHANICAL)
40. **Section 8 and M4 acceptance: design checks.** Add these acceptance checks:
    - complete steps 13 to 20 and 26 to 29 with the keyboard only;
    - at 360 px width, `/verify` and answering REQ-0001 work;
    - at 200% zoom there is no page-level horizontal scroll;
    - Lighthouse/axe on the 5 pages (exists) also covers form-control borders;
    - with the server stopped, `/verify` shows "Nothing was checked".

    *Why:* the plan's acceptance currently tests only that the focus ring is visible. (MECHANICAL)
41. **M2-07, M2-10, M3-05 Input limits and truncation.** Character counters and limits: line name 80, reason 300, request "what" 120, "why" 500, remarks 2000, firm name 120. Tables clamp text to 2 lines with the full text on the detail view and in `title`. Queue pseudonym rows never wrap the test family past 1 line. *Why:* long content breaks layouts, and the condition validator already sets limits; the forms should match. (MECHANICAL)
42. **Section 6 (new 6.5) Copy glossary.** Words that never appear in the UI, with their replacements:
    - "waivable": "required unless skipped".
    - "stage": "when it is needed".
    - "tier": not shown.
    - "bound": "fixed".
    - "merged": not shown.
    - "digest" and "SHA-256": "fingerprint".
    - "proposal": "allocation run {n}".
    - "client preview": "unofficial preview".
    - "canonical": not shown.
    - "custom role": "role".
    - "mergedKey" and IDs other than APP/REQ/WIN/REC: not shown.

    Also: sentence case everywhere, and second person for firms ("you", "your application"). Also amend rule 0.1 with D18. *Why:* the users are government clerks and small-firm founders, not engineers; the schema vocabulary will leak in unless it is listed. (MECHANICAL)

---

## Completion summary

```
+====================================================================+
|         DESIGN PLAN REVIEW: COMPLETION SUMMARY                     |
+====================================================================+
| System Audit         | No DESIGN.md; 6.2 is the system; UI scope =  |
|                      | ~35 routes, 12 new components                |
| Step 0               | 6/10; focus: all 7, weighted to workspace,   |
|                      | requests, windows, records, first run, a11y  |
| Pass 1  (Info Arch)  | 5/10 -> 8/10 after fixes                     |
| Pass 2  (States)     | 5/10 -> 9/10 after fixes                     |
| Pass 3  (Journey)    | 6/10 -> 8/10 after fixes                     |
| Pass 4  (AI Slop)    | 7/10 -> 9/10 after fixes                     |
| Pass 5  (Design Sys) | 5/10 -> 8/10 after fixes                     |
| Pass 6  (Responsive) | 2/10 -> 8/10 after fixes                     |
| Pass 7  (Decisions)  | 18 resolved, 0 deferred (4 TASTE to confirm) |
+--------------------------------------------------------------------+
| NOT in scope         | written (6 items)                            |
| What already exists  | written                                      |
| Approved Mockups     | 0 generated (not requested in this run)      |
| Proposed plan changes| 42                                           |
| Overall design score | 6/10 -> 8.5/10                               |
+====================================================================+
```

None of the passes reaches 10, because some things can only be confirmed by a person looking at the built screens: rhythm, density and the feel of Barlow headings at 28 px. Run `/design-review` on the built M2 and M3 screens before M4.

Unresolved decisions to confirm with the product owner (TASTE, all reversible):
- D1 type size (15 px body)
- D3 radius (4/3/2 px)
- D8 requests shown once in "Asked by the facility"
- D9 disclosure of non-applicable lines
