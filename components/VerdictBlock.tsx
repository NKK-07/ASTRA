"use client";
// The verdict of a seal check and the contents of the record it was about (docs/plan.md 2.6, M4-10, DES-37).
// Used by /verify and by the record page. Pieces:
//   VerdictBlock    one large word in its tone, the plan's sentence, "What this does not prove", the record contents
//   RecordContents  the details alone (record ID with instance, parties, result, sign-offs, files, signed at, key)
//   FileCheck       "Check a file against this record": fingerprints a chosen file in the browser and compares
// Nothing here touches the network or storage; callers pass in a VerifyResult they got from the server.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sha256Hex } from "@/lib/core/sha256";
import type { CanonicalRecordV2, Seal, VerifyResult } from "@/lib/core/seal";
import {
  DEV_KEY_NOTE, NOT_PROVEN_LABEL, NOT_PROVEN_TEXT, OUTCOME_LABELS, findMatchingFile, verdictCopy, type RecordFileRow
} from "@/lib/core/verdict";
import { roleLabel } from "@/lib/domain/roles";
import type { RoleKey } from "@/lib/domain/types";
import { formatDate, formatDateTime, formatSize, shortFingerprint, withInstance } from "@/lib/client/format";
import FileButton from "./FileButton";
import { Alert, Button, Disclosure, StatusLine, Tag } from "./ui";

/** Formats never throw on text that came from an uploaded file. */
function safe(fn: () => string, fallback: string): string {
  try { return fn(); } catch { return fallback; }
}
const dateOf = (v: string) => safe(() => formatDate(v), v);
const dateTimeOf = (v: string) => safe(() => formatDateTime(v), v);

/** Fingerprint: first 12 characters and a Copy button; the full value goes under "Technical details". */
export function Fingerprint({ sha256, label = "Fingerprint (SHA-256)" }: { sha256: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(sha256); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <span className="fp">
      <span className="mono" title={sha256} aria-label={`${label} ${sha256}`}>{shortFingerprint(sha256)}</span>
      <Button variant="ghost" onClick={copy} aria-label={`Copy fingerprint ${shortFingerprint(sha256)}`}>{copied ? "Copied" : "Copy"}</Button>
    </span>
  );
}

export interface RecordContentsProps {
  record: CanonicalRecordV2;
  seal?: Seal;
  result?: VerifyResult;
  /** Heading of the details block. */
  heading?: string;
}

export function RecordContents({ record, seal, result, heading = "Record contents" }: RecordContentsProps) {
  const r = record.result;
  const signedAt = seal?.signedAt ?? result?.signedAt;
  const keyId = seal?.keyId ?? result?.keyId;
  return (
    <section className="stack verdict-details" aria-label={heading}>
      <h3 className="small-title">{heading}</h3>
      <dl className="kv">
        <dt>Record</dt><dd className="mono">{withInstance(record.id, record.instanceId)}</dd>
        <dt>Firm</dt><dd>{record.names.firm}</dd>
        <dt>Facility</dt><dd>{record.names.facility}</dd>
        <dt>Product</dt><dd>{record.names.product}</dd>
        <dt>Test</dt><dd>{record.names.test}</dd>
        <dt>Date</dt><dd>{dateOf(record.date)}</dd>
        <dt>Outcome</dt><dd>{OUTCOME_LABELS[r.outcome] ?? r.outcome}</dd>
        {r.remarks ? <><dt>Remarks</dt><dd>{r.remarks}</dd></> : null}
        {r.notConductedReason ? <><dt>Reason not conducted</dt><dd>{r.notConductedReason}</dd></> : null}
        <dt>Facility&rsquo;s criterion</dt><dd>{record.acceptanceCriterion ?? "None recorded"}</dd>
        {signedAt ? <><dt>Sealed at</dt><dd>{dateTimeOf(signedAt)}</dd></> : null}
        {keyId ? <><dt>Key</dt><dd className="mono">{keyId}</dd></> : null}
      </dl>

      <div className="stack">
        <h4 className="field-title">Sign-offs</h4>
        <ul className="plain-list">
          {record.signoffs.map((s, i) => (
            <li key={`${s.role}-${i}`}>{roleLabel(s.role as RoleKey, [])}: {s.name}, {dateTimeOf(s.at)}</li>
          ))}
        </ul>
      </div>

      <div className="stack">
        <h4 className="field-title">Files</h4>
        <div className="tw">
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Size</th><th scope="col">Fingerprint (SHA-256)</th></tr></thead>
            <tbody>
              {record.files.map((f, i) => (
                <tr key={`${f.sha256}-${i}`}>
                  <td className="file-name">{f.name}</td>
                  <td>{f.kind}, {f.side === "firm" ? "firm" : "facility"}</td>
                  <td className="num">{formatSize(f.size)}</td>
                  <td><Fingerprint sha256={f.sha256} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {result ? (
        <Disclosure summary="Technical details">
          <dl className="kv">
            <dt>Fingerprint of the record, as sealed</dt><dd className="mono">{seal?.digest ?? "Not given"}</dd>
            <dt>Fingerprint of the record, as checked now</dt><dd className="mono">{result.recomputedDigest}</dd>
            <dt>Key ID</dt><dd className="mono">{result.keyId}</dd>
            <dt>Seal format</dt><dd>{seal ? `${seal.alg}, payload version ${seal.payloadVersion}` : "Not given"}</dd>
            <dt>Checked at</dt><dd>{dateTimeOf(result.checkedAt)}</dd>
          </dl>
        </Disclosure>
      ) : null}
    </section>
  );
}

export interface VerdictBlockProps {
  result: VerifyResult;
  /** The record the seal was checked against. When absent only the verdict is shown. */
  record?: CanonicalRecordV2;
  seal?: Seal;
  /** Rendered between the contents and the "Check another file" button, for example <FileCheck/>. */
  children?: ReactNode;
  /** When given, a "Check another file" button is shown. */
  onCheckAnother?: () => void;
  /** Moves focus to the verdict word when the block appears, so the result is announced. */
  focusOnShow?: boolean;
  className?: string;
}

export default function VerdictBlock({ result, record, seal, children, onCheckAnother, focusOnShow = false, className }: VerdictBlockProps) {
  const wordRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusOnShow) wordRef.current?.focus(); }, [focusOnShow, result]);
  const copy = verdictCopy(result.status, result.instanceId);
  const devSeal = result.dev === true || seal?.dev === true || result.status === "dev_key";
  return (
    <section className={`panel verdict v-${copy.tone}${className ? ` ${className}` : ""}`} aria-labelledby="verdict-word">
      <div className="pb stack">
        <div className="verdict-head">
          <h2 id="verdict-word" ref={wordRef} tabIndex={-1} className="verdict-word">{copy.word}</h2>
          <Tag tone={copy.tone}>{copy.trustworthy ? "Trustworthy" : "Not trustworthy"}</Tag>
        </div>
        <p className="verdict-sentence">{copy.sentence}</p>
        {devSeal ? <p className="notice">{DEV_KEY_NOTE}</p> : null}
        <p className="small muted"><b>{NOT_PROVEN_LABEL}</b> {NOT_PROVEN_TEXT}</p>
        {record ? (
          <RecordContents record={record} seal={seal} result={result}
            heading={copy.trustworthy ? "Record contents" : "Contents of the file as submitted (not proven)"} />
        ) : null}
        {children}
        {onCheckAnother ? <div className="row"><Button onClick={onCheckAnother}>Check another file</Button></div> : null}
      </div>
    </section>
  );
}

export interface FileCheckProps {
  files: RecordFileRow[];
}

/** "Check a file against this record": the file is fingerprinted here and never uploaded. */
export function FileCheck({ files }: FileCheckProps) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");

  async function check(chosen: File[]) {
    const file = chosen[0];
    if (!file) return;
    setBusy(true); setAnswer(""); setError("");
    try {
      const sha = await sha256Hex(await file.arrayBuffer());
      const hit = findMatchingFile(files, sha);
      if (!hit) setAnswer("No file on this record matches.");
      else if (hit.addedBy && hit.addedAt) setAnswer(`Matches file '${hit.name}' added by ${hit.addedBy} on ${dateOf(hit.addedAt)}`);
      else setAnswer(`Matches file '${hit.name}' (${hit.kind}).`);
    } catch {
      setError("This file could not be read. It may have been moved, deleted or changed since you chose it. Choose it again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack" aria-labelledby="file-check-title">
      <h3 id="file-check-title" className="small-title">Check a file against this record</h3>
      <FileButton label="Choose a file to check" busy={busy} busyLabel="Checking…" hint="The file stays on this device. Only its fingerprint is compared." onFiles={check} />
      <Alert>{error}</Alert>
      <StatusLine>{busy ? "Checking…" : answer}</StatusLine>
    </section>
  );
}
