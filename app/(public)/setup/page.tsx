"use client";
// First admin (docs/plan.md 5.2). Passcode hashing happens here, before dispatch; the command only stores the record.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { Alert, Banner, Button, ButtonLink, Head, Input, LoadingScreen, Panel, useFocusFirstInvalid, usePageTitle } from "@/components/ui";
import { hashPasscode, passcodeProblem } from "@/lib/core/passcode";
import { SERVER_MODE } from "@/lib/client/mode";
import { startSession } from "@/lib/client/session";
import { dispatch, useApp } from "@/lib/client/store";
import { platformIsSetUp } from "@/lib/domain/views/session";

interface Errors { setupCode?: string; name?: string; email?: string; passcode?: string; again?: string; orgName?: string }

export default function SetupPage() {
  usePageTitle("Set up the platform");
  const router = useRouter();
  const db = useApp((s) => s.db);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [again, setAgain] = useState("");
  const [orgName, setOrgName] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);
  const finishing = useRef(false); // true from the moment set-up succeeds, so the "already set up" panel never flashes

  if (!db) return <LoadingScreen />;
  if (platformIsSetUp(db) && !finishing.current) {
    return (
      <div className="stack">
        <Head title="The platform is already set up" />
        <Panel><div className="pb stack">
          <p>The platform is already set up. Sign in instead.</p>
          <div className="row"><ButtonLink href="/sign-in" variant="primary">Sign in</ButtonLink></div>
        </div></Panel>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert("");
    const errs: Errors = {};
    if (!name.trim()) errs.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = "Enter an email address like name@example.com.";
    const problem = passcodeProblem(passcode);
    if (problem) errs.passcode = problem;
    if (again !== passcode) errs.again = "The two passcodes do not match.";
    if (!orgName.trim()) errs.orgName = "Enter a name for the platform organisation.";
    if (SERVER_MODE && !setupCode.trim()) errs.setupCode = "Enter the set-up code.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const hashed = await hashPasscode(passcode);
      finishing.current = true; // before the commit re-renders this page with the platform set up
      const r = await dispatch("bootstrapPlatform", { name, email, passcode: hashed, orgName, ...(SERVER_MODE ? { setupToken: setupCode.trim() } : {}) });
      startSession({ accountId: r.accountId, orgId: r.orgId });
      if (!SERVER_MODE) await dispatch("recordSignIn", { accountId: r.accountId, orgId: r.orgId }); // on the server, set-up signs the person in itself
      router.replace("/admin");
    } catch (err) {
      finishing.current = false;
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Head title="Set up the platform" sub="Create the first platform admin account for this browser." />
      <Banner tone="warn" title="Prototype.">
        In this prototype, whoever sets up a browser becomes its platform admin. In production this account is issued by the Ministry.
      </Banner>
      <Panel>
        <form ref={formRef} className="pb stack" onSubmit={submit} noValidate>
          {SERVER_MODE ? <Input label="Set-up code" required type="password" value={setupCode} autoComplete="off" hint="The code the server owner configured for first-time set-up." onChange={(e) => setSetupCode(e.target.value)} error={errors.setupCode} /> : null}
          <Input label="Your name" required value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} error={errors.name} />
          <Input label="Email" required type="email" value={email} maxLength={200} autoComplete="email" onChange={(e) => setEmail(e.target.value)} error={errors.email} />
          <Input label="Passcode" required type="password" value={passcode} autoComplete="new-password" hint="At least 8 characters. Do not use a real passcode: this prototype keeps accounts only in this browser."
            onChange={(e) => setPasscode(e.target.value)} error={errors.passcode} />
          <Input label="Passcode again" required type="password" value={again} autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} error={errors.again} />
          <Input label="Platform organisation name" required value={orgName} maxLength={120} placeholder="Platform (MoD)" onChange={(e) => setOrgName(e.target.value)} error={errors.orgName} />
          <Alert>{alert}</Alert>
          <div className="row">
            <Button type="submit" variant="primary" busy={busy} busyLabel="Setting up…">Set up the platform</Button>
            <Link href="/">Cancel</Link>
          </div>
        </form>
      </Panel>
    </div>
  );
}
