"use client";
// The queue of a window as one table (docs/plan.md 4.4, M4-06). Rows come already redacted from queueView; this only draws
// them. Own rows say "You" and are highlighted; before the allocation is published the order is marked provisional.
import { PROVISIONAL_NOTE, PSEUDONYM_NOTE, type QueueView } from "@/lib/domain/views/queue";
import { ruleExtras, ruleLines } from "@/lib/domain/views/rule";
import { Disclosure } from "./ui";

export default function QueueTable({ queue }: { queue: QueueView }) {
  const { rows, rule, mode } = queue;
  return (
    <div className="stack">
      {mode === "provisional" ? <p className="small muted">{PROVISIONAL_NOTE}</p> : null}
      {queue.pseudonymised ? <p className="small muted">{PSEUDONYM_NOTE}</p> : null}
      <div className="tw">
        <table>
          <caption className="visually-hidden">{mode === "provisional" ? "Provisional order of slot requests" : "Order of slot requests with their places"}</caption>
          <thead>
            <tr>
              <th scope="col" className="r">Position</th>
              <th scope="col">Firm</th>
              <th scope="col">Request</th>
              <th scope="col" className="r">Priority</th>
              <th scope="col">What counts</th>
              <th scope="col">Place</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.own ? "you" : undefined}>
                <td className="r">{r.position}</td>
                <th scope="row">{r.who}</th>
                <td>{r.what}</td>
                <td className="r"><b>{r.priority.total}</b></td>
                <td className="small">
                  milestone {r.priority.milestone} + waiting {r.priority.waiting} + funded {r.priority.funded} + first time {r.priority.firstTime}
                </td>
                <td>
                  {r.status}
                  {r.reason ? <span className="small muted block">{r.reason}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rule ? (
        <Disclosure summary="How the order is decided">
          <ul>{[...ruleLines(rule.weights).map((l) => l.sentence), ...ruleExtras(rule)].map((l) => <li key={l}>{l}</li>)}</ul>
          <p className="small muted">Rule v{rule.version}. Ties go to the earlier approval, then the earlier request.</p>
        </Disclosure>
      ) : null}
    </div>
  );
}
