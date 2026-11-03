"use client";
// Public verify page (docs/plan.md 6.1, M4-10). Readable signed out. Upload a sealed record file, send it to
// POST /api/v1/verify and show the verdict. Every failure (damaged file, wrong format, service unreachable) is shown as
// "Nothing was checked" and never as a verdict. Signed in, it also lists the sealed records the person can see.
import Link from "next/link";
import { useMemo, useState } from "react";
import FileButton from "@/components/FileButton";
import { Alert, EmptyState, Head, LoadingScreen, Panel, StatusLine, usePageTitle } from "@/components/ui";
import VerdictBlock, { FileCheck } from "@/components/VerdictBlock";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { verifyWithServer } from "@/lib/client/verifyClient";
import { OUTCOME_LABELS, parseSealedRecordFile, type SealedRecordFile } from "@/lib/core/verdict";
import type { VerifyResult } from "@/lib/core/seal";
import { sessionView } from "@/lib/domain/views/session";
import { visibleSealedRecords } from "@/lib/domain/views/sealedRecords";

type Step =
  | { kind: "idle" }
  | { kind: "checking"; name: string }
  | { kind: "failed"; message: string }
  | { kind: "verdict"; file: SealedRecordFile; result: VerifyResult };

/** Every failure says nothing was checked, so it cannot be read as a verdict. */
const notChecked = (m: string) => (m.includes("Nothing was checked") ? m : `${m} Nothing was checked.`);

const MAX_BYTES = 5 * 1024 * 1024;

function SealedList() {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const rows = useMemo(() => (db ? visibleSealedRecords(db, session) : []), [db, session]);
  return (
    <Panel title="Sealed records you can see" meta={rows.length ? `${rows.length}` : undefined}>
      {rows.length === 0 ? (
        <EmptyState title="No sealed records visible to you yet.">A record appears here after it is sealed.</EmptyState>
      ) : (
        <div className="tw verify-list">
          <table>
            <caption className="visually-hidden">Sealed records you can see</caption>
            <thead>
              <tr><th scope="col">Record</th><th scope="col">Firm and facility</th><th scope="col">Test</th><th scope="col">Date</th><th scope="col">Outcome</th><th scope="col">Sealed</th><th scope="col"><span className="visually-hidden">Action</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="mono">{r.label}</th>
                  <td>{r.firm}<div className="m">{r.facility}</div></td>
                  <td>{r.test}<div className="m">{r.product}</div></td>
                  <td className="num">{formatDate(r.date)}</td>
                  <td>{r.outcome ? OUTCOME_LABELS[r.outcome] : ""}</td>
                  <td className="num">{formatDateTime(r.sealedAt)}</td>
                  <td><Link className="btn" href={`/records/${r.id}`} aria-label={`Verify ${r.id}`}>Verify</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default function VerifyPage() {
  usePageTitle("Verify a record");
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const [step, setStep] = useState<Step>({ kind: "idle" });

  if (!db) return <LoadingScreen />;
  const view = sessionView(db, session);
  const signedIn = !!view?.current && !view.mustChangePasscode;

  async function onFiles(files: File[]) {
    const f = files[0];
    if (!f) return;
    setStep({ kind: "checking", name: f.name });
    if (f.size > MAX_BYTES) { setStep({ kind: "failed", message: "This is not a sealed record file exported from AstraTest." }); return; }
    let text: string;
    try { text = await f.text(); }
    catch { setStep({ kind: "failed", message: "This file could not be read. Choose it again." }); return; }
    const parsed = parseSealedRecordFile(text);
    if (!parsed.ok) { setStep({ kind: "failed", message: parsed.error }); return; }
    const out = await verifyWithServer(parsed.file);
    if (out.kind === "not_checked") { setStep({ kind: "failed", message: out.message }); return; }
    setStep({ kind: "verdict", file: parsed.file, result: out.result });
  }

  const reset = () => setStep({ kind: "idle" });
  const checking = step.kind === "checking";

  return (
    <div className="stack doc">
      <Head title="Verify a sealed record" sub="Check that a trial record file has not changed since the AstraTest Bharat prototype sealed it. You do not need an account." />

      {step.kind === "verdict" ? (
        <VerdictBlock result={step.result} record={step.file.record} seal={step.file.seal} focusOnShow onCheckAnother={reset}>
          <FileCheck files={step.file.record.files} />
        </VerdictBlock>
      ) : (
        <Panel>
          <div className="pb stack">
            <FileButton label="Choose a sealed record file" accept=".json,application/json" busy={checking} busyLabel="Verifying…"
              hint="Choose a sealed record file (.json) exported from a trial record." onFiles={onFiles} />
            {step.kind === "failed" ? <Alert>{notChecked(step.message)}</Alert> : null}
            <StatusLine>{checking ? "Verifying…" : ""}</StatusLine>
            <p className="notice">The file is sent to the verification service to check its seal. It is not stored.</p>
          </div>
        </Panel>
      )}

      {signedIn ? (
        <>
          <SealedList />
          <p><Link href="/home">Go to my home</Link></p>
        </>
      ) : null}
    </div>
  );
}
