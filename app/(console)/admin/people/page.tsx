"use client";
// People on the platform (docs/plan.md 5.2, M1-15): the list, and one form to add a platform admin or a MoD oversight
// account. The creator chooses an initial passcode; the new person must replace it at first sign-in.
import { useMemo, useState, type FormEvent } from "react";
import { RequireCap, useSessionView } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Alert, Banner, Button, Disclosure, Head, Input, Panel, RadioGroup, StatusLine, Tag, useFocusFirstInvalid } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { hashPasscode, passcodeProblem } from "@/lib/core/passcode";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/domain/roles";
import { platformPeople } from "@/lib/domain/views/admin";

type Role = "platform_admin" | "mod_oversight";
interface Errors { name?: string; email?: string; passcode?: string }
interface Handover { name: string; email: string }

/** Sets a new initial passcode for another platform person who forgot theirs; they choose their own at next sign-in. */
function ResetPasscode({ accountId, name, onDone }: { accountId: string; name: string; onDone: (message: string) => void }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = passcodeProblem(passcode);
    if (problem) { setError(problem); return; }
    setBusy(true); setError("");
    try {
      await dispatch("resetPasscode", { accountId, passcode: await hashPasscode(passcode) });
      setPasscode("");
      onDone(`Passcode reset for ${name}. Give them the new initial passcode in person. They will choose their own the next time they sign in. It is not shown again.`);
    } catch (err) {
      setError((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Disclosure summary="Reset passcode">
      <form className="stack" onSubmit={submit} noValidate>
        <Input label={`New initial passcode for ${name}`} required type="password" value={passcode} autoComplete="new-password"
          onChange={(e) => setPasscode(e.target.value)} error={error || undefined} hint="At least 8 characters." />
        <div className="row"><Button type="submit" busy={busy} busyLabel="Saving…">Reset passcode</Button></div>
      </form>
    </Disclosure>
  );
}

function People() {
  const db = useApp((s) => s.db)!;
  const view = useSessionView();
  const orgId = view?.current?.orgId ?? "";
  const people = useMemo(() => platformPeople(db, orgId), [db, orgId]);

  const [kind, setKind] = useState<Role>("platform_admin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useFocusFirstInvalid(errors);
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [reset, setReset] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setHandover(null);
    const errs: Errors = {};
    if (!name.trim()) errs.name = "Enter their name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = "Enter an email address like name@example.com.";
    const problem = passcodeProblem(passcode);
    if (problem) errs.passcode = problem;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const hashed = await hashPasscode(passcode);
      await dispatch("addPlatformMember", { name, email, role: kind, passcode: hashed });
      setHandover({ name: name.trim(), email: email.trim().toLowerCase() });
      setName(""); setEmail(""); setPasscode("");
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head eyebrow="Platform admin" title="People" sub="Everyone who works for the platform in this browser." />
      <Panel title="Platform people">
        <div className="tw">
          <table>
            <caption className="visually-hidden">Platform people</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Added</th><th scope="col">Passcode</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.accountId}>
                  <td>{p.name}</td>
                  <td>{p.email}</td>
                  <td>{p.roleKeys.map((r) => (r.startsWith("custom:") ? r : ROLE_LABELS[r as keyof typeof ROLE_LABELS])).join(", ")}</td>
                  <td>
                    {formatDate(p.createdAt)}{p.createdByName ? ` by ${p.createdByName}` : ""}
                    {p.mustChangePasscode ? <> <Tag tone="a">Must choose a passcode</Tag></> : null}
                  </td>
                  <td>
                    {p.accountId === view?.accountId
                      ? <span className="small muted">Change yours on the Account page</span>
                      : <ResetPasscode accountId={p.accountId} name={p.name} onDone={(m) => { setReset(m); }} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {reset ? <Banner tone="ok" title="Passcode reset." role="status">{reset}</Banner> : null}

      {handover ? (
        <Banner tone="ok" title="Account created." role="status">
          Account created for {handover.name} ({handover.email}). Give them their email and the initial passcode you chose, in person. They will choose a new passcode the first time they sign in. The passcode is not shown again.
        </Banner>
      ) : null}

      <Panel title="Add a person">
        <form ref={formRef} className="pb stack" onSubmit={submit} noValidate>
          <RadioGroup legend="Role" required value={kind} onChange={(v) => setKind(v as Role)}
            options={[
              { value: "platform_admin", label: ROLE_LABELS.platform_admin, hint: ROLE_DESCRIPTIONS.platform_admin },
              { value: "mod_oversight", label: ROLE_LABELS.mod_oversight, hint: ROLE_DESCRIPTIONS.mod_oversight }
            ]} />
          <Input label="Name" required value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} error={errors.name} />
          <Input label="Email" required type="email" value={email} maxLength={200} autoComplete="off" onChange={(e) => setEmail(e.target.value)} error={errors.email} />
          <Input label="Initial passcode" required type="password" value={passcode} autoComplete="new-password" onChange={(e) => setPasscode(e.target.value)} error={errors.passcode}
            hint="At least 8 characters. You give it to them in person; they choose a new one the first time they sign in." />
          <Alert>{alert}</Alert>
          <div className="row">
            <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Add person</Button>
          </div>
          <StatusLine>{busy ? "Saving…" : ""}</StatusLine>
        </form>
      </Panel>

    </>
  );
}

export default function PeoplePage() {
  return (
    <Shell title="People">
      <RequireCap cap="platform.manage_people">
        <People />
      </RequireCap>
    </Shell>
  );
}
