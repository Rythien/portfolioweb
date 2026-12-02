"use client";

import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";

// The canvas, three and the shaders load only on a case study, after hydration
const WarpCanvas = dynamic(() => import("./WarpCanvas"), { ssr: false });

let capable: boolean | null = null;

/**
 * WebGL2, motion welcome, and not switched off with ?warp=off (the plain
 * fallback, for comparing: docs/test-switches.md). Probed once; the probe's
 * context is released straight away.
 */
function canWarp() {
  if (capable !== null) return capable;
  capable = false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return capable;
  if (new URLSearchParams(window.location.search).get("warp") === "off") return capable;
  try {
    const probe = document.createElement("canvas").getContext("webgl2");
    if (probe) {
      capable = true;
      probe.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    // No WebGL: the page keeps its plain <img> and <video>
  }
  return capable;
}

const noSubscribe = () => () => {};

/** Mounts the case study's one bending-media canvas where it can run. */
export default function WarpStage() {
  const on = useSyncExternalStore(noSubscribe, canWarp, () => false);
  return on ? <WarpCanvas /> : null;
}
