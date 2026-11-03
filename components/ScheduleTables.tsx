"use client";
// The schedule of one allocation run (docs/plan.md 6.5, M4-05): one table per day with the priority breakdown and the
// hours used, then the waitlist with the reason for each place. Display only; the bump and reinstate buttons call back.
// Review S8: the figures here are hours and trials fitted; there is no "batching gain" trial count anywhere.
import Link from "next/link";
import { Button, EmptyState, Tag } from "./ui";
import { formatDate } from "@/lib/client/format";
import { fmtHours, type RunView, type ScheduleRow, type WaitRow } from "@/lib/domain/views/schedule";

export interface RowTarget { requestId: string; item: string }

export interface ScheduleTablesProps {
  run: RunView;
  /** Shows a Bump or Reinstate button on each row (range authority, proposed window, newest run only). */
  canChange?: boolean;
  onBump?: (t: RowTarget) => void;
  onReinstate?: (t: RowTarget) => void;
  /** Staff only: rows with a trial record link to it. */
  showRecords?: boolean;
  /** Staff, published window: opens the trial record for a placement that has none yet. */
  onOpenRecord?: (r: { requestId: string; item: string; applicationId: string; testId: string }) => void;
}

function Item({ text, own }: { text: string; own: boolean }) {
  return <>{own ? <Tag tone="i">You</Tag> : null}{own ? " " : ""}{text}</>;
}

function RowActions({ row, canChange, onBump, onReinstate }: { row: { requestId: string; item: string; bumped: boolean } } & Pick<ScheduleTablesProps, "canChange" | "onBump" | "onReinstate">) {
  if (!canChange) return null;
  const t = { requestId: row.requestId, item: row.item };
  return (
    <td>
      {row.bumped
        ? <Button variant="ghost" onClick={() => onReinstate?.(t)} aria-label={`Reinstate ${row.item}`}>Reinstate</Button>
        : <Button variant="ghost" onClick={() => onBump?.(t)} aria-label={`Bump ${row.item}`}>Bump</Button>}
    </td>
  );
}

function PlacedRow({ r, props }: { r: ScheduleRow; props: ScheduleTablesProps }) {
  return (
    <tr className={r.own ? "own" : undefined}>
      <td className="num">{r.order}</td>
      <th scope="row"><Item text={r.item} own={r.own} /></th>
      <td>{r.batch}</td>
      <td className="num">{fmtHours(r.setupHours)}</td>
      <td className="num">{fmtHours(r.trialHours)}</td>
      <td>{r.priority}</td>
      <td>
        {r.bumped ? <Tag tone="a">Bumped</Tag> : null}
        {r.notes.filter((n) => n !== "Bumped since this run").map((n) => <div key={n}>{n}</div>)}
        {props.showRecords && r.recordId ? <div><Link href={`/records/${r.recordId}`}>Open trial record</Link></div> : null}
        {props.showRecords && !r.recordId && r.open ? (
          <div><Button variant="ghost" onClick={() => props.onOpenRecord?.({ requestId: r.requestId, item: r.item, ...r.open! })}>Open trial record</Button></div>
        ) : null}
      </td>
      <RowActions row={r} canChange={props.canChange} onBump={props.onBump} onReinstate={props.onReinstate} />
    </tr>
  );
}

function WaitTableRow({ w, props }: { w: WaitRow; props: ScheduleTablesProps }) {
  return (
    <tr className={w.own ? "own" : undefined}>
      <td className="num">{w.position}</td>
      <th scope="row"><Item text={w.item} own={w.own} /></th>
      <td>{w.priority}</td>
      <td>{w.bumped ? <Tag tone="a">Bumped</Tag> : null} {w.reason}</td>
      <RowActions row={w} canChange={props.canChange} onBump={props.onBump} onReinstate={props.onReinstate} />
    </tr>
  );
}

export default function ScheduleTables(props: ScheduleTablesProps) {
  const { run, canChange } = props;
  return (
    <div className="stack">
      {run.days.map((d) => (
        <section key={d.day} className="stack" aria-label={`Day ${d.dayNo}`}>
          <h3 className="small-title">Day {d.dayNo}: {formatDate(d.day)} <span className="small muted">· {d.usedText}</span></h3>
          {d.rows.length === 0 ? (
            <p className="small muted">Nothing is placed on this day.</p>
          ) : (
            <div className="tw">
              <table>
                <caption className="visually-hidden">Schedule for day {d.dayNo}, {formatDate(d.day)}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="num">Order</th><th scope="col">Item</th><th scope="col">Batch</th>
                    <th scope="col" className="num">Set-up h</th><th scope="col" className="num">Trial h</th>
                    <th scope="col">Priority</th><th scope="col">Notes</th>
                    {canChange ? <th scope="col"><span className="visually-hidden">Action</span></th> : null}
                  </tr>
                </thead>
                <tbody>{d.rows.map((r) => <PlacedRow key={r.requestId} r={r} props={props} />)}</tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      <section className="stack" aria-label="Waitlist">
        <h3 className="small-title">Waitlist</h3>
        {run.waitlist.length === 0 ? (
          <EmptyState title="Nobody is on the waitlist.">Every request in this run has a place.</EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Waitlist, in priority order</caption>
              <thead>
                <tr>
                  <th scope="col" className="num">Position</th><th scope="col">Item</th><th scope="col">Priority</th><th scope="col">Reason</th>
                  {canChange ? <th scope="col"><span className="visually-hidden">Action</span></th> : null}
                </tr>
              </thead>
              <tbody>{run.waitlist.map((w) => <WaitTableRow key={w.requestId} w={w} props={props} />)}</tbody>
            </table>
          </div>
        )}
      </section>

      {run.bumpedAtRun.length > 0 ? (
        <section className="stack" aria-label="Left out of this run">
          <h3 className="small-title">Left out of this run because they were bumped</h3>
          <ul>{run.bumpedAtRun.map((b) => <li key={b.requestId}><Item text={b.item} own={b.own} /> · Bumped{b.reason ? `: ${b.reason}` : ""}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}
