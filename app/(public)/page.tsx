"use client";
// Landing page (docs/plan.md 6.1, 5.2). Document layout, no hero. On an empty browser the only actions are
// "Set up the platform (first admin)" and "Restore from a backup file": no firm or facility registration, no personas.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import FileButton from "@/components/FileButton";
import { Alert, ButtonLink, LoadingScreen, StatusLine, usePageTitle } from "@/components/ui";
import { IMPORT_CONFIRM_MESSAGE, restoreBackup } from "@/lib/client/backup";
import { SERVER_MODE } from "@/lib/client/mode";
import { useApp } from "@/lib/client/store";
import { landingMode } from "@/lib/domain/views/session";

const HOW_IT_WORKS = [
  "Everything is stored in this browser only.",
  "Each person signs in with their own account; nobody is pre-loaded.",
  "To act as different people, use a separate browser tab for each."
];

function Intro() {
  return (
    <>
      <h1 className="h1">AstraTest Bharat</h1>
      <p className="sub">A prototype portal for testing at Ministry of Defence ranges and labs.</p>
    </>
  );
}

function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="stack">
      <h2 id="how-heading" className="section-title">How this prototype works</h2>
      <ul className="plain-list">
        {HOW_IT_WORKS.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </section>
  );
}

function Restore({ onRestored }: { onRestored?: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function run() {
    if (!file) return;
    setBusy(true); setError(""); setDone("");
    try {
      const r = await restoreBackup(file);
      setDone(`Restored ${r.files} ${r.files === 1 ? "file" : "files"}. Sign in with an account from the backup.`);
      onRestored?.();
    } catch (e) {
      setError((e as Error).message || "The backup could not be restored. Nothing was changed.");
    } finally {
      setBusy(false);
      setFile(null);
    }
  }

  return (
    <div className="stack">
      <FileButton label="Restore from a backup file" accept=".json,application/json" hint="Choose a backup file (.json) you exported earlier." busy={busy} busyLabel="Restoring…"
        onFiles={(files) => { setError(""); setDone(""); setFile(files[0] ?? null); }} />
      <Alert>{error}</Alert>
      <StatusLine>{busy ? "Restoring…" : done}</StatusLine>
      <ConfirmDialog open={!!file && !busy} title="Restore from this backup?" confirmLabel="Restore" busyLabel="Restoring…" busy={busy}
        onConfirm={run} onCancel={() => setFile(null)}>
        <p>{IMPORT_CONFIRM_MESSAGE}</p>
        {file ? <p className="small muted">File: {file.name}</p> : null}
      </ConfirmDialog>
    </div>
  );
}

function StoryCallout() {
  return (
    <div className="panel story-callout">
      <div className="pb row">
        <div className="stack" style={{ flex: 1, gap: 2 }}>
          <strong>See the whole pipeline in two minutes</strong>
          <span className="muted small">The real app on a private copy: apply, allocate, sign, seal, publish, scan. Nothing touches live data.</span>
        </div>
        <ButtonLink href="/story" variant="primary">Story</ButtonLink>
      </div>
    </div>
  );
}

export default function LandingPage() {
  usePageTitle("Welcome");
  const router = useRouter();
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const mode = db ? landingMode(db, session) : null;

  useEffect(() => { if (mode === "signed_in") router.replace("/home"); }, [mode, router]);
  // Arriving here ends the sign-out redirect, so the next console URL opened in this tab goes to /sign-in?next=...
  useEffect(() => { if (mode && mode !== "signed_in") useApp.getState().setLeavingTo(null); }, [mode]);

  if (!mode || mode === "signed_in") return <LoadingScreen />;

  if (mode === "setup") {
    return (
      <div className="stack doc">
        <Intro />
        <StoryCallout />
        <p>{SERVER_MODE ? "Nothing has been set up on this server yet." : "Nothing has been set up in this browser yet."}</p>
        <HowItWorks />
        <div className="stack">
          <div className="row">
            <ButtonLink href="/setup" variant="primary">Set up the platform (first admin)</ButtonLink>
          </div>
          {SERVER_MODE ? null : <Restore />}
          {SERVER_MODE ? null : <p className="notice">Expected data here? Browsers can delete site data. Restore your latest backup.</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="stack doc">
      <Intro />
      <StoryCallout />
      <HowItWorks />
      <ul className="action-list">
        <li><Link href="/sign-in">Sign in</Link></li>
        <li><Link href="/register/firm">Register a firm</Link>: for companies that want to test a product.</li>
        <li><Link href="/register/facility">Register a facility</Link>: for a lab or range that tests products.</li>
        <li><Link href="/verify">Verify a sealed record</Link>: check a trial record file someone sent you.</li>
        <li><Link href="/guide">Walk-through guide</Link>: what has been set up so far.</li>
      </ul>
    </div>
  );
}
