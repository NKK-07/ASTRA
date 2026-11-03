"use client";
// The facility's priority rule (docs/plan.md 6.1, M4-01). Everyone at the facility can read it; the confirmed range
// authority saves new versions. A version is never edited: past allocation runs keep the version they used.
import { useMemo, useState, type FormEvent } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { RequireCap } from "@/components/Guard";
import RulePreview from "@/components/RulePreview";
import Shell from "@/components/Shell";
import { Alert, Banner, Button, Checkbox, Disclosure, Head, Input, Panel, StatusLine, Tag, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { formatDateTime } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { validateRule, type PriorityWeights } from "@/lib/core/scheduler";
import { DEFAULTS_TAG, rulePage, type RulePage, type RuleVersionRow } from "@/lib/domain/views/rule";

type FieldKey = "milestone" | "waitingMax" | "waitingDaysPerPoint" | "funded" | "firstTime" | "cap";
type Errors = Partial<Record<FieldKey, string>>;

// validateRule words its problems; match them back to the field that caused them.
const PROBLEM_FIELD: [string, FieldKey][] = [
  ["Milestone", "milestone"], ["Waiting (maximum)", "waitingMax"], ["Days per waiting point", "waitingDaysPerPoint"],
  ["Funded scheme", "funded"], ["First time", "firstTime"], ["Per-firm cap", "cap"]
];
const num = (s: string): number => (s.trim() === "" ? Number.NaN : Number(s));

function VersionLines({ row }: { row: RuleVersionRow }) {
  return <ul>{row.lines.map((l) => <li key={l}>{l}</li>)}</ul>;
}

function RuleForm({ page }: { page: RulePage }) {
  const cur = page.current.rule;
  const [f, setF] = useState({
    milestone: String(cur.weights.milestone), waitingMax: String(cur.weights.waitingMax), waitingDaysPerPoint: String(cur.weights.waitingDaysPerPoint),
    funded: String(cur.weights.funded), firstTime: String(cur.weights.firstTime), cap: cur.perFirmCap === null ? "" : String(cur.perFirmCap)
  });
  const [batching, setBatching] = useState(cur.batching);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState("");
  const [saved, setSaved] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);
  const next = cur.version + 1;

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const build = () => {
    const weights: PriorityWeights = {
      milestone: num(f.milestone), waitingMax: num(f.waitingMax), waitingDaysPerPoint: num(f.waitingDaysPerPoint),
      funded: num(f.funded), firstTime: num(f.firstTime), retest: cur.weights.retest
    };
    return { weights, perFirmCap: f.cap.trim() === "" ? null : num(f.cap), batching, note };
  };

  // The rule as typed so far, for the preview; unfinished fields are NaN and the preview says so.
  const edited = useMemo(() => {
    const b = build();
    return { version: next, weights: b.weights, perFirmCap: b.perFirmCap, batching };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, batching, next]);

  function review(e: FormEvent) {
    e.preventDefault();
    setAlert(""); setSaved("");
    const input = build();
    const errs: Errors = {};
    for (const p of validateRule({ version: next, weights: input.weights, perFirmCap: input.perFirmCap, batching })) {
      const hit = PROBLEM_FIELD.find(([prefix]) => p.startsWith(prefix));
      if (hit) errs[hit[1]] = p;
    }
    setErrors(errs);
    if (Object.keys(errs).length === 0) setConfirming(true);
  }

  async function save() {
    setBusy(true); setAlert("");
    try {
      const r = await dispatch("saveRuleVersion", build());
      setConfirming(false); setNote("");
      setSaved(`Saved rule v${r.version}. Allocation runs from now on use it; earlier runs keep the version they used.`);
    } catch (err) {
      setConfirming(false);
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={review} noValidate>
      <p className="hint">Each factor adds points to a request. The request with the most points is placed first.</p>
      <div className="grid g2">
        <Input label="Milestone accepted by the range" required inputMode="numeric" value={f.milestone} onChange={set("milestone")} error={errors.milestone}
          hint="Points when the range authority accepts the firm’s milestone evidence. 0 to 100." />
        <Input label="Funded scheme" required inputMode="numeric" value={f.funded} onChange={set("funded")} error={errors.funded}
          hint="Points when the application is under a funded scheme such as iDEX or TDF. 0 to 100." />
        <Input label="First time at this facility" required inputMode="numeric" value={f.firstTime} onChange={set("firstTime")} error={errors.firstTime}
          hint="Points when the firm has no sealed trial record here yet. 0 to 100." />
        <Input label="Waiting: most points" required inputMode="numeric" value={f.waitingMax} onChange={set("waitingMax")} error={errors.waitingMax}
          hint="The most points waiting can add. 0 to 100." />
        <Input label="Waiting: days for each point" required inputMode="numeric" value={f.waitingDaysPerPoint} onChange={set("waitingDaysPerPoint")} error={errors.waitingDaysPerPoint}
          hint="Waiting counts from approval. 1 point is added for this many days. 1 to 30." />
        <Input label="Most placements per firm in one window" required={false} inputMode="numeric" value={f.cap} onChange={set("cap")} error={errors.cap}
          hint="Leave empty for no cap. Otherwise 1 to 50." />
      </div>
      <Checkbox label="Trials that match share one set-up" checked={batching} onChange={(e) => setBatching(e.target.checked)}
        hint="Trials with the same test family, calibre, instrumentation and safety template pay for one set-up between them." />
      <Textarea label="Why you are changing it" required={false} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} rows={2}
        hint="Shown in the version history." />
      <RulePreview edited={edited} />
      <Alert>{alert}</Alert>
      <div className="row"><Button type="submit" variant="primary">Review and save as v{next}</Button></div>
      <StatusLine>{saved}</StatusLine>
      <ConfirmDialog open={confirming} title={`Save rule v${next}?`} confirmLabel={`Save rule v${next}`} busyLabel="Saving…" busy={busy}
        onConfirm={() => void save()} onCancel={() => setConfirming(false)}>
        <p>Creates rule v{next}. Past allocation runs keep the version they used.</p>
      </ConfirmDialog>
    </form>
  );
}

function RuleView() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const page = useMemo(() => rulePage(db, session), [db, session]);
  if (!page) return null;
  const { current, history } = page;

  return (
    <>
      <Head eyebrow="Facility" title="Priority rule"
        sub="How requests for a reserved window are put in order. The range authority can save a new version; earlier versions stay on record." />
      {page.pendingRangeAuthority ? (
        <Banner title="Waiting for confirmation." role="status">Your appointment as range authority is waiting for a platform admin to confirm it.</Banner>
      ) : null}

      <Panel title={`Rule in force: v${current.version}`} meta={current.isDefault ? <Tag tone="s">{DEFAULTS_TAG}</Tag> : undefined}>
        <div className="pb stack">
          <VersionLines row={current} />
          {current.rule.note ? <p className="small muted">{current.rule.note}</p> : null}
        </div>
      </Panel>

      {page.canEdit ? (
        <Panel title="Save a new version"><RuleForm key={current.version} page={page} /></Panel>
      ) : (
        <p className="notice">Only a confirmed range authority can change the rule.</p>
      )}

      <Panel title="Version history" meta={`${history.length} ${history.length === 1 ? "version" : "versions"}`}>
        <div className="tw">
          <table>
            <caption className="visually-hidden">Versions of the priority rule, newest first</caption>
            <thead><tr><th scope="col">Version</th><th scope="col">Saved</th><th scope="col">By</th><th scope="col">What it says</th></tr></thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.version}>
                  <th scope="row">v{h.version}{h.inForce ? <> <Tag tone="i">In force</Tag></> : null}{h.isDefault ? <> <Tag tone="s">{DEFAULTS_TAG}</Tag></> : null}</th>
                  <td>{formatDateTime(h.rule.createdAt)}</td>
                  <td>{h.by ?? "Set automatically when the facility registered"}</td>
                  <td>
                    <Disclosure summary={h.rule.note || "Show the weights"}><VersionLines row={h} /></Disclosure>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

export default function FacilityRulePage() {
  return (
    <Shell title="Priority rule" crumbs={[{ label: "Facility", href: "/facility" }, { label: "Priority rule" }]}>
      <RequireCap cap="facility.review">
        <RuleView />
      </RequireCap>
    </Shell>
  );
}
