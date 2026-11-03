"use client";
// Register a facility (docs/plan.md 5.4): the same four steps as a firm. The registrant becomes the facility owner.
// Nothing is saved until "Register" on the last step; Back keeps what was typed.
import Link from "next/link";
import { useMemo, useState } from "react";
import { RegisteredPanel, AccountStep, AddressFields, SummaryList, accountErrors, addressErrors, addressText, emptyAccount, emptyAddress, usesCurrentAccount,
  type AccountErrors, type AccountState, type AddressErrors, type AddressState } from "@/components/RegistrationParts";
import FilePicker from "@/components/FilePicker";
import { useSessionView } from "@/components/Guard";
import Wizard from "@/components/Wizard";
import { Head, Input, LoadingScreen, Panel, Select, Textarea, usePageTitle } from "@/components/ui";
import { signOut, startSession } from "@/lib/client/session";
import { dispatch, useApp } from "@/lib/client/store";
import { hashPasscode } from "@/lib/core/passcode";
import { FACILITY_KINDS, OWNING_BODIES, type FacilityKind, type OwningBody } from "@/lib/core/reference";
import type { FileInput } from "@/lib/domain/files";
import { FACILITY_KIND_HELP } from "@/lib/domain/views/registration";
import { platformIsSetUp } from "@/lib/domain/views/session";

const STEPS = ["Account", "Details", "Evidence", "Check and register"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Details {
  name: string; owningBody: OwningBody | ""; owningBodyOther: string; kind: FacilityKind | ""; location: AddressState;
  nodalName: string; nodalDesignation: string; nodalEmail: string; nodalPhone: string; description: string;
}
const emptyDetails: Details = {
  name: "", owningBody: "", owningBodyOther: "", kind: "", location: emptyAddress,
  nodalName: "", nodalDesignation: "", nodalEmail: "", nodalPhone: "", description: ""
};
type DetailErrors = Partial<Record<"name" | "owningBody" | "owningBodyOther" | "kind" | "nodalName" | "nodalDesignation" | "nodalEmail", string>> & { location?: AddressErrors };

function detailErrors(d: Details): DetailErrors {
  const e: DetailErrors = {};
  if (!d.name.trim()) e.name = "Enter the facility's name.";
  if (!d.owningBody) e.owningBody = "Choose the body that owns the facility.";
  else if (d.owningBody === "Other" && !d.owningBodyOther.trim()) e.owningBodyOther = "Say which body owns the facility.";
  if (!d.kind) e.kind = "Choose the kind of facility.";
  const a = addressErrors(d.location);
  if (Object.keys(a).length) e.location = a;
  if (!d.nodalName.trim()) e.nodalName = "Enter the nodal officer's name.";
  if (!d.nodalDesignation.trim()) e.nodalDesignation = "Enter the nodal officer's designation.";
  if (!EMAIL.test(d.nodalEmail.trim())) e.nodalEmail = "Enter an email address like name@example.com.";
  return e;
}

export default function RegisterFacilityPage() {
  usePageTitle("Register a facility");
  const db = useApp((s) => s.db);
  const me = useSessionView();
  const [step, setStep] = useState(0);
  const [account, setAccount] = useState<AccountState>(emptyAccount);
  const [details, setDetails] = useState<Details>(emptyDetails);
  const [letter, setLetter] = useState<FileInput[]>([]);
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
      <RegisteredPanel heading="What happens next" href="/facility" cta="Go to my facility overview">
        A platform admin will check your authorising letter. Meanwhile you can define your profile, tests and checklist and add staff. Firms cannot find your facility until it is verified.
      </RegisteredPanel>
    );
  }
  if (!platformIsSetUp(db)) {
    return (
      <div className="stack">
        <Head title="Register a facility" />
        <Panel><div className="pb stack">
          <p>The platform has not been set up yet. Ask the platform administrator to set it up first.</p>
          <p><Link href="/">Back to the start page</Link></p>
        </div></Panel>
      </div>
    );
  }

  const setD = (patch: Partial<Details>) => setDetails({ ...details, ...patch });
  const accountErr = errors as AccountErrors;
  const detailErr = errors as DetailErrors;
  const letterErr = errors as { letter?: string };

  function validate(forStep: number): object {
    if (forStep === 0) return accountErrors(account, signedIn, emails);
    if (forStep === 1) return detailErrors(details);
    if (forStep === 2) return letter.length === 0 ? { letter: "Add the authorising letter." } : {};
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
      const r = await dispatch("registerFacility", {
        registrant,
        facility: {
          name: details.name, owningBody: details.owningBody as OwningBody, owningBodyOther: details.owningBody === "Other" ? details.owningBodyOther : undefined,
          facilityKind: details.kind as FacilityKind, location: details.location,
          nodalOfficer: { name: details.nodalName, designation: details.nodalDesignation, email: details.nodalEmail, phone: details.nodalPhone || undefined },
          description: details.description || undefined
        },
        authorisingLetter: letter[0]
      });
      startSession({ accountId: r.accountId, orgId: r.facilityId });
      if (!existing) await dispatch("recordSignIn", { accountId: r.accountId, orgId: r.facilityId }).catch(() => undefined);
      setAccount(emptyAccount); // the passcode does not stay in memory
      setDone(true);
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  function back() { setAlert(""); setErrors({}); setStep(Math.max(0, step - 1)); }

  const bodyLabel = details.owningBody === "Other" ? `Other: ${details.owningBodyOther.trim()}` : OWNING_BODIES.find((b) => b.id === details.owningBody)?.label ?? "";
  const kindLabel = FACILITY_KINDS.find((k) => k.id === details.kind)?.label ?? "";
  return (
    <div className="stack">
      <Head title="Register a facility" sub="For a lab or range that tests products. A platform admin checks your authorising letter before firms can find you." />
      <Wizard steps={STEPS} step={step} errors={errors} alert={alert} busy={busy} busyLabel={step === STEPS.length - 1 ? "Registering…" : "Checking…"}
        nextLabel={step === STEPS.length - 1 ? "Register" : "Next"} onBack={back} onNext={next}>
        {step === 0 ? (
          <AccountStep value={account} onChange={setAccount} errors={accountErr} signedIn={signedIn} signingOut={signingOut}
            onSignOut={async () => { setSigningOut(true); try { await signOut(); setAccount({ ...emptyAccount }); } finally { setSigningOut(false); } }} />
        ) : null}

        {step === 1 ? (
          <div className="stack">
            <Input label="Facility name" required value={details.name} maxLength={120} autoComplete="organization" onChange={(e) => setD({ name: e.target.value })} error={detailErr.name} />
            <Select label="Owning body" required value={details.owningBody} onChange={(e) => setD({ owningBody: e.target.value as OwningBody | "" })} error={detailErr.owningBody}>
              <option value="">Choose…</option>
              {OWNING_BODIES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </Select>
            {details.owningBody === "Other" ? (
              <Input label="Which body?" required value={details.owningBodyOther} maxLength={80} onChange={(e) => setD({ owningBodyOther: e.target.value })} error={detailErr.owningBodyOther} />
            ) : null}
            <Select label="Kind of facility" required value={details.kind} onChange={(e) => setD({ kind: e.target.value as FacilityKind | "" })} error={detailErr.kind} hint={FACILITY_KIND_HELP}>
              <option value="">Choose…</option>
              {FACILITY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </Select>
            <AddressFields value={details.location} onChange={(location) => setD({ location })} errors={detailErr.location ?? {}} />
            <fieldset className="field radio-group">
              <legend>Nodal officer</legend>
              <div className="stack">
                <Input label="Name" required value={details.nodalName} maxLength={120} autoComplete="off" onChange={(e) => setD({ nodalName: e.target.value })} error={detailErr.nodalName} />
                <Input label="Designation" required value={details.nodalDesignation} maxLength={80} autoComplete="off" onChange={(e) => setD({ nodalDesignation: e.target.value })} error={detailErr.nodalDesignation} />
                <Input label="Email" required type="email" value={details.nodalEmail} maxLength={200} autoComplete="off" onChange={(e) => setD({ nodalEmail: e.target.value })} error={detailErr.nodalEmail} />
                <Input label="Phone" required={false} type="tel" value={details.nodalPhone} maxLength={20} autoComplete="off" onChange={(e) => setD({ nodalPhone: e.target.value })} />
              </div>
            </fieldset>
            <Textarea label="Short description" required={false} value={details.description} maxLength={1000} onChange={(e) => setD({ description: e.target.value })}
              hint="What the facility tests, in a few sentences. You can add details later." />
          </div>
        ) : null}

        {step === 2 ? (
          <div className="stack">
            <p>Add the letter that authorises you to register this facility. A platform admin opens it to check your registration.</p>
            <FilePicker value={letter} onChange={setLetter} multiple={false} max={1} label="Choose the authorising letter" error={letterErr.letter} />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="stack">
            <p>Check what you entered. Use Back to change anything. Nothing is saved until you press Register.</p>
            <SummaryList title="Account" rows={[[ "Registering as", usesCurrentAccount(account, signedIn) ? `${signedIn?.name} (current account)` : `${account.name} (${account.email.trim().toLowerCase()})` ]]} />
            <SummaryList title="Facility" rows={[
              ["Name", details.name.trim()], ["Owning body", bodyLabel], ["Kind", kindLabel], ["Location", addressText(details.location)],
              ["Nodal officer", `${details.nodalName.trim()}, ${details.nodalDesignation.trim()}, ${details.nodalEmail.trim()}${details.nodalPhone.trim() ? `, ${details.nodalPhone.trim()}` : ""}`],
              ["Description", details.description.trim()]
            ]} />
            <SummaryList title="Evidence" rows={letter.map((f): [string, string] => ["Authorising letter", f.name])} />
          </div>
        ) : null}
      </Wizard>
    </div>
  );
}
