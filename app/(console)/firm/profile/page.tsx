"use client";
// The firm profile (docs/plan.md 6.1, M2-13): the identity a platform admin checks. It can be edited while the registration is
// pending or rejected; once verified it is read-only. After a rejection the firm corrects it and resubmits with a note.
// Recognitions, scheme links and products live on their own pages; none of them is required by the platform.
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { RequireCap, useSessionView } from "@/components/Guard";
import { AddressFields, addressErrors, addressText, type AddressErrors, type AddressState } from "@/components/RegistrationParts";
import ResubmitForm from "@/components/ResubmitForm";
import Shell from "@/components/Shell";
import { VerificationBanner } from "@/components/VerificationBadge";
import { Alert, Button, Head, Input, Panel, Select, StatusLine, useFocusFirstInvalid } from "@/components/ui";
import { dispatch, useApp } from "@/lib/client/store";
import { FIRM_TYPES, type FirmType } from "@/lib/core/reference";
import type { FirmOrg } from "@/lib/domain/types";
import { PAN_HINT, looksLikePan } from "@/lib/domain/views/registration";
import { firmProfile, firmTypeLabel } from "@/lib/domain/views/firm";

type Errors = Partial<Record<"name" | "firmType" | "firmTypeOther" | "pan" | "signName" | "signDesignation", string>> & { address?: AddressErrors };

function ProfileForm({ firm }: { firm: FirmOrg }) {
  const [name, setName] = useState(firm.name);
  const [firmType, setFirmType] = useState<FirmType>(firm.firmType);
  const [firmTypeOther, setFirmTypeOther] = useState(firm.firmTypeOther ?? "");
  const [addr, setAddr] = useState<AddressState>({ line1: firm.address.line1, line2: firm.address.line2 ?? "", city: firm.address.city, state: firm.address.state, pin: firm.address.pin });
  const [pan, setPan] = useState(firm.pan);
  const [cin, setCin] = useState(firm.cin ?? "");
  const [gst, setGst] = useState(firm.gst ?? "");
  const [signName, setSignName] = useState(firm.signatory.name);
  const [signDesignation, setSignDesignation] = useState(firm.signatory.designation);
  const [signEmail, setSignEmail] = useState(firm.signatory.email ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved(false);
    const errs: Errors = {};
    if (!name.trim()) errs.name = "Enter the firm’s legal name.";
    if (firmType === "other" && !firmTypeOther.trim()) errs.firmTypeOther = "Say what type of firm it is.";
    const ae = addressErrors(addr);
    if (Object.keys(ae).length) errs.address = ae;
    if (!pan.trim()) errs.pan = "Enter the PAN.";
    if (!signName.trim()) errs.signName = "Enter the signatory’s name.";
    if (!signDesignation.trim()) errs.signDesignation = "Enter the signatory’s designation.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await dispatch("updateFirmProfile", {
        name, firmType, firmTypeOther: firmType === "other" ? firmTypeOther : "",
        address: { line1: addr.line1, ...(addr.line2.trim() ? { line2: addr.line2 } : {}), city: addr.city, state: addr.state, pin: addr.pin.trim() },
        pan, cin, gst,
        signatory: { name: signName, designation: signDesignation, ...(signEmail.trim() ? { email: signEmail } : {}) }
      });
      setSaved(true);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="stack" onSubmit={submit} noValidate>
      <Panel title="Who you are">
        <div className="pb stack">
          <Input label="Legal name" required value={name} maxLength={120} onChange={(e) => setName(e.target.value)} error={errors.name} />
          <Select label="Type of firm" required value={firmType} onChange={(e) => setFirmType(e.target.value as FirmType)} error={errors.firmType}>
            {FIRM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
          {firmType === "other" ? (
            <Input label="What type of firm?" required value={firmTypeOther} maxLength={80} onChange={(e) => setFirmTypeOther(e.target.value)} error={errors.firmTypeOther} />
          ) : null}
          <AddressFields value={addr} onChange={setAddr} errors={errors.address ?? {}} />
        </div>
      </Panel>
      <Panel title="Registration numbers">
        <div className="pb stack">
          <Input label="PAN" required value={pan} maxLength={20} autoCapitalize="characters" onChange={(e) => setPan(e.target.value)} error={errors.pan}
            hint={pan.trim() && !looksLikePan(pan) ? PAN_HINT : "The only identifier we require."} />
          <div className="grid g2">
            <Input label="CIN" required={false} value={cin} maxLength={30} onChange={(e) => setCin(e.target.value)} hint="Company registration number, if the firm has one." />
            <Input label="GST number" required={false} value={gst} maxLength={30} onChange={(e) => setGst(e.target.value)} />
          </div>
        </div>
      </Panel>
      <Panel title="Authorised signatory">
        <div className="pb stack">
          <div className="grid g2">
            <Input label="Name" required value={signName} maxLength={120} onChange={(e) => setSignName(e.target.value)} error={errors.signName} />
            <Input label="Designation" required value={signDesignation} maxLength={80} onChange={(e) => setSignDesignation(e.target.value)} error={errors.signDesignation} />
          </div>
          <Input label="Email" required={false} type="email" value={signEmail} maxLength={200} onChange={(e) => setSignEmail(e.target.value)} />
        </div>
      </Panel>
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Save profile</Button>
      </div>
      <StatusLine>{busy ? "Saving…" : saved ? (firm.verification.status === "rejected" ? "Saved. Now resubmit your registration below." : "Saved.") : ""}</StatusLine>
    </form>
  );
}

function ReadOnly({ firm }: { firm: FirmOrg }) {
  return (
    <>
      <Panel title="Your identity">
        <dl className="kv pb">
          <dt>Legal name</dt><dd>{firm.name}</dd>
          <dt>Type of firm</dt><dd>{firmTypeLabel(firm)}</dd>
          <dt>Address</dt><dd>{addressText({ line1: firm.address.line1, line2: firm.address.line2 ?? "", city: firm.address.city, state: firm.address.state, pin: firm.address.pin })}</dd>
          <dt>PAN</dt><dd className="mono">{firm.pan}</dd>
          <dt>CIN</dt><dd className="mono">{firm.cin ?? "Not given"}</dd>
          <dt>GST number</dt><dd className="mono">{firm.gst ?? "Not given"}</dd>
          <dt>Authorised signatory</dt><dd>{firm.signatory.name}, {firm.signatory.designation}{firm.signatory.email ? ` · ${firm.signatory.email}` : ""}</dd>
        </dl>
      </Panel>
      <p className="small muted">Changes to verified identity are not supported in this prototype.</p>
    </>
  );
}

function Profile() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const model = useMemo(() => firmProfile(db, session), [db, session]);
  const view = useSessionView();
  if (!model || !view) return null;
  const { firm, editable, rejected } = model;
  return (
    <>
      <Head eyebrow="Firm" title="Profile" sub="Who your firm is. Nothing on this page is needed to use the portal: each facility decides what it asks for." />
      <VerificationBanner org={firm} />
      {editable ? <ProfileForm key={firm.id + firm.verification.history.length} firm={firm} /> : <ReadOnly firm={firm} />}
      {rejected ? <ResubmitForm /> : null}
      <Panel title="Recognitions, schemes and products">
        <div className="pb stack">
          <p>Add your recognitions (DPIIT, Udyam, ISO 9001, vendor registrations) and sanction letters on <Link href="/firm/documents">Documents</Link>, and the items you want to test on <Link href="/firm/products">Products</Link>. A new startup may have none of these; that never stops you.</p>
        </div>
      </Panel>
    </>
  );
}

export default function FirmProfilePage() {
  return (
    <Shell title="Firm profile" crumbs={[{ label: "Firm", href: "/firm" }, { label: "Profile" }]}>
      <RequireCap cap="firm.edit_profile">
        <Profile />
      </RequireCap>
    </Shell>
  );
}
