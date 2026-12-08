"use client";
// The buyer dashboard (pipeline, phase 1): published Trial Passports for MoD oversight and platform admins. Evidence,
// never a ranking: newest trial first, filters only.
import Link from "next/link";
import { useMemo, useState } from "react";
import Shell from "@/components/Shell";
import { RequireCap } from "@/components/Guard";
import { Checkbox, EmptyState, Head, Input, Panel, Select, Strip, Tag } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import type { Outcome } from "@/lib/domain/types";
import { OUTCOME_LABELS } from "@/lib/domain/views/records";
import { buyerDashboard, filterBuyerRows } from "@/lib/domain/views/passport";

const OUTCOMES: Outcome[] = ["passed", "partial", "failed", "not_conducted"];

function Dashboard() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const dash = useMemo(() => buyerDashboard(db, session), [db, session]);
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("");
  const [outcome, setOutcome] = useState<Outcome | "">("");
  const [qaOnly, setQaOnly] = useState(false);
  if (!dash) return null;
  const rows = filterBuyerRows(dash.rows, { q, family, outcome, qaOnly });
  const t = dash.totals;

  return (
    <div className="stack">
      <Panel>
        <Strip label="Tested products" items={[
          { label: "Trial Passports", value: t.passports },
          { label: "Products", value: t.products },
          { label: "Firms", value: t.firms },
          { label: "QA signed inside", value: t.qaSigned, sub: t.passports ? `of ${t.passports}; ${t.passed} passed, ${t.facilities} test range${t.facilities === 1 ? "" : "s"}` : undefined }
        ]} />
      </Panel>

      <Panel title="Find tested products">
        <div className="pb stack">
          <div className="buyer-filters">
            <Input id="buyer-q" label="Search" required={false} placeholder="Product, firm, range or test" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select id="buyer-family" label="Test family" required={false} value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">All</option>
              {dash.families.map((f) => <option key={f} value={f}>{f}</option>)}
            </Select>
            <Select id="buyer-outcome" label="Outcome" required={false} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome | "")}>
              <option value="">All</option>
              {OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </Select>
            <Checkbox id="buyer-qa" label="QA signed inside the record" checked={qaOnly} onChange={(e) => setQaOnly(e.target.checked)} />
          </div>
          {dash.rows.length === 0 ? (
            <EmptyState title="No Trial Passports yet.">A product appears here when a firm publishes the sealed record of its trial.</EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState title="Nothing matches these filters." />
          ) : (
            <div className="tw">
              <table>
                <caption className="visually-hidden">Published Trial Passports, newest trial first</caption>
                <thead><tr>
                  <th scope="col">Product</th><th scope="col">Firm</th><th scope="col">Tested at</th><th scope="col">Trial</th>
                  <th scope="col">Outcome</th><th scope="col">QA</th><th scope="col"><span className="visually-hidden">Open</span></th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.product}</th>
                      <td>{r.firm}</td>
                      <td>{r.facility}<div className="m">{r.test}{r.family ? ` · ${r.family}` : ""}</div></td>
                      <td className="num">{formatDate(r.date)}</td>
                      <td><Tag tone={r.outcome === "passed" ? "ok" : r.outcome === "failed" ? "r" : "a"}>{r.outcomeLabel}</Tag></td>
                      <td>{r.qaSigned ? "Signed" : <span className="muted">Not yet</span>}</td>
                      <td><Link className="btn" href={`/passport/${encodeURIComponent(r.id)}`}>Open passport</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="notice">Every row is a sealed record that its firm chose to publish. The list is ordered by trial date and never ranked: it shows evidence and leaves the choice to the buyer. Open a passport to check its seal.</p>
        </div>
      </Panel>
    </div>
  );
}

export default function TestedProductsPage() {
  return (
    <Shell title="Tested products">
      <Head title="Tested products" sub="Products with a sealed Trial Passport. The buyer's end of the pipeline." />
      <RequireCap cap="oversight.view">
        <Dashboard />
      </RequireCap>
    </Shell>
  );
}
