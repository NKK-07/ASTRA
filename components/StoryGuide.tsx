"use client";
// The story guide: a panel at the bottom of every page while this tab is in story mode. It says what happens at each
// step, signs in the right person, opens the right page and lights up the one thing to click. Everything else on the
// page stays usable, only dimmed.
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { actAs, CAST, castOf, exitStory, readStep, restartStory, SIDE_LABEL, STEPS, storyBuilt, writeStep, type CastMember, type Target } from "@/lib/client/story";
import { useApp } from "@/lib/client/store";

const LIT = "story-lit";
const WHO_KEY = "astratest.story.who";

function textOf(el: Element): string { return (el.textContent ?? "").replace(/\s+/g, " ").trim(); }

function find(t: Target): HTMLElement | null {
  if ("css" in t) return document.querySelector<HTMLElement>(t.css);
  if ("panel" in t) {
    for (const s of Array.from(document.querySelectorAll<HTMLElement>("section.panel"))) {
      const h = s.querySelector(".ph h2");
      if (h && textOf(h).startsWith(t.panel)) return s;
    }
    return null;
  }
  const root: ParentNode = t.inDialog ? document.querySelector("dialog[open]") ?? document.createElement("div") : document;
  for (const b of Array.from(root.querySelectorAll<HTMLElement>("button, a.btn"))) {
    if (textOf(b) === t.button && !(b as HTMLButtonElement).disabled) return b;
  }
  return null;
}

export function goToStep(i: number, router: ReturnType<typeof useRouter>): void {
  const step = STEPS[i];
  const app = useApp.getState();
  writeStep(i);
  window.dispatchEvent(new Event("story-step"));
  if (!app.db) return;
  if (!step.who) app.setLeavingTo(step.path); // signing out on a console page: the guard goes to the step's page
  actAs(app.db, step.who);
  router.push(step.path);
}

export default function StoryGuide() {
  const router = useRouter();
  const pathname = usePathname();
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const [i, setI] = useState<number>(() => readStep());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [small, setSmall] = useState(false);
  const [built, setBuilt] = useState(() => storyBuilt());
  const step = STEPS[i];
  const done = useMemo(() => (db && step.done ? step.done(db) : false), [db, step]);
  const onPage = pathname === step.path;
  const actor = castOf(step.who);
  const [handover, setHandover] = useState<{ from: CastMember | null; to: CastMember } | null>(null);

  // A different person takes over: say so, big, for a moment. Each person has their own login. Who was last on
  // screen is kept in the tab's session, so a remount or a reload never repeats or swallows a handover.
  useEffect(() => {
    if (!built) return;
    const raw = window.sessionStorage.getItem(WHO_KEY);
    const prev: string | null | undefined = raw === null ? undefined : (JSON.parse(raw) as string | null);
    if (prev === step.who) return;
    window.sessionStorage.setItem(WHO_KEY, JSON.stringify(step.who));
    // It stays until the presenter presses Next (or clicks it): the first Next closes it, the next one moves on.
    setHandover({ from: prev === undefined ? null : castOf(prev), to: castOf(step.who) });
  }, [built, step.who]);

  // Colour the page by whose screen it is.
  useEffect(() => {
    if (!built) return;
    document.body.dataset.storySide = actor.side;
    return () => { delete document.body.dataset.storySide; };
  }, [built, actor.side]);

  useEffect(() => {
    const sync = () => { setI(readStep()); setBuilt(storyBuilt()); setError(null); };
    window.addEventListener("story-step", sync);
    return () => window.removeEventListener("story-step", sync);
  }, []);

  // After a reload the tab may have lost its person: put the step's person back.
  useEffect(() => {
    if (!built || !db) return;
    const want = step.who ? db.accounts.find((a) => a.email === step.who)?.id ?? null : null;
    if ((session?.accountId ?? null) !== want && onPage) actAs(db, step.who);
  }, [built, db, session, step, onPage]);

  // The spotlight: light up the first target found, and keep looking as the page changes.
  useEffect(() => {
    if (!built || small) return;
    let lit: HTMLElement | null = null;
    let scrolled = false;
    const start = Date.now();
    const tick = () => {
      const el = onPage ? step.targets.map(find).find((x): x is HTMLElement => !!x) ?? null : null;
      if (el !== lit) {
        lit?.classList.remove(LIT);
        lit = el;
        if (el) el.classList.add(LIT);
      }
      // Scroll once, after the navigation's own scroll to the top has happened.
      if (el && !scrolled && Date.now() - start > 450) { el.scrollIntoView({ behavior: "smooth", block: "center" }); scrolled = true; }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => { window.clearInterval(timer); lit?.classList.remove(LIT); };
  }, [built, small, onPage, step]);

  useEffect(() => {
    const a = document.activeElement as HTMLElement | null;
    if (built && a?.classList.contains("skip-link")) a.blur();
  }, [built, pathname]);

  useEffect(() => {
    if (!built) return;
    document.body.classList.add("story-on");
    return () => document.body.classList.remove("story-on");
  }, [built]);

  const go = useCallback((n: number) => { if (n >= 0 && n < STEPS.length) goToStep(n, router); }, [router]);
  // Next first closes a handover card, so the new person's screen is seen before the story moves on.
  const next = useCallback(() => { if (handover) setHandover(null); else go(i + 1); }, [handover, go, i]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!built || t?.closest("input, textarea, select, dialog") || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight" || (handover && (e.key === "Enter" || e.key === " "))) { e.preventDefault(); next(); }
      if (e.key === "ArrowLeft") { setHandover(null); go(i - 1); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [built, go, next, handover, i]);

  async function doIt() {
    if (!step.act || !db) return;
    setBusy(true); setError(null);
    try { actAs(db, step.who); await step.act(); }
    catch (e) { setError(e instanceof Error ? e.message : "That did not work. Nothing was changed."); }
    finally { setBusy(false); }
  }

  if (!built) return null;
  const overlay = handover ? (
    <div className={`story-handover side-${handover.to.side}`} role="status" aria-live="polite" onClick={() => setHandover(null)}>
      <div className="story-handover-card">
        <p className="story-eyebrow">{handover.from ? "Handing over" : "The story starts with"}</p>
        <div className="story-handover-row">
          {handover.from ? (<><Badge c={handover.from} /><span className="story-arrow" aria-hidden="true">→</span></>) : null}
          <Badge c={handover.to} big />
        </div>
        <h2 className="story-handover-name">{handover.to.name}</h2>
        <p className="story-handover-role">{handover.to.role} · {handover.to.org}</p>
        <p className="story-handover-note">{handover.to.who ? (handover.from ? "A different person, with their own login. The story signs them in for you." : "Every person in this story has their own login. The story signs each one in for you.") : "Signed out: no account, no app. Just the link in the QR code."}</p>
        <button type="button" className="btn p story-handover-next" autoFocus onClick={(e) => { e.stopPropagation(); setHandover(null); }}>Next: {handover.to.who ? `see ${handover.to.name}'s screen` : "see the public page"}</button>
      </div>
    </div>
  ) : null;

  if (small) {
    return (
      <><div className={`story-screen side-${actor.side}`}>{SIDE_LABEL[actor.side]}'s screen · {actor.name}</div>{overlay}
      <button type="button" className="story-pill" onClick={() => setSmall(false)}>
        Story · {i + 1} of {STEPS.length} · {step.title}
      </button></>
    );
  }

  return (
    <>
    <div className={`story-screen side-${actor.side}`}>{SIDE_LABEL[actor.side]}'s screen · {actor.name}</div>
    {overlay}
    <aside className={`story-guide side-${actor.side}`} aria-label="Story guide">
      <div className="story-progress" aria-hidden="true">
        {STEPS.map((_, n) => <span key={n} className={n < i ? "past" : n === i ? "now" : ""} />)}
      </div>
      <div className="story-body">
        <div className="story-text">
          <p className="story-eyebrow">Story · step {i + 1} of {STEPS.length}{done ? " · done" : ""}</p>
          <h2 className="story-title">{step.title}</h2>
          <p className="story-say">{step.say}</p>
          <div className="story-cast" aria-label="Who acts in the story">
            {CAST.map((c) => (
              <span key={c.initials} className={`story-cast-item side-${c.side}${c.who === step.who ? " now" : ""}`} title={`${c.name} · ${c.role} · ${c.org}`}>
                <Badge c={c} />
                {c.who === step.who ? <span className="story-cast-label"><b>{c.name}</b><span>{c.role} · {c.org}</span></span> : null}
              </span>
            ))}
          </div>
          {step.act && !done ? <p className="story-hint">Click the lit button, or let the story do it.</p> : null}
          {error ? <p className="story-error" role="alert">{error}</p> : null}
        </div>
        <div className="story-actions">
          <div className="row">
            <button type="button" className="btn" onClick={() => go(i - 1)} disabled={i === 0}>Back</button>
            {!onPage ? <button type="button" className="btn" onClick={() => go(i)}>Open this step</button> : null}
            {step.act && !done ? <button type="button" className="btn" onClick={() => void doIt()} disabled={busy}>{busy ? "Working…" : "Do it for me"}</button> : null}
            {i < STEPS.length - 1
              ? <button type="button" className={`btn p${done || !step.act || handover ? " story-next" : ""}`} onClick={next}>Next</button>
              : <button type="button" className="btn p" onClick={exitStory}>Finish</button>}
          </div>
          <div className="row story-small">
            <button type="button" className="linkish" onClick={() => setSmall(true)}>Hide guide</button>
            <button type="button" className="linkish" onClick={restartStory}>Start again</button>
            <button type="button" className="linkish" onClick={exitStory}>Leave story</button>
          </div>
        </div>
      </div>
    </aside>
    </>
  );
}

function Badge({ c, big = false }: { c: CastMember; big?: boolean }) {
  return <span className={`story-badge side-${c.side}${big ? " big" : ""}`} aria-hidden="true">{c.initials}</span>;
}
