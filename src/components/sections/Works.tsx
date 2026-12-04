"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import {
  DURATION,
  EASE,
  HOVER,
  SCALE,
  TILT,
  maskImage,
  maskLines,
  prefersReducedMotion,
  revealBlock,
} from "@/lib/motion";
import { getLenis } from "@/lib/scroll";
import Swap from "@/components/ui/Swap";
import { projects, projectCounter } from "@/content/projects";
import ProjectVideo from "@/components/ui/ProjectVideo";
import ToolLogos from "@/components/ui/ToolLogos";
import { useThemeStore } from "@/store/useThemeStore";
import TitleWithAccent from "@/components/ui/TitleWithAccent";
import RecoveredMark from "@/components/ui/RecoveredMark";
import WorksChoreo from "@/components/works/WorksChoreo";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** An element's GSAP x in px (NaN, for one GSAP has never moved, reads 0). */
const xOf = (el: Element) => Number.parseFloat(String(gsap.getProperty(el, "x"))) || 0;

/** Horizontal pan only where there is room for it and motion is welcome. */
const HORIZONTAL = "(min-width: 1024px) and (prefers-reduced-motion: no-preference)";
/**
 * A slide past the centre has left the screen by this share of the pan
 * that brings the next one half in (scripts/verify/works-panels.mjs).
 */
const EXIT_BY = 0.85;

/** Focus from the keyboard (Tab), not from a press; true where :focus-visible is unknown. */
function matchesFocusVisible(el: Element) {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

export default function Works() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const pinRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const mode = useThemeStore((s) => s.mode);
  const isDream = mode === "dream";
  useGSAP(
    (_ctx, contextSafe) => {
      const root = sectionRef.current;
      const pin = pinRef.current;
      const track = trackRef.current;
      if (!root || !pin || !track) return;
      const reduced = prefersReducedMotion();
      const q = (sel: string) => gsap.utils.toArray<HTMLElement>(sel, root);

      // Hover tilt, max 6deg, transforms only, mouse only; contextSafe so
      // the tweens are reverted with everything else on unmount
      const unbind: (() => void)[] = [];
      if (!reduced && contextSafe) {
        q(".work-panel-wrap").forEach((wrap) => {
          const inner = wrap.querySelector<HTMLElement>(".work-panel-tilt");
          if (!inner) return;
          const move = contextSafe((e: PointerEvent) => {
            if (e.pointerType !== "mouse") return;
            const rect = wrap.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / rect.width - 0.5;
            const ny = (e.clientY - rect.top) / rect.height - 0.5;
            gsap.to(inner, {
              rotateY: nx * TILT.max * 2,
              rotateX: -ny * TILT.max * 2,
              duration: HOVER.enter,
              ease: EASE.entrance,
              overwrite: "auto",
            });
          });
          const leave = contextSafe(() => {
            gsap.to(inner, {
              rotateX: 0,
              rotateY: 0,
              duration: HOVER.leave,
              ease: EASE.entrance,
              overwrite: "auto",
            });
          });
          wrap.addEventListener("pointermove", move);
          wrap.addEventListener("pointerleave", leave);
          unbind.push(() => {
            wrap.removeEventListener("pointermove", move);
            wrap.removeEventListener("pointerleave", leave);
          });
        });
      }

      // Each project: the head rises, the panel rises, and its art is
      // uncovered inside the frame (the chip overhangs the panel, so the
      // mask goes on the art, never on the panel)
      // Nothing a click lands on moves: the rows without links rise, the
      // title rises inside its own link (the link is the mask, and stays),
      // and the panel rises under its link, which stays where it lands
      q(".work-head").forEach((head) => {
        revealBlock(head.querySelectorAll(".work-head-row"), { trigger: head });
        maskLines(head.querySelector(".work-title-rise"), { trigger: head });
      });
      q(".work-panel-wrap").forEach((panel) => {
        revealBlock(panel.querySelectorAll(".work-panel-rise"), { trigger: panel, stagger: 0 });
        maskImage(panel.querySelector(".work-frame-art"), { trigger: panel });
      });

      const mm = gsap.matchMedia();
      mm.add({ horizontal: HORIZONTAL }, (mq) => {
        if (!mq.conditions?.horizontal) {
          if (reduced) return;
          // Stacked: artwork drifts slightly inside its frame as it passes
          q(".work-art-drift").forEach((art) => {
            gsap.fromTo(
              art,
              { yPercent: -3 },
              {
                yPercent: 3,
                ease: EASE.linear,
                scrollTrigger: {
                  trigger: art.parentElement,
                  start: "top bottom",
                  end: "bottom top",
                  scrub: DURATION.quick,
                },
              }
            );
          });
          return;
        }

        // Moment 4: pin the section and pan the panels sideways.
        // The pan is linear so scroll and position stay 1:1; each slide
        // grows from SCALE.slideAway to 1 as it reaches the centre.
        pin.dataset.h = "";
        const distance = () => Math.max(0, track.scrollWidth - window.innerWidth);
        // Leaving: past the centre a slide speeds away to the left (eased in,
        // on top of the pan), so it has cleared the left edge before the
        // next one is half in. On the rigid track alone it could not: with
        // slides ~80vw wide, half-way between two both were on screen, the
        // outgoing one cut by the edge. Driven by the pan itself (no
        // trigger of its own: x on a trigger would move what it measures).
        // It also fades as it goes, gone before its left edge is within a
        // third of its resting margin of the screen's: a slide cut by the
        // left edge, beside the next, is never seen (verify/works-panels).
        // Faded under half, it takes no pointer; keyboard focus still
        // reaches it, and focusing it centres it (onFocus), opaque again
        const slides = q(".work-slide");
        const setX = slides.map((s) => gsap.quickSetter(s, "x", "px") as (v: number) => void);
        const exit = { centred: [] as number[], span: 1, push: 0, margin: 0 };
        const measure = () => {
          const vw = window.innerWidth;
          const t = track.getBoundingClientRect().left;
          // Each slide's centre in the track, without its own exit offset
          const at = slides.map((s) => {
            const r = s.getBoundingClientRect();
            return r.left + r.width / 2 - t - xOf(s);
          });
          const w = slides[0]?.offsetWidth ?? vw;
          const pitch = at.length > 1 ? at[1] - at[0] : w;
          // Past its centre by u px of pan, the next is half in at u = pitch - vw/2
          exit.span = Math.max(1, EXIT_BY * (pitch - vw / 2));
          // ... and by then its right edge, (vw + w)/2 - u from the left, must be 0
          exit.push = Math.max(0, (vw + w) / 2 - exit.span);
          exit.centred = at.map((c) => vw / 2 - c);
          // A centred slide's distance from the left edge
          exit.margin = Math.max(0, (vw - w) / 2);
        };
        const exits = () => {
          const x = xOf(track);
          slides.forEach((_, i) => {
            // The last one never leaves sideways: the pin lets go there
            if (i === slides.length - 1) return;
            const u = exit.centred[i] - x;
            const k = gsap.utils.clamp(0, 1, u / exit.span);
            const shift = exit.push * k * k;
            setX[i](-shift);
            // Its left edge now, and where it must be gone by
            const left = exit.margin - Math.max(0, u) - shift;
            const gone = exit.margin / 3;
            const a = u <= 0 ? 1 : gsap.utils.clamp(0, 1, (left - gone) / Math.max(48, exit.margin - gone));
            const el = slides[i] as HTMLElement;
            el.style.opacity = a >= 1 ? "" : String(a);
            el.style.pointerEvents = a < 0.5 ? "none" : "";
          });
        };
        const remeasure = () => {
          measure();
          exits();
        };
        ScrollTrigger.addEventListener("refresh", remeasure);

        const pan = gsap.to(track, {
          x: () => -distance(),
          ease: EASE.linear,
          onUpdate: exits,
          scrollTrigger: {
            trigger: pin,
            pin: true,
            start: "top top",
            end: () => "+=" + distance(),
            scrub: true,
            invalidateOnRefresh: true,
            // The pin adds scroll length: measure it before the triggers below
            refreshPriority: 1,
          },
        });
        q(".work-slide").forEach((slide) => {
          gsap.fromTo(
            slide,
            { scale: SCALE.slideAway },
            {
              scale: 1,
              ease: EASE.linear,
              scrollTrigger: {
                containerAnimation: pan,
                trigger: slide,
                start: "left right",
                end: "center center",
                scrub: true,
              },
            }
          );
        });
        // Keyboard: focus landing in an off-screen slide would make the
        // browser scroll the clipped pin sideways, fighting the pan. Undo
        // that, and instead scroll the page to where this slide is centred.
        const keepPinStill = () => {
          if (pin.scrollLeft) pin.scrollLeft = 0;
        };
        const onFocus = (e: FocusEvent) => {
          keepPinStill();
          // Keyboard focus only. A mouse press focuses the link too, and
          // scrolling then moved the slide out from under the pointer
          // between press and release: the click landed on the track and
          // no project off the centre (or before the pin) could be opened
          const target = e.target as Element | null;
          if (!target || !matchesFocusVisible(target)) return;
          const slide = target.closest<HTMLElement>(".work-slide");
          const st = pan.scrollTrigger;
          if (!slide || !st) return;
          const s = slide.getBoundingClientRect();
          const t = track.getBoundingClientRect();
          // (without its exit offset: where it sits on the track)
          const centred = s.left - t.left - xOf(slide) + s.width / 2 - window.innerWidth / 2;
          const p = gsap.utils.clamp(0, 1, centred / Math.max(1, distance()));
          const y = st.start + p * (st.end - st.start);
          const lenis = getLenis();
          if (lenis) lenis.scrollTo(y, { immediate: true });
          else window.scrollTo(0, y);
        };
        track.addEventListener("focusin", onFocus);
        pin.addEventListener("scroll", keepPinStill);
        remeasure();
        return () => {
          track.removeEventListener("focusin", onFocus);
          pin.removeEventListener("scroll", keepPinStill);
          ScrollTrigger.removeEventListener("refresh", remeasure);
          slides.forEach((s, i) => {
            setX[i](0);
            (s as HTMLElement).style.opacity = "";
            (s as HTMLElement).style.pointerEvents = "";
          });
          delete pin.dataset.h;
        };
      });

      return () => {
        unbind.forEach((off) => off());
        mm.revert();
      };
    },
    { scope: sectionRef }
  );


  return (
    <section
      ref={sectionRef}
      id="works"
      aria-label="Selected Works"
      className="scroll-mt-[108px] lg:scroll-mt-24 pt-16 sm:pt-24 lg:pt-32 section-end border-t border-rule"
    >
      {/* Pinned viewport for the horizontal pan (data-h is set by the
          script when the pan runs); otherwise a plain stacked column. Its
          bottom padding centres the slide above the floating mode pill,
          not behind it */}
      <div ref={pinRef} className="work-pin group/works data-[h]:h-[100dvh] data-[h]:flex data-[h]:items-center data-[h]:overflow-hidden data-[h]:pt-20 data-[h]:pb-24">
        <div
          ref={trackRef}
          className="work-track flex flex-col gap-24 sm:gap-32 max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 w-full group-data-[h]/works:flex-row group-data-[h]/works:items-center group-data-[h]/works:w-max group-data-[h]/works:max-w-none group-data-[h]/works:mx-0 group-data-[h]/works:gap-[6vw] group-data-[h]/works:px-[calc((100vw-var(--slide-w))/2)]"
        >
          {projects.map((project) => (
            <article
              key={project.slug}
              className="work-slide flex flex-col gap-8 sm:gap-12 lg:grid lg:grid-cols-12 lg:gap-x-10 lg:gap-y-6 lg:items-start group-data-[h]/works:w-[var(--slide-w)] group-data-[h]/works:shrink-0"
            >
              <div className="work-head flex flex-col gap-8 sm:gap-12 lg:gap-6 lg:col-start-8 lg:col-span-5 wide:col-start-9 wide:col-span-4 lg:row-start-1">
                <div className="work-head-row flex items-baseline justify-between border-b border-rule pb-4 font-mono text-label text-ink/80">
                  <div className="flex items-center gap-4">
                    <span className="text-ink font-medium tabular-nums">
                      {projectCounter(project)}
                    </span>
                    <span>{project.category}</span>
                  </div>
                  <div className="flex items-baseline gap-4">
                    {/* Projects recovered in THE ARCHIVE (saved across visits) */}
                    <RecoveredMark slug={project.slug} />
                    <span className="tabular-nums">{project.year}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-6">
                  <h3 className="font-[family-name:var(--font-sans)] text-h1 lg:text-h2 uppercase text-ink">
                    {/* The link is the title's hit layer and never moves:
                        its text rises in it on entry and swaps on hover,
                        both inside its clip, neither taking the pointer */}
                    <Link
                      href={`/project/${project.slug}`}
                      className="block w-fit overflow-clip -mb-[0.25em]"
                    >
                      {/* pb: the swap's descender room, inside the clip */}
                      <span className="work-title-rise block pb-[0.25em] pointer-events-none">
                        <Swap>
                          <TitleWithAccent project={project} />
                        </Swap>
                      </span>
                    </Link>
                  </h3>

                  <div className="work-head-row flex flex-col gap-4">
                    <div className="flex flex-wrap gap-2 font-mono text-label text-ink/80">
                      <span>Roles:</span>
                      {project.roles.map((r, i) => (
                        <span key={r}>
                          {r}
                          {i < project.roles.length - 1 ? "," : ""}
                        </span>
                      ))}
                    </div>

                    {/* The tools, as information beside the roles */}
                    <ToolLogos project={project} />

                    <p
                      className={`font-[family-name:var(--font-sans)] text-body leading-relaxed max-w-[60ch] [text-wrap:pretty] ${
                        isDream ? "text-ink/70 italic" : "text-ink/70"
                      }`}
                    >
                      {isDream && project.dreamDescription
                        ? project.dreamDescription
                        : project.description}
                    </p>
                  </div>
                </div>
              </div>

              {/* Panel: slides in from the right, tilts on hover, chip
                  refracts it, click opens the case study */}
              <div className="work-panel-wrap relative lg:col-span-7 wide:col-span-8 lg:row-start-1 lg:row-span-2">
                {/* The panel's hit layer: still, the size of the panel at
                    rest. The panel rises and tilts under it, never it */}
                <div className="relative">
                  <div className="work-panel-rise">
                    <div className="work-panel-tilt relative will-change-transform">
                      {/* Frame: a 1px rule around a mat of the elevated
                          surface, the art inset in it behind a hairline */}
                      <div className="work-frame dream-glass relative p-2 sm:p-3">
                        <div className="work-frame-art relative overflow-hidden">
                          <div className="work-art-drift scale-[1.07] will-change-transform">
                            <ProjectVideo
                              variant="loop"
                              src={project.video.preview}
                              label={project.video.previewLabel}
                              dreamSrc={project.cover.dreamSrc}
                              sizes="(min-width: 1280px) 1152px, (min-width: 1024px) calc(100vw - 128px), (min-width: 640px) calc(100vw - 80px), calc(100vw - 48px)"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Same destination as the title: a click target only,
                      not a second tab stop or a second link to hear */}
                  <Link
                    href={`/project/${project.slug}`}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="absolute inset-0 z-10"
                  />
                </div>
                {/* Private builds: a recording, never a live site or a repo.
                    Plain text on purpose, nothing here is a link. It sits
                    under the panel in the panel's own column, so a long
                    description beside it can't push it down onto the pill */}
                <p className="work-panel-rise mt-4 sm:mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-label text-ink/80">
                  <span>Video preview</span>
                  <span>Code on request</span>
                  {project.dataNote && <span>{project.dataNote}</span>}
                </p>
              </div>

              <div className="flex items-center justify-between font-mono text-label text-ink/80 lg:col-start-8 lg:col-span-5 wide:col-start-9 wide:col-span-4 lg:row-start-2 lg:self-end">
                {/* One tab stop per slide (the title link): this one and the
                    panel duplicate it */}
                <Link
                  href={`/project/${project.slug}`}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="hit inline-flex items-center gap-3 text-ink underline underline-offset-4 decoration-ink/40"
                >
                  <Swap>Case Study →</Swap>
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
      {/* The converge stage: one viewport after the list, where the shards
          that drifted across it come back together into the crystal
          (WorksChoreo, worksState.c) */}
      <div id="works-converge" aria-hidden="true" className="h-[100svh]" />
      <WorksChoreo />
    </section>
  );
}
