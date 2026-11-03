"use client";
// Tests (docs/plan.md 6.1, M2-07), for the owner and the confirmed range authority: the tests this facility runs, each with
// its hours, standards and who must sign the trial record, and the controlled lists (calibres, instrumentation, safety
// templates) that tests and slot requests choose from. Firms cannot apply until there is one active test.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import ChipInput from "@/components/ChipInput";
import ConfirmDialog from "@/components/ConfirmDialog";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Alert, Banner, Button, Checkbox, Disclosure, EmptyState, Head, Input, Panel, Select, StatusLine, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { dispatch, useApp } from "@/lib/client/store";
import { STANDARD_SUGGESTIONS, TEST_FAMILY_SUGGESTIONS } from "@/lib/core/reference";
import { BATCHING_LISTS, NAME_REQUIRED, SIGNOFF_REQUIRED, TRIAL_HOURS_MESSAGE, SETUP_HOURS_MESSAGE, type BatchingList } from "@/lib/domain/commands/facility";
import type { FacilityOrg, FacilityTest, SignoffRole } from "@/lib/domain/types";
import { facilityById, signoffChoices, signoffLabel, testsOf } from "@/lib/domain/views/facility";

type Errors = Partial<Record<"name" | "family" | "trial" | "setup" | "signoff", string>>;
const hours = (s: string): number => (s.trim() === "" ? Number.NaN : Number(s));
const NO_CALIBRES = "No calibres listed. Slot requests choose calibre from this list, so add the calibres you accept.";

function TestForm({ facility, editing, families, onDone }: { facility: FacilityOrg; editing: FacilityTest | null; families: string[]; onDone: () => void }) {
  const [name, setName] = useState(editing?.name ?? "");
  const [family, setFamily] = useState(editing?.family ?? "");
  const [standards, setStandards] = useState<string[]>(editing?.standards ?? []);
  const [trial, setTrial] = useState(editing ? String(editing.trialHours) : "");
  const [setup, setSetup] = useState(editing ? String(editing.setupHours) : "0");
  const [signoffs, setSignoffs] = useState<SignoffRole[]>(editing?.signoffRoles ?? []);
  const [criterion, setCriterion] = useState(editing?.acceptanceCriterion ?? "");
  const [instrumentation, setInstrumentation] = useState(editing?.instrumentation ?? "");
  const [template, setTemplate] = useState(editing?.safetyTemplate ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const formRef = useFocusFirstInvalid(errors);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) nameRef.current?.focus(); }, [editing]);

  const choices = signoffChoices(facility);
  const { instrumentation: instruments, safetyTemplates } = facility.batching;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved("");
    const errs: Errors = {};
    if (!name.trim()) errs.name = NAME_REQUIRED;
    if (!family.trim()) errs.family = "Test family is required";
    const t = hours(trial);
    if (!(t >= 0.25 && t <= 24)) errs.trial = TRIAL_HOURS_MESSAGE;
    const s = hours(setup);
    if (!(s >= 0 && s <= 24)) errs.setup = SETUP_HOURS_MESSAGE;
    if (signoffs.length === 0) errs.signoff = SIGNOFF_REQUIRED;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await dispatch("saveTest", {
        ...(editing ? { id: editing.id } : {}), name, family, standards, trialHours: t, setupHours: s, signoffRoles: signoffs,
        acceptanceCriterion: criterion, instrumentation, safetyTemplate: template
      });
      if (editing) { onDone(); return; }
      setSaved(`Saved ${name.trim()}. Firms can now choose it.`);
      setName(""); setFamily(""); setStandards([]); setTrial(""); setSetup("0"); setSignoffs([]); setCriterion(""); setInstrumentation(""); setTemplate("");
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate>
      <Input ref={nameRef} label="Name of the test" required value={name} maxLength={120} onChange={(e) => setName(e.target.value)} error={errors.name}
        hint="For example “Static firing” or “Radiated emissions”." />
      <Input label="Test family" required value={family} maxLength={60} list="test-families" onChange={(e) => setFamily(e.target.value)} error={errors.family}
        hint="A short group name such as rocket, emc or environmental. Checklist lines can apply only to certain families." />
      <datalist id="test-families">{families.map((f) => <option key={f} value={f} />)}</datalist>
      <ChipInput label="Standards" noun="standard" values={standards} onChange={setStandards} suggestions={STANDARD_SUGGESTIONS}
        hint="The standards this test follows. Pick a suggestion or type your own, then press Enter." />
      <div className="grid g2">
        <Input label="Trial hours" required inputMode="decimal" value={trial} onChange={(e) => setTrial(e.target.value)} error={errors.trial}
          hint="Range or chamber time for one trial, not counting set-up. 0.25 to 24." />
        <Input label="Set-up hours" required inputMode="decimal" value={setup} onChange={(e) => setSetup(e.target.value)} error={errors.setup}
          hint="Set-up time for this test. Trials of the same batch share it. 0 to 24." />
      </div>
      <fieldset className="field" aria-invalid={errors.signoff ? true : undefined}>
        <legend>Who must sign the trial record <span className="req">(required)</span></legend>
        <p className="hint">The record cannot be sealed until each role you tick has signed it.</p>
        {choices.map((c) => (
          <Checkbox key={c.role} label={c.label} checked={signoffs.includes(c.role)}
            onChange={(e) => setSignoffs(e.target.checked ? [...signoffs, c.role] : signoffs.filter((x) => x !== c.role))} />
        ))}
        {errors.signoff ? <p className="error" role="alert">{errors.signoff}</p> : null}
      </fieldset>
      <Textarea label="Acceptance criterion" required={false} value={criterion} maxLength={500} onChange={(e) => setCriterion(e.target.value)}
        hint="What counts as a pass. It is copied onto each trial record." />
      <div className="grid g2">
        <Select label="Instrumentation" required={false} value={instrumentation} onChange={(e) => setInstrumentation(e.target.value)}
          hint={instruments.length === 0 ? "No instrumentation listed yet. Add it under Batching lists below." : "Trials with the same instrumentation can share a set-up."}>
          <option value="">None</option>
          {instruments.map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
        <Select label="Safety template" required={false} value={template} onChange={(e) => setTemplate(e.target.value)}
          hint={safetyTemplates.length === 0 ? "No safety templates listed yet. Add them under Batching lists below." : "Trials with the same safety template can share a set-up."}>
          <option value="">None</option>
          {safetyTemplates.map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
      </div>
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{editing ? "Save changes" : "Add test"}</Button>
        {editing ? <Button onClick={onDone} disabled={busy}>Cancel</Button> : null}
      </div>
      <StatusLine>{busy ? "Saving…" : saved}</StatusLine>
    </form>
  );
}

function ListsForm({ facility }: { facility: FacilityOrg }) {
  const initial = (k: BatchingList) => facility.batching[k].join("\n");
  const [text, setText] = useState<Record<BatchingList, string>>({ calibres: initial("calibres"), instrumentation: initial("instrumentation"), safetyTemplates: initial("safetyTemplates") });
  const [alert, setAlert] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved(false); setBusy(true);
    try {
      const lines = (k: BatchingList) => text[k].split(/\r?\n/);
      await dispatch("saveBatchingLists", { calibres: lines("calibres"), instrumentation: lines("instrumentation"), safetyTemplates: lines("safetyTemplates") });
      setSaved(true);
    } catch (err) { setAlert((err as Error).message || "Something went wrong. Nothing was saved."); } finally { setBusy(false); }
  }
  const hints: Record<BatchingList, string> = {
    calibres: "The calibres you accept. Slot requests choose from this list.",
    instrumentation: "The instrumentation setups your tests use. Trials with the same one can share a set-up.",
    safetyTemplates: "The safety templates your tests use. Trials with the same one can share a set-up."
  };
  return (
    <form className="pb stack" onSubmit={save} noValidate>
      <p className="hint">One entry per line. “155mm” and “155 mm” count as the same entry, so a list cannot hold both.</p>
      {BATCHING_LISTS.map(({ key, label }) => (
        <Textarea key={key} label={`${label} (one per line)`} required={false} value={text[key]} onChange={(e) => setText({ ...text, [key]: e.target.value })} hint={hints[key]} rows={4} />
      ))}
      {facility.batching.calibres.length === 0 ? <p className="notice">{NO_CALIBRES}</p> : null}
      <Alert>{alert}</Alert>
      <div className="row"><Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Save lists</Button></div>
      <StatusLine>{busy ? "Saving…" : saved ? "Saved the lists." : ""}</StatusLine>
    </form>
  );
}

function Tests() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const facility = facilityById(db, session?.orgId)!;
  const all = useMemo(() => testsOf(db, facility.id), [db, facility.id]);
  const active = all.filter((t) => t.active);
  const removed = all.filter((t) => !t.active);
  const families = useMemo(() => Array.from(new Set([...TEST_FAMILY_SUGGESTIONS, ...all.map((t) => t.family)])).sort(), [all]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [confirm, setConfirm] = useState<FacilityTest | null>(null);
  const [removing, setRemoving] = useState(false);
  const [alert, setAlert] = useState("");
  const editing = active.find((t) => t.id === editingId) ?? null;
  const formPanel = useRef<HTMLDivElement>(null);

  async function remove() {
    if (!confirm) return;
    setRemoving(true); setAlert("");
    try {
      await dispatch("deactivateTest", { id: confirm.id });
      if (editingId === confirm.id) setEditingId(null);
      setConfirm(null);
    } catch (err) { setConfirm(null); setAlert((err as Error).message || "Something went wrong. Nothing was saved."); } finally { setRemoving(false); }
  }

  return (
    <>
      <Head eyebrow="Facility" title="Tests" sub="The tests firms can choose when they apply. Each sets its hours, standards and who must sign the trial record." />
      {active.length === 0 ? (
        <Banner tone="warn" title="Firms cannot apply yet." role="status">Define at least one test so firms can choose it.</Banner>
      ) : null}

      <Panel title={`Your tests (${active.length})`}>
        <Alert>{alert}</Alert>
        {active.length === 0 ? (
          <EmptyState title="No tests defined" action={<Button variant="primary" onClick={() => formPanel.current?.querySelector<HTMLInputElement>("input")?.focus()}>Add a test</Button>}>
            Firms cannot apply until you define at least one test. Each test sets its hours, standards and who must sign the trial record.
          </EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Active tests</caption>
              <thead><tr><th scope="col">Test</th><th scope="col">Family</th><th scope="col">Standards</th><th scope="col">Trial h</th><th scope="col">Set-up h</th><th scope="col">Signed by</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {active.map((t) => (
                  <tr key={t.id}>
                    <td><b>{t.name}</b>{t.acceptanceCriterion ? <><br /><span className="small muted">{t.acceptanceCriterion}</span></> : null}</td>
                    <td>{t.family}</td>
                    <td>{t.standards.join(", ") || "None"}</td>
                    <td>{t.trialHours}</td>
                    <td>{t.setupHours}</td>
                    <td>{t.signoffRoles.map((r) => signoffLabel(facility, r)).join(", ")}</td>
                    <td>
                      <div className="row">
                        <Button onClick={() => { setEditingId(t.id); setFormKey((k) => k + 1); }} aria-label={`Edit ${t.name}`}>Edit</Button>
                        <Button onClick={() => setConfirm(t)} aria-label={`Remove ${t.name}`}>Remove</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {removed.length > 0 ? (
          <div className="pb">
            <Disclosure summary={`Removed tests (${removed.length})`}>
              <ul>{removed.map((t) => <li key={t.id}>{t.name} <span className="small muted">({t.family}); applications that already use it keep it</span></li>)}</ul>
            </Disclosure>
          </div>
        ) : null}
      </Panel>

      <div ref={formPanel}>
        <Panel title={editing ? `Edit ${editing.name}` : "Add a test"}>
          <TestForm key={`${editing?.id ?? "new"}:${formKey}`} facility={facility} editing={editing} families={families} onDone={() => { setEditingId(null); setFormKey((k) => k + 1); }} />
        </Panel>
      </div>

      <Panel title="Batching lists">
        <ListsForm facility={facility} />
      </Panel>

      <ConfirmDialog open={!!confirm} title={confirm ? `Remove ${confirm.name}?` : ""} confirmLabel="Remove test" busyLabel="Removing…" busy={removing} danger
        onConfirm={() => void remove()} onCancel={() => setConfirm(null)}>
        <p>Firms can no longer choose this test. Applications that already use it keep it.</p>
      </ConfirmDialog>
    </>
  );
}

export default function FacilityTestsPage() {
  return (
    <Shell title="Tests" crumbs={[{ label: "Facility", href: "/facility" }, { label: "Tests" }]}>
      <RequireCap cap="facility.edit_tests">
        <Tests />
      </RequireCap>
    </Shell>
  );
}
