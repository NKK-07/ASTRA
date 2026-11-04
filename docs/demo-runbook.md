# Demo runbook

A 15 to 20 minute walk from a firm's application to a sealed, publicly verifiable trial record, on the shared server.
The passcode for the demo accounts is in the private `ACCOUNTS.md` next to the rehearsal backup. It is not in this file.

**Address:** https://astratest-bharat.vercel.app (check it is the server-mode build: the banner at the top says "data is shared on the server").

## Before you go on stage (10 minutes)

1. Open `/api/v1/health` (expect `ok`) and `/api/v1/key` (expect `sealingEnabled: true`, no key with `dev: true`).
2. Sign in once as Admin One, open the admin page, sign out. This warms the server and proves the cookie works on the venue network.
3. Use **one browser window per person** you will switch between. Sign-in is one session per browser profile, not per tab, so use separate profiles or a private window for the second person.
4. Keep these open in separate windows, already signed in: **Firm Admin A**, **Safety One**, **Range Authority One**. Keep one signed-out window on `/verify`.
5. Open the `demo-documents/` folder in a file window. Its `README.md` says which file to upload at which step (trial plan, sanction letter, safety data sheet, mass statement, trial report, thrust-curve image and so on). Everything in it is fictional and marked SAMPLE.
6. If the venue network is poor, switch to the fallback below.

## Who is who

| Role | Account | Organisation |
| --- | --- | --- |
| Platform admin | Admin One, Admin Two | Platform (MoD) |
| MoD oversight (read only) | Oversight One | Platform (MoD) |
| Facility owner | Owner One | Proof Range A |
| Operator / Range officer / Safety officer | Operator One, Range Officer One, Safety One | Proof Range A |
| Range authority | Range Authority One | Proof Range A |
| Second facility | Lab Owner, Lab Operator, Lab Safety | Test Lab B |
| Firm | Firm Admin A, Firm Admin B | Alpha Defence, Beta Systems |

Emails are in `ACCOUNTS.md` (`admin1@example.test` and so on).

## The walk

Each step says who, what to do, and what to point at.

1. **Open the landing page, signed out (30 s).** Say what the problem is: a startup cannot find which range can test its item, what the range needs from it, or when. Open `/guide` and show the twelve stages. This is the map for the rest of the demo.
2. **Facility side already exists (1 min).** Firm Admin A: `Find a facility`, search "static". Proof Range A shows its tests, limits and what it will not accept. Point at the published checklist: the range decides what it needs, the platform adds one declaration.
3. **Apply (3 min).** Firm Admin A starts an application for Static firing. The workspace lists what is needed now and what comes later. Upload the PDF to one line. Say: the checklist is frozen at submission, so nobody can change the rules after the firm applies. Submit.
4. **Requests and privacy (3 min).** Safety One asks for the propellant safety sheet, restricted to safety officers. Switch to Operator One: they cannot see that request or its reply. Switch to Firm Admin A: answers with a file. Safety One opens it. Show the firm's **access log**: it names who opened its file and when. Say: files are opened through a check, and every outside open is logged against the firm.
5. **Approve (1 min).** Operator One approves. The before-trial lines open.
6. **Reserved window and fair allocation (3 min).** Range Authority One raises the funded weight (a new rule version), creates a window and opens it. Firm Admin A and Firm Admin B ask for slots. Close the window, run the allocation, show the **proposal**, **bump** one request with a reason, **reinstate** it, publish. Switch to Firm Admin A: they see "Firm 1", "Firm 2", not the other firm's name. Say: the rule is a published weighted score, the run is deterministic, every bump is logged and visible to the firm that was bumped.
7. **The trial record (3 min).** Range Officer One opens the record from the placement, adds a file, enters the result, signs. Safety One signs as safety officer, Firm Admin A signs as firm representative. A role you do not hold has no sign button.
8. **Seal and verify (3 min).** Operator One seals. The server signs the record. Download the sealed file. In the signed-out window open `/verify`, drop the file: **Valid**. Edit one character in the file and drop it again: **Tampered**. Say what this proves (the record is unchanged since sealing) and what it does not (who typed it).
9. **Oversight (1 min).** Oversight One: the ministry page. Demand against reserved capacity, bumps, sealed records, time to decision. Read only: there is no approve button.

## What is real and what is not

Say this plainly; it builds trust.

- **Real:** shared database, server-side sign-in and command checks, file storage with access checks and an access log, an Ed25519 seal verifiable by anyone, rate limiting on sign-in.
- **Prototype:** the passcodes are short and shared across demo accounts; privacy of what each role may see is enforced by the interface, not yet by the server; there is no email, no production identity provider (the plan is to plug the Ministry's SSO in), and no connection to real range systems.
- **Never put real personal or classified data in.** Every upload asks for the "unclassified" tick.

## Likely questions

- **Who can see my files?** Your own firm. Facility staff see a file only for an application that reached the stage where their role may, and each open is recorded in your access log. Another firm sees nothing, not even that the file exists.
- **Could the Ministry or the range change a record after sealing?** The seal covers the record's contents. Any change makes `/verify` say Tampered. A sealed record also refuses every edit command.
- **What stops queue-jumping?** The allocation is a deterministic function of the published rule and the requests. The same inputs give the same plan; every manual bump needs a reason and is visible to the affected firm.
- **How does this scale beyond the demo?** The commands already run on the server against Postgres. The next step is computing each screen on the server, replacing demo sign-in with the Ministry's identity provider, and moving files to object storage.
- **What if the network fails?** See the fallback.

## Fallback if the network or the server fails

1. Run it locally: `npm run build && npm start` in the repo with `NEXT_PUBLIC_BACKEND` unset. This is the original single-browser mode.
2. Open `http://localhost:3000`, then on the landing page choose "Restore from a backup file" and pick the rehearsal backup. Sign in with the same accounts. Everything in the walk works, except that people share one browser, so use separate windows for each person.

## Reset the demo to its starting state

```bash
DATABASE_URL=<production url> npx vite-node scripts/seed-demo.ts D:/ASTRA/rehearsal/astratest-backup-2026-11-04.json --force --demo-pdfs
```

This replaces the live document with the 13 demo accounts, two facilities and two firms, and no applications. Run it after every rehearsal. It does not remove files uploaded during a rehearsal, which is harmless.

## After the demo

Rotate or delete the shared demo passcode and the set-up code before leaving the address public. Anyone who knows an account's passcode can act as that person.
