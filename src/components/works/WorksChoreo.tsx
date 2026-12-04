"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { gsap } from "gsap";
import { DURATION, ease, prefersReducedMotion } from "@/lib/motion";
import { useThemeStore } from "@/store/useThemeStore";
import { worksState } from "./worksState";
import { toneAt } from "./tone";

// three and the crystal data load with the scene already; these only add the two canvases
const WorksShards = dynamic(() => import("./WorksShards"), { ssr: false });

/**
 * The Works choreography's driver, mounted once inside the Works section:
 *
 * - measures worksState each frame (gsap's ticker, after Lenis)
 * - drives the page tone (tone.ts), WAKE only: paper through the list,
 *   navy as the crystal re-forms over the converge stage, the warm
 *   gradient as Contact comes up. It sets the theme's custom properties
 *   on <html> (ink, muted, faint, rules, surfaces: everything that reads
 *   them follows, the header included) and paints the backdrop, a fixed
 *   layer under the page content and over the scene canvas. Reduced
 *   motion: the same three tones, cross-faded in time as each zone is
 *   reached instead of following the scroll
 * - mounts the shard canvases (WorksShards) where WebGL2 is there and the
 *   viewport is wider than a phone
 *
 * The page content the tone runs under, from its start: the converge
 * stage (#works-converge) and Contact (#contact).
 */

const PROPS = ["--t-surface", "--t-surface-el", "--t-ink", "--t-ink-muted", "--t-ink-faint", "--t-rule", "--t-rule-hover", "--t-focus"];
/** Phones skip the shards (the hero scene is already on the GPU). */
const MIN_SHARDS_PX = 768;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

let capable: boolean | null = null;
function canShard() {
  if (capable !== null) return capable;
  capable = false;
  if (window.innerWidth < MIN_SHARDS_PX) return capable;
  try {
    const probe = document.createElement("canvas").getContext("webgl2");
    if (probe) {
      capable = true;
      probe.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    // No WebGL: tones only
  }
  return capable;
}
const noSubscribe = () => () => {};

export default function WorksChoreo() {
  const backdrop = useRef<HTMLDivElement | null>(null);
  const mode = useThemeStore((s) => s.mode);
  const shards = useSyncExternalStore(noSubscribe, canShard, () => false);
  const still = useSyncExternalStore(noSubscribe, prefersReducedMotion, () => false);

  useEffect(() => {
    const html = document.documentElement;
    const works = document.getElementById("works");
    const stage = document.getElementById("works-converge");
    const contact = document.getElementById("contact");
    if (!works || !stage) return;
    const reduced = prefersReducedMotion();
    let t = 0;
    let painted = "";
    /** DREAM's surface, read once per mode change (it is not toned). */
    let surface = { mode: "", hex: "" };
    let last = performance.now();

    const clear = () => {
      PROPS.forEach((p) => html.style.removeProperty(p));
      if (backdrop.current) backdrop.current.style.display = "none";
      painted = "";
    };

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;
      const w = works.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      const ct = contact ? contact.getBoundingClientRect().top : s.bottom;

      const st = worksState;
      st.q = (vh - w.top) / Math.max(1, s.top - w.top);
      st.c = clamp01((vh - s.top) / Math.max(1, s.height));
      st.lift = Math.min(0, s.top);
      st.takeover = ease.state(clamp01((vh - w.top) / (vh * 0.7)));
      st.visible = w.top < vh && s.bottom > 0;

      // Tone: navy as the crystal re-forms, warm as Contact comes up
      const navy = ease.state(clamp01((st.c - 0.1) / 0.6));
      const warm = ease.state(clamp01((vh - ct) / (vh * 0.7)));
      if (reduced) {
        // Zones, cross-faded in time (the same rate as the state ease's span)
        const zone = warm > 0.5 ? 2 : st.c > 0.5 ? 1 : 0;
        t += (zone - t) * (1 - Math.exp((-3 * dt) / DURATION.standard));
        if (Math.abs(zone - t) < 0.002) t = zone;
      } else {
        t = navy + warm;
      }

      // What the glass refracts: the tone in WAKE, the plain surface in DREAM
      const mode = useThemeStore.getState().mode;
      const c = toneAt(t);
      if (mode === "wake") {
        st.bgTop = c.top;
        st.bgBottom = c.bottom;
      } else {
        if (surface.mode !== mode) {
          // (the toned values off <html> first: this is the theme's own)
          if (painted) clear();
          const css = getComputedStyle(html).getPropertyValue("--t-surface").trim();
          surface = { mode, hex: /^#[0-9a-f]{6}$/i.test(css) ? css : "#07062b" };
        }
        st.bgTop = st.bgBottom = surface.hex;
      }

      // WAKE only, and only once Works has begun to arrive
      if (mode !== "wake" || st.takeover <= 0) {
        if (painted) clear();
        return;
      }
      const key = `${c.top}${c.bottom}${c.ink}${st.takeover.toFixed(3)}`;
      if (key === painted) return;
      painted = key;
      const set = (p: string, v: string) => html.style.setProperty(p, v);
      if (t > 0.001) {
        set("--t-surface", c.top);
        set("--t-surface-el", c.surfaceEl);
        set("--t-ink", c.ink);
        set("--t-ink-muted", c.muted);
        set("--t-ink-faint", c.faint);
        set("--t-rule", c.rule);
        set("--t-rule-hover", c.ruleHover);
        set("--t-focus", c.ink);
      } else {
        PROPS.forEach((p) => html.style.removeProperty(p));
      }
      const b = backdrop.current;
      if (b) {
        b.style.display = "block";
        b.style.background = `linear-gradient(${c.top}, ${c.bottom})`;
        // Over the hero crystal as it fades out (it is the shards now)
        b.style.opacity = String(st.takeover);
      }
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      clear();
    };
  }, []);

  const variant = mode === "dream" ? "dream" : "wake";
  return (
    <>
      {/* The tone's backdrop: under the page content, over the scene */}
      <div ref={backdrop} aria-hidden="true" className="fixed inset-0 -z-20 pointer-events-none" style={{ display: "none" }} />
      {shards && (
        <>
          <WorksShards layer="back" variant={variant} still={still} className="-z-10" />
          {!still && <WorksShards layer="front" variant={variant} still={false} className="z-[2]" />}
        </>
      )}
    </>
  );
}
