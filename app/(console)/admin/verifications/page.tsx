"use client";
// Verifications (docs/plan.md 5.3, 5.4, 5.5, M2-04): pending firms and facilities on the left, oldest first, with how
// long each has waited; the selected one on the right with its identity, evidence files, full history and the two
// actions. Range-authority appointments waiting for confirmation are listed below the queue.
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import FileLink from "@/components/FileLink";
import { RequireCap, useSessionView } from "@/components/Guard";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { Alert, Banner, Button, Disclosure, EmptyState, Head, Panel, StatusLine, Tag, Textarea, useFocusFirstInvalid } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { useQuery } from "@/lib/client/query";
import { dispatch, useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import { DEFAULT_VERIFY_NOTE } from "@/lib/domain/commands/platform";
import { pendingAppointments, verificationDetail, verificationList, type AppointmentItem, type VerificationDetail, type VerificationListItem } from "@/lib/domain/views/admin";

const waitingText = (n: number) => (n === 0 ? "waiting since today" : `waiting ${n} ${n === 1 ? "day" : "days"}`);
const kindLabel = (k: "firm" | "facility") => (k === "firm" ? "Firm" : "Facility");

function QueueItem({ item, selected }: { item: VerificationListItem; selected: boolean }) {
  return (
    <li>
      <Link href={`/admin/verifications?org=${encodeURIComponent(item.orgId)}`} className="pick" aria-current={selected ? "true" : undefined}>
        <span className="nm">{item.name}</span>
        <span className="sb">{kindLabel(item.kind)} · registered by {item.registrant}</span>
        {item.status === "pending" ? <span className="sb">{waitingText(item.waitingDays)}</span> : <span className="sb"><StatusTag subject={{ kind: "verification", status: item.status }} /></span>}
      </Link>
    </li>
  );
}

function Decision({ detail }: { detail: VerificationDetail }) {
  const [verifyNote, setVerifyNote] = useState(DEFAULT_VERIFY_NOTE);
  const [rejectNote, setRejectNote] = useState("");
  const [errors, setErrors] = useState<{ verify?: string; reject?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState<"verify" | "reject" | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  async function decide(decision: "verify" | "reject") {
    setAlert("");
    setBusy(decision);
    try {
      await dispatch("decideVerification", { orgId: detail.orgId, decision, note: decision === "verify" ? verifyNote : rejectNote });
      setConfirmReject(false);
    } catch (err) {
      setConfirmReject(false);
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(null);
    }
  }

  function onVerify(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!verifyNote.trim()) { setErrors({ verify: "Say what was checked." }); return; }
    setErrors({});
    void decide("verify");
  }
  function onReject() {
    if (busy) return;
    if (!rejectNote.trim()) { setErrors({ reject: "Give the reason for rejecting." }); return; }
    setErrors({});
    setConfirmReject(true);
  }

  if (!detail.canDecide) {
    return <Banner title={detail.status === "pending" ? "You cannot decide this one." : "Decided."}>{detail.cannotDecideReason}</Banner>;
  }
  const consequence = detail.kind === "firm"
    ? "Verifying lets the firm submit applications."
    : "Verifying lists the facility to firms once it has a test.";
  return (
    <Panel title="Decision">
      <form ref={formRef} className="pb stack" onSubmit={onVerify} noValidate>
        <Textarea label="What was checked" required value={verifyNote} maxLength={500} onChange={(e) => setVerifyNote(e.target.value)} error={errors.verify}
          hint={`${consequence} This note is shown next to the verified badge. You can keep the default if that is what you did.`} />
        <Textarea label="Reason, if you reject" required={false} value={rejectNote} maxLength={500} onChange={(e) => setRejectNote(e.target.value)} error={errors.reject}
          hint="The registrant sees this reason exactly as written. A rejected registration can be resubmitted." />
        <Alert>{alert}</Alert>
        <div className="row">
          <Button type="submit" variant="primary" busy={busy === "verify"} busyLabel="Verifying…" disabled={busy === "reject"}>Verify</Button>
          <Button variant="danger" onClick={onReject} busy={busy === "reject"} busyLabel="Rejecting…" disabled={busy === "verify"}>Reject</Button>
        </div>
        <StatusLine>{busy === "verify" ? "Verifying…" : busy === "reject" ? "Rejecting…" : ""}</StatusLine>
      </form>
      <ConfirmDialog open={confirmReject} title={`Reject ${detail.name}?`} confirmLabel="Reject" busyLabel="Rejecting…" busy={busy === "reject"} danger
        onConfirm={() => void decide("reject")} onCancel={() => setConfirmReject(false)}>
        <p>The registrant will read this reason exactly as written:</p>
        <p className="quote">{rejectNote.trim()}</p>
      </ConfirmDialog>
    </Panel>
  );
}

function Detail({ detail }: { detail: VerificationDetail }) {
  return (
    <div className="stack">
      <Panel title={detail.name} meta={`${kindLabel(detail.kind)} · registered by ${detail.registrant}`} actions={<StatusTag subject={{ kind: "verification", status: detail.status }} />}>
        <dl className="kv pb">
          {detail.identity.map((r) => (
            <FragmentRow key={r.label} label={r.label} value={r.value} />
          ))}
        </dl>
      </Panel>

      <Panel title="Evidence files">
        <ul className="file-list pb">
          {detail.evidence.map((ev) => (
            <li key={ev.docId ?? ev.title} className="file-row">
              <span className="small muted">{ev.typeLabel}</span>
              <FileLink file={ev.file} context={ev.docId ? { kind: "registration_evidence", id: ev.docId } : undefined} />
            </li>
          ))}
        </ul>
        {detail.kind === "firm" ? <p className="small muted pb">Opening a firm’s file is recorded in that firm’s access log.</p> : null}
      </Panel>

      <Panel title="History">
        <ol className="history pb">
          {detail.history.map((h, i) => (
            <li key={i}>
              <b>{h.label}</b> <span className="small muted">by {h.by} ({h.byOrg}), {formatDateTime(h.at)}</span>
              <p>{h.note}</p>
            </li>
          ))}
        </ol>
      </Panel>

      <Decision detail={detail} key={`${detail.orgId}:${detail.status}:${detail.history.length}`} />
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (<><dt>{label}</dt><dd>{value}</dd></>);
}

function Appointment({ item }: { item: AppointmentItem }) {
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"confirm" | "refuse" | null>(null);
  const [alert, setAlert] = useState("");

  async function act(decision: "confirm" | "refuse") {
    setAlert(""); setBusy(decision);
    try {
      await dispatch("confirmRoleGrant", { membershipId: item.membershipId, role: item.role as "range_authority", decision, note: decision === "refuse" ? reason : undefined });
      setRefusing(false);
    } catch (err) {
      setRefusing(false);
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="li appointment">
      <div className="x">
        <b>{item.accountName}: {item.roleLabel}</b>
        <span>{item.facilityName} · appointed by {item.grantedBy} on {formatDate(item.grantedAt)}</span>
        {item.cannotConfirmReason ? <span className="small">{item.cannotConfirmReason}</span> : null}
        <Alert>{alert}</Alert>
      </div>
      <div className="row">
        <Button variant="primary" onClick={() => void act("confirm")} busy={busy === "confirm"} busyLabel="Confirming…" disabled={!!item.cannotConfirmReason || busy === "refuse"}>Confirm</Button>
        <Button onClick={() => setRefusing(true)} disabled={!!busy}>Refuse</Button>
      </div>
      <ConfirmDialog open={refusing} title={`Refuse ${item.accountName} as ${item.roleLabel}?`} confirmLabel="Refuse" busyLabel="Refusing…" busy={busy === "refuse"} danger
        confirmDisabled={!reason.trim()} onConfirm={() => void act("refuse")} onCancel={() => setRefusing(false)}>
        <Textarea label="Reason" required value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} hint="The facility owner reads this reason exactly as written." />
      </ConfirmDialog>
    </li>
  );
}

function Verifications() {
  const db = useApp((s) => s.db)!;
  const view = useSessionView();
  const query = useQuery();
  const me = view?.current ? { accountId: view.accountId, orgId: view.current.orgId } : null;
  const today = istDate(new Date().toISOString());
  const list = useMemo(() => verificationList(db, today), [db, today]);
  const appointments = useMemo(() => pendingAppointments(db, me), [db, me?.accountId, me?.orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = [...list.pending, ...list.decided].some((i) => i.orgId === query.org);
  const selectedId = known ? query.org : list.pending[0]?.orgId;
  const detail = useMemo(() => (selectedId ? verificationDetail(db, selectedId, me) : null), [db, selectedId, me?.accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Head eyebrow="Platform admin" title="Verifications" sub="Check each registration against the files its registrant uploaded. No registry is looked up." />
      <div className="grid g-37">
        <div className="stack">
          <Panel title="Waiting for verification" meta={list.pending.length ? String(list.pending.length) : undefined}>
            {list.pending.length === 0 ? (
              <EmptyState title="Nothing to verify">Firms and facilities appear here when they register from the sign-in page. Range-authority appointments appear here when a facility owner makes one.</EmptyState>
            ) : (
              <ul className="pick-list" aria-label="Waiting for verification">
                {list.pending.map((i) => <QueueItem key={i.orgId} item={i} selected={i.orgId === selectedId} />)}
              </ul>
            )}
          </Panel>
          {list.decided.length ? (
            <Disclosure summary={`Already decided (${list.decided.length})`}>
              <ul className="pick-list" aria-label="Already decided">
                {list.decided.map((i) => <QueueItem key={i.orgId} item={i} selected={i.orgId === selectedId} />)}
              </ul>
            </Disclosure>
          ) : null}
          <Panel title="Range authority appointments" meta={appointments.length ? <Tag tone="a">{appointments.length} waiting</Tag> : undefined}>
            {appointments.length === 0 ? (
              <EmptyState title="No appointments waiting">A facility owner appoints a range authority; it appears here for you to confirm or refuse.</EmptyState>
            ) : (
              <ul className="stack pb">{appointments.map((a) => <Appointment key={`${a.membershipId}:${a.role}`} item={a} />)}</ul>
            )}
          </Panel>
        </div>
        <div>
          {detail ? <Detail detail={detail} /> : <Panel><EmptyState title="Nothing selected">Choose a registration from the list to see its details.</EmptyState></Panel>}
        </div>
      </div>
    </>
  );
}

export default function VerificationsPage() {
  return (
    <Shell title="Verifications">
      <RequireCap cap="platform.verify_orgs">
        <Verifications />
      </RequireCap>
    </Shell>
  );
}
