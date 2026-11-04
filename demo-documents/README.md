# Demo documents

Sample files for the demonstration walk (see `docs/demo-runbook.md`). Everything here is **fictional and marked SAMPLE**: no real organisation, emblem, person, tax number or programme is represented, and none of it is a real record. All of it is unclassified. Regenerate with `node scripts/make-demo-documents.mjs`.

Facilities and firms match the demo accounts: Alpha Defence Pvt Ltd (PAN ABCDE1234F), Beta Systems Pvt Ltd (PAN PQRST6789U), Proof Range A and Test Lab B. The platform asks for a tick that each file is unclassified; tick it for every file.

| Where | Who uploads | Used for |
| --- | --- | --- |
| `firm-alpha/registration/*` | Firm Admin A | Register the firm (/register/firm): PAN copy is the document the verifier opens. Incorporation, GST and address proof are optional extras. |
| `firm-alpha/scheme-and-funding/sanction-letter-idex.pdf` | Firm Admin A | Firm > Documents > add as a sanction letter; link it to the iDEX scheme (reference IDX-1). Satisfies the 'Sanction letter' line. |
| `firm-alpha/scheme-and-funding/milestone-schedule.pdf` | Firm Admin A | Attach to the slot request as the milestone schedule. |
| `firm-alpha/scheme-and-funding/milestone-evidence-casting-report.pdf` | Firm Admin A | Milestone evidence the range authority reviews before allocating. |
| `firm-alpha/application-static-firing/trial-plan-static-firing.pdf` | Firm Admin A | Application line 'Trial plan'. |
| `firm-alpha/application-static-firing/msds-propellant-AD-HTPB-12.pdf` | Firm Admin A | Reply to the Safety Officer's request, then the 'MSDS for energetic material' line (before trial). Opened by Safety One; the open is logged. |
| `firm-alpha/application-static-firing/item-mass-statement.pdf` | Firm Admin A | Reply to the Operator's request for the item's mass. |
| `firm-beta/registration/*` | Firm Admin B | Register the second firm, which competes for the same window. |
| `firm-beta/application-radiated-emission/*` | Firm Admin B | Application at Test Lab B: 'Test plan' and 'Equipment under test description'. |
| `proof-range-a/authorising-letter.pdf, test-lab-b/authorising-letter.pdf` | Owner One / Lab Owner | Only needed when registering a new facility live. Already stored for the demo facilities. |
| `proof-range-a/checklist-templates, test-lab-b/checklist-templates` | Owner One / Lab Owner | Attach as a template to a checklist line so applicants can download and fill it. |
| `trial-record/static-firing-data.csv, thrust-curve.png` | Range Officer One | Add to the trial record as result data. |
| `trial-record/instrumentation-calibration-certificate.pdf, pre-trial-safety-checklist-completed.pdf, range-officer-trial-report.pdf` | Range Officer One / Safety One | Add to the trial record before signing. |

## The trial figures agree with each other

The CSV holds 401 samples (100 per second). The trial report and the image are drawn from the same numbers: peak thrust 2.80 kN, burn time 3.39 s, total impulse 8580 N.s, specific impulse 208 s, with 4.2 kg of propellant (the range's limit is 5 kg).

## Files

- `firm-alpha/registration/pan-card-copy.pdf` (2.3 KB)
- `firm-alpha/registration/certificate-of-incorporation.pdf` (2.2 KB)
- `firm-alpha/registration/gst-registration-certificate.pdf` (2.1 KB)
- `firm-alpha/registration/address-proof-utility-bill.pdf` (2.6 KB)
- `firm-beta/registration/pan-card-copy.pdf` (2.3 KB)
- `firm-beta/registration/certificate-of-incorporation.pdf` (2.2 KB)
- `firm-beta/registration/gst-registration-certificate.pdf` (2.1 KB)
- `firm-beta/registration/address-proof-utility-bill.pdf` (2.6 KB)
- `firm-alpha/scheme-and-funding/sanction-letter-idex.pdf` (4.2 KB)
- `firm-alpha/scheme-and-funding/milestone-schedule.pdf` (2.5 KB)
- `firm-alpha/scheme-and-funding/milestone-evidence-casting-report.pdf` (2.7 KB)
- `firm-alpha/application-static-firing/trial-plan-static-firing.pdf` (5.2 KB)
- `firm-alpha/application-static-firing/item-mass-statement.pdf` (2.7 KB)
- `firm-alpha/application-static-firing/msds-propellant-AD-HTPB-12.pdf` (4.2 KB)
- `proof-range-a/authorising-letter.pdf` (2.6 KB)
- `test-lab-b/authorising-letter.pdf` (2.6 KB)
- `proof-range-a/checklist-templates/range-safety-checklist-RK-1.pdf` (2.8 KB)
- `proof-range-a/profile/range-limits-and-exclusions.pdf` (2.5 KB)
- `test-lab-b/checklist-templates/lab-safety-checklist-LAB-1.pdf` (2.4 KB)
- `firm-beta/application-radiated-emission/test-plan-radiated-emission.pdf` (2.9 KB)
- `firm-beta/application-radiated-emission/equipment-under-test-description.pdf` (2.3 KB)
- `trial-record/static-firing-data.csv` (6.9 KB)
- `trial-record/instrumentation-calibration-certificate.pdf` (2.8 KB)
- `trial-record/pre-trial-safety-checklist-completed.pdf` (3.0 KB)
- `trial-record/range-officer-trial-report.pdf` (3.7 KB)
- `trial-record/thrust-curve.png` (11.0 KB)
