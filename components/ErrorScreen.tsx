"use client";
// The recovery screen for a page that crashed (docs/plan.md 6.1; review S5). Plain language, no blank screen: the
// person can try again, reload, or download a raw copy of the data stored in this browser before doing anything else.
// Used by app/error.tsx (inside the layout) and app/global-error.tsx (when the layout itself failed).
import { useEffect, useState } from "react";
import { recordDiagnostic } from "@/lib/client/diagnostics";
import { downloadBlob } from "@/lib/client/files";
import { readRawData } from "@/lib/client/rawData";
import { Alert, Button, Head, Panel } from "./ui";

export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const code = error.digest || error.name || "unexpected";
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { recordDiagnostic("render", code); }, [code]);

  async function download() {
    setBusy(true); setMessage("");
    const raw = await readRawData();
    if (raw) {
      downloadBlob(new Blob([JSON.stringify(raw)], { type: "application/octet-stream" }), "astratest-raw-data.json");
    } else {
      setMessage("No data could be read from this browser. If you expected data here, do not clear site data yet; try another tab or browser profile.");
    }
    setBusy(false);
  }

  return (
    <main id="main" className="public-main" tabIndex={-1}>
      <Head title="Something went wrong" />
      <Panel>
        <div className="pb stack">
          <p role="alert">This page could not be shown. The data stored in this browser has not been changed.</p>
          <p>Try again first. If it keeps happening, download a copy of your data before you do anything else, then reload the page.</p>
          <div className="row">
            <Button variant="primary" onClick={reset}>Try again</Button>
            <Button onClick={() => window.location.reload()}>Reload this page</Button>
            <Button onClick={download} busy={busy} busyLabel="Reading data…">Download raw data</Button>
          </div>
          <Alert>{message}</Alert>
          <p className="small muted">Error code: {code}</p>
        </div>
      </Panel>
    </main>
  );
}
