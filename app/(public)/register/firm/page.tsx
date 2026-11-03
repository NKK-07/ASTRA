"use client";
// Register a firm (docs/plan.md 5.3): a four-step wizard. Nothing is saved until "Register" on the last step.
// The data lives in this page, so Back keeps everything that was typed. Passcode hashing happens here, before dispatch.
import Link from "next/link";
import { useMemo, useState } from "react";
import { RegisteredPanel, AccountStep, AddressFields, SummaryList, accountErrors, addressErrors, addressText, emptyAccount, emptyAddress, usesCurrentAccount,
  type AccountErrors, type AccountState, type AddressErrors, type AddressState } from "@/components/RegistrationParts";
import FilePicker from "@/components/FilePicker";
import { useSessionView } from "@/components/Guard";
import Wizard from "@/components/Wizard";
import { Head, Input, LoadingScreen, Panel, Select, usePageTitle } from "@/components/ui";
import { startSession, signOut } from "@/lib/client/session";
import { dispatch, useApp } from "@/lib/client/store";
import { hashPasscode } from "@/lib/core/passcode";
import { FIRM_DOC_TYPES, FIRM_TYPES, type FirmType } from "@/lib/core/reference";
import type { FirmDocType } from "@/lib/domain/types";
import type { FileInput } from "@/lib/domain/files";
import { EVIDENCE_DOC_TYPES, MAX_EVIDENCE_FILES } from "@/lib/domain/commands/registration";
import { PAN_HINT, looksLikePan } from "@/lib/domain/views/registration";
import { platformIsSetUp } from "@/lib/domain/views/session";

const STEPS = ["Account", "Details", "Evidence", "Check and register"];

interface Details {
  name: string; firmType: FirmType | ""; firmTypeOther: string; address: AddressState;
  pan: string; cin: string; gst: string; signName: string; signDesignation: string; signEmail: string;
}
const emptyDetails: Details = {
  name: "", firmType: "", firmTypeOther: "", address: emptyAddress, pan: "", cin: "", gst: "", signName: "", signDesignation: "", signEmail: ""
};
type DetailErrors = Partial<Record<"name" | "firmType" | "firmTypeOther" | "pan" | "signName" | "signDesignation" | "signEmail", string>> & { address?: AddressErrors };
interface Evidence { file: FileInput; docType: FirmDocType | "" }

function detailErrors(d: Details): DetailErrors {
  const e: DetailErrors = {};
  if (!d.name.trim()) e.name = "Enter the firm's legal name.";
  if (!d.firmType) e.firmType = "Choose the type of firm.";
  else if (d.firmType === "other" && !d.firmTypeOther.trim()) e.firmTypeOther = "Say what type of firm it is.";
  const a = addressErrors(d.address);
  if (Object.keys(a).length) e.address = a;
  if (!d.pan.trim()) e.pan = "Enter the PAN.";
  if (!d.signName.trim()) e.signName = "Enter the signatory's name.";
  if (!d.signDesignation.trim()) e.signDesignation = "Enter the signatory's designation.";
  if (d.signEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.signEmail.trim())) e.signEmail = "Enter an email address like name@example.com, or leave it empty.";
  return e;
}

export default function RegisterFirmPage() {
  usePageTitle("Register a firm");
  const db = useApp((s) => s.db);
  const me = useSessionView();
  const [step, setStep] = useState(0);
  const [account, setAccount] = useState<AccountState>(emptyAccount);
  const [details, setDetails] = useState<Details>(emptyDetails);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [errors, setErrors] = useState<object>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [done, setDone] = useState(false);

  const signedIn = me ? { name: me.name, mustChangePasscode: me.mustChangePasscode } : null;
  const emails = useMemo(() => new Set((db?.accounts ?? []).map((a) => a.email)), [db]);

  if (!db) return <LoadingScreen />;
  if (done) {
    return (
      <RegisteredPanel heading="What happens next" href="/firm" cta="Go to my firm overview">
        A platform admin will check your documents. Meanwhile you can build your profile and prepare drafts.
      </RegisteredPanel>
    );
  }
  if (!platformIsSetUp(db)) {
    return (
      <div className="stack">
        <Head title="Register a firm" />
        <Panel><div className="pb stack">
          <p>The platform has not been set up yet. Ask the platform administrator to set it up first.</p>
          <p><Link href="/">Back to the start page</Link></p>
        </div></Panel>
      </div>
    );
  }

  const setD = (patch: Partial<Details>) => setDetails({ ...details, ...patch });
  const accountErr: AccountErrors = errors as AccountErrors;
  const detailErr: DetailErrors = errors as DetailErrors;
  const evidenceErr = errors as { evidence?: string; types?: Record<string, string> };

  function validate(forStep: number): object {
    if (forStep === 0) return accountErrors(account, signedIn, emails);
    if (forStep === 1) return detailErrors(details);
    if (forStep === 2) {
      const e: { evidence?: string; types?: Record<string, string> } = {};
      if (evidence.length === 0) e.evidence = "Add at least one file, for example a copy of the PAN card.";
      const types: Record<string, string> = {};
      for (const x of evidence) if (!x.docType) types[x.file.sha256] = "Choose what this file is.";
      if (Object.keys(types).length) e.types = types;
      return e;
    }
    return {};
  }

  async function next() {
    setAlert("");
    if (step < STEPS.length - 1) {
      const errs = validate(step);
      setErrors(errs);
      if (Object.keys(errs).length === 0) setStep(step + 1);
      return;
    }
    // Last step: check everything again (an earlier step may have been edited), then register.
    for (let s = 0; s < STEPS.length - 1; s++) {
      const errs = validate(s);
      if (Object.keys(errs).length) { setStep(s); setErrors(errs); return; }
    }
    setBusy(true);
    try {
      const existing = usesCurrentAccount(account, signedIn);
      const registrant = existing
        ? ({ mode: "existing" } as const)
        : ({ mode: "new", name: account.name, email: account.email, passcode: await hashPasscode(account.passcode) } as const);
      const r = await dispatch("registerFirm", {
        registrant,
        firm: {
          name: details.name, firmType: details.firmType as FirmType, firmTypeOther: details.firmType === "other" ? details.firmTypeOther : undefined,
          address: details.address, pan: details.pan, cin: details.cin || undefined, gst: details.gst || undefined,
          signatory: { name: details.signName, designation: details.signDesignation, email: details.signEmail || undefined }
        },
        evidence: evidence.map((x) => ({ file: x.file, docType: x.docType as FirmDocType }))
      });
      startSession({ accountId: r.accountId, orgId: r.firmId });
      if (!existing) await dispatch("recordSignIn", { accountId: r.accountId, orgId: r.firmId }).catch(() => undefined);
      setAccount(emptyAccount); // the passcode does not stay in memory
      setDone(true);
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  function back() { setAlert(""); setErrors({}); setStep(Math.max(0, step - 1)); }

  const typeLabel = FIRM_TYPES.find((t) => t.id === details.firmType)?.label ?? "";
  return (
    <div className="stack">
      <Head title="Register a firm" sub="For companies that want to test a product. A platform admin checks your documents before you can submit applications." />
      <Wizard steps={STEPS} step={step} errors={errors} alert={alert} busy={busy} busyLabel={step === STEPS.length - 1 ? "Registering…" : "Checking…"}
        nextLabel={step === STEPS.length - 1 ? "Register" : "Next"} onBack={back} onNext={next}>
        {step === 0 ? (
          <AccountStep value={account} onChange={setAccount} errors={accountErr} signedIn={signedIn} signingOut={signingOut}
            onSignOut={async () => { setSigningOut(true); try { await signOut(); setAccount({ ...emptyAccount }); } finally { setSigningOut(false); } }} />
        ) : null}

        {step === 1 ? (
          <div className="stack">
            <Input label="Legal name" required value={details.name} maxLength={120} autoComplete="organization" onChange={(e) => setD({ name: e.target.value })} error={detailErr.name} />
            <Select label="Type of firm" required value={details.firmType} onChange={(e) => setD({ firmType: e.target.value as FirmType | "" })} error={detailErr.firmType}>
              <option value="">Choose…</option>
              {FIRM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </Select>
            {details.firmType === "other" ? (
              <Input label="What type of firm?" required value={details.firmTypeOther} maxLength={80} onChange={(e) => setD({ firmTypeOther: e.target.value })} error={detailErr.firmTypeOther} />
            ) : null}
            <AddressFields value={details.address} onChange={(address) => setD({ address })} errors={detailErr.address ?? {}} />
            <Input label="PAN" required value={details.pan} maxLength={20} autoCapitalize="characters" onChange={(e) => setD({ pan: e.target.value })} error={detailErr.pan}
              hint={details.pan.trim() && !looksLikePan(details.pan) ? PAN_HINT : "The only identifier we require."} />
            <div className="grid g2">
              <Input label="CIN" required={false} value={details.cin} maxLength={30} onChange={(e) => setD({ cin: e.target.value })} hint="Company registration number, if the firm has one." />
              <Input label="GST number" required={false} value={details.gst} maxLength={30} onChange={(e) => setD({ gst: e.target.value })} />
            </div>
            <fieldset className="field radio-group">
              <legend>Authorised signatory</legend>
              <div className="stack">
                <Input label="Signatory name" required value={details.signName} maxLength={120} autoComplete="off" onChange={(e) => setD({ signName: e.target.value })} error={detailErr.signName} />
                <Input label="Designation" required value={details.signDesignation} maxLength={80} autoComplete="off" onChange={(e) => setD({ signDesignation: e.target.value })} error={detailErr.signDesignation} />
                <Input label="Signatory email" required={false} type="email" value={details.signEmail} maxLength={200} autoComplete="off" onChange={(e) => setD({ signEmail: e.target.value })} error={detailErr.signEmail} />
              </div>
            </fieldset>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="stack">
            <p>Add at least one file that shows who the firm is, for example a copy of the PAN card. A platform admin opens these files to check your registration; each opening is recorded in your access log.</p>
            <FilePicker
              value={evidence.map((x) => x.file)} max={MAX_EVIDENCE_FILES} label="Choose evidence files" error={evidenceErr.evidence}
              onChange={(files) => setEvidence(files.map((f) => evidence.find((x) => x.file.sha256 === f.sha256) ?? { file: f, docType: "" }))}
              renderRow={(f) => (
                <Select label="What is this file?" required value={evidence.find((x) => x.file.sha256 === f.sha256)?.docType ?? ""} error={evidenceErr.types?.[f.sha256]}
                  onChange={(e) => setEvidence(evidence.map((x) => (x.file.sha256 === f.sha256 ? { ...x, docType: e.target.value as FirmDocType | "" } : x)))}>
                  <option value="">Choose…</option>
                  {EVIDENCE_DOC_TYPES.map((t) => <option key={t} value={t}>{FIRM_DOC_TYPES[t]}</option>)}
                </Select>
              )} />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="stack">
            <p>Check what you entered. Use Back to change anything. Nothing is saved until you press Register.</p>
            <SummaryList title="Account" rows={[[ "Registering as", usesCurrentAccount(account, signedIn) ? `${signedIn?.name} (current account)` : `${account.name} (${account.email.trim().toLowerCase()})` ]]} />
            <SummaryList title="Firm" rows={[
              ["Legal name", details.name.trim()], ["Type", details.firmType === "other" ? `Other: ${details.firmTypeOther.trim()}` : typeLabel],
              ["Address", addressText(details.address)], ["PAN", details.pan.trim().toUpperCase()],
              ["CIN", details.cin.trim() || "Not given"], ["GST number", details.gst.trim() || "Not given"],
              ["Signatory", `${details.signName.trim()}, ${details.signDesignation.trim()}${details.signEmail.trim() ? `, ${details.signEmail.trim()}` : ""}`]
            ]} />
            <SummaryList title="Evidence" rows={evidence.map((x): [string, string] => [FIRM_DOC_TYPES[x.docType as FirmDocType] ?? "File", x.file.name])} />
          </div>
        ) : null}
      </Wizard>
    </div>
  );
}
