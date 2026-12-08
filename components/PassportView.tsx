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
import type { CanonicalRecordV2, Seal, VerifyResult } from "@/lib/core/seal";
import { buildSealedRecordFile, sealedFileName } from "@/lib/core/verdict";
import { buildCanonical } from "@/lib/domain/views/records";
import { passportFromSealed, passportPage, type PassportShown } from "@/lib/domain/views/passport";
import { decodePassportLink, linkFromHash, type PassportLinkData } from "@/lib/core/passportLink";

type Check = { kind: "checking" } | { kind: "verdict"; result: VerifyResult } | { kind: "failed"; message: string };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const NOT_PUBLISHED = (
  <div className="stack doc">
    <Head title="Trial Passport" />
    <Panel><EmptyState title="This Trial Passport is not published.">The firm may have withdrawn it, or the link is wrong. A sealed record file can still be checked on the verify page.</EmptyState></Panel>
    <p><Link href="/verify">Verify a sealed record file</Link></p>
  </div>
);

export default function PassportView({ recordId }: { recordId: string }) {
  // A link may carry the sealed record after "#s=" (lib/core/passportLink.ts). The fragment is read in the browser only.
  const [hash, setHash] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setHash(linkFromHash(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  if (hash === undefined) return <StatusLine>Opening the passport…</StatusLine>;
  return hash ? <LinkedPassport text={hash} recordId={recordId} /> : <StoredPassport recordId={recordId} />;
}

function StoredPassport({ recordId }: { recordId: string }) {
  const db = useApp((s) => s.db)!;
  const page = useMemo(() => passportPage(db, recordId), [db, recordId]);
  const canonical = useMemo(() => (page ? buildCanonical(page.record, db.meta.instanceId) : null), [page, db.meta.instanceId]);
  usePageTitle(page ? `Trial Passport ${page.id}` : "Trial Passport");
  if (!page || !canonical) return NOT_PUBLISHED;
  return <PassportBody page={page} canonical={canonical} seal={page.record.seal as Seal} fromLink={false} />;
}

function LinkedPassport({ text, recordId }: { text: string; recordId: string }) {
  const [data, setData] = useState<PassportLinkData | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    decodePassportLink(text).then((d) => { if (live) setData(d && d.canonical.id === recordId ? d : null); });
    return () => { live = false; };
  }, [text, recordId]);
  const page = useMemo(() => (data ? passportFromSealed(data.canonical, data.seal, data.publishedAt) : null), [data]);
  usePageTitle(page ? `Trial Passport ${page.id}` : "Trial Passport");
  if (data === undefined) return <StatusLine>Opening the passport…</StatusLine>;
  if (!data || !page) {
    return (
      <div className="stack doc">
        <Head title="Trial Passport" />
        <Panel><EmptyState title="This passport link is damaged.">Part of the link is missing or changed, so nothing could be read. Scan the code again, or ask the firm for the sealed record file.</EmptyState></Panel>
        <p><Link href="/verify">Verify a sealed record file</Link></p>
      </div>
    );
  }
  return <PassportBody page={page} canonical={data.canonical} seal={data.seal} fromLink />;
}

function PassportBody({ page, canonical, seal, fromLink }: { page: PassportShown; canonical: CanonicalRecordV2; seal: Seal; fromLink: boolean }) {
  const [check, setCheck] = useState<Check>({ kind: "checking" });

  useEffect(() => {
    let live = true;
    setCheck({ kind: "checking" });
    verifyWithServer({ record: canonical, seal }).then((out) => {
      if (!live) return;
      setCheck(out.kind === "verdict" ? { kind: "verdict", result: out.result } : { kind: "failed", message: `${out.message} Nothing was checked.` });
    });
    return () => { live = false; };
  }, [canonical, seal]);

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
        <Button onClick={() => download(sealedFileName(page.id, canonical.instanceId), JSON.stringify(buildSealedRecordFile(canonical, seal), null, 2))}>
          Download the sealed record file
        </Button>
        <Link href="/verify" className="btn">Check a file on the verify page</Link>
      </div>
      {fromLink ? <p className="notice">This passport travelled inside its link: nothing about it is stored on the platform. The seal check above is what makes it trustworthy; change one character of the record and it fails.</p> : null}
      <p className="notice">The seal proves this record has not changed since it was sealed and that this platform's key sealed it. It does not prove who entered the contents; the sign-offs above say who did.</p>
    </div>
  );
}
