"use client";
// The frame around every console page (docs/plan.md 6.1 to 6.5, M1-12): skip link, prototype banner, header with
// identity and organisation switcher, breadcrumbs, the rail (navigation for the current organisation), a Menu sheet
// below 900 px, and the footer with the privacy line. Pages render inside it; the layout has already waited for the
// database and the session (DbGate, RequireSession), so nothing here runs on the server.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { SERVER_MODE, STORY_MODE } from "@/lib/client/mode";
import { chooseOrganisation, signOut } from "@/lib/client/session";
import { useApp } from "@/lib/client/store";
import { truncate } from "@/lib/core/text";
import { activeHref, navFor, type NavGroup } from "@/lib/domain/views/nav";
import { identityLine, type SessionView } from "@/lib/domain/views/session";
import { useSessionView } from "./Guard";
import { Banner, Button } from "./ui";

export const SERVER_BANNER = "Prototype: data is shared on the server, but files stay in the browser that uploaded them. Do not enter real personal or defence data yet.";
export const PROTOTYPE_BANNER = "Prototype authentication: accounts and data live only in this browser. Do not use real passcodes.";
export const PRIVACY_LINE = "Prototype: all data is stored in this browser. Privacy rules are applied by the interface; anyone with access to this browser's developer tools can read everything.";
export const NAME_LIMIT = 32;

/** First focusable element on every page. */
export function SkipLink() {
  return <a className="skip-link" href="#main">Skip to main content</a>;
}

export const STORY_BANNER = "Story mode: a private copy in this browser. Nothing here touches the live platform.";

export function ProtoBanner() {
  // Story mode is known only in the browser; reading it after mount keeps the server and client render the same.
  const [story, setStory] = useState(false);
  useEffect(() => setStory(STORY_MODE), []);
  return <div className={`proto-banner${story ? " story" : ""}`} role="note">{story ? STORY_BANNER : SERVER_MODE ? SERVER_BANNER : PROTOTYPE_BANNER}</div>;
}

export function BrandLink({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="mark">
      <img src="/icon.svg" width={24} height={24} alt="" />
      <span>AstraTest Bharat</span>
    </Link>
  );
}

export interface Crumb { label: string; href?: string }

function Crumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          const text = truncate(c.label, NAME_LIMIT);
          return (
            <li key={i}>
              {c.href && !last ? <Link href={c.href} title={c.label}>{text}</Link> : <span aria-current={last ? "page" : undefined} title={c.label}>{text}</span>}
              {!last ? <i aria-hidden="true">/</i> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function RailNav({ groups, current, label = "Main" }: { groups: NavGroup[]; current: string | null; label?: string }) {
  return (
    <nav aria-label={label} className="rail-nav">
      {groups.map((g, gi) => (
        <div key={gi}>
          {g.label ? <p className="rg">{g.label}</p> : null}
          <ul className="ri-list">
            {g.items.map((it) => (
              <li key={it.href}>
                <Link href={it.href} className="ri" aria-current={it.href === current ? "page" : undefined} aria-label={it.countLabel}>
                  <span>{it.label}</span>
                  {it.count ? <span className="c" aria-hidden="true">{it.count}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function OrgSwitcher({ view, onSwitched }: { view: SessionView; onSwitched: () => void }) {
  const router = useRouter();
  const selectId = useId(); // rendered in the header and in the Menu sheet at once, so the id must be unique per instance
  if (view.memberships.length < 2 || !view.current) return null;
  return (
    <div className="org-switch">
      <label className="visually-hidden" htmlFor={selectId}>Organisation</label>
      <select id={selectId} className="input select" value={view.current.orgId}
        onChange={(e) => { void Promise.resolve(chooseOrganisation(e.target.value)).then((ok) => { if (ok) { onSwitched(); router.replace("/home"); } }); }}>
        {view.memberships.map((m) => <option key={m.orgId} value={m.orgId}>{m.orgName}</option>)}
      </select>
    </div>
  );
}

function AccountBlock({ view, onNavigate }: { view: SessionView; onNavigate?: () => void }) {
  const [busy, setBusy] = useState(false);
  const cur = view.current;
  return (
    <div className="foot">
      <b title={view.name}>{truncate(view.name, NAME_LIMIT)}</b>
      {cur ? <div title={cur.orgName}>{truncate(cur.orgName, NAME_LIMIT)}</div> : null}
      {cur && cur.roleLabels.length ? <div>{cur.roleLabels.join(", ")}</div> : null}
      <div className="row foot-actions">
        <Link href="/account" onClick={onNavigate}>Account</Link>
        <button type="button" className="linklike" disabled={busy} aria-busy={busy || undefined} onClick={async () => { setBusy(true); await signOut(); }}>
          {busy ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </div>
  );
}

function MenuSheet({ open, onClose, view, groups, current }: { open: boolean; onClose: () => void; view: SessionView; groups: NavGroup[]; current: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) { if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", ""); }
    else if (!open && dlg.open) dlg.close();
  }, [open]);
  return (
    <dialog ref={ref} id="menu-sheet" className="sheet" aria-label="Menu" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if ((e.target as HTMLElement).closest("a")) onClose(); }}>
      <div className="spread sheet-head">
        <p className="sheet-title">Menu</p>
        <Button onClick={onClose}>Close</Button>
      </div>
      <p className="small muted" title={identityLine(view)}>{truncate(identityLine(view), 64)}</p>
      <OrgSwitcher view={view} onSwitched={onClose} />
      <RailNav groups={groups} current={current} label="Menu" />
      <AccountBlock view={view} onNavigate={onClose} />
    </dialog>
  );
}

export interface ShellProps {
  /** Page name; becomes the browser tab title "{title} · AstraTest Bharat". */
  title?: string;
  /** Breadcrumbs for detail pages; the last item is the current page. */
  crumbs?: Crumb[];
  children: ReactNode;
}

export default function Shell({ title, crumbs, children }: ShellProps) {
  const pathname = usePathname() ?? "";
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const stale = useApp((s) => s.stale);
  const view = useSessionView();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { document.title = title ? `${title} · AstraTest Bharat` : "AstraTest Bharat"; }, [title]);

  // close the sheet after navigating, and when the viewport grows to the desktop layout
  useEffect(() => { setMenuOpen(false); }, [pathname]);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
    const onChange = () => { if (mq.matches) setMenuOpen(false); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !menuOpen) menuButton.current?.focus();
    wasOpen.current = menuOpen;
  }, [menuOpen]);

  const groups = useMemo(() => (db ? navFor(db, session) : []), [db, session]);
  const current = useMemo(() => activeHref(groups, pathname), [groups, pathname]);

  return (
    <>
      <SkipLink />
      <ProtoBanner />
      <div className="shell">
        <header className="bar">
          <BrandLink href="/home" />
          <div className="sp" />
          {view ? <OrgSwitcher view={view} onSwitched={() => setMenuOpen(false)} /> : null}
          {view ? (
            <Link href="/account" className="who" title={identityLine(view)}>
              <span className="av" aria-hidden="true">{view.name.trim().slice(0, 1).toUpperCase()}</span>
              <span className="who-text">{truncate(view.name, NAME_LIMIT)}</span>
            </Link>
          ) : null}
          <button ref={menuButton} type="button" className="btn menu-btn" aria-expanded={menuOpen} aria-controls="menu-sheet" onClick={() => setMenuOpen(true)}>Menu</button>
        </header>

        <div className="rail">
          <RailNav groups={groups} current={current} />
          {view ? <AccountBlock view={view} /> : null}
        </div>

        <div className="col">
          {stale ? (
            <div className="stale-wrap">
              <Banner tone="warn" title="Changed in another tab." role="status">
                This data changed in another tab. The page has been refreshed; please repeat your last action.
              </Banner>
            </div>
          ) : null}
          <main id="main" tabIndex={-1}>
            <div className="view">
              {crumbs && crumbs.length ? <Crumbs crumbs={crumbs} /> : null}
              {children}
            </div>
          </main>
          <footer className="page-foot">{PRIVACY_LINE}</footer>
        </div>
      </div>
      {view ? <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} view={view} groups={groups} current={current} /> : null}
    </>
  );
}
