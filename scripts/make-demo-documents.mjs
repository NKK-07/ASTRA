// Builds the sample documents for the demo walk: PDFs, one CSV and one PNG, all fictional and marked SAMPLE.
//   node scripts/make-demo-documents.mjs [outputFolder]        (default: demo-documents)
// No dependencies. Every number in the trial report is computed from the CSV written next to it.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const OUT = process.argv[2] ?? "demo-documents";

// ---------------------------------------------------------------- PDF engine
const PAGE_W = 595, PAGE_H = 842, MARGIN = 56, TEXT_W = PAGE_W - 2 * MARGIN, BOTTOM = 70;
const clean = (s) => String(s)
  .replace(/[â€“â€”]/g, "-").replace(/â‰¤/g, "<=").replace(/â‰¥/g, ">=").replace(/â‚¹/g, "Rs.").replace(/[â€˜â€™]/g, "'").replace(/[â€œâ€]/g, '"')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
const esc = (s) => clean(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const wrap = (text, size, width, mono = false) => {
  const per = size * (mono ? 0.6 : 0.5), max = Math.max(10, Math.floor(width / per));
  const out = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const w of para.split(" ")) {
      if (line && (line + " " + w).length > max) { out.push(line); line = w; } else line = line ? line + " " + w : w;
    }
    out.push(line);
  }
  return out;
};

function layout(blocks) {
  const pages = [[]];
  let y = PAGE_H - MARGIN;
  const page = () => pages[pages.length - 1];
  const need = (h) => { if (y - h < BOTTOM) { pages.push([]); y = PAGE_H - MARGIN; } };
  const text = (font, size, x, str, gray = 0) => page().push(`BT ${gray} g /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${esc(str)}) Tj ET`);
  const rule = (w = 0.6) => page().push(`${w} w ${MARGIN} ${y.toFixed(1)} m ${PAGE_W - MARGIN} ${y.toFixed(1)} l S`);
  for (const b of blocks) {
    if (b.org) {
      need(70); text("F2", 15, MARGIN, b.org); y -= 15;
      for (const l of b.lines ?? []) { text("F1", 9, MARGIN, l, 0.35); y -= 11.5; }
      y -= 3; rule(1.2); y -= 20;
    } else if (b.title) {
      need(40); text("F2", 15, MARGIN, b.title); y -= 8; rule(1.2); y -= 20;
    } else if (b.h) {
      need(34); y -= 8; text("F2", 11.5, MARGIN, b.h); y -= 17;
    } else if (b.p) {
      for (const l of wrap(b.p, 10.5, TEXT_W)) { need(14); text("F1", 10.5, MARGIN, l); y -= 14; }
      y -= 5;
    } else if (b.kv) {
      for (const [k, v] of b.kv) {
        const ls = wrap(v, 10.5, TEXT_W - 150);
        need(14 * ls.length);
        text("F2", 10, MARGIN, k);
        ls.forEach((l) => { text("F1", 10.5, MARGIN + 150, l); y -= 14; });
      }
      y -= 5;
    } else if (b.bullets) {
      for (const it of b.bullets) {
        const ls = wrap(it, 10.5, TEXT_W - 18);
        need(14 * ls.length);
        text("F1", 10.5, MARGIN + 4, "-");
        ls.forEach((l) => { text("F1", 10.5, MARGIN + 18, l); y -= 14; });
      }
      y -= 5;
    } else if (b.table) {
      const { cols, head, rows } = b.table;
      const row = (cells) => cells.map((c, i) => String(c).slice(0, cols[i]).padEnd(cols[i])).join("  ");
      need(30); text("F3", 9, MARGIN, row(head)); y -= 4; rule(0.5); y -= 11;
      for (const r of rows) { need(13); text("F3", 9, MARGIN, row(r)); y -= 12.5; }
      y -= 8;
    } else if (b.sig) {
      need(60); y -= 26; page().push(`0.5 w ${MARGIN} ${y.toFixed(1)} m ${MARGIN + 170} ${y.toFixed(1)} l S`); y -= 13;
      text("F2", 10, MARGIN, b.sig[0]); y -= 12.5; text("F1", 9.5, MARGIN, b.sig[1], 0.3); y -= 16;
    } else if (b.space) y -= b.space;
  }
  return pages;
}

function pdf(blocks, meta = {}) {
  const pages = layout(blocks);
  const objs = [];
  const add = (s) => objs.push(s) && objs.length;
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("PAGES");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  const info = add(`<< /Title (${esc(meta.title ?? "Sample document")}) /Subject (Sample document for the AstraTest demonstration. Fictional.) /Producer (AstraTest demo generator) >>`);
  const kids = [];
  pages.forEach((ops, i) => {
    const mark = `q 0.9 g BT /F2 96 Tf 0.7071 0.7071 -0.7071 0.7071 130 250 Tm (SAMPLE) Tj ET Q`;
    const foot = `BT 0.4 g /F1 8 Tf ${MARGIN} 34 Td (Sample document for the AstraTest demonstration. Fictional. Unclassified. Not a real record.) Tj ET BT 0.4 g /F1 8 Tf ${PAGE_W - MARGIN - 48} 34 Td (Page ${i + 1} of ${pages.length}) Tj ET`;
    const stream = [mark, ...ops, foot].join("\n");
    const content = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${content} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> >>`));
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const files = [];
const put = (path, data) => { const full = join(OUT, path); mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, data); files.push({ path, size: data.length }); };

// ---------------------------------------------------------------- the people and things in the demo data
const ALPHA = { name: "Alpha Defence Pvt Ltd", pan: "ABCDE1234F", gst: "27ABCDE1234F1Z5", cin: "U29999MH2024PTC999999", addr: ["12 Test Road", "Pune, Maharashtra 411001"] };
const BETA = { name: "Beta Systems Pvt Ltd", pan: "PQRST6789U", gst: "27PQRST6789U1Z2", cin: "U32999MH2023PTC999998", addr: ["12 Test Road", "Pune, Maharashtra 411001"] };
const RANGE = { name: "Proof Range A", addr: ["Range Road", "Balasore, Odisha 756001"] };
const LAB = { name: "Test Lab B", addr: ["Lab Road", "Bengaluru, Karnataka 560001"] };
const NOTE = "Fictional organisation, person and numbers. Made for a software demonstration.";

// ---------------------------------------------------------------- numbers behind the trial documents
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261104);
const data = [];
for (let i = 0; i <= 400; i++) {
  const t = i / 100;
  let f;
  if (t < 0.12) f = 2750 * (t / 0.12) ** 1.6;
  else if (t < 3.3) f = 2750 * (1 - 0.1 * ((t - 0.12) / 3.18)) + 40 * Math.sin(t * 9);
  else f = 2475 * Math.exp(-(t - 3.3) * 18);
  f = Math.max(0, f + (rnd() - 0.5) * 36);
  data.push({ t, f, p: f / (1.45 * 4.7e-4) / 1e5 });
}
const peak = Math.max(...data.map((d) => d.f));
const impulse = data.slice(1).reduce((s, d, i) => s + ((d.f + data[i].f) / 2) * 0.01, 0);
const over = data.filter((d) => d.f >= 0.1 * peak);
const burn = over[over.length - 1].t - over[0].t;
const peakP = Math.max(...data.map((d) => d.p));
const PROP_KG = 4.2;
const isp = impulse / (PROP_KG * 9.80665);

// ---------------------------------------------------------------- firm registration documents
const registration = (firm, dir) => {
  put(`${dir}/registration/pan-card-copy.pdf`, pdf([
    { title: "Permanent Account Number (PAN) - copy" },
    { kv: [["Name", firm.name], ["PAN", firm.pan], ["Category", "Company"], ["Date of incorporation", "14 March 2024"], ["Status of copy", "Self-attested copy for registration"]] },
    { p: "This is an illustrative copy for a software demonstration. It is not a PAN card, uses no official layout or emblem, and the number is fictional." },
    { sig: ["Authorised signatory", `For ${firm.name}`] }
  ], { title: `PAN copy - ${firm.name}` }));
  put(`${dir}/registration/certificate-of-incorporation.pdf`, pdf([
    { title: "Certificate of Incorporation (sample)" },
    { p: `It is hereby certified that ${firm.name} is incorporated on this day, 14 March 2024, as a private company limited by shares under the Companies Act, 2013.` },
    { kv: [["Company name", firm.name], ["Corporate identity number", firm.cin], ["Registered office", firm.addr.join(", ")], ["Class", "Private company, limited by shares"]] },
    { p: NOTE }
  ], { title: `Incorporation - ${firm.name}` }));
  put(`${dir}/registration/gst-registration-certificate.pdf`, pdf([
    { title: "Goods and Services Tax registration (sample)" },
    { kv: [["Legal name", firm.name], ["GSTIN", firm.gst], ["Type of registration", "Regular"], ["Principal place of business", firm.addr.join(", ")], ["Date of liability", "01 April 2024"]] },
    { p: NOTE }
  ], { title: `GST - ${firm.name}` }));
  put(`${dir}/registration/address-proof-utility-bill.pdf`, pdf([
    { org: "Sample Power Distribution Co.", lines: ["Electricity bill - commercial connection", "Fictional utility. Not a real bill."] },
    { kv: [["Consumer name", firm.name], ["Service address", firm.addr.join(", ")], ["Consumer number", "SAMPLE-4410-0098"], ["Billing period", "01 Sep 2026 to 30 Sep 2026"], ["Bill date", "05 Oct 2026"]] },
    { table: { cols: [30, 12, 14], head: ["Charge", "Units", "Amount (Rs.)"], rows: [["Energy charges", "412", "3,296.00"], ["Fixed charges", "-", "600.00"], ["Taxes", "-", "194.80"], ["Total due", "", "4,090.80"]] } }
  ], { title: `Address proof - ${firm.name}` }));
};
registration(ALPHA, "firm-alpha");
registration(BETA, "firm-beta");

// ---------------------------------------------------------------- firm Alpha: scheme, application and request documents
put("firm-alpha/scheme-and-funding/sanction-letter-idex.pdf", pdf([
  { org: "Innovation Programme Office (fictional)", lines: ["Sample sanction letter in the style of a government innovation grant", "No real programme, emblem or signatory is represented"] },
  { kv: [["Reference", "IDX-1 / SAMPLE-2026-0142"], ["Date", "12 August 2026"], ["To", `${ALPHA.name}, ${ALPHA.addr.join(", ")}`], ["Subject", "Sanction of grant for the Rocket Motor Demonstrator project"]] },
  { p: `Sir/Madam, the Innovation Programme Office is pleased to sanction a grant to ${ALPHA.name} (the Beneficiary) for the project named above, on the terms below.` },
  { h: "1. Sanction" },
  { kv: [["Project", "122 mm rocket motor demonstrator (composite propellant)"], ["Sanctioned amount", "Rs. 1,50,00,000 (one crore fifty lakh)"], ["Period", "18 months from the date of this letter"], ["Scheme", "iDEX (as recorded on the platform)"]] },
  { h: "2. Milestones and release" },
  { table: { cols: [4, 38, 12, 16], head: ["#", "Milestone", "Due", "Release (Rs.)"], rows: [["M1", "Design review closed", "2026-10-15", "30,00,000"], ["M2", "Propellant casting complete", "2026-12-10", "40,00,000"], ["M3", "Static firing at a proof range", "2027-02-20", "50,00,000"], ["M4", "Final report accepted", "2027-04-30", "30,00,000"]] } },
  { h: "3. Conditions" },
  { bullets: ["Testing must take place at a verified test facility on the platform.", "All information and files shared on the platform are unclassified.", "Each release depends on the milestone evidence being accepted by the programme office."] },
  { sig: ["Programme Officer (fictional)", "Innovation Programme Office (fictional)"] }
], { title: "Sanction letter (sample)" }));

put("firm-alpha/scheme-and-funding/milestone-schedule.pdf", pdf([
  { title: `Milestone schedule - ${ALPHA.name}` },
  { kv: [["Project", "122 mm rocket motor demonstrator"], ["Sanction", "IDX-1"], ["Prepared", "02 November 2026"]] },
  { table: { cols: [4, 34, 12, 12, 14], head: ["#", "Milestone", "Planned", "Status", "Evidence"], rows: [["M1", "Design review closed", "2026-10-15", "Done", "Review minutes"], ["M2", "Propellant casting complete", "2026-12-10", "In progress", "Casting report"], ["M3", "Static firing at proof range", "2027-02-20", "Planned", "Trial record"], ["M4", "Final report accepted", "2027-04-30", "Planned", "Final report"]] } },
  { p: "The static firing (M3) is requested in the next reserved window at Proof Range A. The date is subject to the published allocation." }
], { title: "Milestone schedule (sample)" }));

put("firm-alpha/scheme-and-funding/milestone-evidence-casting-report.pdf", pdf([
  { title: "Propellant casting completion report (milestone M2 evidence)" },
  { kv: [["Firm", ALPHA.name], ["Item", "122 mm rocket motor demonstrator, serial AD-RM-001"], ["Casting date", "28 October 2026"], ["Propellant", "AD-HTPB-12 composite, 4.2 kg net"], ["Prepared by", "Quality lead (fictional)"]] },
  { h: "Checks" },
  { table: { cols: [36, 14, 14], head: ["Check", "Requirement", "Result"], rows: [["Grain visual inspection", "No cracks", "Pass"], ["Grain mass", "4.20 +/- 0.05 kg", "4.21 kg"], ["Liner bond (tap test)", "No voids", "Pass"], ["Radiographic inspection", "No defects > 1 mm", "Pass"]] } },
  { p: "The casting meets the milestone criterion. Cure completed after 7 days at 60 C." }
], { title: "Casting report (sample)" }));

put("firm-alpha/application-static-firing/trial-plan-static-firing.pdf", pdf([
  { org: ALPHA.name, lines: ALPHA.addr } ,
  { title: "Trial plan - static firing of a 122 mm rocket motor demonstrator" },
  { kv: [["Facility requested", "Proof Range A"], ["Test", "Static firing"], ["Item", "AD-RM-001, 122 mm composite-propellant rocket motor"], ["Date requested", "Next reserved window"], ["Document", "TP-AD-001, issue 1, 02 November 2026"]] },
  { h: "1. Objective" },
  { p: "Record the thrust and chamber-pressure curves for the full burn of one motor and confirm the burn time and total impulse against the design values." },
  { h: "2. Item under test" },
  { kv: [["Total mass", "24.0 kg (see the mass statement)"], ["Propellant", `AD-HTPB-12, ${PROP_KG} kg net explosive quantity (facility limit: 5 kg)`], ["Design thrust", "2.7 kN peak, burn about 3.2 s"], ["Igniter", "Electric squib with pyrotechnic booster"]] },
  { h: "3. Set-up (about 2 hours)" },
  { bullets: ["Mount the motor horizontally on the thrust stand, nozzle towards the blast wall.", "Fit the thrust load cell, one chamber pressure transducer and two thermocouples.", "Fit the high-speed camera at the side bay.", "Check the instrumentation against the calibration certificates.", "Complete the pre-trial safety checklist with the Safety Officer."] },
  { h: "4. Trial (about 1.5 hours)" },
  { bullets: ["Clear the range and confirm the safety distance with the Range Officer.", "Arm the ignition circuit only on the Range Officer's call.", "Fire. Record at 100 samples per second.", "Hold position for 15 minutes after burn-out, then make the motor safe."] },
  { h: "5. Abort criteria" },
  { bullets: ["Loss of data from the thrust or pressure channel.", "Any person inside the exclusion zone.", "Ignition circuit fault or unexpected continuity."] },
  { h: "6. Acceptance criterion" },
  { p: "Thrust curve recorded for the full burn." },
  { sig: ["Test director (fictional)", ALPHA.name] }
], { title: "Trial plan (sample)" }));

put("firm-alpha/application-static-firing/item-mass-statement.pdf", pdf([
  { title: "Item mass statement" },
  { kv: [["Firm", ALPHA.name], ["Item", "AD-RM-001, 122 mm rocket motor demonstrator"], ["Statement date", "03 November 2026"], ["Answers", "Request for the item's mass"]] },
  { table: { cols: [34, 12, 20], head: ["Part", "Mass (kg)", "Note"], rows: [["Motor case with nozzle", "15.9", "Steel, 122 mm"], ["Propellant grain", "4.20", "Net explosive quantity"], ["Liner and insulation", "1.30", ""], ["Igniter and harness", "0.60", "Pyrotechnic booster"], ["Test fixture adapter", "2.00", "Reusable"], ["Total", "24.0", ""]] } },
  { p: "Measured on a calibrated scale on 02 November 2026 (uncertainty 0.05 kg)." }
], { title: "Mass statement (sample)" }));

put("firm-alpha/application-static-firing/msds-propellant-AD-HTPB-12.pdf", pdf([
  { org: ALPHA.name, lines: ["Safety data sheet (sample, abbreviated)"] },
  { title: "Safety data sheet - composite propellant AD-HTPB-12" },
  { h: "1. Identification" },
  { kv: [["Product", "AD-HTPB-12 composite solid propellant"], ["Use", "Rocket motor propellant (demonstration article)"], ["Supplier", ALPHA.name], ["Emergency contact", "Safety lead, 24 hours (fictional number)"]] },
  { h: "2. Hazards" },
  { bullets: ["Explosive, fire hazard (division 1.3 type behaviour in this sample).", "May burn fiercely; do not confine.", "Dust and cured grain can irritate skin and eyes."] },
  { h: "3. Composition (typical)" },
  { table: { cols: [34, 16], head: ["Ingredient", "Share by mass"], rows: [["Ammonium perchlorate (oxidiser)", "68 - 72 %"], ["Aluminium powder", "14 - 18 %"], ["HTPB binder and curative", "10 - 14 %"], ["Additives", "< 2 %"]] } },
  { h: "4. Handling and storage" },
  { bullets: ["Store in an approved magazine, away from heat, ignition sources and static discharge.", "Earth all equipment. Use non-sparking tools and conductive footwear.", "Keep the quantity at the working area to the minimum needed."] },
  { h: "5. Fire and spillage" },
  { bullets: ["Fire: evacuate to the safety distance and let it burn out. Water spray only to protect nearby stores.", "Spillage of cured material: collect with non-sparking tools into a labelled container."] },
  { h: "6. Disposal" },
  { p: "Only by controlled burning at an approved site." }
], { title: "Safety data sheet (sample)" }));

// ---------------------------------------------------------------- facility documents
const authorising = (f, dir, who) => put(`${dir}/authorising-letter.pdf`, pdf([
  { org: "Directorate of Test Facilities (fictional)", lines: ["Authorisation to operate a test facility on the platform", "Sample letter. No real directorate, emblem or officer is represented."] },
  { kv: [["Reference", `SAMPLE-DTF-2026-${f.name.includes("Range") ? "031" : "044"}`], ["Date", "20 September 2026"], ["Facility", `${f.name}, ${f.addr.join(", ")}`], ["Authorised person", who]] },
  { p: `The Directorate of Test Facilities confirms that ${who} is authorised to register ${f.name} on the platform, to define its tests and checklist, and to manage its staff.` },
  { p: "This authorisation stays in force until withdrawn in writing." },
  { sig: ["Director (fictional)", "Directorate of Test Facilities (fictional)"] }
], { title: `Authorising letter - ${f.name}` }));
authorising(RANGE, "proof-range-a", "Owner One");
authorising(LAB, "test-lab-b", "Lab Owner");

put("proof-range-a/checklist-templates/range-safety-checklist-RK-1.pdf", pdf([
  { org: RANGE.name, lines: RANGE.addr },
  { title: "Range safety checklist RK-1 (template)" },
  { p: "To be completed by the Safety Officer before each trial. Tick each item and sign at the end." },
  { table: { cols: [4, 56, 8, 8], head: ["#", "Item", "Yes", "N/A"], rows: [["1", "Range cleared, exclusion zone confirmed", "[ ]", "[ ]"], ["2", "Red flag raised and warning siren tested", "[ ]", "[ ]"], ["3", "Net explosive quantity within the facility limit (5 kg)", "[ ]", "[ ]"], ["4", "Earthing and static control checked", "[ ]", "[ ]"], ["5", "Fire cover and first aid in place", "[ ]", "[ ]"], ["6", "Communications checked with the Range Officer", "[ ]", "[ ]"], ["7", "Safety data sheet reviewed for the item", "[ ]", "[ ]"]] } },
  { sig: ["Safety Officer", RANGE.name] }
], { title: "Range safety checklist RK-1 (template)" }));

put("proof-range-a/profile/range-limits-and-exclusions.pdf", pdf([
  { org: RANGE.name, lines: RANGE.addr },
  { title: "What this range tests, and what it does not" },
  { h: "Tests offered" },
  { bullets: ["Static firing of rocket motors (1.5 hours trial, 2 hours set-up).", "Instrumentation: thrust stand, chamber pressure, thermocouples, high-speed camera."] },
  { h: "Limits" },
  { bullets: ["Maximum net explosive quantity: 5 kg per trial.", "Calibres on site: 122 mm and 155 mm."] },
  { h: "Not accepted" },
  { bullets: ["Live warheads above 155 mm.", "Nuclear, biological or chemical items."] }
], { title: "Range limits (sample)" }));

put("test-lab-b/checklist-templates/lab-safety-checklist-LAB-1.pdf", pdf([
  { org: LAB.name, lines: LAB.addr },
  { title: "Laboratory safety checklist LAB-1 (template)" },
  { table: { cols: [4, 56, 8, 8], head: ["#", "Item", "Yes", "N/A"], rows: [["1", "Equipment under test weighs 50 kg or less", "[ ]", "[ ]"], ["2", "Power draw is 5 kW or less", "[ ]", "[ ]"], ["3", "No live-fire or explosive content", "[ ]", "[ ]"], ["4", "Chamber door interlock tested", "[ ]", "[ ]"], ["5", "Operator briefed on emergency stop", "[ ]", "[ ]"]] } },
  { sig: ["Safety Officer", LAB.name] }
], { title: "Lab safety checklist LAB-1 (template)" }));

// ---------------------------------------------------------------- firm Beta: application documents for the lab
put("firm-beta/application-radiated-emission/test-plan-radiated-emission.pdf", pdf([
  { org: BETA.name, lines: BETA.addr },
  { title: "Test plan - radiated emission (MIL-STD-461G, RE102)" },
  { kv: [["Facility requested", "Test Lab B"], ["Item", "RU-200 tactical radio unit"], ["Standard", "MIL-STD-461G"], ["Document", "TP-BS-014, issue 1"]] },
  { h: "Set-up" },
  { bullets: ["Place the unit on the test table, 80 cm above the ground plane, in transmit-idle and transmit modes.", "Antenna at 1 m. Measure vertical and horizontal polarisation.", "Frequency range 10 kHz to 18 GHz, using the receiver bands required by the standard."] },
  { h: "Acceptance" },
  { p: "Emission within the stated limit across the range." },
  { sig: ["Test lead (fictional)", BETA.name] }
], { title: "Test plan (sample)" }));

put("firm-beta/application-radiated-emission/equipment-under-test-description.pdf", pdf([
  { title: "Equipment under test - RU-200 radio unit" },
  { kv: [["Firm", BETA.name], ["Item", "RU-200 tactical radio unit"], ["Mass", "3.1 kg"], ["Power", "45 W maximum (28 V DC)"], ["Frequency", "30 - 512 MHz"], ["Interfaces", "Antenna (TNC), power (MIL-type 4-pin), data (Ethernet)"], ["Software version", "2.4.1"]] },
  { p: "No live-fire or explosive content. Within the laboratory limits of 50 kg and 5 kW." }
], { title: "Equipment description (sample)" }));

// ---------------------------------------------------------------- the trial itself (Proof Range A, firm Alpha)
const csv = ["time_s,thrust_N,chamber_pressure_bar", ...data.map((d) => `${d.t.toFixed(2)},${d.f.toFixed(1)},${d.p.toFixed(2)}`)].join("\n") + "\n";
put("trial-record/static-firing-data.csv", csv);

put("trial-record/instrumentation-calibration-certificate.pdf", pdf([
  { org: "Sample Metrology Laboratory (fictional)", lines: ["Calibration certificate", "Fictional laboratory. Not an accredited certificate."] },
  { kv: [["Certificate", "SAMPLE-CAL-2026-0877"], ["Item", "Thrust stand load cell, 0 - 5 kN"], ["Owner", RANGE.name], ["Calibrated on", "10 October 2026"], ["Valid until", "09 October 2027"]] },
  { table: { cols: [14, 14, 14, 14], head: ["Applied (N)", "Read (N)", "Error (N)", "Limit (N)"], rows: [["500", "500.4", "0.4", "+/- 5"], ["1000", "999.7", "-0.3", "+/- 10"], ["2000", "2001.1", "1.1", "+/- 20"], ["3000", "2998.9", "-1.1", "+/- 30"], ["5000", "5002.6", "2.6", "+/- 50"]] } },
  { p: "The load cell is within the stated limits at every point." }
], { title: "Calibration certificate (sample)" }));

put("trial-record/pre-trial-safety-checklist-completed.pdf", pdf([
  { org: RANGE.name, lines: RANGE.addr },
  { title: "Range safety checklist RK-1 - completed" },
  { kv: [["Trial", "Static firing, AD-RM-001"], ["Firm", ALPHA.name], ["Date", "03 December 2026"]] },
  { table: { cols: [4, 56, 8, 8], head: ["#", "Item", "Yes", "N/A"], rows: [["1", "Range cleared, exclusion zone confirmed", "[x]", "[ ]"], ["2", "Red flag raised and warning siren tested", "[x]", "[ ]"], ["3", "Net explosive quantity within the facility limit (5 kg)", "[x]", "[ ]"], ["4", "Earthing and static control checked", "[x]", "[ ]"], ["5", "Fire cover and first aid in place", "[x]", "[ ]"], ["6", "Communications checked with the Range Officer", "[x]", "[ ]"], ["7", "Safety data sheet reviewed for the item", "[x]", "[ ]"]] } },
  { sig: ["Safety One (fictional)", `Safety Officer, ${RANGE.name}`] }
], { title: "Completed safety checklist (sample)" }));

put("trial-record/range-officer-trial-report.pdf", pdf([
  { org: RANGE.name, lines: RANGE.addr },
  { title: "Trial report - static firing AD-RM-001" },
  { kv: [["Firm", ALPHA.name], ["Test", "Static firing"], ["Date", "03 December 2026"], ["Range Officer", "Range Officer One (fictional)"], ["Data file", "static-firing-data.csv (401 samples at 100 per second)"]] },
  { h: "Results" },
  { table: { cols: [34, 18, 20], head: ["Quantity", "Measured", "Design"], rows: [["Peak thrust", `${(peak / 1000).toFixed(2)} kN`, "2.7 kN"], ["Burn time (10 % of peak)", `${burn.toFixed(2)} s`, "about 3.2 s"], ["Total impulse", `${Math.round(impulse)} N.s`, "about 8500 N.s"], ["Specific impulse", `${isp.toFixed(0)} s`, "about 200 s"], ["Peak chamber pressure", `${peakP.toFixed(1)} bar`, "-"]] } },
  { h: "Observations" },
  { bullets: ["Ignition on the first attempt. Smooth, near-neutral burn with a short tail-off.", "No anomalies on the thrust or pressure channel. All data recorded.", "Motor made safe 15 minutes after burn-out."] },
  { h: "Outcome" },
  { p: "Acceptance criterion met: thrust curve recorded for the full burn." },
  { sig: ["Range Officer One (fictional)", `Range Officer, ${RANGE.name}`] }
], { title: "Trial report (sample)" }));

// ---------------------------------------------------------------- the thrust-curve image (PNG)
function png(width, height, draw) {
  const px = Buffer.alloc(width * height * 3, 255);
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < width && y < height) { const i = (y * width + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; } };
  const line = (x0, y0, x1, y1, c, w = 1) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2 + 1; for (let k = 0; k <= n; k++) { const x = x0 + ((x1 - x0) * k) / n, y = y0 + ((y1 - y0) * k) / n; for (let a = -w; a <= w; a++) for (let b = -w; b <= w; b++) if (a * a + b * b <= w * w) set(x + a, y + b, c); } };
  draw({ set, line, width, height });
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) { rows[y * (width * 3 + 1)] = 0; px.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3); }
  const chunk = (type, body) => { const t = Buffer.from(type, "latin1"); const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, body])) >>> 0); return Buffer.concat([len, t, body, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const GLYPH = { "0": "111101101101111", "1": "010110010010111", "2": "111001111100111", "3": "111001111001111", "4": "101101111001001", "5": "111100111001111", "6": "111100111101111", "7": "111001001001001", "8": "111101111101111", "9": "111101111001111", S: "011100010001110", N: "110101101101101", ".": "000000000000010" };
const label = (set, str, x, y, scale, c) => { let cx = x; for (const ch of str) { const g = GLYPH[ch]; if (g) for (let i = 0; i < 15; i++) if (g[i] === "1") for (let a = 0; a < scale; a++) for (let b = 0; b < scale; b++) set(cx + (i % 3) * scale + a, y + Math.floor(i / 3) * scale + b, c); cx += 4 * scale; } };
put("trial-record/thrust-curve.png", png(800, 480, ({ set, line, width, height }) => {
  const L = 70, R = width - 30, T = 30, B = height - 60, X = (t) => L + ((R - L) * t) / 4, Y = (f) => B - ((B - T) * f) / 3000;
  for (let t = 0; t <= 4; t++) { line(X(t), T, X(t), B, [225, 225, 225]); label(set, String(t), X(t) - 4, B + 12, 3, [60, 60, 60]); }
  for (let f = 0; f <= 3000; f += 500) { line(L, Y(f), R, Y(f), [225, 225, 225]); label(set, String(f), L - 8 - String(f).length * 12, Y(f) - 7, 3, [60, 60, 60]); }
  line(L, T, L, B, [40, 40, 40], 1); line(L, B, R, B, [40, 40, 40], 1);
  label(set, "S", R - 12, B + 36, 3, [40, 40, 40]); label(set, "N", L + 10, T - 24, 3, [40, 40, 40]);
  for (let i = 1; i < data.length; i++) line(X(data[i - 1].t), Y(data[i - 1].f), X(data[i].t), Y(data[i].f), [24, 84, 170], 1);
}));

// ---------------------------------------------------------------- the guide
const rows = [
  ["firm-alpha/registration/*", "Firm Admin A", "Register the firm (/register/firm): PAN copy is the document the verifier opens. Incorporation, GST and address proof are optional extras."],
  ["firm-alpha/scheme-and-funding/sanction-letter-idex.pdf", "Firm Admin A", "Firm > Documents > add as a sanction letter; link it to the iDEX scheme (reference IDX-1). Satisfies the 'Sanction letter' line."],
  ["firm-alpha/scheme-and-funding/milestone-schedule.pdf", "Firm Admin A", "Attach to the slot request as the milestone schedule."],
  ["firm-alpha/scheme-and-funding/milestone-evidence-casting-report.pdf", "Firm Admin A", "Milestone evidence the range authority reviews before allocating."],
  ["firm-alpha/application-static-firing/trial-plan-static-firing.pdf", "Firm Admin A", "Application line 'Trial plan'."],
  ["firm-alpha/application-static-firing/msds-propellant-AD-HTPB-12.pdf", "Firm Admin A", "Reply to the Safety Officer's request, then the 'MSDS for energetic material' line (before trial). Opened by Safety One; the open is logged."],
  ["firm-alpha/application-static-firing/item-mass-statement.pdf", "Firm Admin A", "Reply to the Operator's request for the item's mass."],
  ["firm-beta/registration/*", "Firm Admin B", "Register the second firm, which competes for the same window."],
  ["firm-beta/application-radiated-emission/*", "Firm Admin B", "Application at Test Lab B: 'Test plan' and 'Equipment under test description'."],
  ["proof-range-a/authorising-letter.pdf, test-lab-b/authorising-letter.pdf", "Owner One / Lab Owner", "Only needed when registering a new facility live. Already stored for the demo facilities."],
  ["proof-range-a/checklist-templates, test-lab-b/checklist-templates", "Owner One / Lab Owner", "Attach as a template to a checklist line so applicants can download and fill it."],
  ["trial-record/static-firing-data.csv, thrust-curve.png", "Range Officer One", "Add to the trial record as result data."],
  ["trial-record/instrumentation-calibration-certificate.pdf, pre-trial-safety-checklist-completed.pdf, range-officer-trial-report.pdf", "Range Officer One / Safety One", "Add to the trial record before signing."]
];
put("README.md", `# Demo documents

Sample files for the demonstration walk (see \`docs/demo-runbook.md\`). Everything here is **fictional and marked SAMPLE**: no real organisation, emblem, person, tax number or programme is represented, and none of it is a real record. All of it is unclassified. Regenerate with \`node scripts/make-demo-documents.mjs\`.

Facilities and firms match the demo accounts: ${ALPHA.name} (PAN ${ALPHA.pan}), ${BETA.name} (PAN ${BETA.pan}), ${RANGE.name} and ${LAB.name}. The platform asks for a tick that each file is unclassified; tick it for every file.

| Where | Who uploads | Used for |
| --- | --- | --- |
${rows.map((r) => `| \`${r[0]}\` | ${r[1]} | ${r[2]} |`).join("\n")}

## The trial figures agree with each other

The CSV holds 401 samples (100 per second). The trial report and the image are drawn from the same numbers: peak thrust ${(peak / 1000).toFixed(2)} kN, burn time ${burn.toFixed(2)} s, total impulse ${Math.round(impulse)} N.s, specific impulse ${isp.toFixed(0)} s, with ${PROP_KG} kg of propellant (the range's limit is 5 kg).

## Files

${files.filter((f) => f.path !== "README.md").map((f) => `- \`${f.path}\` (${(f.size / 1024).toFixed(1)} KB)`).join("\n")}
`);
console.log(`Wrote ${files.length} files to ${OUT}`);
