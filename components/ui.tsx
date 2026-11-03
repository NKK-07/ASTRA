"use client";
// Shared primitives (docs/plan.md 6.3 and 6.4). New components use only these and the tokens in app/globals.css.
// Nothing here touches browser storage or crypto; everything is safe to render on the server.
import Link from "next/link";
import {
  forwardRef, useEffect, useId, useRef,
  type AnchorHTMLAttributes, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes
} from "react";

export type Tone = "a" | "i" | "r" | "ok" | "s";
const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** Status marker. The text always says the status; colour is never the only signal. */
export const Tag = ({ tone = "s", children }: { tone?: Tone; children: ReactNode }) => <span className={`tag t-${tone}`}>{children}</span>;

export function Panel({ title, meta, actions, children, className = "" }: { title?: ReactNode; meta?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || meta || actions) && (
        <div className="ph">
          <h2>{title}</h2>
          <div className="row">{meta && <span className="meta">{meta}</span>}{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

/** The page title block. Renders the page's one h1. */
export function Head({ eyebrow, title, sub, right, big }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; big?: boolean }) {
  return (
    <div className="head">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className={`h1 ${big ? "big" : ""}`}>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export interface StripItem { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "a" | "i" | "r" }

/** A row of figures in one panel (for example the admin overview). */
export function Strip({ items, label }: { items: StripItem[]; label?: string }) {
  return (
    <dl className="strip" aria-label={label}>
      {items.map((it, i) => (
        <div key={i}>
          <dt className="l">{it.label}</dt>
          <dd className="v">{it.value}</dd>
          {it.sub && <dd className={`s ${it.tone ?? ""}`}>{it.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Title, one or two sentences of what to do, and the action. Every list renders one when empty. */
export function EmptyState({ title, children, action, as: Heading = "p" }: { title: ReactNode; children?: ReactNode; action?: ReactNode; as?: "p" | "h2" | "h3" }) {
  return (
    <div className="empty">
      <Heading className="empty-title">{title}</Heading>
      {children && <p>{children}</p>}
      {action && <div className="row empty-action">{action}</div>}
    </div>
  );
}

export type BannerTone = "info" | "warn" | "danger" | "ok";
/** A bold plain word, then the sentence. Mapping of tones is in plan 6.2. */
export function Banner({ tone = "info", title, children, role, className }: { tone?: BannerTone; title: ReactNode; children?: ReactNode; role?: "status" | "alert" | "note"; className?: string }) {
  return (
    <div className={cx("banner", tone !== "info" && tone, className)} role={role}>
      <b>{title}</b>{children ? <> {children}</> : null}
    </div>
  );
}

/**
 * An error block directly above the action bar. role="alert" and it takes focus when it appears or its text changes,
 * so the person hears it. Renders nothing for an empty message.
 */
export function Alert({ children, className }: { children?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const has = !!children;
  const text = typeof children === "string" ? children : null; // JSX children are new objects every render: key on text only
  useEffect(() => { if (has) ref.current?.focus(); }, [has, text]);
  if (!has) return null;
  return <div ref={ref} className={cx("alert", className)} role="alert" tabIndex={-1}>{children}</div>;
}

/** The page's polite live region for busy and success messages. Always rendered so announcements are picked up. */
export function StatusLine({ children, className }: { children?: ReactNode; className?: string }) {
  return <p className={cx("status-line", "small", className)} role="status" aria-live="polite">{children}</p>;
}

export function LoadingScreen({ children = "Loading data stored in this browser…" }: { children?: ReactNode }) {
  return <div className="loading" role="status">{children}</div>;
}

// ---------- forms ----------

interface FieldShell {
  label: ReactNode;
  /** Every field says "(required)" or "(optional)" next to its label. */
  required: boolean;
  hint?: ReactNode;
  /** Shown under the field; sets aria-invalid. */
  error?: string | null;
  className?: string;
}

function ids(explicit: string | undefined, auto: string) {
  const id = explicit ?? auto;
  return { id, hintId: `${id}-hint`, errorId: `${id}-error` };
}

function describedBy(hasHint: boolean, hasError: boolean, hintId: string, errorId: string, extra?: string) {
  const parts = [extra, hasHint ? hintId : "", hasError ? errorId : ""].filter(Boolean).join(" ");
  return parts || undefined;
}

function FieldFrame({ label, required, hint, error, className, id, hintId, errorId, children, counter }: FieldShell & { id: string; hintId: string; errorId: string; children: ReactNode; counter?: ReactNode }) {
  return (
    <div className={cx("field", className)}>
      <label htmlFor={id}>{label} <span className="req">({required ? "required" : "optional"})</span></label>
      {hint ? <p className="hint" id={hintId}>{hint}</p> : null}
      {children}
      {counter}
      {error ? <p className="error" id={errorId} role="alert">{error}</p> : null}
    </div>
  );
}

const Counter = ({ value, max }: { value: unknown; max?: number }) =>
  max && typeof value === "string" ? <p className="hint counter" aria-hidden="true">{value.length} / {max}</p> : null;

export type InputProps = FieldShell & Omit<InputHTMLAttributes<HTMLInputElement>, "required">;

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, required, hint, error, className, id: explicit, "aria-describedby": extraDesc, ...rest }, ref) {
  const { id, hintId, errorId } = ids(explicit, useId());
  return (
    <FieldFrame label={label} required={required} hint={hint} error={error} className={className} id={id} hintId={hintId} errorId={errorId}
      counter={<Counter value={rest.value} max={typeof rest.maxLength === "number" ? rest.maxLength : undefined} />}>
      <input ref={ref} id={id} className="input" aria-required={required || undefined} aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(!!hint, !!error, hintId, errorId, extraDesc)} {...rest} />
    </FieldFrame>
  );
});

export type TextareaProps = FieldShell & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "required">;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ label, required, hint, error, className, id: explicit, "aria-describedby": extraDesc, ...rest }, ref) {
  const { id, hintId, errorId } = ids(explicit, useId());
  return (
    <FieldFrame label={label} required={required} hint={hint} error={error} className={className} id={id} hintId={hintId} errorId={errorId}
      counter={<Counter value={rest.value} max={typeof rest.maxLength === "number" ? rest.maxLength : undefined} />}>
      <textarea ref={ref} id={id} className="input textarea" aria-required={required || undefined} aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(!!hint, !!error, hintId, errorId, extraDesc)} {...rest} />
    </FieldFrame>
  );
});

export type SelectProps = FieldShell & Omit<SelectHTMLAttributes<HTMLSelectElement>, "required">;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ label, required, hint, error, className, id: explicit, children, "aria-describedby": extraDesc, ...rest }, ref) {
  const { id, hintId, errorId } = ids(explicit, useId());
  return (
    <FieldFrame label={label} required={required} hint={hint} error={error} className={className} id={id} hintId={hintId} errorId={errorId}>
      <select ref={ref} id={id} className="input select" aria-required={required || undefined} aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(!!hint, !!error, hintId, errorId, extraDesc)} {...rest}>{children}</select>
    </FieldFrame>
  );
});

export type CheckboxProps = { label: ReactNode; hint?: ReactNode; error?: string | null; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

/** A single tick box. The label wraps the control, so the whole line is the click target. */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox({ label, hint, error, className, id: explicit, "aria-describedby": extraDesc, ...rest }, ref) {
  const { id, hintId, errorId } = ids(explicit, useId());
  return (
    <div className={cx("field", className)}>
      <label className="cbx" htmlFor={id}>
        <input ref={ref} id={id} type="checkbox" aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(!!hint, !!error, hintId, errorId, extraDesc)} {...rest} />
        <span>{label}</span>
      </label>
      {hint ? <p className="hint" id={hintId}>{hint}</p> : null}
      {error ? <p className="error" id={errorId} role="alert">{error}</p> : null}
    </div>
  );
});

export interface RadioOption { value: string; label: ReactNode; hint?: ReactNode; disabled?: boolean }

/** A group of choices in a fieldset with a legend. */
export function RadioGroup({ legend, required, options, value, onChange, hint, error, name, className }: {
  legend: ReactNode; required: boolean; options: RadioOption[]; value: string; onChange: (value: string) => void;
  hint?: ReactNode; error?: string | null; name?: string; className?: string;
}) {
  const auto = useId();
  const groupName = name ?? auto;
  const hintId = `${groupName}-hint`;
  const errorId = `${groupName}-error`;
  return (
    <fieldset className={cx("field", "radio-group", className)} aria-describedby={describedBy(!!hint, !!error, hintId, errorId)} aria-invalid={error ? true : undefined}>
      <legend>{legend} <span className="req">({required ? "required" : "optional"})</span></legend>
      {hint ? <p className="hint" id={hintId}>{hint}</p> : null}
      {options.map((o) => (
        <label key={o.value} className="cbx">
          <input type="radio" name={groupName} value={o.value} checked={value === o.value} disabled={o.disabled} onChange={() => onChange(o.value)} />
          <span>{o.label}{o.hint ? <span className="hint block">{o.hint}</span> : null}</span>
        </label>
      ))}
      {error ? <p className="error" id={errorId} role="alert">{error}</p> : null}
    </fieldset>
  );
}

/**
 * Field errors move focus to the first invalid control (review S9). Attach the returned ref to the <form> and pass the
 * errors object the form keeps in state: every failed submit sets a new object, so focus moves each time. The error
 * text itself is announced because each field's error paragraph has role="alert".
 */
export function useFocusFirstInvalid<T extends HTMLElement = HTMLFormElement>(errors: object | null | undefined) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!errors || Object.keys(errors).length === 0) return;
    const bad = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = bad?.tagName === "FIELDSET" ? bad.querySelector<HTMLElement>("input,select,textarea") : bad;
    target?.focus();
  }, [errors]);
  return ref;
}

// ---------- buttons ----------

type Variant = "default" | "primary" | "danger" | "ghost";
const variantClass: Record<Variant, string> = { default: "", primary: "p", danger: "danger", ghost: "g" };

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  /** While true the button shows `busyLabel`, is disabled, sets aria-busy and ignores clicks. */
  busy?: boolean;
  busyLabel?: ReactNode;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "default", busy = false, busyLabel, className, children, onClick, disabled, type = "button", ...rest }, ref) {
  return (
    <button ref={ref} type={type} className={cx("btn", variantClass[variant], className)} disabled={disabled || busy} aria-busy={busy || undefined}
      onClick={(e) => { if (busy) { e.preventDefault(); return; } onClick?.(e); }} {...rest}>
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
});

/** A link that looks like a button (navigation, not an action). */
export function ButtonLink({ href, variant = "default", className, children, ...rest }: { href: string; variant?: Variant } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return <Link href={href} className={cx("btn", variantClass[variant], className)} {...rest}>{children}</Link>;
}

// ---------- disclosure ----------

/** Native details/summary: keyboard and screen reader behaviour comes for free, and print expands it. */
export function Disclosure({ summary, children, open, className }: { summary: ReactNode; children: ReactNode; open?: boolean; className?: string }) {
  return (
    <details className={cx("disclosure", className)} open={open}>
      <summary>{summary}</summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}

// ---------- page title ----------

/** Sets the browser tab title to "{title} · AstraTest Bharat". Runs in an effect, never during render. */
export function usePageTitle(title: string): void {
  useEffect(() => { document.title = `${title} · AstraTest Bharat`; }, [title]);
}
