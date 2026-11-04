"use client";
// Platform admin overview (docs/plan.md 6.1 row "/admin", M1-15): next steps, a status strip, and the backup actions.
import { useEffect, useMemo, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import FileButton from "@/components/FileButton";
import { RequireCap } from "@/components/Guard";
import NextSteps, { type NextStep } from "@/components/NextSteps";
import Shell from "@/components/Shell";
import { Alert, Banner, Button, Head, Panel, Strip, StatusLine } from "@/components/ui";
import {
  BACKUP_SHARING_WARNING, IMPORT_CONFIRM_MESSAGE, LARGE_BACKUP_MESSAGE, backupFileName, createBackup, estimateBackup, restoreBackup
} from "@/lib/client/backup";
import { SERVER_MODE } from "@/lib/client/mode";
import { getDiagnostics } from "@/lib/client/diagnostics";
import { downloadBlob } from "@/lib/client/files";
import { formatDate, formatDateTime, formatSize } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { SCHEMA_VERSION } from "@/lib/domain/migrations";
import { adminOverview, sealKeyNotice, type SealKeyNotice } from "@/lib/domain/views/admin";

const LOW_STORAGE_RATIO = 0.8;
const COLLECTIONS = [
  "accounts", "orgs", "memberships", "checklistLayers", "facilityTests", "priorityRules", "firmDocuments", "schemeLinks", "products",
  "applications", "docRequests", "windows", "slotRequests", "records", "accessLog", "audit"
] as const;

interface StorageInfo { usage: number; quota: number }

function useStorageEstimate(refreshKey: unknown): StorageInfo | null {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  useEffect(() => {
    let live = true;
    const est = typeof navigator !== "undefined" ? navigator.storage?.estimate?.bind(navigator.storage) : undefined;
    if (!est) return;
    est().then((e) => { if (live && typeof e.usage === "number" && typeof e.quota === "number") setInfo({ usage: e.usage, quota: e.quota }); }, () => {});
    return () => { live = false; };
  }, [refreshKey]);
  return info;
}

function useSealKey(): SealKeyNotice | null {
  const [notice, setNotice] = useState<SealKeyNotice | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/v1/key", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (live) setNotice(sealKeyNotice(j)); }, () => { if (live) setNotice(sealKeyNotice(null)); });
    return () => { live = false; };
  }, []);
  return notice;
}

function AdminOverview() {
  const db = useApp((s) => s.db)!;
  const rev = useApp((s) => s.rev);
  const overview = useMemo(() => adminOverview(db), [db]);
  const storage = useStorageEstimate(rev);
  const seal = useSealKey();

  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const estimate = useMemo(() => (exportOpen ? estimateBackup(db) : null), [exportOpen, db]);
  const lowStorage = storage && storage.quota > 0 && storage.usage / storage.quota > LOW_STORAGE_RATIO;

  const done = (key: string) => overview.steps.find((s) => s.key === key)?.doneOn ?? null;
  const steps: NextStep[] = [
    { key: "second_admin", title: "Add a second admin", description: "A second platform admin can verify firms and facilities when you are away.", doneOn: done("second_admin"), action: { label: "Add an admin", href: "/admin/people" } },
    { key: "oversight", title: "Add a MoD oversight account", description: "Oversight sees demand, window queues and the audit log, and cannot approve anything.", doneOn: done("oversight"), action: { label: "Add an oversight account", href: "/admin/people" } },
    { key: "platform_lines", optional: true, title: "Publish platform checklist lines (optional)", description: "Only add a line if every applicant at every facility must provide it.", doneOn: done("platform_lines"), action: { label: "Open platform checklist", href: "/admin/checklist" } },
    { key: "backup", title: "Export a backup", description: "Browsers can delete site data. A backup file is the only copy outside this browser.", doneOn: done("backup"), action: { label: "Go to backups", href: "#backup" } }
  ].filter((x) => !(SERVER_MODE && x.key === "backup")); // on the server the database host takes the backups

  async function runExport() {
    const { db: current, rev: currentRev } = useApp.getState();
    if (!current) return;
    setExporting(true); setError(""); setMessage("");
    try {
      const now = new Date().toISOString();
      const r = await createBackup({ db: current, rev: currentRev }, { now });
      downloadBlob(r.blob, backupFileName(now));
      await dispatch("backupExported", { files: r.files, bytes: r.bytes });
      setMessage(`Backup downloaded: ${r.files} ${r.files === 1 ? "file" : "files"}, ${formatSize(r.bytes)}.${r.missing.length ? ` ${r.missing.length} listed ${r.missing.length === 1 ? "file was" : "files were"} not in this browser and ${r.missing.length === 1 ? "is" : "are"} not in the backup: ${r.missing.join(", ")}.` : ""}`);
      setExportOpen(false);
    } catch (e) {
      setError((e as Error).message || "The backup could not be made. Nothing was changed.");
      setExportOpen(false);
    } finally {
      setExporting(false);
    }
  }

  async function runImport() {
    const file = importFile;
    if (!file) return;
    setImporting(true); setError(""); setMessage("");
    try {
      const r = await restoreBackup(file);
      setMessage(`Restored ${r.files} ${r.files === 1 ? "file" : "files"} and all accounts from the backup.`);
    } catch (e) {
      setError((e as Error).message || "The backup could not be restored. Nothing was changed.");
    } finally {
      setImporting(false);
      setImportFile(null);
    }
  }

  async function exportDiagnostics() {
    setError(""); setMessage("");
    const { db: current, rev: currentRev } = useApp.getState();
    if (!current) return;
    const counts: Record<string, number> = {};
    for (const c of COLLECTIONS) counts[c] = current[c].length;
    let est: { usage?: number; quota?: number } | null = null;
    try { est = (await navigator.storage?.estimate?.()) ?? null; } catch { est = null; }
    const report = {
      generatedAt: new Date().toISOString(),
      schemaVersion: SCHEMA_VERSION,
      rev: currentRev,
      collectionCounts: counts,
      storage: est ? { usage: est.usage ?? null, quota: est.quota ?? null } : null,
      userAgent: navigator.userAgent,
      lastErrors: getDiagnostics()
    };
    downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: "application/octet-stream" }), "astratest-diagnostics.json");
    setMessage("Diagnostics downloaded. They contain counts and error codes only, no names or files.");
  }

  return (
    <>
      <Head eyebrow="Platform admin" title="Overview" />
      {lowStorage ? <Banner tone="warn" title="Low storage." role="status">This browser is running low on storage for the prototype. Export a backup now.</Banner> : null}
      <NextSteps steps={steps} title="Next steps" />
      <Strip label="Platform status" items={[
        { label: "Waiting for verification", value: overview.pendingVerifications, sub: overview.pendingVerifications ? "Firms and facilities" : "Nothing waiting", tone: overview.pendingVerifications ? "a" : undefined },
        { label: "Appointments waiting", value: overview.appointmentsWaiting, sub: overview.appointmentsWaiting ? "Range authority" : "Nothing waiting", tone: overview.appointmentsWaiting ? "a" : undefined },
        { label: "Sealing key", value: seal ? seal.title : "Checking…", sub: seal?.text, tone: seal?.tone === "warn" ? "a" : undefined },
        ...(SERVER_MODE ? [] : [{ label: "Last backup", value: overview.lastBackupAt ? formatDate(overview.lastBackupAt) : "Never backed up", sub: overview.lastBackupAt ? formatDateTime(overview.lastBackupAt) : "Export one below", tone: (overview.lastBackupAt ? undefined : "a") as "a" | undefined }])
      ]} />
      {SERVER_MODE ? null : <p className="small muted">
        {storage ? `Storage used by this prototype in this browser: ${formatSize(storage.usage)} of about ${formatSize(storage.quota)}.` : "Storage use is not available in this browser."}
      </p>}

      {SERVER_MODE ? (
        <Panel title="Backups">
          <div className="pb stack" id="backup">
            <p>The data lives in the server database, not in this browser. Backups are taken from the database host (point-in-time restore); browser backup files are turned off in this mode.</p>
          </div>
        </Panel>
      ) : null}
      {SERVER_MODE ? null : <Panel title="Backups and diagnostics">
        <div className="pb stack" id="backup">
          <p>A backup is one file with every account, every record and every uploaded file. Import replaces everything in this browser.</p>
          <Alert>{error}</Alert>
          <div className="row">
            <Button variant="primary" onClick={() => { setError(""); setMessage(""); setExportOpen(true); }} busy={exporting} busyLabel="Exporting…">Export backup</Button>
            <Button onClick={exportDiagnostics}>Export diagnostics</Button>
          </div>
          <FileButton label="Import backup" accept=".json,application/json" hint="Choose a backup file (.json). You are asked to confirm before anything is replaced." busy={importing} busyLabel="Restoring…"
            onFiles={(files) => { setError(""); setMessage(""); setImportFile(files[0] ?? null); }} />
          <StatusLine>{exporting ? "Exporting…" : importing ? "Restoring…" : message}</StatusLine>
        </div>
      </Panel>}

      <ConfirmDialog open={exportOpen && !exporting} title="Export a backup?" confirmLabel="Export backup" busyLabel="Exporting…" busy={exporting}
        onConfirm={runExport} onCancel={() => setExportOpen(false)}>
        <p>{BACKUP_SHARING_WARNING}</p>
        {estimate ? <p className="small muted">About {formatSize(estimate.projectedBytes)} ({estimate.files} {estimate.files === 1 ? "file" : "files"}).</p> : null}
        {estimate?.large ? <p className="small hazard">{LARGE_BACKUP_MESSAGE(estimate.megabytes)}</p> : null}
      </ConfirmDialog>
      <ConfirmDialog open={!!importFile && !importing} title="Import this backup?" confirmLabel="Import backup" busyLabel="Restoring…" busy={importing} danger
        onConfirm={runImport} onCancel={() => setImportFile(null)}>
        <p>{IMPORT_CONFIRM_MESSAGE}</p>
        {importFile ? <p className="small muted">File: {importFile.name}</p> : null}
      </ConfirmDialog>
    </>
  );
}

export default function AdminPage() {
  return (
    <Shell title="Overview">
      <RequireCap cap="platform.backup">
        <AdminOverview />
      </RequireCap>
    </Shell>
  );
}
