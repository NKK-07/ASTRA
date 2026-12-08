"use client";
// The way into story mode. Outside it: what the story is and a button to start. Inside it: builds the private copy
// (once per start) and opens the first step.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { goToStep } from "@/components/StoryGuide";
import { Head, Panel } from "@/components/ui";
import { STORY_MODE } from "@/lib/client/mode";
import { buildStoryWorld, enterStory, exitStory, readStep, STEPS, storyBuilt } from "@/lib/client/story";

export default function StoryPage() {
  const router = useRouter();
  const [progress, setProgress] = useState("Preparing…");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!STORY_MODE || started.current) return;
    started.current = true;
    if (storyBuilt()) { goToStep(readStep(), router); return; }
    buildStoryWorld(setProgress).then(
      () => goToStep(0, router),
      (e) => setError(e instanceof Error ? e.message : "The story could not be prepared.")
    );
  }, [router]);

  if (STORY_MODE) {
    return (
      <>
        <Head eyebrow="Story" title="Preparing the story" sub="A private copy in this browser. Nothing here touches the live platform." />
        <Panel>
          <div className="pb stack">
            {error ? <p role="alert">{error}</p> : <p aria-live="polite">{progress}</p>}
            {error ? <div className="row"><button type="button" className="btn" onClick={exitStory}>Leave story</button></div> : null}
          </div>
        </Panel>
      </>
    );
  }

  return (
    <>
      <Head eyebrow="Story" title="Walk through the pipeline" big
        sub="The real app, on a private copy in this browser. A guide signs in the right person at each step and lights up what to click." />
      <Panel title={`${STEPS.length} steps, about two minutes`}>
        <div className="pb stack">
          <ol className="story-list">{STEPS.map((s) => <li key={s.title}>{s.title}</li>)}</ol>
          <p className="muted">Nothing you do in the story reaches the live platform's data. Leave the story at any time.</p>
          <div className="row"><button type="button" className="btn p" onClick={enterStory}>Start the story</button></div>
        </div>
      </Panel>
    </>
  );
}
