"use client";
// One trial record (docs/plan.md 3.7, 6.5, M4-09): status line, then Files, Result, Sign-offs, Seal, Verification.
// Sealing: the browser builds the canonical record, the sealing service signs it, the browser checks the fingerprint it
// got back, and only then does sealRecord store the seal (the command builds the string again and compares).
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import ConfirmDialog from "./ConfirmDialog";
import FileLink from "./FileLink";
import FilePicker from "./FilePicker";
import VerdictBlock, { FileCheck } from "./VerdictBlock";
import { Alert, Banner, Button, Disclosure, EmptyState, Head, Input, Panel, Select, StatusLine, Tag, Textarea, useFocusFirstInvalid, usePageTitle } from "./ui";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { STORY_MODE } from "@/lib/client/mode";
import { storyPassportLink } from "@/lib/client/story";
import { dispatch, useApp } from "@/lib/client/store";
import { verifyWithServer } from "@/lib/client/verifyClient";
import { istDate } from "@/lib/core/dates";
import { canonicalString, recordDigest, type Seal, type VerifyResult } from "@/lib/core/seal";
import { NOT_PROVEN_LABEL, NOT_PROVEN_TEXT, buildSealedRecordFile, sealedFileName } from "@/lib/core/verdict";
import type { FileInput } from "@/lib/domain/files";
import type { Outcome, SignoffRole } from "@/lib/domain/types";
import { FILE_KIND_SUGGESTIONS, OUTCOME_LABELS, buildCanonical, recordPage } from "@/lib/domain/views/records";

const SEAL_FAILED = "Could not reach the sealing service. Nothing was sealed. Try again.";
const SEAL_OFF = "Sealing is switched off on this server because it has no SEAL_SECRET.";
const SEAL_MISMATCH = "Server and browser computed different fingerprints. Nothing was sealed.";
const OUTCOMES: Outcome[] = ["passed", "failed", "not_conducted", "partial"];

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RecordView({ recordId }: { recordId: string }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const page = useMemo(() => recordPage(db, session, recordId, today), [db, session, recordId, today]);
  usePageTitle(page ? page.record.id : "Trial record");

  if (!page) {
    return (
      <>
        <Head title="Trial record" />
        <Panel><EmptyState title="This trial record is not available to you." action={<Link href="/records" className="btn">Trial records</Link>} /></Panel>
      </>
    );
  }
  const { record: rec } = page;

  return (
    <>
      <Head
        eyebrow={<Link href="/records">Trial records</Link>}
        title={page.label}
        sub={<>{rec.names.firm} · {rec.names.facility} · {rec.names.product} · {rec.names.test} · {formatDate(rec.date)}</>}
        right={page.sealed ? <Tag tone="ok">Sealed</Tag> : <Tag tone="a">Open</Tag>}
      />
      <p className="status-line" role="status">{page.sealed && page.sealedAt ? `Sealed on ${formatDateTime(page.sealedAt)}` : page.statusLine}</p>
      <FilesPanel recordId={recordId} />
      <ResultPanel recordId={recordId} />
      <SignoffsPanel recordId={recordId} />
      <SealPanel recordId={recordId} />
      {page.sealed ? <VerifyPanel recordId={recordId} /> : null}
      {page.sealed && (page.canManagePassport || page.passportPublishedAt) ? <PassportPanel recordId={recordId} /> : null}
    </>
  );
}

// ---------- files ----------

function usePage(recordId: string) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  return useMemo(() => recordPage(db, session, recordId, today)!, [db, session, recordId, today]);
}

function FilesPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const rec = page.record;
  const [picked, setPicked] = useState<FileInput[]>([]);
  const [kinds, setKinds] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");

  async function add() {
    setAlert(""); setDone("");
    if (picked.length === 0) { setError("Choose at least one file."); return; }
    if (picked.some((f) => !(kinds[f.sha256] ?? "").trim())) { setError("Say what kind of file each one is, for example Photo or Report."); return; }
    setError(null); setBusy(true);
    try {
      await dispatch("addRecordFiles", { recordId, files: picked.map((f) => ({ file: f, kind: kinds[f.sha256].trim() })) });
      setPicked([]); setKinds({});
      setDone("Files added.");
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  return (
    <Panel title="Files" meta={`${rec.files.length} ${rec.files.length === 1 ? "file" : "files"}`}>
      <div className="pb stack">
        {rec.files.length === 0 ? (
          <p className="muted">No files yet. Add the instrument data, photos or reports that belong to this trial.</p>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Files on this record</caption>
              <thead><tr><th scope="col">File</th><th scope="col">Kind</th><th scope="col">Added by</th></tr></thead>
              <tbody>
                {rec.files.map((f) => (
                  <tr key={f.file.sha256}>
                    <th scope="row"><FileLink file={f.file} context={{ kind: "trial_record", id: rec.id }} /></th>
                    <td>{f.kind}</td>
                    <td>{f.addedBy.name}, {f.side === "firm" ? "firm" : "facility"} · {formatDateTime(f.addedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page.canAddFiles ? (
          <div className="stack">
            <datalist id="record-file-kinds">{FILE_KIND_SUGGESTIONS.map((k) => <option key={k} value={k} />)}</datalist>
            <FilePicker value={picked} onChange={setPicked} label="Choose files" error={error}
              renderRow={(f) => (
                <Input label="What kind of file is this?" required list="record-file-kinds" maxLength={60} value={kinds[f.sha256] ?? ""}
                  onChange={(e) => setKinds({ ...kinds, [f.sha256]: e.target.value })} />
              )} />
            <Alert>{alert}</Alert>
            <div className="row"><Button variant="primary" busy={busy} busyLabel="Saving…" onClick={() => void add()}>Add files to the record</Button></div>
            <StatusLine>{busy ? "Saving…" : done}</StatusLine>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

// ---------- result ----------

function ResultPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const rec = page.record;
  const [outcome, setOutcome] = useState<string>(rec.result?.outcome ?? "");
  const [remarks, setRemarks] = useState(rec.result?.remarks ?? "");
  const [reason, setReason] = useState(rec.result?.notConductedReason ?? "");
  const [errors, setErrors] = useState<{ outcome?: string; reason?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const ref = useFocusFirstInvalid(errors);

  async function save(e: FormEvent) {
    e.preventDefault();
    setAlert(""); setDone("");
    const errs: typeof errors = {};
    if (!outcome) errs.outcome = "Choose an outcome.";
    if (outcome === "not_conducted" && reason.trim().length < 3) errs.reason = "Say why the trial was not conducted.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await dispatch("enterResult", { recordId, outcome: outcome as Outcome, remarks, ...(outcome === "not_conducted" ? { notConductedReason: reason } : {}) });
      setDone("Result saved.");
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  return (
    <Panel title="Result">
      <div className="pb stack">
        <p className="small muted">Observed result against the facility&rsquo;s criterion. This is not a certificate.</p>
        <p><b>Criterion:</b> {rec.acceptanceCriterion ?? "None recorded"}</p>
        {page.dateInFuture ? <Banner tone="warn" title="Check the date." role="status">Trial date {formatDate(rec.date)} is in the future.</Banner> : null}
        {page.canEnterResult ? (
          <form ref={ref} className="stack" onSubmit={save} noValidate>
            <Select label="Outcome" required value={outcome} onChange={(e) => setOutcome(e.target.value)} error={errors.outcome}>
              <option value="">Choose an outcome</option>
              {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </Select>
            {outcome === "not_conducted" ? (
              <Textarea label="Why the trial was not conducted" required rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} />
            ) : null}
            <Textarea label="Remarks" required={false} rows={3} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            <Alert>{alert}</Alert>
            <div className="row"><Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{rec.result ? "Update result" : "Save result"}</Button></div>
            <StatusLine>{busy ? "Saving…" : done}</StatusLine>
          </form>
        ) : rec.result ? (
          <dl className="kv">
            <dt>Outcome</dt><dd>{OUTCOME_LABELS[rec.result.outcome]}</dd>
            {rec.result.notConductedReason ? <><dt>Reason not conducted</dt><dd>{rec.result.notConductedReason}</dd></> : null}
            {rec.result.remarks ? <><dt>Remarks</dt><dd>{rec.result.remarks}</dd></> : null}
            <dt>Entered by</dt><dd>{rec.result.enteredBy.name}, {formatDateTime(rec.result.at)}</dd>
          </dl>
        ) : (
          <p className="muted">No result has been entered yet.</p>
        )}
        {page.canEnterResult && rec.result ? <p className="small muted">Entered by {rec.result.enteredBy.name}, {formatDateTime(rec.result.at)}. You can change it until the record is sealed.</p> : null}
      </div>
    </Panel>
  );
}

// ---------- sign-offs ----------

function SignoffsPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const [role, setSigning] = useState<{ role: SignoffRole; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState("");
  const [done, setDone] = useState("");

  async function sign() {
    if (!role) return;
    setBusy(true); setAlert(""); setDone("");
    try {
      await dispatch("signRecord", { recordId, role: role.role });
      setDone(`Signed as ${role.label}.`);
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); setSigning(null); }
  }

  return (
    <Panel title="Sign-offs" meta={`${page.signoffs.filter((s) => s.signed).length} of ${page.signoffs.length}`}>
      <div className="pb stack">
        {page.signoffs.length === 0 ? <p className="muted">This test needs no sign-offs.</p> : (
          <ul className="plain-list">
            {page.signoffs.map((s) => (
              <li key={s.role} className="row">
                {s.signed ? <span>Signed by {s.signed.name} ({s.label}) at {formatDateTime(s.signed.at)}</span> : null}
                {!s.signed && s.canSign ? <Button variant="primary" onClick={() => setSigning({ role: s.role, label: s.label })}>Sign as {s.label}</Button> : null}
                {!s.signed && !s.canSign ? <span className="muted">{s.waitingText}</span> : null}
              </li>
            ))}
          </ul>
        )}
        <Alert>{alert}</Alert>
        <StatusLine>{busy ? "Signing…" : done}</StatusLine>
      </div>
      <ConfirmDialog open={!!role} title={`Sign as ${role?.label ?? ""}?`} confirmLabel="Sign" busyLabel="Signing…" busy={busy}
        onConfirm={() => void sign()} onCancel={() => setSigning(null)}>
        <p>Your name, organisation and the time are written on the record. You cannot undo a sign-off.</p>
      </ConfirmDialog>
    </Panel>
  );
}

// ---------- seal ----------

function SealPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const [dev, setDev] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    if (!page.canSeal) return;
    let live = true;
    fetch("/api/v1/key").then((r) => r.json()).then((k: { keys?: { dev?: boolean }[] }) => { if (live) setDev(!!k.keys?.some((x) => x.dev)); }).catch(() => undefined);
    return () => { live = false; };
  }, [page.canSeal]);

  async function seal() {
    setBusy(true); setAlert(""); setDone("");
    try {
      const state = useApp.getState();
      const fresh = recordPage(state.db!, state.session, recordId, istDate(new Date().toISOString()));
      if (!fresh) throw new Error("This trial record is not available to you.");
      const canonical = buildCanonical(fresh.record, state.db!.meta.instanceId);
      let res: Response;
      try {
        res = await fetch("/api/v1/seal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ record: canonical }) });
      } catch { throw new Error(SEAL_FAILED); }
      if (res.status === 503) throw new Error(SEAL_OFF);
      if (!res.ok) throw new Error(SEAL_FAILED);
      let sealed: Seal;
      try { sealed = (await res.json()) as Seal; } catch { throw new Error(SEAL_FAILED); }
      if (!sealed || sealed.digest !== (await recordDigest(canonical))) throw new Error(SEAL_MISMATCH);
      await dispatch("sealRecord", { recordId, canonical: canonicalString(canonical), seal: sealed });
      setDone("Sealed.");
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was sealed.");
    } finally { setBusy(false); }
  }

  return (
    <Panel title="Seal">
      <div className="pb stack">
        {page.sealed ? (
          <p>Sealed on {page.sealedAt ? formatDateTime(page.sealedAt) : ""}. A sealed record cannot change.</p>
        ) : (
          <>
            <div>
              <h3 className="small-title">Ready to seal</h3>
              <ul className="plain-list">
                {page.ready.map((r) => <li key={r.key}>{r.ok ? "Done" : "Not yet"}: {r.label}</li>)}
              </ul>
            </div>
            {page.canSeal && dev ? (
              <Banner tone="warn" title="Development key." role="status">Anyone can forge a seal made with it. A real SEAL_SECRET on the server is needed for seals that mean something.</Banner>
            ) : null}
            {page.canSeal ? (
              <div className="row">
                <Button variant="primary" disabled={!page.readyToSeal} busy={busy} busyLabel="Sealing…" onClick={() => void seal()}>Seal this record</Button>
              </div>
            ) : <p className="muted">A person with the seal permission at {page.record.names.facility} seals the record once it is ready.</p>}
            <Alert>{alert}</Alert>
            <StatusLine>{busy ? "Sealing…" : done}</StatusLine>
          </>
        )}
        <p className="small muted" style={{ fontSize: 13 }}><b>{NOT_PROVEN_LABEL}</b> {NOT_PROVEN_TEXT}</p>
      </div>
    </Panel>
  );
}

// ---------- verification ----------

type Shown =
  | { kind: "none" }
  | { kind: "verdict"; result: VerifyResult; tampered: boolean }
  | { kind: "failed"; message: string };

function VerifyPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const db = useApp((s) => s.db)!;
  const rec = page.record;
  const seal = rec.seal as Seal;
  const canonical = useMemo(() => buildCanonical(rec, db.meta.instanceId), [rec, db.meta.instanceId]);
  const [busy, setBusy] = useState<"verify" | "tamper" | null>(null);
  const [shown, setShown] = useState<Shown>({ kind: "none" });

  async function verify(tampered: boolean) {
    setBusy(tampered ? "tamper" : "verify"); setShown({ kind: "none" });
    let record = canonical;
    if (tampered) {
      const first = record.files[0];
      const name = first ? (first.name[0] === "x" ? "y" : "x") + first.name.slice(1) : "x";
      record = { ...record, files: record.files.map((f, i) => (i === 0 ? { ...f, name } : f)) };
    }
    const out = await verifyWithServer({ record, seal });
    if (out.kind === "not_checked") setShown({ kind: "failed", message: out.message });
    else {
      setShown({ kind: "verdict", result: out.result, tampered });
      if (!tampered) dispatch("recordVerification", { recordId, status: out.result.status }).catch(() => undefined);
    }
    setBusy(null);
  }

  const fileRows = rec.files.map((f) => ({ name: f.file.name, size: f.file.size, sha256: f.file.sha256, kind: f.kind, addedBy: f.addedBy.name, addedAt: f.addedAt }));

  return (
    <Panel title="Verification">
      <div className="pb stack">
        <div className="row">
          <Button variant="primary" busy={busy === "verify"} busyLabel="Verifying…" disabled={busy !== null} onClick={() => void verify(false)}>Verify integrity</Button>
          <Button busy={busy === "tamper"} busyLabel="Verifying…" disabled={busy !== null} onClick={() => void verify(true)}>Test with a tampered copy</Button>
          <Button onClick={() => download(sealedFileName(rec.id, db.meta.instanceId), JSON.stringify(buildSealedRecordFile(canonical, seal), null, 2))}>
            Download sealed record to share with a QA body or buyer
          </Button>
        </div>
        <StatusLine>{busy ? "Verifying…" : ""}</StatusLine>
        {shown.kind === "failed" ? <Alert>{shown.message}</Alert> : null}
        {shown.kind === "verdict" ? (
          <>
            {shown.tampered ? <p className="small muted">This is a copy with one character of the first file name changed. It should read Tampered.</p> : null}
            <VerdictBlock result={shown.result} focusOnShow />
          </>
        ) : null}
        <FileCheck files={fileRows} />
        <Disclosure summary="Technical details">
          <dl className="kv">
            <dt>Fingerprint of the record</dt><dd className="mono">{seal.digest}</dd>
            <dt>Key ID</dt><dd className="mono">{seal.keyId}</dd>
            <dt>Payload version</dt><dd>{seal.payloadVersion}</dd>
            <dt>Algorithm</dt><dd>{seal.alg}</dd>
            <dt>Signed at</dt><dd>{formatDateTime(seal.signedAt)}</dd>
          </dl>
        </Disclosure>
      </div>
    </Panel>
  );
}

// ---------- Trial Passport ----------

function PassportPanel({ recordId }: { recordId: string }) {
  const page = usePage(recordId);
  const [confirm, setConfirm] = useState<"publish" | "withdraw" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const publishedAt = page.passportPublishedAt;

  useEffect(() => {
    if (!publishedAt) { setQr(null); return; }
    const plain = `${window.location.origin}/passport/${encodeURIComponent(recordId)}`;
    let live = true;
    // In story mode the record lives only in this browser, so the sealed record rides in the link itself.
    const db = useApp.getState().db;
    const made = STORY_MODE && db ? storyPassportLink(db, recordId, window.location.origin) : Promise.resolve(plain);
    made.then((link) => {
      const l = link ?? plain;
      if (live) setUrl(l);
      return QRCode.toDataURL(l, { margin: 2, width: STORY_MODE ? 520 : 336, errorCorrectionLevel: STORY_MODE ? "L" : "M" });
    }).then((d) => { if (live) setQr(d); }).catch(() => { if (live) setQr(null); });
    return () => { live = false; };
  }, [publishedAt, recordId]);

  async function run(kind: "publish" | "withdraw") {
    setBusy(true); setError(null);
    try { await dispatch(kind === "publish" ? "publishPassport" : "withdrawPassport", { recordId }); setConfirm(null); }
    catch (e) { setError(e instanceof Error ? e.message : "That did not work. Nothing was changed."); }
    finally { setBusy(false); }
  }

  return (
    <Panel title="Trial Passport" meta={publishedAt ? "Published" : "Private"}>
      <div className="pb stack">
        {publishedAt ? (
          <div className={`passport-qr${STORY_MODE ? " big" : ""}`}>
            {qr ? <img src={qr} alt={`QR code for the Trial Passport at ${url}`} /> : <span className="muted">Making the QR code…</span>}
            <div className="stack">
              <p>Published on {formatDateTime(publishedAt)}. Anyone who scans this code, a buyer, a QA body or a prime contractor, sees the sealed record and checks its seal without an account.</p>
              <p className="mono small passport-url">{STORY_MODE ? `${url.split("#")[0]}#…` : url}</p>
              <div className="row">
                {STORY_MODE ? <a className="btn p" href={url}>Open the passport</a> : <Link className="btn p" href={`/passport/${encodeURIComponent(recordId)}`}>Open the passport</Link>}
                {page.canManagePassport ? <Button onClick={() => setConfirm("withdraw")}>Withdraw</Button> : null}
              </div>
            </div>
          </div>
        ) : (
          <>
            <p>Publish this sealed record as a Trial Passport so a buyer can check it in seconds. You decide; nothing is public until you publish.</p>
            <div className="row"><Button variant="primary" onClick={() => setConfirm("publish")}>Publish Trial Passport</Button></div>
          </>
        )}
        {error ? <Alert>{error}</Alert> : null}
      </div>
      <ConfirmDialog
        open={confirm === "publish"} title="Publish this Trial Passport?" confirmLabel="Publish" busy={busy} busyLabel="Publishing…"
        onConfirm={() => void run("publish")} onCancel={() => setConfirm(null)}
      >
        <p>Anyone with the link will see the sealed record: product, test range, test, date, outcome, remarks, sign-offs with names, and file names with their fingerprints. The files themselves stay private. You can withdraw it later; copies already downloaded will still verify.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "withdraw"} title="Withdraw this Trial Passport?" confirmLabel="Withdraw" busy={busy} busyLabel="Withdrawing…" danger
        onConfirm={() => void run("withdraw")} onCancel={() => setConfirm(null)}
      >
        <p>The public link stops working. Copies already downloaded still verify.</p>
      </ConfirmDialog>
    </Panel>
  );
}

export default RecordView;
