"use client";
// The firm's documents and scheme links (docs/plan.md 6.1, M2-13). Upload recognitions, sanction letters and other documents
// once and reuse them in applications. None is required by the platform: each facility decides what it needs. A past expiry
// date is accepted and shows as “Expired”. Replacing a document adds the new file and archives the old one.
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import FilePicker from "@/components/FilePicker";
import FileLink from "@/components/FileLink";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { Alert, Button, Checkbox, Disclosure, EmptyState, Head, Input, Panel, Select, StatusLine, useFocusFirstInvalid } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import { FIRM_DOC_TYPES, SCHEMES, type SchemeId } from "@/lib/core/reference";
import type { FileInput } from "@/lib/domain/files";
import type { FirmDocType } from "@/lib/domain/types";
import { documentRows, expiryWords, productRows, schemeLinkRows, type DocumentRow, type SchemeLinkRow } from "@/lib/domain/views/firm";

const DOC_TYPE_OPTIONS = Object.entries(FIRM_DOC_TYPES) as [FirmDocType, string][];
const PRODUCT_DOC_TYPES: FirmDocType[] = ["drawing", "spec_sheet", "msds"];
const SCHEME_OPTIONS = (Object.entries(SCHEMES) as [SchemeId, { name: string }][]).filter(([id]) => id !== "own");

// ---------- add or replace a document ----------

interface DocFormProps { replacing: DocumentRow | null; onDone: () => void; onCancel: (() => void) | null }

function DocumentForm({ replacing, onDone, onCancel }: DocFormProps) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const products = useMemo(() => productRows(db, session).filter((p) => !p.archived), [db, session]);
  const [type, setType] = useState<FirmDocType>(replacing?.type ?? "dpiit");
  const [title, setTitle] = useState(replacing?.title ?? "");
  const [number, setNumber] = useState(replacing?.number ?? "");
  const [issuer, setIssuer] = useState(replacing?.issuer ?? "");
  const [issueDate, setIssueDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [productId, setProductId] = useState(replacing?.productId ?? "");
  const [files, setFiles] = useState<FileInput[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const formRef = useFocusFirstInvalid(errors);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved("");
    const errs: Record<string, string> = {};
    if (files.length === 0) errs.file = "Choose the file.";
    if (issueDate && expiryDate && expiryDate < issueDate) errs.expiryDate = "The expiry date is before the issue date.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await dispatch("addFirmDocument", {
        type, ...(title.trim() ? { title } : {}), ...(number.trim() ? { number } : {}), ...(issuer.trim() ? { issuer } : {}),
        ...(issueDate ? { issueDate } : {}), ...(expiryDate ? { expiryDate } : {}),
        file: files[0], ...(productId && PRODUCT_DOC_TYPES.includes(type) ? { productId } : {}),
        ...(replacing ? { replacesDocId: replacing.id } : {})
      });
      setSaved(replacing ? "Replaced. The earlier document is archived." : "Added.");
      setTitle(""); setNumber(""); setIssuer(""); setIssueDate(""); setExpiryDate(""); setFiles([]);
      onDone();
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate aria-label={replacing ? `Replace ${replacing.title}` : "Add a document"}>
      <Select label="What is it?" required value={type} onChange={(e) => setType(e.target.value as FirmDocType)}>
        {DOC_TYPE_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </Select>
      <Input label="Title" required={false} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
        hint={`Leave blank to use “${FIRM_DOC_TYPES[type]}”.`} />
      <div className="grid g2">
        <Input label="Number" required={false} value={number} maxLength={80} onChange={(e) => setNumber(e.target.value)} />
        <Input label="Issued by" required={false} value={issuer} maxLength={120} onChange={(e) => setIssuer(e.target.value)} />
      </div>
      <div className="grid g2">
        <Input label="Issue date" required={false} type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        <Input label="Expiry date" required={false} type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} error={errors.expiryDate}
          hint="Leave blank if it does not expire. A date in the past is accepted and shows as expired." />
      </div>
      {PRODUCT_DOC_TYPES.includes(type) && products.length > 0 ? (
        <Select label="Belongs to product" required={false} value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">Not tied to one product</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      ) : null}
      <FilePicker label="Choose file" multiple={false} max={1} value={files} onChange={setFiles} error={errors.file} />
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{replacing ? "Replace document" : "Add document"}</Button>
        {onCancel ? <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button> : null}
      </div>
      <StatusLine>{busy ? "Saving…" : saved}</StatusLine>
    </form>
  );
}

// ---------- the table ----------

function DocumentTable({ rows, onReplace, onArchive }: { rows: DocumentRow[]; onReplace?: (r: DocumentRow) => void; onArchive?: (r: DocumentRow) => void }) {
  return (
    <div className="tw">
      <table>
        <caption className="visually-hidden">{onReplace ? "Documents" : "Archived documents"}</caption>
        <thead>
          <tr>
            <th scope="col">Document</th><th scope="col">Number and issuer</th><th scope="col">Dates</th><th scope="col">Status</th><th scope="col">File</th>
            {onReplace ? <th scope="col">Actions</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                {r.title}
                <div className="small muted">{r.typeLabel}{r.productName ? ` · ${r.productName}` : ""}{r.evidence ? " · sent when you registered" : ""}{r.replacesTitle ? ` · replaces ${r.replacesTitle}` : ""}</div>
              </td>
              <td>{r.number || r.issuer ? <>{r.number}{r.number && r.issuer ? " · " : ""}{r.issuer}</> : <span className="muted">Not given</span>}</td>
              <td className="small">
                {r.issueDate ? <>Issued {formatDate(r.issueDate)}<br /></> : null}
                {r.expiryDate ? <>Expires {formatDate(r.expiryDate)}</> : <span className="muted">No expiry date</span>}
              </td>
              <td>
                <StatusTag subject={{ kind: "document", status: r.status, days: r.days !== null && r.days >= 0 ? r.days : undefined }} />
                {r.status === "expired" || r.status === "expiring" ? <div className="small muted">{expiryWords(r)}</div> : null}
              </td>
              <td><FileLink file={r.file} /></td>
              {onReplace ? (
                <td>
                  <div className="row">
                    <Button onClick={() => onReplace(r)} aria-label={`Replace ${r.title}`}>Replace</Button>
                    <Button variant="ghost" onClick={() => onArchive?.(r)} aria-label={`Archive ${r.title}`}>Archive</Button>
                  </div>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- scheme links ----------

function SchemeLinkForm({ editing, docs, onDone, onCancel }: { editing: SchemeLinkRow | null; docs: DocumentRow[]; onDone: () => void; onCancel: () => void }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const products = useMemo(() => productRows(db, session).filter((p) => !p.archived), [db, session]);
  const [scheme, setScheme] = useState<string>(editing?.scheme ?? "idex");
  const [reference, setReference] = useState(editing?.reference ?? "");
  const [endDate, setEndDate] = useState(editing?.endDate ?? "");
  const [sanctionDocId, setSanctionDocId] = useState(editing?.sanctionDocId ?? "");
  const [productIds, setProductIds] = useState<string[]>(editing?.productIds ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSaved(false);
    const errs: Record<string, string> = {};
    if (!reference.trim()) errs.reference = "Enter the sanction number.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await dispatch("saveSchemeLink", {
        ...(editing ? { id: editing.id } : {}), scheme: scheme as Exclude<SchemeId, "own">, reference,
        ...(endDate ? { endDate } : {}), ...(sanctionDocId ? { sanctionDocId } : {}), productIds
      });
      setSaved(true);
      if (!editing) { setReference(""); setEndDate(""); setSanctionDocId(""); setProductIds([]); }
      onDone();
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate aria-label={editing ? "Edit scheme link" : "Add a scheme link"}>
      <Select label="Scheme" required value={scheme} onChange={(e) => setScheme(e.target.value)}>
        {SCHEME_OPTIONS.map(([id, s]) => <option key={id} value={id}>{s.name}</option>)}
      </Select>
      <Input label="Sanction number" required value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} error={errors.reference} />
      <Input label="End date" required={false} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
      <Select label="Sanction letter" required={false} value={sanctionDocId} onChange={(e) => setSanctionDocId(e.target.value)}
        hint={docs.length === 0 ? "Add the sanction letter as a document first, then link it here." : undefined}>
        <option value="">Not linked</option>
        {docs.map((d) => <option key={d.id} value={d.id}>{d.title}{d.number ? ` (${d.number})` : ""}</option>)}
      </Select>
      {products.length > 0 ? (
        <fieldset className="field">
          <legend>Products it covers <span className="req">(optional)</span></legend>
          {products.map((p) => (
            <Checkbox key={p.id} label={p.name} checked={productIds.includes(p.id)}
              onChange={(e) => setProductIds(e.target.checked ? [...productIds, p.id] : productIds.filter((x) => x !== p.id))} />
          ))}
        </fieldset>
      ) : null}
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{editing ? "Save scheme link" : "Add scheme link"}</Button>
        {editing ? <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button> : null}
      </div>
      <StatusLine>{busy ? "Saving…" : saved ? "Saved." : ""}</StatusLine>
    </form>
  );
}

// ---------- page ----------

function Documents() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const rows = useMemo(() => documentRows(db, session, today), [db, session, today]);
  const links = useMemo(() => schemeLinkRows(db, session), [db, session]);
  const current = rows.filter((r) => !r.archived);
  const archived = rows.filter((r) => r.archived);

  const [adding, setAdding] = useState(false);
  const [replacing, setReplacing] = useState<DocumentRow | null>(null);
  const [toArchive, setToArchive] = useState<DocumentRow | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [editingLink, setEditingLink] = useState<SchemeLinkRow | null>(null);
  const [addingLink, setAddingLink] = useState(false);

  async function archive() {
    if (!toArchive || archiveBusy) return;
    setArchiveBusy(true); setArchiveError("");
    try {
      await dispatch("archiveFirmDocument", { id: toArchive.id });
      setToArchive(null);
    } catch (err) {
      setArchiveError((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setArchiveBusy(false);
    }
  }

  const showForm = adding || replacing;
  return (
    <>
      <Head eyebrow="Firm" title="Documents" sub="Recognitions, sanction letters and other documents, kept once and reused in applications. None of them is required by the platform; each facility decides what it needs."
        right={!showForm ? <Button variant="primary" onClick={() => { setReplacing(null); setAdding(true); }}>Add a document</Button> : undefined} />

      {showForm ? (
        <Panel title={replacing ? `Replace “${replacing.title}”` : "Add a document"}>
          <DocumentForm key={replacing?.id ?? "new"} replacing={replacing} onDone={() => { setAdding(false); setReplacing(null); }}
            onCancel={() => { setAdding(false); setReplacing(null); }} />
        </Panel>
      ) : null}

      <Panel title="Your documents" meta={`${current.length} ${current.length === 1 ? "document" : "documents"}`}>
        {current.length === 0 ? (
          <EmptyState title="No documents yet" action={<Button variant="primary" onClick={() => setAdding(true)}>Add a document</Button>}>
            Upload recognitions, scheme sanction letters and other documents once and reuse them in applications. None of them is required by the platform; each facility decides what it needs.
          </EmptyState>
        ) : (
          <DocumentTable rows={current} onReplace={(r) => { setAdding(false); setReplacing(r); }} onArchive={(r) => { setArchiveError(""); setToArchive(r); }} />
        )}
      </Panel>

      {archived.length > 0 ? (
        <Disclosure summary={`${archived.length} archived ${archived.length === 1 ? "document" : "documents"}`}>
          <DocumentTable rows={archived} />
        </Disclosure>
      ) : null}

      <Panel title="Scheme links" meta="Optional"
        actions={!addingLink && !editingLink ? <Button onClick={() => setAddingLink(true)}>Add a scheme link</Button> : undefined}>
        {addingLink || editingLink ? (
          <SchemeLinkForm key={editingLink?.id ?? "new"} editing={editingLink} docs={current} onDone={() => { setAddingLink(false); setEditingLink(null); }}
            onCancel={() => { setAddingLink(false); setEditingLink(null); }} />
        ) : null}
        {links.length === 0 && !addingLink ? (
          <EmptyState title="No scheme links">If your project is under iDEX, TDF, Make or another MoD scheme, say so here with the sanction number. Applications under a scheme can then show it.</EmptyState>
        ) : (
          <ul className="plain-rows">
            {links.map((l) => (
              <li key={l.id} className="li">
                <div className="x">
                  <b>{l.schemeName}</b> · <span className="mono">{l.reference}</span>
                  <div className="small muted">
                    {l.endDate ? `Ends ${formatDate(l.endDate)}` : "No end date"} · {l.sanctionDocTitle ? `Sanction letter: ${l.sanctionDocTitle}` : "No sanction letter linked"}
                    {l.productNames.length ? ` · Covers ${l.productNames.join(", ")}` : ""}
                  </div>
                </div>
                <Button onClick={() => { setAddingLink(false); setEditingLink(l); }} aria-label={`Edit ${l.schemeName} ${l.reference}`}>Edit</Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <p className="small muted">Products are on <Link href="/firm/products">Products</Link>. Your identity is on <Link href="/firm/profile">Profile</Link>.</p>

      <ConfirmDialog open={!!toArchive} title="Archive this document?" confirmLabel="Archive" busyLabel="Archiving…" busy={archiveBusy} danger
        onConfirm={archive} onCancel={() => { if (!archiveBusy) setToArchive(null); }}>
        <p>“{toArchive?.title}” leaves the list you choose from. Applications it is already attached to keep it.</p>
        <Alert>{archiveError}</Alert>
      </ConfirmDialog>
    </>
  );
}

export default function FirmDocumentsPage() {
  return (
    <Shell title="Documents" crumbs={[{ label: "Firm", href: "/firm" }, { label: "Documents" }]}>
      <RequireCap cap="firm.edit_profile">
        <Documents />
      </RequireCap>
    </Shell>
  );
}
