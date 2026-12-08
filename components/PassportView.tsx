"use client";
// A public Trial Passport: the sealed record a firm chose to publish. Readable signed out. The seal is checked against
// the platform's key registry when the page opens; every failure says nothing was checked.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import PipelineStrip from "./PipelineStrip";
import VerdictBlock from "./VerdictBlock";
import { Alert, Button, EmptyState, Head, Panel, StatusLine, Tag, usePageTitle } from "./ui";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { verifyWithServer } from "@/lib/client/verifyClient";
import type { Seal, VerifyResult } from "@/lib/core/seal";
import { buildSealedRecordFile, sealedFileName } from "@/lib/core/verdict";
import { buildCanonical } from "@/lib/domain/views/records";
import { passportPage } from "@/lib/domain/views/passport";

type Check = { kind: "checking" } | { kind: "verdict"; result: VerifyResult } | { kind: "failed"; message: string };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function PassportView({ recordId }: { recordId: string }) {
  const db = useApp((s) => s.db)!;
  const page = useMemo(() => passportPage(db, recordId), [db, recordId]);
  const canonical = useMemo(() => (page ? buildCanonical(page.record, db.meta.instanceId) : null), [page, db.meta.instanceId]);
  const [check, setCheck] = useState<Check>({ kind: "checking" });
  usePageTitle(page ? `Trial Passport ${page.id}` : "Trial Passport");

  useEffect(() => {
    if (!page || !canonical) return;
    let live = true;
    setCheck({ kind: "checking" });
    verifyWithServer({ record: canonical, seal: page.record.seal as Seal }).then((out) => {
      if (!live) return;
      setCheck(out.kind === "verdict" ? { kind: "verdict", result: out.result } : { kind: "failed", message: `${out.message} Nothing was checked.` });
    });
    return () => { live = false; };
  }, [page, canonical]);

  if (!page || !canonical) {
    return (
      <div className="stack doc">
        <Head title="Trial Passport" />
        <Panel><EmptyState title="This Trial Passport is not published.">The firm may have withdrawn it, or the link is wrong. A sealed record file can still be checked on the verify page.</EmptyState></Panel>
        <p><Link href="/verify">Verify a sealed record file</Link></p>
      </div>
    );
  }

  return (
    <div className="stack doc">
      <Head
        eyebrow="Trial Passport"
        title={page.product}
        sub={<>{page.firm} · tested at {page.facility} · {page.test} · {formatDate(page.date)}</>}
        right={<Tag tone={page.outcome === "passed" ? "ok" : page.outcome === "failed" ? "r" : "a"}>{page.outcomeLabel}</Tag>}
      />

      {check.kind === "checking" ? <Panel><div className="pb"><StatusLine>Checking the seal…</StatusLine><p className="muted">Checking the seal against the platform's key registry…</p></div></Panel> : null}
      {check.kind === "failed" ? <Alert>{check.message}</Alert> : null}
      {check.kind === "verdict" ? <VerdictBlock result={check.result} /> : null}

      <Panel title="The pipeline">
        <div className="pb stack">
          <PipelineStrip stations={page.stations} />
          <p className="notice">Evidence goes in once and is sealed. The test range tested, quality assurance signed inside the same record, and the firm published it for buyers. AstraTest carries the evidence; it does not test, certify or buy.</p>
        </div>
      </Panel>

      <Panel title="What was sealed">
        <div className="pb">
          <dl className="kv">
            <dt>Product</dt><dd>{page.product}</dd>
            <dt>Firm</dt><dd>{page.firm}</dd>
            <dt>Test range</dt><dd>{page.facility}</dd>
            <dt>Test</dt><dd>{page.test}{page.family ? ` (${page.family})` : ""}</dd>
            <dt>Trial date</dt><dd>{formatDate(page.date)}</dd>
            {page.acceptanceCriterion ? (<><dt>Acceptance criterion</dt><dd>{page.acceptanceCriterion}</dd></>) : null}
            <dt>Outcome</dt><dd>{page.outcomeLabel}</dd>
            {page.remarks ? (<><dt>Remarks</dt><dd>{page.remarks}</dd></>) : null}
            <dt>Evidence files</dt><dd>{page.fileCount} file{page.fileCount === 1 ? "" : "s"}, each fixed by its SHA-256 fingerprint</dd>
            <dt>Sealed</dt><dd>{formatDateTime(page.sealedAt)}</dd>
            <dt>Published</dt><dd>{formatDateTime(page.publishedAt)}</dd>
          </dl>
        </div>
      </Panel>

      <Panel title="Signed inside the record" meta={`${page.signers.length}`}>
        <div className="tw">
          <table>
            <caption className="visually-hidden">Sign-offs in the sealed record</caption>
            <thead><tr><th scope="col">Role</th><th scope="col">Organisation</th><th scope="col">Signed</th></tr></thead>
            <tbody>
              {page.signers.map((s, i) => (
                <tr key={i}><th scope="row">{s.role}</th><td>{s.org}</td><td className="num">{formatDateTime(s.at)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="row">
        <Button onClick={() => download(sealedFileName(page.id, db.meta.instanceId), JSON.stringify(buildSealedRecordFile(canonical, page.record.seal as Seal), null, 2))}>
          Download the sealed record file
        </Button>
        <Link href="/verify" className="btn">Check a file on the verify page</Link>
      </div>
      <p className="notice">The seal proves this record has not changed since it was sealed and that this platform's key sealed it. It does not prove who entered the contents; the sign-offs above say who did.</p>
    </div>
  );
}
