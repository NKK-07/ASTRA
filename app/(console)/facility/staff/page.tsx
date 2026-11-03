"use client";
// Staff (docs/plan.md 5.5, M2-05), for the facility owner: who works here and in which roles, adding people (a new
// account with a first passcode the owner chooses, or an account that already exists in this browser), giving and
// removing roles, and naming new roles. A range authority starts as “Waiting for admin confirmation”.
import { useMemo, useState, type FormEvent } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { Alert, Banner, Button, Checkbox, Head, Input, Panel, RadioGroup, Select, StatusLine, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { hashPasscode, passcodeProblem } from "@/lib/core/passcode";
import type { FacilityRole } from "@/lib/domain/types";
import { assignableRoles, facilityById, staffMembers, type StaffGrant, type StaffMember } from "@/lib/domain/views/facility";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
interface Handover { name: string; email: string; created: boolean }
interface Removal { member: StaffMember; grant: StaffGrant }

function MemberRow({ member, held, onRemove, onGrant, options }: {
  member: StaffMember; held: Set<string>; onRemove: (r: Removal) => void; onGrant: (membershipId: string, role: FacilityRole) => Promise<void>;
  options: { role: FacilityRole; label: string }[];
}) {
  const free = options.filter((o) => !held.has(o.role));
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <tr>
      <td>
        {member.name}
        {member.mustChangePasscode ? <><br /><span className="small muted">First sign-in: they will choose a new passcode</span></> : null}
      </td>
      <td>{member.email}</td>
      <td>
        <ul className="role-grants" aria-label={`Roles of ${member.name}`}>
          {member.current.map((g) => (
            <li key={`${g.role}:${g.grantedAt}`}>
              <b>{g.label}</b> <StatusTag subject={{ kind: "grant", status: g.status }} />
              <span className="small muted">by {g.grantedByName}, {formatDate(g.grantedAt)}</span>
              <Button onClick={() => onRemove({ member, grant: g })} aria-label={`Remove ${g.label} from ${member.name}`}>Remove</Button>
            </li>
          ))}
          {member.current.length === 0 ? <li className="muted">No roles</li> : null}
        </ul>
        {member.past.length > 0 ? (
          <p className="small muted">
            Before: {member.past.map((g) => `${g.label} (${g.status === "revoked" ? "removed" : "refused"}${g.decidedAt ? ` ${formatDate(g.decidedAt)}` : ""}${g.note ? `: ${g.note}` : ""})`).join("; ")}
          </p>
        ) : null}
      </td>
      <td>
        {free.length > 0 ? (
          <div className="row">
            <Select label={`Give ${member.name} another role`} required={false} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a role</option>
              {free.map((o) => <option key={o.role} value={o.role}>{o.label}</option>)}
            </Select>
            <Button disabled={!pick} busy={busy} busyLabel="Saving…" onClick={async () => { setBusy(true); try { await onGrant(member.membershipId, pick as FacilityRole); setPick(""); } finally { setBusy(false); } }}>Give role</Button>
          </div>
        ) : null}
      </td>
    </tr>
  );
}

function Staff() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const facility = facilityById(db, session?.orgId)!;
  const members = useMemo(() => staffMembers(db, facility.id), [db, facility.id]);
  const options = useMemo(() => assignableRoles(facility), [facility]);

  const [listAlert, setListAlert] = useState("");
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removeNote, setRemoveNote] = useState("");
  const [removing, setRemoving] = useState(false);

  async function grant(membershipId: string, role: FacilityRole) {
    setListAlert("");
    try { await dispatch("grantRole", { membershipId, role }); } catch (e) { setListAlert((e as Error).message || "Something went wrong. Nothing was saved."); }
  }
  async function remove() {
    if (!removal) return;
    setRemoving(true); setListAlert("");
    try {
      await dispatch("revokeRole", { membershipId: removal.member.membershipId, role: removal.grant.role as FacilityRole, ...(removeNote.trim() ? { note: removeNote } : {}) });
      setRemoval(null); setRemoveNote("");
    } catch (e) {
      setRemoval(null);
      setListAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setRemoving(false); }
  }

  // ---- add staff ----
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [chosen, setChosen] = useState<FacilityRole[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setHandover(null);
    const errs: Record<string, string> = {};
    if (mode === "new" && !name.trim()) errs.name = "Enter their name.";
    if (!EMAIL_RE.test(email.trim())) errs.email = "Enter an email address like name@example.com.";
    if (mode === "new") { const p = passcodeProblem(passcode); if (p) errs.passcode = p; }
    if (chosen.length === 0) errs.roles = "Choose at least one role.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const account = mode === "new"
        ? ({ mode: "new" as const, name, email, passcode: await hashPasscode(passcode) })
        : ({ mode: "existing" as const, email });
      await dispatch("addFacilityMember", { account, roles: chosen });
      const shownName = mode === "new" ? name.trim() : db.accounts.find((a) => a.email === email.trim().toLowerCase())?.name ?? email.trim();
      setHandover({ name: shownName, email: email.trim().toLowerCase(), created: mode === "new" });
      setName(""); setEmail(""); setPasscode(""); setChosen([]);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }
  const toggleRole = (r: FacilityRole, on: boolean) => setChosen(on ? [...chosen, r] : chosen.filter((x) => x !== r));

  // ---- add a role name ----
  const [newRoleName, setNewRoleName] = useState("");
  const [nameError, setNameError] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const [nameDone, setNameDone] = useState("");
  async function addRole(e: FormEvent) {
    e.preventDefault();
    if (nameBusy) return;
    setNameError(""); setNameDone("");
    if (!newRoleName.trim()) { setNameError("Name the role, for example “Instrumentation engineer”."); return; }
    setNameBusy(true);
    try {
      await dispatch("addCustomRole", { label: newRoleName });
      setNameDone(`Added the role “${newRoleName.trim()}”. You can now give it to people and name it as a sign-off on a test.`);
      setNewRoleName("");
    } catch (err) { setNameError((err as Error).message || "Something went wrong. Nothing was saved."); } finally { setNameBusy(false); }
  }

  const waitsForAdmin = chosen.includes("range_authority");
  return (
    <>
      <Head eyebrow="Facility" title="Staff" sub="Who works at this facility and what each person can do." />

      <Panel title="People">
        <Alert>{listAlert}</Alert>
        <div className="tw">
          <table>
            <caption className="visually-hidden">Facility staff and their roles</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col"><span className="visually-hidden">Give a role</span></th></tr></thead>
            <tbody>
              {members.map((m) => (
                <MemberRow key={m.membershipId} member={m} options={options} onRemove={(r) => { setRemoveNote(""); setRemoval(r); }} onGrant={grant}
                  held={new Set(m.current.map((g) => g.role))} />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {handover ? (
        <Banner tone="ok" title={handover.created ? "Account created." : "Added."} role="status">
          {handover.created
            ? `Account created for ${handover.name} (${handover.email}). Give them their email and the initial passcode you chose, in person. They will choose a new passcode the first time they sign in. The passcode is not shown again.`
            : `${handover.name} (${handover.email}) now works at this facility. They sign in with their own passcode and choose this facility from the organisation menu.`}
        </Banner>
      ) : null}

      <Panel title="Add staff">
        <form ref={formRef} className="pb stack" onSubmit={add} noValidate>
          <RadioGroup legend="Who" required value={mode} onChange={(v) => { setMode(v as "new" | "existing"); setErrors({}); }}
            options={[
              { value: "new", label: "New account", hint: "You choose a first passcode and give it to them in person." },
              { value: "existing", label: "Existing account in this browser", hint: "They already have an account here, for example at another organisation. Enter their email." }
            ]} />
          {mode === "new" ? <Input label="Name" required value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} error={errors.name} /> : null}
          <Input label="Email" required type="email" value={email} maxLength={200} autoComplete="off" onChange={(e) => setEmail(e.target.value)} error={errors.email} />
          {mode === "new" ? (
            <Input label="Initial passcode" required type="password" value={passcode} autoComplete="new-password" onChange={(e) => setPasscode(e.target.value)} error={errors.passcode}
              hint="At least 8 characters. They choose a new one the first time they sign in." />
          ) : null}
          <fieldset className="field" aria-invalid={errors.roles ? true : undefined}>
            <legend>Roles <span className="req">(required)</span></legend>
            {options.map((o) => (
              <Checkbox key={o.role} label={<b>{o.label}</b>} hint={o.description} checked={chosen.includes(o.role)} onChange={(e) => toggleRole(o.role, e.target.checked)} />
            ))}
            {errors.roles ? <p className="error" role="alert">{errors.roles}</p> : null}
          </fieldset>
          {waitsForAdmin ? <p className="notice">A range authority has no powers until a platform admin confirms the appointment. It shows as “Waiting for admin confirmation” until then.</p> : null}
          <Alert>{alert}</Alert>
          <div className="row"><Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Add to staff</Button></div>
          <StatusLine>{busy ? "Saving…" : ""}</StatusLine>
        </form>
      </Panel>

      <Panel title="Add a role name">
        <form className="pb stack" onSubmit={addRole} noValidate>
          <Input label="Role name" required value={newRoleName} maxLength={60} autoComplete="off" onChange={(e) => setNewRoleName(e.target.value)} error={nameError}
            hint="For a job the standard roles do not cover, for example “Instrumentation engineer”. People with it can look at applications and ask for documents, and can sign trial records when a test names the role." />
          <div className="row"><Button type="submit" busy={nameBusy} busyLabel="Saving…">Add role name</Button></div>
          <StatusLine>{nameBusy ? "Saving…" : nameDone}</StatusLine>
        </form>
      </Panel>

      <ConfirmDialog open={!!removal} title={removal ? `Remove ${removal.grant.label} from ${removal.member.name}?` : ""} confirmLabel="Remove role" busyLabel="Removing…" busy={removing} danger
        onConfirm={() => void remove()} onCancel={() => setRemoval(null)}>
        <p>They lose what the role allows straight away. The history keeps who held it and who removed it.</p>
        <Textarea label="Note" required={false} value={removeNote} maxLength={300} onChange={(e) => setRemoveNote(e.target.value)} />
      </ConfirmDialog>
    </>
  );
}

export default function FacilityStaffPage() {
  return (
    <Shell title="Staff" crumbs={[{ label: "Facility", href: "/facility" }, { label: "Staff" }]}>
      <RequireCap cap="facility.manage_staff">
        <Staff />
      </RequireCap>
    </Shell>
  );
}
