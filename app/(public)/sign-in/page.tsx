"use client";
// Sign-in (docs/plan.md 5.1): accounts in this browser grouped by organisation; choosing one asks for its passcode.
// The query string (?next=) is read with useQuery; the searchParams prop is empty in the production build.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { Alert, Banner, Button, ButtonLink, EmptyState, Head, Input, LoadingScreen, Panel, usePageTitle } from "@/components/ui";
import { verifyPasscode } from "@/lib/core/passcode";
import { useQuery } from "@/lib/client/query";
import { SERVER_MODE } from "@/lib/client/mode";
import { fetchState, postSignIn } from "@/lib/client/serverApi";
import { clearSession, startSession } from "@/lib/client/session";
import { applyServerState, dispatch, useApp } from "@/lib/client/store";
import { afterSignInPath, defaultOrgFor, signInAccountCount, signInGroups } from "@/lib/domain/views/session";

const FILTER_FROM = 8;

function LocalSignIn() {
  usePageTitle("Sign in");
  const query = useQuery();
  const router = useRouter();
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const [filter, setFilter] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const passcodeRef = useRef<HTMLInputElement>(null);

  const total = db ? signInAccountCount(db) : 0;
  const groups = useMemo(() => (db ? signInGroups(db, filter) : []), [db, filter]);
  if (!db) return <LoadingScreen />;

  const account = chosen ? db.accounts.find((a) => a.id === chosen) : undefined;

  if (session && !leaving) {
    const me = db.accounts.find((a) => a.id === session.accountId);
    return (
      <div className="stack">
        <Head title="Sign in" />
        <Panel><div className="pb stack">
          <p>You are signed in{me ? ` as ${me.name}` : ""}. To use another account, sign out first.</p>
          <div className="row"><ButtonLink href="/home" variant="primary">Go to my home</ButtonLink></div>
        </div></Panel>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !account) return;
    setAlert("");
    if (!passcode) { setError("Enter your passcode."); passcodeRef.current?.focus(); return; }
    setBusy(true);
    try {
      const ok = await verifyPasscode(passcode, account.passcode);
      if (!ok) {
        setError("Passcode does not match.");
        setPasscode("");
        setBusy(false);
        passcodeRef.current?.focus();
        return;
      }
      const orgId = defaultOrgFor(db!, account.id);
      setLeaving(true);
      startSession({ accountId: account.id, orgId });
      try {
        await dispatch("recordSignIn", { accountId: account.id, orgId });
      } catch (err) {
        clearSession();
        throw err;
      }
      setPasscode("");
      router.replace(afterSignInPath({ mustChangePasscode: account.mustChangePasscode, orgId, next: query.next }));
    } catch (err) {
      setLeaving(false);
      setAlert((err as Error).message || "Could not sign in. Nothing was changed.");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Head title="Sign in" sub="Choose your account, then enter its passcode." />
      <Banner title="Prototype authentication.">Accounts live only in this browser. Do not use real passcodes. A platform admin can reset the passcode of another platform person on the People page; firm and facility accounts have no reset here. If the only platform admin forgets theirs, the data can be recovered only from a backup file.</Banner>
      {total === 0 ? (
        <Panel>
          <EmptyState title="No accounts in this browser yet." action={<Link href="/" className="btn">Go to the start page</Link>} />
        </Panel>
      ) : (
        <div className="grid g-37">
          <Panel title="Accounts in this browser">
            {total > FILTER_FROM ? (
              <div className="pb">
                <Input label="Filter accounts" required={false} type="search" value={filter} onChange={(e) => setFilter(e.target.value)} hint="Type a name, email or organisation." />
              </div>
            ) : null}
            {groups.length === 0 ? <EmptyState title="No account matches.">Try a different name, email or organisation.</EmptyState> : null}
            {groups.map((g) => (
              <div key={g.orgId} role="group" aria-label={g.orgName}>
                <p className="group-title">{g.orgName}</p>
                <ul className="pick-list">
                  {g.accounts.map((a) => (
                    <li key={a.accountId}>
                      <button type="button" className="pick" aria-pressed={chosen === a.accountId} disabled={busy}
                        onClick={() => { setChosen(a.accountId); setPasscode(""); setError(null); setAlert(""); setTimeout(() => passcodeRef.current?.focus(), 0); }}>
                        <span className="nm">{a.name}</span>
                        <span className="sb">{a.email}{a.roleLabels.length ? ` · ${a.roleLabels.join(", ")}` : ""}</span>
                        {a.mustChangePasscode ? <span className="sb hazard">First sign-in: you will choose a new passcode</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Panel>
          <Panel title={account ? `Passcode for ${account.name}` : "Passcode"}>
            {account ? (
              <form className="pb stack" onSubmit={submit} noValidate>
                <Input ref={passcodeRef} label="Passcode" required type="password" autoComplete="current-password" value={passcode}
                  onChange={(e) => setPasscode(e.target.value)} error={error} />
                <Alert>{alert}</Alert>
                <div className="row">
                  <Button type="submit" variant="primary" busy={busy} busyLabel="Checking passcode…">Sign in</Button>
                </div>
              </form>
            ) : (
              <EmptyState title="Choose an account">Pick your name from the list to enter your passcode.</EmptyState>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

// Server mode: the server checks the passcode and sets the session cookie. There is no list of accounts to pick from.
function ServerSignIn() {
  usePageTitle("Sign in");
  const query = useQuery();
  const router = useRouter();
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (!db) return <LoadingScreen />;

  if (session && !leaving) {
    const me = db.accounts.find((a) => a.id === session.accountId);
    return (
      <div className="stack">
        <Head title="Sign in" />
        <Panel><div className="pb stack">
          <p>You are signed in{me ? ` as ${me.name}` : ""}. To use another account, sign out first.</p>
          <div className="row"><ButtonLink href="/home" variant="primary">Go to my home</ButtonLink></div>
        </div></Panel>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!email.trim() || !passcode) { setError("Enter your email and passcode."); return; }
    setBusy(true);
    try {
      const r = await postSignIn(email, passcode);
      setLeaving(true);
      applyServerState(await fetchState());
      setPasscode("");
      router.replace(afterSignInPath({ mustChangePasscode: r.mustChangePasscode, orgId: r.session.orgId, next: query.next }));
    } catch (err) {
      setLeaving(false);
      setError((err as Error).message || "Could not sign in.");
      setPasscode("");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <Head title="Sign in" sub="Enter your email and passcode." />
      <Panel title="Sign in">
        <form className="pb stack" onSubmit={submit} noValidate>
          <Input label="Email" required type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="Passcode" required type="password" autoComplete="current-password" value={passcode} onChange={(e) => setPasscode(e.target.value)} error={error} />
          <div className="row">
            <Button type="submit" variant="primary" busy={busy} busyLabel="Checking passcode…">Sign in</Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}

export default function SignInPage() {
  return SERVER_MODE ? <ServerSignIn /> : <LocalSignIn />;
}
