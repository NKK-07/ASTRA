# AstraTest Bharat: research brief for the next build

Written 3 Nov 2026 from the product conversation. Read this first. Repo: this Next.js 14 + TypeScript app (`app/`, `components/`, `lib/`, `lib/core/`, `tests/`). Existing README.md explains the current demo.

## What the product is

A portal where private defence firms (startups, MSMEs, DPSUs) apply to test products at Ministry of Defence proof ranges and labs (DRDO, DGQA, DTIS, Services), book the reserved proof-range slots fairly, prove results with sealed tamper-evident records, and reach a buyer. Built for the Seva Innovation Challenge 2026 on the revised MoD SOP approved 7 Oct 2026.

## What the research established (and did not)

Confirmed (ministry statement via IANS, 7 Oct 2026):
- Proof/testing charges waived for iDEX, TDF, Make and other MoD developmental projects.
- A three-day slot per quarter is reserved at Proof Ranges for government-sponsored developmental projects AND developmental projects the industry runs on its own initiative. Proof ranges only.
- A procedure for calculating and paying charges "wherever applicable" is in the SOP.
- Arbitration was replaced by a Conciliation Agreement Clause.
- The SOP lists proof ranges, field firing ranges and lab test facilities of DRDO, Government quality assurance agencies and the three Services.
- "Requisite formats" are attached to the SOP. THEY ARE NOT PUBLIC. No coverage names a document list, portal, nodal officer, timeline, charge amount, or Services-vs-industry priority.

Confirmed from the DDP Citizens' Charter (Feb 2022): DGQA vendor registration (JSG 015) runs VAAR form to SQAE, assessment visit, VAR, certificate with Control No. Target 90 days. TPI 45 days. Green Channel and Self-Certification 90 days. Test facilities for private vendors are "on payment basis, as per SOP".

Confirmed from DIO notice (2026): DIO is empanelling retired testing/certification experts that iDEX startups can hire directly.

Reported only: DRDO test facility access goes through each lab's nodal officer by direct request; DRDO Industry Partner registration is Rs 500 per form; CEMILAC needs e-Certification portal registration for airborne items; TDF needs CEMILAC type approval for airborne systems.

NOT KNOWN: the real application forms, the real document checklists, any real rate card, the real allocation/priority rule. Each facility probably has its own checklist. THEREFORE THE APP MUST NOT HARDCODE THESE.

## Design decisions already agreed with the product owner

1. Requirements are data, not code. A facility defines its own checklist. Layers: platform defaults, owner defaults, facility set, per-application requests. The firm sees the merged list and where each line came from.
2. Each checklist line has: name, reason shown to the firm, type (file / text / declaration / payment), condition (when it applies, e.g. funded scheme, firing test, energetic item, first time here), required/optional/waivable, template file, the stage it is needed at (apply, after approval, before trial, after trial), and which facility staff roles can open it.
3. Any reviewing role can raise a free-form document/information request on any open application: what, why, due date, firm answers with file or text. Requests are tracked (open, supplied, waived) with an audit entry. This is the escape hatch for things we did not predict. Today only the facility operator can raise one query, text only, one slot, overwritten each time (see lib/store.ts decideApplication/answerQuery). That is a known gap.
4. The firm sees the whole checklist up front: "needed now" active, later stages shown as upcoming.
5. Approval can gate the next stage; a facility may open a stage early.
6. Facility profile (filled once by the facility): owner and nodal officer, tests and standards and equipment limits, item types it will not accept, general checklist with conditions, charging policy and rate card if any, calendar and reserved windows, safety limits.
7. Firm profile (filled once): identity (legal name, type, CIN, PAN, GST, address, signatory), recognitions (DPIIT, Udyam/MSME, ISO 9001, DGQA/DGAQA vendor registration, DRDO partner registration, PESO licence), scheme links with sanction letters, optional financials, products with specs/drawings. Every document has issue date, expiry date, status. The profile must NOT be a gate: a new startup may have no ISO. Each facility decides what it requires. Applications store a snapshot of the exact documents attached on submit. Sharing is per application and purpose-limited; financials only when a requirement asks.
8. Facility visibility tiers: before applying it sees nothing; on application it sees identity, recognitions, scheme proof, the product, chosen tests and attached docs; after approval the detailed plan/safety/drawings/named personnel; after the trial raw files, sign-offs and the sealed record. It never sees other firms' applications or a firm's other products. Staff roles within a facility (front desk, safety officer, range officer, QA liaison) see different parts. The firm sees an access log: who opened which file, when.
9. Queue privacy: everyone sees the queue's shape (position, priority score, the scoring rule); other firms' names and item descriptions are hidden ("Firm 7 - fuze - 155 mm"); range authority and MoD see everything. The current book page shows all firm names and items to everyone (app/(console)/book/page.tsx); that must change.
10. Remove the invented "SOP section" labels on eligibility verdicts (lib/core/eligibility.ts). Each ruling must say its source: SOP text, facility rule, or platform default.
11. Priority weights (milestone 40, waiting up to 30, funded 20, first-time 10) and the four-field batching key are OUR invention, not the SOP. They must be configurable by the range authority and shown as defaults.

## Hard constraints for this build

- NO DEMO DATA AT ALL. No seeded firms, facilities, products, applications, records, windows, buyer needs, audit events, people, or personas. No "Ananya Rao", "SkyVeer", "CPE Itarsi" fixtures. The app starts empty. Delete lib/data/seed.ts, seed-files.json, seed-seals.json, scripts/seal-seed.mjs, and the hardcoded PEOPLE/FIRMS/FACILITIES/otherRangeDemand/seed requests. Reference data that is genuinely reference (a suggestions list of standards names like MIL-STD-461G or JSS 55555) may stay only as optional suggestions a facility can pick from or ignore; facilities define their own tests.
- NO DEMO PROFILES, no role switcher that jumps between canned personas. Every account is created through a real registration flow in the app. All registrations happen while using the product: MoD/platform admin bootstrap (first account), firm registration, facility owner registers the facility, owner invites/creates facility staff (operator, safety officer, range officer, QA liaison), range authority is appointed, MoD oversight account. Registrations that need verification (facility, firm) go through an approve/reject step by the proper authority.
- Accounts are local to the browser for the prototype (no backend yet). Use real-feeling sign-up/sign-in (email + passcode hashed with WebCrypto) and label it clearly as prototype authentication. One browser may hold several organisations; "sign in as" means signing in to a registered account, not picking a canned persona.
- LIGHT THEME for the whole project. Replace the dark Console tokens in app/globals.css with a light palette (the pitch page index.html already uses a light range-paper palette: bg #E8E6E1, panel #F4F3EF, ink #15171A, hazard orange #EE7B1A/#B4530A, steel blue #2E5E8C, fonts Barlow Condensed, IBM Plex Sans, IBM Plex Mono). Keep contrast accessible.
- Keep sealing (SHA-256 in browser, Ed25519 server-side seal/verify) and the pure logic in lib/core where sound. Unclassified data only.
- Do not commit. Work stays on branch prototype/real-flow.
- Done means: from an empty browser, a person can register each of the four stakeholder types plus a firm, a facility gets defined with its own checklist, a firm applies against that checklist, a reviewer requests an extra document, the firm supplies it, the application is approved, a reserved window is opened and allocated by the range authority with configurable weights, a trial record is created, sealed and verified, and MoD sees real aggregate demand. `npm run build` and `npm test` pass.

## Open questions to track (do not block on them)

- Do real facilities ask for everything at once or in stages? Build so a facility can use one stage or four.
- Will facilities maintain their own lists, or will we do data entry? (affects scaling beyond a pilot)
- Does a central owner (DRDO HQ, DGQA) want one common list?
- Who actually verifies a facility or firm registration in production?
- Which official registries could verify Udyam, GST, CIN, DPIIT automatically? Not verified; do not promise integrations.
