"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import type { ProjectImage } from "@/content/projects";
import {
  type WarpEntry,
  getServerWarpActive,
  getWarpActive,
  registerWarp,
  subscribeWarp,
} from "./registry";

interface WarpMediaProps {
  /** A still, or ... */
  image?: ProjectImage;
  /** ... a recording: path without extension (.mp4, .webm, -poster.webp). */
  video?: { src: string; label: string };
  /** Rendered width at each breakpoint, so the srcset stays small. */
  sizes: string;
  /** Page order: draw order where planes overlap, later on top. */
  order: number;
  /** "curl": leans in from the bottom as it scrolls into place. */
  entry?: WarpEntry;
  /** The page's first medium: fetched eagerly, at high priority. */
  priority?: boolean;
  className?: string;
  aspect?: string;
}

/**
 * A case-study image or video that the page's WarpCanvas draws as a
 * bending sheet. This element is the layout and the fallback: the box
 * keeps its size in the flow, and the plain <img>/<video> inside shows
 * until the canvas hands it over (and for good under reduced motion,
 * without WebGL, or with ?warp=off).
 *
 * A video is a player with controls in the fallback. On the canvas it
 * loops muted while a third of it is on screen (the recordings have no
 * sound) and pauses off screen, with a Pause button above the plane.
 */
export default function WarpMedia({
  image,
  video,
  sizes,
  order,
  entry = "none",
  priority = false,
  className = "",
  aspect = "aspect-[16/10]",
}: WarpMediaProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const active = useSyncExternalStore(subscribeWarp, getWarpActive, getServerWarpActive);
  const [paused, setPaused] = useState(false);
  // DREAM covers crossfade in the DOM (by --dream), which a plane cannot follow
  const warps = active && !image?.dreamSrc;

  useEffect(() => {
    const box = boxRef.current;
    const media = imgRef.current ?? videoRef.current;
    if (!warps || !box || !media) return;
    return registerWarp({ box, media, entry, order });
  }, [warps, entry, order]);

  // On the canvas: play while a third is visible and the reader has not paused it
  useEffect(() => {
    const el = videoRef.current;
    if (!warps || !el) return;
    el.muted = true;
    let visible = false;
    const sync = () => {
      if (visible && !paused && !document.hidden) {
        if (el.preload !== "auto") el.preload = "auto";
        el.play().catch(() => {});
      } else if (!el.paused) {
        el.pause();
      }
    };
    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        sync();
      },
      { threshold: 0.33 },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [warps, paused]);

  return (
    <div ref={boxRef} data-media="" className={`relative w-full ${aspect} overflow-hidden bg-surface-elevated ${className}`}>
      {image ? (
        <>
          <Image
            ref={imgRef}
            src={image.src}
            alt={image.alt}
            fill
            sizes={sizes}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            className="object-cover"
          />
          {image.dreamSrc && (
            <Image
              src={image.dreamSrc}
              alt=""
              aria-hidden="true"
              fill
              sizes={sizes}
              className="object-cover project-art-dream"
            />
          )}
        </>
      ) : video ? (
        <>
          {/* suppressHydrationWarning: browser extensions inject data-vc-*
              attributes into <video> before hydration */}
          <video
            ref={videoRef}
            suppressHydrationWarning
            className="absolute inset-0 h-full w-full object-cover"
            poster={`${video.src}-poster.webp`}
            preload={warps ? "metadata" : "none"}
            muted={warps}
            loop={warps}
            playsInline
            controls={!warps}
            aria-label={video.label}
          >
            {/* H.264 first: Edge on Windows picks the VP9 WebM and stalls */}
            <source src={`${video.src}.mp4`} type="video/mp4" />
            <source src={`${video.src}.webm`} type="video/webm" />
          </video>
          {warps && (
            // Above the canvas (z-30), so it stays visible over the plane
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? `Play: ${video.label}` : `Pause: ${video.label}`}
              className="pressable absolute right-3 bottom-3 z-[31] min-h-11 px-4 font-mono text-label uppercase tracking-widest bg-surface/85 text-ink border border-rule"
            >
              {paused ? "Play" : "Pause"}
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}
