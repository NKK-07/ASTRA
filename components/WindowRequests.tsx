"use client";
// Slot requests on /windows/[id] (docs/plan.md 3.6, 6.5; M4-03). A firm asks for a slot and sees what counts toward its
// priority; facility staff review claimed milestones (the evidence opens through FileLink). Reads through requestsPage only.
import { useMemo, useState, type FormEvent } from "react";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import type { FileInput } from "@/lib/domain/files";
import { priorityLines, requestsPage, type ClaimRow, type RequestsPage } from "@/lib/domain/views/allocation";
import FileLink from "./FileLink";
import FilePicker from "./FilePicker";
import { Alert, Banner, Button, Checkbox, EmptyState, Panel, Select, StatusLine, Textarea } from "./ui";

const MILESTONE_WORDS = { none: "No milestone claimed", pending: "Milestone pending review", accepted: "Milestone accepted", rejected: "Milestone rejected" } as const;

function RequestForm({ page, windowId }: { page: RequestsPage; windowId: string }) {
  const db = useApp((s) => s.db)!;
  const form = page.form!;
  const [applicationId, setApplicationId] = useState(form.applications[0].applicationId);
  const app = form.applications.find((a) => a.applicationId === applicationId) ?? form.applications[0];
  const [testId, setTestId] = useState("");
  const [calibre, setCalibre] = useState("");
  const [claimed, setClaimed] = useState(false);
  const [evidence, setEvidence] = useState<FileInput[]>([]);
  const [errors, setErrors] = useState<{ test?: string; calibre?: string; evidence?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  const lines = useMemo(() => {
    const application = db.applications.find((a) => a.id === app.applicationId);
    return application ? priorityLines(db, application, page.window, form.rule, claimed, formatDate) : [];
  }, [db, app.applicationId, page.window, form.rule, claimed]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setDone("");
    const next: typeof errors = {};
    const chosenTest = testId || (app.tests.length === 1 ? app.tests[0].id : "");
    if (!chosenTest) next.test = "Choose a test.";
    if (!calibre) next.calibre = "Choose a calibre.";
    if (claimed && evidence.length === 0) next.evidence = "Add the evidence for the milestone, or untick the claim.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await dispatch("requestSlot", {
        windowId, applicationId: app.applicationId, testId: chosenTest, calibre,
        ...(claimed ? { milestone: { evidence: { file: evidence[0] } } } : {})
      });
      setDone("Your request is in the queue.");
      setTestId(""); setClaimed(false); setEvidence([]);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Request a slot">
      <form className="pb stack" onSubmit={submit} noValidate>
        {form.applications.length > 1 ? (
          <Select label="Application" required value={app.applicationId} onChange={(e) => { setApplicationId(e.target.value); setTestId(""); }}>
            {form.applications.map((a) => <option key={a.applicationId} value={a.applicationId}>{a.applicationId} · {a.productName}</option>)}
          </Select>
        ) : <p><b>{app.applicationId}</b> · {app.productName}</p>}
        <Select label="Test" required value={testId || (app.tests.length === 1 ? app.tests[0].id : "")} error={errors.test} onChange={(e) => setTestId(e.target.value)}>
          {app.tests.length === 1 ? null : <option value="">Choose a test</option>}
          {app.tests.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        {form.calibres.length === 0 ? (
          <Banner tone="warn" title="No calibres listed.">This facility has not listed its calibres yet, so a slot cannot be requested.</Banner>
        ) : (
          <Select label="Calibre" required value={calibre} error={errors.calibre} onChange={(e) => setCalibre(e.target.value)}>
            <option value="">Choose a calibre</option>
            {form.calibres.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        )}
        <Checkbox label="I claim a milestone" hint="Attach the evidence. The range accepts or rejects the claim." checked={claimed} onChange={(e) => setClaimed(e.target.checked)} />
        {claimed ? (
          <FilePicker label="Choose the milestone evidence" value={evidence} onChange={setEvidence} multiple={false} max={1} error={errors.evidence} />
        ) : null}

        <section aria-labelledby="counts-heading" className="stack">
          <h3 id="counts-heading">What counts toward your priority</h3>
          <ul>{lines.map((l) => <li key={l.key}>{l.text}</li>)}</ul>
          <p className="small muted">Under priority rule v{form.rule.version}. Points are added up when the range authority runs the allocation.</p>
        </section>

        <Alert>{alert}</Alert>
        <div className="row"><Button type="submit" variant="primary" busy={busy} busyLabel="Sending…" disabled={form.calibres.length === 0}>Request a slot</Button></div>
        <StatusLine>{busy ? "Sending…" : done}</StatusLine>
      </form>
    </Panel>
  );
}

function ClaimReview({ claim, canReview }: { claim: ClaimRow; canReview: boolean }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [alert, setAlert] = useState("");
  async function decide(accept: boolean) {
    if (busy) return;
    setAlert("");
    if (!accept && !note.trim()) { setAlert("Say why the milestone is rejected. The firm will read it."); return; }
    setBusy(accept ? "accept" : "reject");
    try {
      await dispatch("reviewMilestone", { requestId: claim.requestId, accept, note });
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(null); }
  }
  return (
    <li className="stack">
      <p>
        <b>{claim.firmName ? `${claim.firmName} · ` : ""}{claim.productName}</b> · {claim.testName} · {claim.calibre}
        <span className="small muted"> · {MILESTONE_WORDS[claim.status]}</span>
      </p>
      <p><FileLink file={claim.evidence} context={{ kind: "slot_milestone", id: claim.requestId }} /></p>
      {claim.status !== "pending" ? (
        <p className="small muted">{claim.status === "accepted" ? "Accepted" : "Rejected"}{claim.reviewedBy ? ` by ${claim.reviewedBy}` : ""}{claim.reviewNote ? `: ${claim.reviewNote}` : ""}</p>
      ) : canReview ? (
        <div className="stack">
          <Textarea label="Note" required={false} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} hint="Needed when you reject. The firm reads it." />
          <Alert>{alert}</Alert>
          <div className="row">
            <Button variant="primary" busy={busy === "accept"} busyLabel="Saving…" onClick={() => void decide(true)}>Accept milestone</Button>
            <Button variant="danger" busy={busy === "reject"} busyLabel="Saving…" onClick={() => void decide(false)}>Reject milestone</Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function WindowRequests({ windowId }: { windowId: string }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const page = useMemo(() => (db ? requestsPage(db, session, windowId, today) : null), [db, session, windowId, today]);
  if (!page) return null;
  const firm = page.viewer === "firm";

  return (
    <>
      {firm && page.accepting && page.form ? <RequestForm page={page} windowId={windowId} /> : null}
      {firm && page.accepting && page.nothingToRequest ? (
        <Panel title="Request a slot"><EmptyState title="Nothing to request.">Every test on your approved applications at this facility already has a request in this window.</EmptyState></Panel>
      ) : null}
      {firm && !page.accepting && page.notAccepting ? <p className="notice">{page.notAccepting}</p> : null}

      <Panel title={firm ? "Your slot requests" : "Slot requests"} meta={`${page.rows.length} ${page.rows.length === 1 ? "request" : "requests"}`}>
        {page.rows.length === 0 ? (
          <EmptyState title="No slot requests yet.">{firm ? "Your requests for this window appear here." : "Requests appear here as firms make them."}</EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">{firm ? "Your slot requests in this window" : "Slot requests in this window"}</caption>
              <thead>
                <tr>
                  <th scope="col">Request</th>
                  {firm ? null : <th scope="col">Firm</th>}
                  <th scope="col">Product</th>
                  <th scope="col">Test</th>
                  <th scope="col">Calibre</th>
                  <th scope="col">Milestone</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    {firm ? null : <td>{r.firmName}</td>}
                    <td>{r.productName}</td>
                    <td>{r.testName}</td>
                    <td>{r.calibre}</td>
                    <td>{MILESTONE_WORDS[r.milestone]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {page.claims.length > 0 ? (
        <Panel title={firm ? "Your milestone claims" : "Milestone evidence to review"} meta={`${page.claims.filter((c) => c.status === "pending").length} waiting`}>
          <ul className="pb stack">
            {page.claims.map((c) => <ClaimReview key={c.requestId} claim={c} canReview={page.canReview && !firm} />)}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
