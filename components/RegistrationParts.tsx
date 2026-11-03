"use client";
// Pieces both registration wizards share (docs/plan.md 5.3 and 5.4): the account step, the address fields, the read-only
// summary on the last step and the "registered" panel. The wizards own all the data; nothing here stores anything.
import { Fragment, type ReactNode } from "react";
import { passcodeProblem } from "@/lib/core/passcode";
import { Banner, Button, ButtonLink, Input, Panel, RadioGroup } from "./ui";

// ---------- account ----------

export interface AccountState { useNewAccount: boolean; name: string; email: string; passcode: string; again: string }
export const emptyAccount: AccountState = { useNewAccount: false, name: "", email: "", passcode: "", again: "" };
export type AccountErrors = Partial<Record<"choice" | "name" | "email" | "passcode" | "again", string>>;

export interface SignedInAs { name: string; mustChangePasscode: boolean }

/** True when the registration will use the account the person is signed in with. */
export const usesCurrentAccount = (a: AccountState, signedIn: SignedInAs | null): boolean => !!signedIn && !a.useNewAccount;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problems on step 1, by field. An empty object means the step is complete. `emails` are the addresses already used in this browser. */
export function accountErrors(a: AccountState, signedIn: SignedInAs | null, emails: ReadonlySet<string>): AccountErrors {
  const e: AccountErrors = {};
  if (signedIn && a.useNewAccount) { e.choice = "Sign out first to create a new account."; return e; }
  if (usesCurrentAccount(a, signedIn)) {
    if (signedIn!.mustChangePasscode) e.choice = "Choose a new passcode first, then register.";
    return e;
  }
  if (!a.name.trim()) e.name = "Enter your name.";
  const email = a.email.trim().toLowerCase();
  if (!EMAIL.test(email)) e.email = "Enter an email address like name@example.com.";
  else if (emails.has(email)) e.email = "An account with this email already exists in this browser. Sign in with it instead.";
  const problem = passcodeProblem(a.passcode);
  if (problem) e.passcode = problem;
  if (a.again !== a.passcode) e.again = "The two passcodes do not match.";
  return e;
}

export function AccountStep({ value, onChange, errors, signedIn, onSignOut, signingOut }: {
  value: AccountState; onChange: (next: AccountState) => void; errors: AccountErrors;
  signedIn: SignedInAs | null; onSignOut: () => void; signingOut?: boolean;
}) {
  const set = (patch: Partial<AccountState>) => onChange({ ...value, ...patch });
  if (signedIn) {
    return (
      <div className="stack">
        <RadioGroup legend="Which account is registering?" required value={value.useNewAccount ? "new" : "current"} onChange={(v) => set({ useNewAccount: v === "new" })}
          error={errors.choice}
          options={[
            { value: "current", label: `Register with my current account (${signedIn.name})`, hint: "You keep your passcode. You will be able to switch between this organisation and your others." },
            { value: "new", label: "Create a new account", hint: "You need to sign out first." }
          ]} />
        {value.useNewAccount ? (
          <div className="row">
            <Button onClick={onSignOut} busy={signingOut} busyLabel="Signing out…">Sign out and create a new account</Button>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="stack">
      <p>This creates your account. You will use this email and passcode to sign in.</p>
      <Input label="Your name" required value={value.name} maxLength={120} autoComplete="name" onChange={(e) => set({ name: e.target.value })} error={errors.name} />
      <Input label="Email" required type="email" value={value.email} maxLength={200} autoComplete="email" onChange={(e) => set({ email: e.target.value })} error={errors.email} />
      <Input label="Passcode" required type="password" value={value.passcode} autoComplete="new-password" onChange={(e) => set({ passcode: e.target.value })} error={errors.passcode}
        hint="At least 8 characters. Do not use a real passcode: this prototype keeps accounts only in this browser." />
      <Input label="Passcode again" required type="password" value={value.again} autoComplete="new-password" onChange={(e) => set({ again: e.target.value })} error={errors.again} />
    </div>
  );
}

// ---------- address ----------

export interface AddressState { line1: string; line2: string; city: string; state: string; pin: string }
export const emptyAddress: AddressState = { line1: "", line2: "", city: "", state: "", pin: "" };
export type AddressErrors = Partial<Record<keyof AddressState, string>>;

export function addressErrors(a: AddressState): AddressErrors {
  const e: AddressErrors = {};
  if (!a.line1.trim()) e.line1 = "Enter the first line of the address.";
  if (!a.city.trim()) e.city = "Enter the city or town.";
  if (!a.state.trim()) e.state = "Enter the state.";
  if (!/^\d{6}$/.test(a.pin.trim())) e.pin = "Enter the 6-digit PIN code.";
  return e;
}

export function AddressFields({ value, onChange, errors }: { value: AddressState; onChange: (next: AddressState) => void; errors: AddressErrors }) {
  const set = (patch: Partial<AddressState>) => onChange({ ...value, ...patch });
  return (
    <>
      <Input label="Address line 1" required value={value.line1} maxLength={200} autoComplete="address-line1" onChange={(e) => set({ line1: e.target.value })} error={errors.line1} />
      <Input label="Address line 2" required={false} value={value.line2} maxLength={200} autoComplete="address-line2" onChange={(e) => set({ line2: e.target.value })} />
      <div className="grid g2">
        <Input label="City or town" required value={value.city} maxLength={80} autoComplete="address-level2" onChange={(e) => set({ city: e.target.value })} error={errors.city} />
        <Input label="State" required value={value.state} maxLength={80} autoComplete="address-level1" onChange={(e) => set({ state: e.target.value })} error={errors.state} />
      </div>
      <Input label="PIN code" required value={value.pin} maxLength={6} inputMode="numeric" autoComplete="postal-code" onChange={(e) => set({ pin: e.target.value })} error={errors.pin} />
    </>
  );
}

export const addressText = (a: AddressState): string => [a.line1.trim(), a.line2.trim(), `${a.city.trim()}, ${a.state.trim()} ${a.pin.trim()}`].filter(Boolean).join(", ");

// ---------- summary and done ----------

/** Read-only list of what will be registered, for the last step. A row with no value is left out. */
export function SummaryList({ title, rows }: { title: string; rows: [label: string, value: ReactNode][] }) {
  return (
    <section aria-label={title} className="summary">
      <h3 className="section-title small-title">{title}</h3>
      <dl className="kv">
        {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([label, value]) => (
          <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>
        ))}
      </dl>
    </section>
  );
}

/** Shown in place of the wizard once the registration is saved. role="status" so it is announced. */
export function RegisteredPanel({ heading, children, href, cta }: { heading: string; children: ReactNode; href: string; cta: string }) {
  return (
    <div className="stack">
      <Banner tone="ok" title="Registration sent for verification." role="status">{children}</Banner>
      <Panel title={heading}>
        <div className="pb row">
          <ButtonLink href={href} variant="primary">{cta}</ButtonLink>
        </div>
      </Panel>
    </div>
  );
}
