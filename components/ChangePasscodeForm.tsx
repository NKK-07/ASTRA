"use client";
// Change passcode: current passcode, new passcode twice (docs/plan.md 5.1). Shared by /change-passcode (forced or
// voluntary) and /account. The current passcode is checked in the browser first; the command only stores the new
// hash. The plain passcodes live in the form only until the submit finishes.
import { useRef, useState, type FormEvent } from "react";
import { SERVER_MODE } from "@/lib/client/mode";
import { verifyPasscode, hashPasscode, passcodeProblem } from "@/lib/core/passcode";
import { dispatch, useApp } from "@/lib/client/store";
import { Alert, Button, Input, StatusLine, useFocusFirstInvalid } from "./ui";

export default function ChangePasscodeForm({ onDone }: { onDone?: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; again?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const formRef = useFocusFirstInvalid(errors);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setDone(false);
    const nextErr: typeof errors = {};
    if (!current) nextErr.current = "Enter your current passcode.";
    const problem = passcodeProblem(next);
    if (problem) nextErr.next = problem;
    else if (next === current) nextErr.next = "Choose a passcode different from the current one.";
    if (again !== next) nextErr.again = "The two new passcodes do not match.";
    setErrors(nextErr);
    if (Object.keys(nextErr).length) return;

    const { db, session } = useApp.getState();
    const account = db?.accounts.find((a) => a.id === session?.accountId);
    if (!account) { setAlert("Sign in first."); return; }
    setBusy(true);
    try {
      if (SERVER_MODE) {
        // The server holds the hash. It checks the typed passcode itself and refuses a wrong one.
        await dispatch("changePasscode", { currentPasscode: current, passcode: await hashPasscode(next) } as never);
        setCurrent(""); setNext(""); setAgain(""); setErrors({});
        setDone(true);
        onDone?.();
        return;
      }
      if (!(await verifyPasscode(current, account.passcode))) {
        setErrors({ current: "Passcode does not match." });
        setCurrent("");
        currentRef.current?.focus();
        return;
      }
      const hashed = await hashPasscode(next);
      await dispatch("changePasscode", { previousHashB64: account.passcode.hashB64, passcode: hashed });
      setCurrent(""); setNext(""); setAgain(""); setErrors({});
      setDone(true);
      onDone?.();
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="stack" onSubmit={submit} noValidate>
      <Input ref={currentRef} label="Current passcode" required type="password" autoComplete="current-password" value={current}
        onChange={(e) => setCurrent(e.target.value)} error={errors.current} />
      <Input label="New passcode" required type="password" autoComplete="new-password" value={next} hint="At least 8 characters."
        onChange={(e) => setNext(e.target.value)} error={errors.next} />
      <Input label="New passcode again" required type="password" autoComplete="new-password" value={again}
        onChange={(e) => setAgain(e.target.value)} error={errors.again} />
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">Change passcode</Button>
      </div>
      <StatusLine>{done ? "Passcode changed." : busy ? "Saving…" : ""}</StatusLine>
    </form>
  );
}
