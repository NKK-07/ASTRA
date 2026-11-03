"use client";
// Create a reserved window (docs/plan.md 6.1, M4-02): first day, number of days (3 unless changed), hours per day and the
// last day to request. The quarter and the dates are shown live as the person types, and a window that would cross a
// financial-year quarter says so before anything is sent.
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { formatDate } from "@/lib/client/format";
import { dispatch } from "@/lib/client/store";
import { isISODate } from "@/lib/core/dates";
import { fyQuarterOf, inOneQuarter } from "@/lib/core/quarter";
import { CLOSES_BEFORE_MESSAGE, DEFAULT_WINDOW_DAYS, MAX_WINDOW_DAYS, quarterMessage, windowDays } from "@/lib/domain/commands/windows";
import { Alert, Button, Input, Panel, StatusLine, useFocusFirstInvalid } from "./ui";

type Errors = Partial<Record<"start" | "count" | "hours" | "closes", string>>;

export default function WindowForm() {
  const router = useRouter();
  const [start, setStart] = useState("");
  const [count, setCount] = useState(String(DEFAULT_WINDOW_DAYS));
  const [hours, setHours] = useState("");
  const [closes, setCloses] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  // What the person has typed so far, as far as it makes sense.
  const n = count.trim() === "" ? Number.NaN : Number(count);
  const preview = useMemo(() => {
    if (!isISODate(start) || !Number.isInteger(n) || n < 1 || n > MAX_WINDOW_DAYS) return null;
    const days = windowDays(start, n);
    return { days, quarter: fyQuarterOf(start), oneQuarter: inOneQuarter(days) };
  }, [start, n]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert("");
    const errs: Errors = {};
    if (!isISODate(start)) errs.start = "Choose the first day of the window";
    if (!Number.isInteger(n) || n < 1 || n > MAX_WINDOW_DAYS) errs.count = `Days must be a whole number from 1 to ${MAX_WINDOW_DAYS}`;
    const h = hours.trim() === "" ? Number.NaN : Number(hours);
    if (!(h >= 1 && h <= 24)) errs.hours = "Hours per day must be between 1 and 24";
    if (!isISODate(closes)) errs.closes = "Choose the last day firms can request a slot";
    if (preview && !preview.oneQuarter) errs.start = quarterMessage(start);
    if (!errs.closes && preview && closes >= preview.days[0]) errs.closes = CLOSES_BEFORE_MESSAGE;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const r = await dispatch("createWindow", { startDate: start, dayCount: n, dayHours: h, closesOn: closes });
      router.push(`/windows/${encodeURIComponent(r.windowId)}`);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
      setBusy(false);
    }
  }

  return (
    <Panel title="Create a window">
      <form ref={formRef} className="pb stack" onSubmit={submit} noValidate>
        <p className="hint">The SOP reserves three days per quarter at proof ranges for developmental projects. The window starts as a draft; you open it for requests on the next page.</p>
        <div className="grid g2">
          <Input label="First day" required type="date" value={start} onChange={(e) => setStart(e.target.value)} error={errors.start} />
          <Input label="Number of days" required inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} error={errors.count}
            hint={`Consecutive days from the first day. ${DEFAULT_WINDOW_DAYS} unless you change it.`} />
          <Input label="Range hours per day" required inputMode="decimal" placeholder="e.g. 8" value={hours} onChange={(e) => setHours(e.target.value)} error={errors.hours}
            hint="Time available for set-up and trials each day. 1 to 24." />
          <Input label="Last day to request a slot" required type="date" value={closes} onChange={(e) => setCloses(e.target.value)} error={errors.closes}
            hint="Must be before the first day." />
        </div>
        <div className="notice" role="status" aria-live="polite">
          {preview ? (
            <>
              <b>{preview.quarter.label}</b>
              <br />
              {preview.days.map((d) => formatDate(d)).join(", ")}
              {!preview.oneQuarter ? <><br /><b>{quarterMessage(start)}</b></> : null}
            </>
          ) : "Choose the first day to see its quarter and the dates."}
        </div>
        <Alert>{alert}</Alert>
        <div className="row"><Button type="submit" variant="primary" busy={busy} busyLabel="Creating…">Create window</Button></div>
        <StatusLine>{busy ? "Creating…" : ""}</StatusLine>
      </form>
    </Panel>
  );
}
