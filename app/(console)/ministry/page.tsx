"use client";
// The MoD view (docs/plan.md 6.1, 6.5, M4-11, T-030). Until a verified proof range exists it is one page-level state:
// "No data yet". Afterwards: a quarter selector, then the panels as tables, each with a specific empty body.
// Every figure is computed from records in this browser. This page is also the home of MoD oversight accounts, so it
// must exist: without it /home would loop through the 404 page.
import { useMemo, useState, type ReactNode } from "react";
import Shell from "@/components/Shell";
import { RequireCap } from "@/components/Guard";
import { EmptyState, Head, Panel, Select } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import {
  FIRM_NAMES_NOTE, RUN_STATE_LABELS, ministryAggregates, ministryQuarters,
  type CountRow, type MinistryAggregates, type RequestsAfterSubmission, type Turnaround
} from "@/lib/domain/views/ministry";

const dash = (v: number | null): string => (v === null ? "n/a" : String(v));

function Table({ caption, head, children }: { caption: string; head: ReactNode; children: ReactNode }) {
  return (
    <div className="tw">
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr>{head}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function CountTable({ caption, first, rows }: { caption: string; first: string; rows: CountRow[] }) {
  return (
    <Table caption={caption} head={<><th scope="col">{first}</th><th scope="col" className="num">Count</th></>}>
      {rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td className="num">{r.count}</td></tr>)}
    </Table>
  );
}

function TurnaroundRow({ label, t }: { label: string; t: Turnaround }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="num">{t.count}</td><td className="num">{dash(t.medianDays)}</td><td className="num">{dash(t.maxDays)}</td>
    </tr>
  );
}

function shareText(a: RequestsAfterSubmission): string {
  if (a.sharePercent === null) return "No applications were submitted in this quarter.";
  return `${a.applicationsWithOne} of ${a.applicationsSubmitted} applications submitted in this quarter (${a.sharePercent}%) have at least one request.`;
}

function Panels({ m }: { m: MinistryAggregates }) {
  const q = m.quarter;
  const { rows, totals } = m.demand;
  return (
    <div className="stack">
      <Panel title="Demand against reserved capacity" meta="Per verified proof range with a window">
        {rows.length === 0 ? (
          <EmptyState title={`No reserved windows in ${q}`}>No verified proof range has a reserved window in this quarter.</EmptyState>
        ) : (
          <>
            <Table caption={`Demand against reserved capacity, ${q}`} head={<>
              <th scope="col">Proof range</th><th scope="col" className="num">Windows</th><th scope="col" className="num">Reserved hours</th>
              <th scope="col" className="num">Requests</th><th scope="col">Allocation</th><th scope="col" className="num">Placed</th>
              <th scope="col" className="num">Waitlisted</th><th scope="col" className="num">Unmet</th>
              <th scope="col" className="num">Hours used</th><th scope="col" className="num">Set-up hours saved by sharing</th>
            </>}>
              {rows.map((r) => (
                <tr key={r.facilityId}>
                  <th scope="row">{r.facility}</th>
                  <td className="num">{r.windows}</td><td className="num">{r.reservedHours}</td><td className="num">{r.requests}</td>
                  <td>{RUN_STATE_LABELS[r.allocation]}</td>
                  <td className="num">{dash(r.placed)}</td><td className="num">{dash(r.waitlisted)}</td><td className="num">{dash(r.unmet)}</td>
                  <td className="num">{dash(r.hoursUsed)}</td><td className="num">{dash(r.setupHoursSaved)}</td>
                </tr>
              ))}
              {totals ? (
                <tr>
                  <th scope="row">Total</th>
                  <td className="num">{totals.windows}</td><td className="num">{totals.reservedHours}</td><td className="num">{totals.requests}</td>
                  <td>{RUN_STATE_LABELS[totals.allocation]}</td>
                  <td className="num">{dash(totals.placed)}</td><td className="num">{dash(totals.waitlisted)}</td><td className="num">{dash(totals.unmet)}</td>
                  <td className="num">{dash(totals.hoursUsed)}</td><td className="num">{dash(totals.setupHoursSaved)}</td>
                </tr>
              ) : null}
            </Table>
            <p className="small muted pb">
              Placed counts the published allocation; a run that is not yet published is marked Proposed, and a window with no run is Not allocated.
              Unmet is requests that did not get a place in an allocated window. Set-up hours saved is the set-up time avoided because trials in the same batch share it.
            </p>
          </>
        )}
      </Panel>

      <Panel title="Slot requests by scheme and by firm type" meta={m.slotRequestTotal ? `${m.slotRequestTotal} in ${q}` : undefined}>
        {m.slotRequestTotal === 0 ? (
          <EmptyState title={`No slot requests in ${q}`}>Requests appear here once a firm asks for a place in a reserved window.</EmptyState>
        ) : (
          <div className="grid g2 pb">
            <CountTable caption={`Slot requests by scheme, ${q}`} first="Scheme" rows={m.requestsByScheme} />
            <CountTable caption={`Slot requests by firm type, ${q}`} first="Firm type" rows={m.requestsByFirmType} />
          </div>
        )}
      </Panel>

      <Panel title="Applications submitted" meta={m.applicationsTotal ? `${m.applicationsTotal} in ${q}` : undefined}>
        {m.applicationsTotal === 0 ? (
          <EmptyState title={`No applications submitted in ${q}`}>Applications appear here once a firm submits one.</EmptyState>
        ) : (
          <CountTable caption={`Applications submitted in ${q} by status`} first="Status now" rows={m.applicationsByStatus} />
        )}
      </Panel>

      <Panel title="Bumps and reinstatements" meta={FIRM_NAMES_NOTE}>
        {m.bumps.length === 0 ? (
          <EmptyState title={`No bumps in ${q}`}>A range authority can bump a request out of an allocation with a reason. Every bump and reinstatement is listed here.</EmptyState>
        ) : (
          <Table caption={`Bumps and reinstatements, ${q}`} head={<>
            <th scope="col">When</th><th scope="col">Proof range</th><th scope="col">Window</th><th scope="col">Request</th><th scope="col">Firm</th>
            <th scope="col">Action</th><th scope="col">Reason</th><th scope="col">By</th>
          </>}>
            {m.bumps.map((b) => (
              <tr key={`${b.windowId}-${b.seq}`}>
                <td>{formatDateTime(b.at)}</td><td>{b.facility}</td><td>{b.windowId}</td><td>{b.requestId}</td><td>{b.firm}</td>
                <td>{b.action === "bump" ? "Bumped" : "Reinstated"}</td><td>{b.reason}</td><td>{b.by}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Sealed records" meta={m.sealed.total ? `${m.sealed.total} in ${q}` : undefined}>
        {m.sealed.total === 0 ? (
          <EmptyState title={`No sealed records in ${q}`}>Records appear here once a facility seals a trial record.</EmptyState>
        ) : (
          <CountTable caption={`Sealed records by facility, ${q}`} first="Facility" rows={m.sealed.byFacility} />
        )}
      </Panel>

      <Panel title="Proof ranges with no window this quarter">
        {m.rangesWithoutWindow.length === 0 ? (
          <EmptyState title="Every verified proof range has a window">Each verified proof range has a reserved window in {q}.</EmptyState>
        ) : (
          <Table caption={`Verified proof ranges with no window in ${q}`} head={<th scope="col">Proof range</th>}>
            {m.rangesWithoutWindow.map((r) => <tr key={r.facilityId}><th scope="row">{r.facility}</th></tr>)}
          </Table>
        )}
      </Panel>

      <Panel title="Requests after submission" meta={m.afterSubmission.total ? `${m.afterSubmission.total} in ${q}` : undefined}>
        {m.afterSubmission.total === 0 ? (
          <EmptyState title={`No requests after submission in ${q}`}>Requests for more documents appear here once a facility asks a firm for something after an application is submitted.</EmptyState>
        ) : (
          <>
            <Table caption={`Requests after submission by facility and stage, ${q}`} head={<>
              <th scope="col">Facility</th><th scope="col">Stage</th><th scope="col" className="num">Requests</th>
            </>}>
              {m.afterSubmission.byFacilityStage.map((r) => (
                <tr key={`${r.facility}|${r.stage}`}><th scope="row">{r.facility}</th><td>{r.stage}</td><td className="num">{r.count}</td></tr>
              ))}
            </Table>
            <p className="small muted pb">{shareText(m.afterSubmission)}</p>
          </>
        )}
      </Panel>

      <Panel title="Time to decision and approval to trial">
        {m.timeToDecision.count === 0 && m.approvalToTrial.count === 0 ? (
          <EmptyState title={`No decisions or trials in ${q}`}>Turnaround appears here once an application is decided or a trial record is dated in this quarter.</EmptyState>
        ) : (
          <Table caption={`Turnaround in days, ${q}`} head={<>
            <th scope="col">Measure</th><th scope="col" className="num">Cases</th><th scope="col" className="num">Median days</th><th scope="col" className="num">Longest days</th>
          </>}>
            <TurnaroundRow label="Submission to decision" t={m.timeToDecision} />
            <TurnaroundRow label="Approval to trial" t={m.approvalToTrial} />
          </Table>
        )}
      </Panel>

      <p className="small muted">Computed at {formatDateTime(m.computedAt)}</p>
    </div>
  );
}

function Insights() {
  const db = useApp((s) => s.db)!;
  const now = useMemo(() => new Date().toISOString(), [db]);
  const choices = useMemo(() => ministryQuarters(db, now), [db, now]);
  const [picked, setPicked] = useState<string | null>(null);
  const quarter = picked && choices.options.includes(picked) ? picked : choices.selected;
  const m = useMemo(() => ministryAggregates(db, quarter, now), [db, quarter, now]);

  if (!m.hasProofRange) {
    return (
      <Panel>
        <EmptyState title="No data yet" as="h2">
          Nothing to report yet. Figures appear once a proof range is verified and opens a reserved window. Every figure here is computed from records in this browser.
        </EmptyState>
      </Panel>
    );
  }
  return (
    <div className="stack">
      <Panel>
        <div className="pb">
          <Select label="Quarter" required={false} value={quarter} onChange={(e) => setPicked(e.target.value)}
            hint="Quarters of the financial year, from windows created so far and the current quarter.">
            {[...choices.options].reverse().map((o) => <option key={o} value={o}>{o}{o === choices.current ? " (current)" : ""}</option>)}
          </Select>
        </div>
      </Panel>
      <Panels m={m} />
    </div>
  );
}

export default function MinistryPage() {
  return (
    <Shell title="Insights">
      <Head title="Insights" />
      <RequireCap cap="oversight.view">
        <Insights />
      </RequireCap>
    </Shell>
  );
}
