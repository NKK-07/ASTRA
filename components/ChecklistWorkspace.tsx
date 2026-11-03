"use client";
// The whole checklist page for the layer a person owns (docs/plan.md M2-12): status and publishing, the editor, a
// preview as a firm over the DRAFT, definition files (export, import into the draft) and the print view. The platform
// admin's page (/admin/checklist) and a facility's page (/facility/checklist) are this component with different headings.
// It is an addition to the plan's component list so the two pages do not repeat ~300 lines.
import { useMemo, useState, type ReactNode } from "react";
import { buildDefinitionBlob, prepareImport, storeTemplates, type PreparedImport } from "@/lib/client/definition";
import { downloadBlob } from "@/lib/client/files";
import { formatDateTime } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import type { ConditionFacts } from "@/lib/core/condition";
import { FIRM_TYPES, SCHEMES, TEST_FAMILY_SUGGESTIONS, type FirmType, type SchemeId } from "@/lib/core/reference";
import type { Db } from "@/lib/domain/types";
import {
  AUDIENCE_BODY, AUDIENCE_NOTE, checklistModel, conditionLabels, definitionFileName, exportDefinition, mergedPublished, previewMerge, type ChecklistModel
} from "@/lib/domain/views/checklist";
import ChecklistEditor from "./ChecklistEditor";
import ChecklistView from "./ChecklistView";
import ConfirmDialog from "./ConfirmDialog";
import FileButton from "./FileButton";
import { Alert, Banner, Button, Checkbox, Head, Input, Panel, Select, StatusLine, Tag } from "./ui";

type Tri = "yes" | "no" | "unset";
const toBool = (t: Tri): boolean | undefined => (t === "yes" ? true : t === "no" ? false : undefined);

function TriToggle({ legend, value, onChange }: { legend: string; value: Tri; onChange: (v: Tri) => void }) {
  return (
    <fieldset className="field tri">
      <legend>{legend}</legend>
      <div className="row">
        {([["yes", "Yes"], ["no", "No"], ["unset", "Not chosen"]] as [Tri, string][]).map(([v, label]) => (
          <label key={v} className="cbx"><input type="radio" name={`tri-${legend}`} checked={value === v} onChange={() => onChange(v)} /><span>{label}</span></label>
        ))}
      </div>
    </fieldset>
  );
}

interface Toggles { funded: Tri; energetic: Tri; first: Tri; families: string[]; answers: Record<string, Tri>; scheme: string; firmType: string; category: string }
const NO_TOGGLES: Toggles = { funded: "unset", energetic: "unset", first: "unset", families: [], answers: {}, scheme: "", firmType: "", category: "" };

function factsOf(t: Toggles): ConditionFacts {
  const answers: Record<string, boolean> = {};
  for (const [qid, v] of Object.entries(t.answers)) if (v !== "unset") answers[qid] = v === "yes";
  return {
    ...(toBool(t.funded) !== undefined ? { fundedScheme: toBool(t.funded) } : {}),
    ...(toBool(t.energetic) !== undefined ? { energeticItem: toBool(t.energetic) } : {}),
    ...(toBool(t.first) !== undefined ? { firstTimeHere: toBool(t.first) } : {}),
    ...(t.families.length ? { testFamilies: t.families } : {}),
    ...(t.scheme ? { scheme: t.scheme as SchemeId } : {}), ...(t.firmType ? { firmType: t.firmType as FirmType } : {}),
    ...(t.category.trim() ? { productCategory: t.category.trim() } : {}),
    ...(Object.keys(answers).length ? { answers } : {})
  };
}

function PreviewPanel({ db, model, labels }: { db: Db; model: ChecklistModel; labels: ReturnType<typeof conditionLabels> }) {
  const [t, setT] = useState<Toggles>(NO_TOGGLES);
  const layer = db.checklistLayers.find((l) => l.id === model.layerId)!;
  const facts = useMemo(() => factsOf(t), [t]);
  const merged = useMemo(() => previewMerge(db, layer, facts), [db, layer, facts]);
  const questions = model.questions.filter((q) => !q.retired);
  const families = model.kind === "platform" ? TEST_FAMILY_SUGGESTIONS : model.families;
  const roleLabel = (r: string) => model.roleChoices.find((c) => c.role === r)?.label ?? r;

  return (
    <Panel title="Preview as a firm" meta="Shows your draft, not what firms see now">
      <div className="pb stack">
        <p className="hint">Choose facts about an imaginary application. The list below shows what that firm would be asked for, and which lines do not apply to it. Nothing here is saved.</p>
        <div className="grid g3">
          <TriToggle legend="Funded scheme?" value={t.funded} onChange={(funded) => setT({ ...t, funded })} />
          <TriToggle legend="Energetic item?" value={t.energetic} onChange={(energetic) => setT({ ...t, energetic })} />
          <TriToggle legend="First trial at this facility?" value={t.first} onChange={(first) => setT({ ...t, first })} />
        </div>
        <fieldset className="field">
          <legend>Test family</legend>
          {families.length > 0 ? (
            <div className="row">
              {families.map((f) => (
                <Checkbox key={f} label={f} checked={t.families.includes(f)} onChange={(e) => setT({ ...t, families: e.target.checked ? [...t.families, f] : t.families.filter((x) => x !== f) })} />
              ))}
            </div>
          ) : <p className="small muted">No tests defined yet, so there are no families to choose.</p>}
        </fieldset>
        {questions.length > 0 ? (
          <div className="grid g3">
            {questions.map((q) => (
              <TriToggle key={q.qid} legend={q.text} value={t.answers[q.qid] ?? "unset"} onChange={(v) => setT({ ...t, answers: { ...t.answers, [q.qid]: v } })} />
            ))}
          </div>
        ) : null}
        <details className="disclosure">
          <summary>More facts (scheme, firm type, product category)</summary>
          <div className="disclosure-body grid g3">
            <Select label="Scheme" required={false} value={t.scheme} onChange={(e) => setT({ ...t, scheme: e.target.value })}>
              <option value="">Not chosen</option>
              {Object.entries(SCHEMES).map(([id, s]) => <option key={id} value={id}>{s.name}</option>)}
            </Select>
            <Select label="Firm type" required={false} value={t.firmType} onChange={(e) => setT({ ...t, firmType: e.target.value })}>
              <option value="">Not chosen</option>
              {FIRM_TYPES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </Select>
            <Input label="Product category" required={false} value={t.category} maxLength={80} onChange={(e) => setT({ ...t, category: e.target.value })} />
          </div>
        </details>
        <div><Button variant="ghost" onClick={() => setT(NO_TOGGLES)}>Reset the facts</Button></div>
      </div>
      <ChecklistView lines={merged.lines} facts={facts} labels={labels} draftKinds={merged.draftKinds} roleLabel={roleLabel}
        empty={<p className="muted">Nothing is needed from firms with this draft. Add a line above, or publish platform lines.</p>} />
    </Panel>
  );
}

export interface ChecklistWorkspaceProps {
  eyebrow: string;
  title: string;
  sub: ReactNode;
}

export default function ChecklistWorkspace({ eyebrow, title, sub }: ChecklistWorkspaceProps) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const model = useMemo(() => checklistModel(db, session), [db, session]);
  const labels = useMemo(() => conditionLabels(db, model?.layerId ?? null), [db, model?.layerId]);

  const [alert, setAlert] = useState("");
  const [status, setStatus] = useState("");
  const [confirm, setConfirm] = useState<null | "publish" | "discard" | "import">(null);
  const [busy, setBusy] = useState(false);
  const [prepared, setPrepared] = useState<{ name: string; data: PreparedImport } | null>(null);
  const [tick, setTick] = useState(false);
  const [reading, setReading] = useState(false);

  if (!model) return <Head title={title} sub="This organisation has no checklist." />;

  const next = model.version + 1;
  const printLines = previewMerge(db, db.checklistLayers.find((l) => l.id === model.layerId)!, {});
  const roleLabel = (r: string) => model.roleChoices.find((c) => c.role === r)?.label ?? r;
  const platform = model.kind === "platform";
  const readOnlyLines = model.facilityId ? mergedPublished(db, model.facilityId, {}) : [];

  async function run(label: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setAlert(""); setStatus(label);
    try { setStatus(await action()); } catch (e) { setStatus(""); setAlert((e as Error).message || "Something went wrong. Nothing was changed."); } finally { setBusy(false); }
  }

  const publish = () => run("Publishing…", async () => {
    const r = await dispatch("publishChecklist", undefined);
    return `Published version ${r.version}. ${platform ? "Firms applying to any facility from now see it" : "Firms applying from now see it"}; existing applications keep their version.`;
  }).finally(() => setConfirm(null));
  const discard = () => run("Discarding…", async () => {
    await dispatch("discardChecklistDraft", undefined);
    return model.version ? `Discarded the unpublished changes. The draft is version ${model.version} again.` : "Discarded the draft.";
  }).finally(() => setConfirm(null));
  const exportFile = () => run("Preparing the file…", async () => {
    const def = exportDefinition(db, session, new Date().toISOString());
    const blob = await buildDefinitionBlob(def);
    downloadBlob(blob, definitionFileName(model));
    return `Downloaded the draft as ${definitionFileName(model)}. It contains no accounts or other firms’ data.`;
  });
  async function choose(files: File[]) {
    const f = files[0];
    if (!f || reading) return;
    setReading(true); setAlert(""); setStatus("Checking the file…"); setPrepared(null); setTick(false);
    try {
      const data = await prepareImport(f);
      setPrepared({ name: f.name, data });
      setStatus("");
    } catch (e) { setStatus(""); setAlert((e as Error).message || "This file could not be read."); } finally { setReading(false); }
  }
  const importNow = () => run("Loading…", async () => {
    const p = prepared!.data;
    await storeTemplates(p);
    const r = await dispatch("importChecklistDraft", { definition: p.definition, unclassified: tick });
    setPrepared(null); setTick(false);
    return `Loaded ${r.lines} ${r.lines === 1 ? "line" : "lines"} into the draft. Review them, then publish. Nothing has been published.`;
  }).finally(() => setConfirm(null));

  const change = model.summary;
  const needTick = (prepared?.data.templates ?? 0) > 0;

  return (
    <>
      <div className="noprint">
        <Head eyebrow={eyebrow} title={title} sub={sub} right={<Button onClick={() => window.print()}>Print checklist</Button>} />
      </div>
      <Banner tone="info" title="AstraTest defaults, not SOP." className="noprint">{AUDIENCE_BODY}</Banner>

      <Panel title="Published versions" className="noprint" meta={model.version ? `Version ${model.version}` : "Nothing published yet"}>
        <div className="pb stack">
          {model.version ? (
            <p><Tag tone="ok">Published version {model.version}</Tag> {formatDateTime(model.publishedAt!)} by {model.publishedByName}. {platform ? "Every facility’s list includes these lines." : "Firms applying now see this version."}</p>
          ) : (
            <p><Tag>Nothing published yet</Tag> {platform ? "Firms see no platform lines." : "Firms see only the platform defaults until you publish."}</p>
          )}
          {model.hasUnpublishedChanges ? (
            <Banner tone="warn" title="Unpublished changes:" role="status">
              {model.version ? `firms still see version ${model.version}.` : "firms do not see this draft yet."}
              {" "}{change.added} added, {change.changed} changed, {change.removed} removed.
            </Banner>
          ) : model.version ? <p className="small muted">The draft matches version {model.version}.</p> : null}
          {model.canEdit ? (
            <>
              <Alert>{alert}</Alert>
              <div className="row">
                <Button variant="primary" onClick={() => setConfirm("publish")} disabled={busy || !model.hasUnpublishedChanges && model.version > 0}
                  aria-describedby="publish-note">Publish version {next}</Button>
                <Button onClick={() => setConfirm("discard")} disabled={busy || !model.hasUnpublishedChanges}>Discard draft</Button>
              </div>
              <p id="publish-note" className="small muted">
                {!model.hasUnpublishedChanges && model.version > 0 ? "Nothing to publish: the draft matches the published version." : "Firms see a draft only after you publish it."}
              </p>
              <StatusLine>{status}</StatusLine>
            </>
          ) : <StatusLine>{status}</StatusLine>}
        </div>
      </Panel>

      {model.canEdit ? (
        <div className="noprint"><ChecklistEditor model={model} labels={labels} /></div>
      ) : (
        <Panel title="The checklist firms see now" className="noprint">
          <Banner tone="info" title="You can read this checklist." role="note">The facility owner and operators edit and publish it.</Banner>
          <ChecklistView lines={readOnlyLines} facts={{}} labels={labels} mode="definition" roleLabel={roleLabel}
            empty={<p className="muted">Nothing is needed from firms yet.</p>} />
        </Panel>
      )}

      {model.canEdit ? <div className="noprint"><PreviewPanel db={db} model={model} labels={labels} /></div> : null}

      {model.canEdit ? (
        <Panel title="Definition file" className="noprint">
          <div className="pb stack">
            <p className="hint">The draft as one file you can keep outside this browser, send to another facility or load into a draft here. It holds the lines, questions and template files only: no accounts, firms or applications. Loading a file only fills the draft; it never publishes.</p>
            <div className="row">
              <Button onClick={() => void exportFile()} disabled={busy}>Export definition</Button>
            </div>
            <FileButton label="Import into draft" accept=".json,application/json" hint="Choose a definition file (.json). It is checked first; nothing changes until you confirm." onFiles={(f) => void choose(f)} busy={reading} busyLabel="Checking…" disabled={busy} />
            {prepared ? (
              <div className="stack" role="status">
                <p><b>{prepared.name}</b>: {prepared.data.lines} {prepared.data.lines === 1 ? "line" : "lines"}, {prepared.data.questions} {prepared.data.questions === 1 ? "question" : "questions"}, {prepared.data.templates} template {prepared.data.templates === 1 ? "file" : "files"}. The fingerprints of its template files match.</p>
                {needTick ? <Checkbox label="This file is unclassified" checked={tick} onChange={(e) => setTick(e.target.checked)} hint="The template files in it are stored in this browser. Do not load classified material." /> : null}
                <div className="row">
                  <Button variant="primary" onClick={() => setConfirm("import")} disabled={busy || (needTick && !tick)}>Load into draft</Button>
                  <Button variant="ghost" onClick={() => { setPrepared(null); setTick(false); }}>Cancel</Button>
                </div>
              </div>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {/* The printed page: header and every line of the draft merged with the platform defaults, whatever the facts. */}
      <section className="print-only" aria-label="Printed checklist">
        <h1 className="h1">{title}</h1>
        <p>{model.label}{model.version ? ` · published version ${model.version} (${formatDateTime(model.publishedAt!)})` : " · not published yet"}{model.hasUnpublishedChanges ? " · this print includes unpublished changes" : ""}</p>
        <p className="small">Printed on {formatDateTime(new Date().toISOString())}. {AUDIENCE_NOTE}</p>
        <ChecklistView lines={printLines.lines} facts={{}} labels={labels} mode="definition" draftKinds={printLines.draftKinds} roleLabel={roleLabel}
          empty={<p>No lines yet.</p>} />
      </section>

      <ConfirmDialog open={confirm === "publish"} title={`Publish version ${next}?`} confirmLabel={`Publish version ${next}`} busyLabel="Publishing…" busy={busy}
        onConfirm={() => void publish()} onCancel={() => setConfirm(null)}>
        <p>{platform ? `Firms applying to any facility from now will see version ${next} of the platform lines.` : `Firms applying from now will see version ${next}.`} Applications already submitted keep their version.</p>
        <div>
          <p><b>What changes</b>: {change.added} added, {change.changed} changed, {change.removed} removed{change.questionsAdded + change.questionsChanged ? `, ${change.questionsAdded + change.questionsChanged} question changes` : ""}{change.overridesChanged ? `, ${change.overridesChanged} changes to platform lines` : ""}.</p>
          <ChangeList label="Added" names={change.names.added} />
          <ChangeList label="Changed" names={change.names.changed} />
          <ChangeList label="Removed" names={change.names.removed} />
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "discard"} title="Discard the unpublished changes?" confirmLabel="Discard draft" busyLabel="Discarding…" busy={busy} danger
        onConfirm={() => void discard()} onCancel={() => setConfirm(null)}>
        <p>{model.version ? `The draft goes back to version ${model.version}.` : "The draft is emptied."} Firms are not affected.</p>
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "import"} title="Replace the lines in your draft?" confirmLabel="Load into draft" busyLabel="Loading…" busy={busy}
        onConfirm={() => void importNow()} onCancel={() => setConfirm(null)}>
        <p>The lines and changes in your draft are replaced by the {prepared?.data.lines ?? 0} lines in the file. Your questions are kept. Nothing is published, and “Discard draft” brings back the published version.</p>
      </ConfirmDialog>
    </>
  );
}

function ChangeList({ label, names }: { label: string; names: string[] }) {
  if (names.length === 0) return null;
  const shown = names.slice(0, 8);
  return <p className="small"><b>{label}:</b> {shown.join(", ")}{names.length > shown.length ? ` and ${names.length - shown.length} more` : ""}</p>;
}
