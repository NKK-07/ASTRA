"use client";
// Printable pack for one submitted application (docs/plan.md 6.1, M3-11): what was fixed at submit, every answer with its file
// names, sizes and full fingerprints, the requests and the decision. The "Print" button calls window.print(); the print
// stylesheet in app/globals.css hides the navigation.
import Link from "next/link";
import { notFound, useParams } from "next/navigation";
import { useMemo } from "react";
import { NoAccess } from "@/components/Guard";
import Shell from "@/components/Shell";
import { statusInfo } from "@/components/StatusTag";
import { Button, ButtonLink, EmptyState, Head, Panel } from "@/components/ui";
import { formatDate, formatDateTime, formatSize, withInstance } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { applicationPack, type PackFile, type PackLine, type PackRequest, type PackView } from "@/lib/domain/views/pack";

function Files({ files }: { files: PackFile[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="pack-files">
      {files.map((f, i) => (
        <li key={`${f.sha256}-${i}`}>
          <span className="pack-file-name">{f.name}</span> <span className="muted">{formatSize(f.size)}</span>
          <div className="small mono pack-fingerprint">Fingerprint {f.sha256}</div>
        </li>
      ))}
    </ul>
  );
}

function LineBlock({ line }: { line: PackLine }) {
  return (
    <li className="pack-line">
      <p><b>{line.name}</b> <span className="small muted">{line.source} · {line.requirement} · {line.type}</span></p>
      {line.restricted ? <p className="small">{line.restricted}. The answer is not printed in this copy.</p> : null}
      {line.declaration ? <p>Declaration accepted by {line.declaration.by} on {formatDateTime(line.declaration.at)}.</p> : null}
      {line.text ? <p className="pack-text">{line.text}</p> : null}
      <Files files={line.files} />
      {line.skip ? (
        <p className="small">
          Skip requested: {line.skip.reason}.{" "}
          {line.skip.decision ? (line.skip.decision.accepted ? `Skip agreed by ${line.skip.decision.by}: ${line.skip.decision.note}` : `Skip refused by ${line.skip.decision.by}: ${line.skip.decision.note}`) : "Waiting for the facility's decision."}
        </p>
      ) : null}
      {line.empty && !line.restricted ? <p className="small muted">Nothing provided.</p> : null}
    </li>
  );
}

function RequestBlock({ request, side }: { request: PackRequest; side: "firm" | "facility" }) {
  const status = statusInfo({ kind: "request", status: request.status }, side).label;
  return (
    <li className="pack-line">
      <p><b>{request.id} · {request.what}</b> <span className="small muted">{status} · {request.required ? "Required" : "If you can"}</span></p>
      <p className="small muted">Asked by {request.askedBy} on {formatDate(request.askedAt)} · Due {formatDate(request.dueDate)}</p>
      {request.why ? <p className="pack-text">{request.why}</p> : null}
      {request.messages.length > 0 ? (
        <ol className="pack-thread">
          {request.messages.map((m, i) => (
            <li key={i}>
              <p className="small"><b>{m.by}</b> ({m.role}) · {formatDateTime(m.at)}</p>
              {m.text ? <p className="pack-text">{m.text}</p> : null}
              {m.restricted ? <p className="small">{m.restricted}. The reply is not printed in this copy.</p> : null}
              <Files files={m.files} />
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

function Pack({ pack }: { pack: PackView }) {
  const status = statusInfo({ kind: "application", status: pack.applicationStatus === "awaiting_firm" ? "submitted" : pack.applicationStatus, awaitingFirm: pack.applicationStatus === "awaiting_firm" }, pack.side).label;
  const { firm, product, scheme } = pack;
  const address = [firm.address.line1, firm.address.line2, firm.address.city, firm.address.state, firm.address.pin].filter(Boolean).join(", ");
  return (
    <article className="pack stack">
      <header className="pack-head">
        <h1 className="h1">{withInstance(pack.id, pack.instanceId)}</h1>
        <p className="sub">{pack.facilityName} · {firm.name}</p>
        <p className="small">Status: {status} · Submitted {formatDateTime(pack.submittedAt)}</p>
      </header>

      <Panel title="Checklist fixed when the application was submitted">
        <div className="pb">
          {pack.versions.length === 0 ? <p className="muted">No checklist had been published.</p> : (
            <ul className="plain-list">
              {pack.versions.map((v) => <li key={v.label}>{v.label} version {v.version}</li>)}
            </ul>
          )}
          <p className="small muted">Fixed {formatDateTime(pack.boundAt)}. Later changes to the checklist do not change this application.</p>
        </div>
      </Panel>

      <Panel title="Firm, as submitted">
        <div className="pb">
          <dl className="kv">
            <dt>Name</dt><dd>{firm.name}</dd>
            <dt>Type</dt><dd>{firm.typeLabel}</dd>
            <dt>Address</dt><dd>{address}</dd>
            <dt>PAN</dt><dd>{firm.pan}</dd>
            {firm.cin ? <><dt>CIN</dt><dd>{firm.cin}</dd></> : null}
            {firm.gst ? <><dt>GST</dt><dd>{firm.gst}</dd></> : null}
            <dt>Signatory</dt><dd>{firm.signatory.name}, {firm.signatory.designation}</dd>
            <dt>Verification</dt><dd>{firm.verifiedNote}</dd>
          </dl>
          {firm.recognitions.length > 0 ? (
            <>
              <h3>Recognitions</h3>
              <ul className="plain-list">
                {firm.recognitions.map((r, i) => (
                  <li key={i}>{r.title}{r.number ? `, ${r.number}` : ""}{r.issuer ? `, issued by ${r.issuer}` : ""}{r.expiryDate ? `, valid to ${formatDate(r.expiryDate)}` : ""}</li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </Panel>

      <Panel title="Product, scheme and tests">
        <div className="pb">
          <dl className="kv">
            <dt>Product</dt><dd>{product.name} ({product.category})</dd>
            {product.description ? <><dt>Description</dt><dd>{product.description}</dd></> : null}
            {product.specs ? <><dt>Specifications</dt><dd>{product.specs}</dd></> : null}
            <dt>Energetic material</dt><dd>{pack.energetic === true ? "Yes" : pack.energetic === false ? "No" : "Not stated"}</dd>
            <dt>Scheme</dt>
            <dd>{scheme ? `${scheme.name}, sanction ${scheme.reference}${scheme.endDate ? `, ends ${formatDate(scheme.endDate)}` : ""}${scheme.funded ? " (funded)" : ""}` : "Own initiative"}</dd>
            <dt>Tests</dt>
            <dd>
              <ul className="plain-list">
                {pack.tests.map((t) => <li key={t.id}>{t.name}{t.standards.length ? ` (${t.standards.join(", ")})` : ""}</li>)}
              </ul>
            </dd>
          </dl>
        </div>
      </Panel>

      <Panel title="Checklist and answers">
        {pack.stages.length === 0 ? <div className="pb"><p className="muted">No lines applied to this application.</p></div> : (
          <div className="pb stack">
            {pack.stages.map((s) => (
              <section key={s.stage} className="pack-stage" aria-label={s.label}>
                <h3>{s.label}</h3>
                <ul className="pack-lines">{s.lines.map((l, i) => <LineBlock key={`${l.name}-${i}`} line={l} />)}</ul>
              </section>
            ))}
            {pack.notApplicable.length > 0 ? (
              <section className="pack-stage" aria-label="Lines that did not apply">
                <h3>Did not apply to this application</h3>
                <p className="small">{pack.notApplicable.join(", ")}</p>
              </section>
            ) : null}
          </div>
        )}
      </Panel>

      <Panel title="Requests" meta={`${pack.requests.length}`}>
        <div className="pb">
          {pack.requests.length === 0 ? <p className="muted">No requests.</p> : <ul className="pack-lines">{pack.requests.map((r) => <RequestBlock key={r.id} request={r} side={pack.side} />)}</ul>}
        </div>
      </Panel>

      <Panel title="Decision">
        <div className="pb">
          {pack.decision ? (
            <>
              <p><b>{pack.decision.kind === "approved" ? "Approved" : "Rejected"}</b> by {pack.decision.by} ({pack.decision.role}) on {formatDateTime(pack.decision.at)}</p>
              {pack.decision.category ? <p>Reason: {pack.decision.category}</p> : null}
              {pack.decision.note ? <p className="pack-text">{pack.decision.note}</p> : null}
              {pack.decision.overrideReason ? <p>Approved with required requests still open. Reason: {pack.decision.overrideReason}</p> : null}
            </>
          ) : <p className="muted">No decision yet.</p>}
        </div>
      </Panel>

      <p className="small muted pack-foot">
        Prototype: this pack was made from data stored in one browser. A fingerprint identifies the exact bytes of a file; it is not a signature.
      </p>
    </article>
  );
}

export default function PrintPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const pack = useMemo(() => applicationPack(db, session, id), [db, session, id]);

  if (pack.status === "not_found") notFound();
  const crumbs = [{ label: "Applications", href: "/applications" }, { label: id, href: `/applications/${encodeURIComponent(id)}` }, { label: "Printable pack" }];
  return (
    <Shell title={`Printable pack ${id}`} crumbs={crumbs}>
      {pack.status === "no_access" ? <NoAccess /> : pack.status === "draft" ? (
        <>
          <Head title={`Printable pack for ${id}`} />
          <Panel><EmptyState title="Not submitted yet" action={<ButtonLink href={`/applications/${encodeURIComponent(id)}`} variant="primary">Back to the application</ButtonLink>}>
            The printable pack is available after you submit, because it shows what was fixed at submit.
          </EmptyState></Panel>
        </>
      ) : (
        <>
          <div className="row noprint">
            <Button variant="primary" onClick={() => window.print()}>Print</Button>
            <Link href={`/applications/${encodeURIComponent(id)}`} className="btn">Back to the application</Link>
          </div>
          <Pack pack={pack} />
        </>
      )}
    </Shell>
  );
}
