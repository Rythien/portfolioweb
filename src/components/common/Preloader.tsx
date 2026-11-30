"use client";

import { useEffect, useRef, useState } from "react";
import { VEIL, ease } from "@/lib/motion";
import { setIntroBreak } from "@/hooks/crystalState";
import { markIntroDone } from "@/store/useIntroStore";

/** Counter digits: 000 -> 100. */
const PAD = 3;
/** The veil's timeline and its hard cap, in ms (globals.css "The veil" mirrors them). */
const TIMELINE_MS = VEIL.timeline * 1000;
const CAP_MS = VEIL.cap * 1000;
/** sessionStorage: the veil was shown this session (the inline script in layout.tsx reads it too). */
export const VEIL_SEEN_KEY = "searon_preloader_seen";

/**
 * The veil: a first-visit-per-session overlay ON TOP of a page that is
 * already rendered underneath, never a gate. It never waits on WebGL.
 *
 * The browser runs it (CSS animations in globals.css, "The veil"), from
 * the first paint, with or without JS: the column rules draw in left to
 * right over 0.6 s, the surface clears from 0.6 s to 1.2 s, and the whole
 * veil lifts by 1.5 s (the hard cap). This component only follows that
 * clock (the lift animation's own currentTime): the mono counter 000 -> 100
 * and the crystal's shards gathering (introBreak 1 -> 0), both done at
 * 1.2 s. The hero is handed over at once, so its lines and the marquee
 * are already moving under the veil when it lifts; if the crystal's glass
 * is not linked yet, its stand-in cross-fade covers it.
 *
 * Skipped (data-veil="off" on <html>, set before the first paint by the
 * inline script in layout.tsx) on a return in the same session or with
 * ?nopreload=1. Reduced motion: a 0.3 s fade, no counter, no gathering.
 */
export default function Preloader() {
  const [isDone, setIsDone] = useState(false);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const countRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const veil = veilRef.current;
    const skipped = document.documentElement.dataset.veil === "off";
    if (!skipped) {
      try {
        sessionStorage.setItem(VEIL_SEEN_KEY, "1");
      } catch {
        // Storage refused (private mode, policy): the veil simply plays again
      }
    }
    // The page under the veil starts now
    markIntroDone();

    let raf = 0;
    let timer = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      setIntroBreak(0);
      setIsDone(true);
    };
    if (skipped || !veil) {
      queueMicrotask(finish);
      return finish;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A CSS animation's clock starts on the first frame a busy main thread
    // commits, which can trail the first paint by a few hundred ms: pin
    // them all to the first paint, so the cap holds from what was seen
    // (this lands during the opaque hold, so nothing visibly jumps)
    const firstPaint = performance.getEntriesByType?.("paint")[0]?.startTime;
    if (firstPaint !== undefined) {
      for (const a of veil.getAnimations?.({ subtree: true }) ?? []) {
        if (typeof a.startTime === "number" && a.startTime > firstPaint) a.startTime = firstPaint;
      }
    }
    // The CSS lift's clock (ms since the veil first painted); the page's own
    // clock if the browser has no getAnimations
    const lift = veil.getAnimations?.().find((a) => (a as CSSAnimation).animationName === "veil-lift");
    const t0 = performance.now();
    const clock = () => (typeof lift?.currentTime === "number" ? lift.currentTime : performance.now() - t0);

    let shown = "";
    const tick = () => {
      const t = clock();
      const k = Math.min(1, t / TIMELINE_MS);
      if (!reduced) {
        const text = String(Math.round(100 * ease.state(k))).padStart(PAD, "0");
        if (text !== shown && countRef.current) countRef.current.textContent = shown = text;
        setIntroBreak(1 - ease.state(k));
      }
      if (t >= CAP_MS || lift?.playState === "finished") finish();
      else raf = requestAnimationFrame(tick);
    };
    tick();
    // The backstop: rAF stops in a background tab, the cap does not
    timer = window.setTimeout(finish, Math.max(0, CAP_MS - clock()) + 50);
    return finish;
  }, []);

  if (isDone) return null;

  return (
    <div ref={veilRef} className="veil" aria-hidden="true">
      <div className="veil-surface" />
      <div className="veil-rules">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} style={{ "--i": i } as React.CSSProperties} />
        ))}
      </div>
      <div className="veil-meta absolute inset-x-0 bottom-0 flex items-end justify-between p-6 sm:p-10 lg:p-16 font-mono text-label text-ink/80">
        <span ref={countRef} className="tabular-nums text-2xl sm:text-3xl font-medium">
          {"0".repeat(PAD)}
        </span>
        <span>Assembling</span>
      </div>
    </div>
  );
}
