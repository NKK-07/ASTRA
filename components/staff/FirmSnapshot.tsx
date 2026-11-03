"use client";
// What the facility knows about the firm and the product: the snapshot taken when the firm submitted (docs/plan.md 4.2
// tier 1). Nothing here is the firm's live profile, so later edits by the firm do not change it.
import { FIRM_DOC_TYPES } from "@/lib/core/reference";
import { formatDate } from "@/lib/client/format";
import type { StaffApplicationView } from "@/lib/domain/views/staffApplication";
import { Panel } from "../ui";

export default function FirmSnapshot({ snapshot, submittedAt }: { snapshot: StaffApplicationView["snapshot"]; submittedAt: string | null }) {
  const { firm, product, scheme } = snapshot;
  return (
    <Panel title="Firm" meta={submittedAt ? `As of ${formatDate(submittedAt)}` : undefined}>
      <div className="pb stack">
        <p className="small muted">What the firm told you when it submitted. Later changes to its profile do not appear here.</p>
        <dl className="kv">
          <dt>Name</dt><dd>{firm.name}</dd>
          <dt>Type</dt><dd>{snapshot.firmTypeLabel}</dd>
          <dt>Address</dt><dd>{snapshot.addressText}</dd>
          <dt>PAN</dt><dd className="mono">{firm.pan}</dd>
          {firm.cin ? <><dt>CIN</dt><dd className="mono">{firm.cin}</dd></> : null}
          {firm.gst ? <><dt>GST</dt><dd className="mono">{firm.gst}</dd></> : null}
          <dt>Signatory</dt><dd>{firm.signatory.name}, {firm.signatory.designation}{firm.signatory.email ? ` · ${firm.signatory.email}` : ""}</dd>
          <dt>Verified by AstraTest</dt><dd>{firm.verifiedNote || "No note."}</dd>
        </dl>
        <h3 className="small-title">Recognitions</h3>
        {firm.recognitions.length === 0 ? (
          <p className="small muted">The firm listed none.</p>
        ) : (
          <ul className="plain-list">
            {firm.recognitions.map((r, i) => (
              <li key={i}>
                <b>{r.title}</b> <span className="small muted">
                  {FIRM_DOC_TYPES[r.type] ?? r.type}{r.number ? ` · ${r.number}` : ""}{r.issuer ? ` · ${r.issuer}` : ""}{r.expiryDate ? ` · expires ${formatDate(r.expiryDate)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <h3 className="small-title">Product and tests</h3>
        <dl className="kv">
          <dt>Product</dt><dd>{product.name}</dd>
          <dt>Category</dt><dd>{product.category}</dd>
          {product.description ? <><dt>About</dt><dd>{product.description}</dd></> : null}
          {product.specs ? <><dt>Specifications</dt><dd>{product.specs}</dd></> : null}
          <dt>Scheme</dt><dd>{snapshot.schemeName}{scheme ? ` · ${scheme.reference}${scheme.endDate ? ` · ends ${formatDate(scheme.endDate)}` : ""}` : ""}</dd>
        </dl>
        {snapshot.tests.length > 0 ? (
          <ul className="plain-list" aria-label="Tests asked for">
            {snapshot.tests.map((t) => <li key={t.id}>{t.name}{t.standards.length ? <span className="small muted"> · {t.standards.join(", ")}</span> : null}</li>)}
          </ul>
        ) : null}
      </div>
    </Panel>
  );
}
