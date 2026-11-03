"use client";
// The facility profile (docs/plan.md 6.1, M2-06), edited by the owner: what firms read before they apply. The name, owning
// body and kind are what a platform admin verified, so they are shown but not edited here.
import { useState, type FormEvent } from "react";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Alert, Button, Checkbox, Head, Input, Panel, StatusLine, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { dispatch, useApp } from "@/lib/client/store";
import { FACILITY_KINDS, OWNING_BODIES } from "@/lib/core/reference";
import type { FacilityOrg } from "@/lib/domain/types";
import { facilityById } from "@/lib/domain/views/facility";

interface LimitRow { label: string; value: string; unit: string }
type Errors = Record<string, string>;

function ProfileForm({ facility }: { facility: FacilityOrg }) {
  const [description, setDescription] = useState(facility.description);
  const [excludedItems, setExcludedItems] = useState(facility.excludedItems);
  const [safetyLimits, setSafetyLimits] = useState(facility.safetyLimits);
  const [limits, setLimits] = useState<LimitRow[]>(facility.numericLimits.map((l) => ({ label: l.label, value: String(l.value), unit: l.unit })));
  const [loc, setLoc] = useState({ line1: facility.location.line1, line2: facility.location.line2 ?? "", city: facility.location.city, state: facility.location.state, pin: facility.location.pin });
  const [nodal, setNodal] = useState({ name: facility.nodalOfficer.name, designation: facility.nodalOfficer.designation, email: facility.nodalOfficer.email, phone: facility.nodalOfficer.phone ?? "" });
  const [firmFiles, setFirmFiles] = useState(facility.settings.firmMayAddRecordFiles);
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
    if (!loc.line1.trim()) errs.line1 = "Enter the address.";
    if (!loc.city.trim()) errs.city = "Enter the city.";
    if (!loc.state.trim()) errs.state = "Enter the state.";
    if (!/^\d{6}$/.test(loc.pin.trim())) errs.pin = "The PIN code must be 6 digits.";
    if (!nodal.name.trim()) errs.nodalName = "Enter the nodal officer’s name.";
    if (!nodal.designation.trim()) errs.nodalDesignation = "Enter their designation.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nodal.email.trim())) errs.nodalEmail = "Enter an email address like name@example.com.";
    limits.forEach((l, i) => {
      if (!l.label.trim()) errs[`limit-label-${i}`] = "Name the limit.";
      if (l.value.trim() === "" || !Number.isFinite(Number(l.value))) errs[`limit-value-${i}`] = "Enter a number.";
    });
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await dispatch("updateFacilityProfile", {
        description, excludedItems, safetyLimits,
        numericLimits: limits.map((l) => ({ label: l.label, value: Number(l.value), unit: l.unit })),
        location: { line1: loc.line1, ...(loc.line2.trim() ? { line2: loc.line2 } : {}), city: loc.city, state: loc.state, pin: loc.pin.trim() },
        nodalOfficer: { name: nodal.name, designation: nodal.designation, email: nodal.email, ...(nodal.phone.trim() ? { phone: nodal.phone } : {}) },
        firmMayAddRecordFiles: firmFiles
      });
      setSaved(true);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  const setLimit = (i: number, patch: Partial<LimitRow>) => setLimits(limits.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const kind = FACILITY_KINDS.find((k) => k.id === facility.facilityKind)?.label ?? facility.facilityKind;
  const body = facility.owningBody === "Other" && facility.owningBodyOther ? facility.owningBodyOther : OWNING_BODIES.find((b) => b.id === facility.owningBody)?.label ?? facility.owningBody;

  return (
    <form ref={formRef} className="stack" onSubmit={submit} noValidate>
      <Panel title="Who you are">
        <dl className="kv pb">
          <dt>Name</dt><dd>{facility.name}</dd>
          <dt>Owned by</dt><dd>{body}</dd>
          <dt>Kind</dt><dd>{kind}</dd>
        </dl>
        <p className="small muted pb">These were checked by a platform admin when you registered, so they are not edited here.</p>
      </Panel>

      <Panel title="What firms read about you">
        <div className="pb stack">
          <Textarea label="Description" required={false} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)}
            hint="What the facility does, in a few sentences. Firms read this before they apply." />
          <Textarea label="Items you do not accept" required={false} value={excludedItems} maxLength={1000} onChange={(e) => setExcludedItems(e.target.value)}
            hint="Kinds of item this facility will not test, for example nuclear or biological material. Firms see this before they apply." />
        </div>
      </Panel>

      <Panel title="Safety and equipment limits">
        <div className="pb stack">
          <Textarea label="Safety limits" required={false} value={safetyLimits} maxLength={1000} onChange={(e) => setSafetyLimits(e.target.value)}
            hint="Anything a firm must stay within, in words." />
          <fieldset className="field">
            <legend>Numeric limits <span className="req">(optional)</span></legend>
            <p className="hint">Maximum charge, calibre, wind speed and so on. Shown to firms; the portal does not enforce them.</p>
            {limits.map((l, i) => (
              <div className="limit-row" key={i}>
                <Input label="Limit" required value={l.label} maxLength={80} onChange={(e) => setLimit(i, { label: e.target.value })} error={errors[`limit-label-${i}`]} />
                <Input label="Value" required inputMode="decimal" value={l.value} onChange={(e) => setLimit(i, { value: e.target.value })} error={errors[`limit-value-${i}`]} />
                <Input label="Unit" required={false} value={l.unit} maxLength={20} onChange={(e) => setLimit(i, { unit: e.target.value })} />
                <Button onClick={() => setLimits(limits.filter((_, n) => n !== i))} aria-label={`Remove limit ${l.label || i + 1}`}>Remove</Button>
              </div>
            ))}
            <div className="row"><Button onClick={() => setLimits([...limits, { label: "", value: "", unit: "" }])} disabled={limits.length >= 20}>Add a limit</Button></div>
          </fieldset>
        </div>
      </Panel>

      <Panel title="Where you are and who to contact">
        <div className="pb stack">
          <Input label="Address line 1" required value={loc.line1} maxLength={200} onChange={(e) => setLoc({ ...loc, line1: e.target.value })} error={errors.line1} />
          <Input label="Address line 2" required={false} value={loc.line2} maxLength={200} onChange={(e) => setLoc({ ...loc, line2: e.target.value })} />
          <div className="grid g2">
            <Input label="City" required value={loc.city} maxLength={80} onChange={(e) => setLoc({ ...loc, city: e.target.value })} error={errors.city} />
            <Input label="State" required value={loc.state} maxLength={80} onChange={(e) => setLoc({ ...loc, state: e.target.value })} error={errors.state} />
          </div>
          <Input label="PIN code" required inputMode="numeric" value={loc.pin} maxLength={6} onChange={(e) => setLoc({ ...loc, pin: e.target.value })} error={errors.pin} />
          <div className="grid g2">
            <Input label="Nodal officer" required value={nodal.name} maxLength={120} onChange={(e) => setNodal({ ...nodal, name: e.target.value })} error={errors.nodalName} />
            <Input label="Designation" required value={nodal.designation} maxLength={80} onChange={(e) => setNodal({ ...nodal, designation: e.target.value })} error={errors.nodalDesignation} />
          </div>
          <div className="grid g2">
            <Input label="Nodal officer email" required type="email" value={nodal.email} maxLength={200} onChange={(e) => setNodal({ ...nodal, email: e.target.value })} error={errors.nodalEmail} />
            <Input label="Nodal officer phone" required={false} type="tel" value={nodal.phone} maxLength={20} onChange={(e) => setNodal({ ...nodal, phone: e.target.value })} />
          </div>
        </div>
      </Panel>

      <Panel title="Trial records">
        <div className="pb">
          <Checkbox label="Firms may add files to their own trial records" checked={firmFiles} onChange={(e) => setFirmFiles(e.target.checked)}
            hint="For example the firm’s own measurements. Facility staff can always add files before a record is sealed." />
        </div>
      </Panel>

      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Save profile</Button>
      </div>
      <StatusLine>{busy ? "Saving…" : saved ? "Saved. Firms now see these details." : ""}</StatusLine>
    </form>
  );
}

function Profile() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const facility = facilityById(db, session?.orgId);
  if (!facility) return null;
  return (
    <>
      <Head eyebrow="Facility" title="Profile" sub="What firms read before they apply. You can change it at any time." />
      <ProfileForm facility={facility} />
    </>
  );
}

export default function FacilityProfilePage() {
  return (
    <Shell title="Facility profile" crumbs={[{ label: "Facility", href: "/facility" }, { label: "Profile" }]}>
      <RequireCap cap="facility.edit_profile">
        <Profile />
      </RequireCap>
    </Shell>
  );
}
