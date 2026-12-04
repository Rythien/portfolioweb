import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "@/components/common/Header";
import Footer from "@/components/sections/Footer";
import LenisProvider from "@/components/common/LenisProvider";
import TitleWithAccent from "@/components/ui/TitleWithAccent";
import WarpMedia from "@/components/case-study/warp/WarpMedia";
import WarpStage from "@/components/case-study/warp/WarpStage";
import Architecture, { hasArchitecture } from "@/components/case-study/Architecture";
import PhoneClips from "@/components/case-study/PhoneClips";
import CodeExcerpt from "@/components/case-study/CodeExcerpt";
import RecoveredMark from "@/components/ui/RecoveredMark";
import { projects, getProjectBySlug, type Project, type ProjectImage } from "@/content/projects";
import Swap from "@/components/ui/Swap";
import { pageMeta } from "@/lib/meta";

/*
 * The page is a collage on a grid. From lg up every body row is a
 * 12-column grid with a real gutter, and every item (prose, still,
 * caption) is placed in its own columns, in flow: nothing is pulled over
 * anything by a negative margin or a transform, so media can share a row
 * with prose only from the other side of the gutter. Media run to the
 * viewport edge only on the side where there is no text.
 *
 * - A block with a still: prose on 7 columns, the still on the other 5,
 *   alternating sides. The still is sticky inside its own cell, so on a
 *   long block it stays beside the prose instead of leaving that side of
 *   the screen empty for several screens.
 * - Decisions: its items two-up across the full width.
 * - Two short blocks in a row with no still: side by side, 6 and 6.
 * - Diagrams, phone clips, code: 9 columns, alternating sides.
 * - Stills left over: wide rows between blocks, off alternating edges.
 *
 * The opening: the title at display size, sticky; the walkthrough and
 * two stills follow it in flow, so at rest the title is clear and the
 * media only cross it as the page scrolls (over it, as the planes are
 * drawn above the page).
 *
 * scripts/verify/case-study-text.mjs holds it to this: no media box over
 * any paragraph or caption, no text clipped, at 1440, 1024 and 390.
 * Every width has its sizes string beside it, so the srcset stays small.
 * Below lg everything stacks at full width, prose before its still.
 */

/** The margin the column sits in (px-6 / sm:px-10 / lg:px-16). */
const PAD = "px-6 sm:px-10 lg:px-16";
/** One body row: stacked below lg, a 12-column grid with a real gutter from lg. */
const ROW = "grid grid-cols-1 gap-y-10 lg:grid-cols-12 lg:gap-x-10 xl:gap-x-12 lg:items-start";

/** The opening's media: the walkthrough right, out to the edge; two stills below it. */
const OPENING = [
  { box: "lg:col-start-4 lg:col-span-9 lg:-mr-16", sizes: "(min-width: 1024px) 76vw, calc(100vw - 48px)" },
  // (10svh: clear of the walkthrough's caption even with the plane bowed at speed)
  { box: "lg:col-start-1 lg:col-span-6 lg:-ml-16 lg:mt-[10svh]", sizes: "(min-width: 1024px) 52vw, calc(100vw - 48px)" },
  { box: "lg:col-start-5 lg:col-span-8 lg:mt-[10svh]", sizes: "(min-width: 1024px) 64vw, calc(100vw - 48px)" },
] as const;

/** Prose beside a still: 7 columns one side, the still on the other 5 (edge: out to the viewport). */
const SIDE = {
  left: { prose: "lg:col-start-1 lg:col-span-7", still: "lg:col-start-8 lg:col-span-5", edge: "lg:-mr-16" },
  right: { prose: "lg:col-start-6 lg:col-span-7", still: "lg:col-start-1 lg:col-span-5", edge: "lg:-ml-16" },
} as const;
const STILL_SIZES = "(min-width: 1024px) 42vw, calc(100vw - 48px)";
/** How far down the block a beside still starts, by turn (svh). */
const DROPS = ["lg:mt-[6svh]", "lg:mt-[14svh]", "lg:mt-[2svh]"] as const;
/** Wide blocks (diagrams, phone clips, code): 9 columns, by side. */
const WIDE_BLOCK = { left: "lg:col-start-1 lg:col-span-9", right: "lg:col-start-4 lg:col-span-9" } as const;
/** A leftover still as a row of its own, by side. */
const WIDE_STILL = {
  left: { box: "lg:col-start-1 lg:col-span-10 lg:-ml-16", sizes: "(min-width: 1024px) 86vw, calc(100vw - 48px)" },
  right: { box: "lg:col-start-3 lg:col-span-10 lg:-mr-16", sizes: "(min-width: 1024px) 86vw, calc(100vw - 48px)" },
} as const;
/** Blocks this short (words) with no still pair up side by side. */
const SHORT = 130;
/** Blocks that take a still, most needed first: the long ones, then the early ones (the
 * short closing blocks pair up with each other or with the stack instead). */
const STILL_FOR = ["approach", "problem", "role", "differently", "outcome", "overview", "features", "challenges"];
/** Wide blocks that take the whole row (the rest take WIDE_BLOCK). */
const FULL_ROW = new Set(["stack", "code"]);

/** A caption in the opening crosses the held title: the page's surface behind it, not text on text. */
const OVER_TITLE = "relative bg-surface py-1";

const NEXT_SIZES = "(min-width: 1024px) 60vw, calc(100vw - 48px)";

/** Figure caption: mono figure number, then the caption. Small, tight under its media.
 * `over`: it scrolls across the held title, so it carries the page behind it. */
function Caption({ n, over = false, children }: { n: number; over?: boolean; children: React.ReactNode }) {
  return (
    <figcaption className={`${over ? OVER_TITLE : ""} max-w-[62ch] font-[family-name:var(--font-sans)] text-small text-ink/80 leading-relaxed [text-wrap:pretty]`}>
      <span className="font-mono text-label text-ink tabular-nums mr-2">
        Fig. {String(n).padStart(2, "0")}
      </span>
      {children}
    </figcaption>
  );
}

export function generateStaticParams() {
  return projects.map((p) => ({
    slug: p.slug,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const project = getProjectBySlug(slug);
  if (!project) return { title: "Case study not found" };
  return pageMeta({
    title: `${project.title}: case study`,
    description: project.summary ?? project.description,
    path: `/project/${project.slug}`,
    type: "article",
  });
}

/** One labelled block of the case study, before its number is known. */
interface Block {
  key: string;
  label: string;
  body: React.ReactNode;
  /** Diagrams, phone clips, code: wider than the measure, never beside a still. */
  wide?: boolean;
  /** Items laid two-up across the row (Decisions). */
  twoUp?: boolean;
  /** Length, for which blocks get a still and which pair up. */
  words: number;
}

/** A block of prose: mono label over a rule, then the text at its measure. */
function Part({ n, label, measure = true, className = "", children }: { n: string; label: string; measure?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`part-${n}`} className={`min-w-0 flex flex-col gap-6 ${className}`}>
      <h2
        id={`part-${n}`}
        className="font-mono text-label text-ink-muted tabular-nums border-t border-rule pt-5"
      >
        <span className="text-ink">{n}</span>&ensp;{label}
      </h2>
      <div className={`flex flex-col gap-5 font-[family-name:var(--font-sans)] text-body-lg text-ink/80 leading-relaxed [text-wrap:pretty] ${measure ? "max-w-[62ch]" : ""}`}>
        {children}
      </div>
    </section>
  );
}

const paras = (list: string[]) => list.map((p, i) => <p key={i}>{p}</p>);
const count = (...texts: (string | string[] | undefined)[]) =>
  texts.flat().filter(Boolean).join(" ").split(/\s+/).filter(Boolean).length;

function StackList({ project }: { project: Project }) {
  const groups: [string, string[] | undefined][] = [
    ["Frontend", project.stack.frontend],
    ["Backend", project.stack.backend],
    ["Tools", project.stack.tools],
  ];
  return (
    // Compact: each group one wrapping line, the groups side by side (a
    // tall narrow list left most of the last screens empty)
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-10 gap-y-6">
      {groups
        .filter(([, items]) => items && items.length > 0)
        .map(([label, items]) => (
          <div key={label}>
            <dt className="font-mono text-label text-ink-muted mb-2">{label}</dt>
            <dd>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-body text-ink">
                {items!.map((item, i) => (
                  <li key={item}>
                    {item}
                    {i < items!.length - 1 && <span aria-hidden="true" className="text-ink-muted"> ·</span>}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
    </dl>
  );
}

/** The case study's blocks, in reading order. */
function blocksFor(project: Project): Block[] {
  const cs = project.caseStudy;
  const stack: Block = { key: "stack", label: "Stack", body: <StackList project={project} />, wide: true, words: 0 };
  if (!cs) {
    // No written case study yet: the short account and the stack
    return [
      { key: "overview", label: "Overview", body: <p>{project.overview}</p>, words: count(project.overview) },
      ...(project.mainFeatures?.length
        ? [{
            key: "features",
            label: "Key features",
            words: count(project.mainFeatures),
            body: (
              <ul className="list-disc pl-5 space-y-2">
                {project.mainFeatures.map((f) => <li key={f}>{f}</li>)}
              </ul>
            ),
          }]
        : []),
      ...(project.technicalChallenges?.length
        ? [{
            key: "challenges",
            label: "Technical challenges",
            words: count(project.technicalChallenges),
            body: (
              <ul className="list-disc pl-5 space-y-2">
                {project.technicalChallenges.map((c) => <li key={c}>{c}</li>)}
              </ul>
            ),
          }]
        : []),
      stack,
    ];
  }
  const out: Block[] = [
    { key: "problem", label: "The problem", body: paras(cs.problem), words: count(cs.problem) },
    { key: "role", label: "My role", body: paras(cs.role), words: count(cs.role) },
    { key: "approach", label: "Approach", body: paras(cs.approach), words: count(cs.approach) },
  ];
  if (project.phoneClips?.length) {
    out.push({ key: "phone", label: "On a phone", wide: true, words: 0, body: <PhoneClips clips={project.phoneClips} /> });
  }
  if (hasArchitecture(project.slug)) {
    out.push({ key: "architecture", label: "Architecture", wide: true, words: 0, body: <Architecture slug={project.slug} /> });
  }
  out.push({
    key: "decisions",
    label: "Decisions",
    twoUp: true,
    words: count(cs.decisions.flatMap((d) => d.body)),
    // Two balanced columns from lg: an odd item never sits alone beside a hole
    body: (
      <ol className="flex flex-col gap-10 lg:block lg:columns-2 lg:gap-x-10 xl:gap-x-12">
        {cs.decisions.map((d, i) => (
          <li key={d.title} className="flex flex-col gap-3 max-w-[62ch] lg:break-inside-avoid lg:mb-12 lg:last:mb-0">
            <h3 className="font-[family-name:var(--font-sans)] text-h3 text-ink">
              <span className="font-mono text-label text-ink-muted tabular-nums mr-3">
                {String.fromCharCode(97 + i)}.
              </span>
              {d.title}
            </h3>
            {paras(d.body)}
          </li>
        ))}
      </ol>
    ),
  });
  if (cs.excerpts?.length) {
    out.push({
      key: "code",
      label: "In the code",
      wide: true,
      words: 0,
      body: (
        <>
          <p className="max-w-[62ch]">
            The repository is private, so here are a few short excerpts instead, copied as
            written. A &ldquo;// &hellip;&rdquo; line marks where something was left out.
          </p>
          {/* Two-up across the row from lg (long lines wrap, never scroll) */}
          <div className="flex flex-col gap-10 mt-2 lg:grid lg:grid-cols-2 lg:gap-x-10 xl:gap-x-12 lg:items-start">
            {cs.excerpts.map((e, i) => (
              <CodeExcerpt key={e.source} excerpt={e} n={i + 1} />
            ))}
          </div>
        </>
      ),
    });
  }
  if (cs.outcome?.length) out.push({ key: "outcome", label: "Outcome", body: paras(cs.outcome), words: count(cs.outcome) });
  if (cs.differently?.length) {
    out.push({ key: "differently", label: "What I'd do differently", body: paras(cs.differently), words: count(cs.differently) });
  }
  out.push(stack);
  return out;
}

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const project = getProjectBySlug(slug);

  if (!project) {
    notFound();
  }

  const currentIndex = projects.findIndex((p) => p.slug === slug);
  // The last project's NEXT is the first
  const nextProject = projects[(currentIndex + 1) % projects.length];
  const cs = project.caseStudy;

  const opening = project.images.slice(0, OPENING.length - 1);
  const stills: ProjectImage[] = project.images.slice(OPENING.length - 1);
  const nextImage = nextProject.images[0];
  // Figures: the walkthrough is Fig. 01, the stills follow in page order.
  // The body is built first (below), so its numbering starts after the
  // opening's; the opening counts from 1 and 0 itself
  let fig = 2 + opening.length;
  // Draw order of the planes: page order
  let order = 1 + opening.length;
  let openFig = 1;
  let openOrder = 0;

  // The body, row by row (see the comment at the top). Which blocks get a
  // still: the ones STILL_FOR names, longest need first, one still each;
  // any stills over go in as wide rows after the block that took the last
  const blocks = blocksFor(project);
  const takers = new Set(
    STILL_FOR.filter((k) => blocks.some((b) => b.key === k && !b.wide && !b.twoUp)).slice(0, stills.length),
  );
  const spare = stills.length - takers.size;
  const flow: React.ReactNode[] = [];
  let side: "left" | "right" = "left";
  let drops = 0;
  let wideSide: "left" | "right" = "right";
  const flip = () => (side = side === "left" ? "right" : "left");
  const widenSpare = (count: number) => {
    for (let k = 0; k < count && stills.length; k++) {
      const image = stills.pop()!;
      const at = WIDE_STILL[wideSide];
      wideSide = wideSide === "left" ? "right" : "left";
      flow.push(
        <div key={`wide-${image.src}`} className={ROW}>
          <figure className={`flex flex-col gap-3 ${at.box}`}>
            <WarpMedia image={image} sizes={at.sizes} order={order++} />
            <Caption n={fig++}>{image.caption}</Caption>
          </figure>
        </div>,
      );
    }
  };
  let spareLeft = spare;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const n = String(i + 1).padStart(2, "0");
    const at = SIDE[side];
    if (block.wide) {
      const full = FULL_ROW.has(block.key);
      flow.push(
        <div key={block.key} className={ROW}>
          <Part n={n} label={block.label} measure={!full} className={full ? "lg:col-span-12" : WIDE_BLOCK[side]}>
            {block.body}
          </Part>
        </div>,
      );
      if (!full) flip();
      continue;
    }
    if (block.twoUp) {
      flow.push(
        <div key={block.key} className={ROW}>
          <Part n={n} label={block.label} measure={false} className="lg:col-span-12">
            {block.body}
          </Part>
        </div>,
      );
      continue;
    }
    if (takers.has(block.key) && stills.length) {
      const image = stills.shift()!;
      const drop = DROPS[drops++ % DROPS.length];
      // Long blocks keep their still in view (sticky in its own cell)
      const sticky = block.words > SHORT ? "lg:sticky lg:top-[16svh]" : "";
      flow.push(
        <div key={block.key} className={ROW}>
          <Part n={n} label={block.label} className={`${at.prose} lg:row-start-1`}>
            {block.body}
          </Part>
          <div className={`${at.still} ${at.edge} lg:row-start-1 lg:self-stretch`}>
            <figure className={`flex flex-col gap-3 ${drop} ${sticky}`}>
              <WarpMedia image={image} sizes={STILL_SIZES} order={order++} />
              <Caption n={fig++}>{image.caption}</Caption>
            </figure>
          </div>
        </div>,
      );
      flip();
      // The stills no block takes: wide rows, after the longest block's row
      if (block.key === "approach" || (!takers.has("approach") && takers.size && block.key === [...takers][0])) {
        widenSpare(spareLeft);
        spareLeft = 0;
      }
      continue;
    }
    // No still: a short block pairs with the next short one, or with the
    // stack, side by side
    const next = blocks[i + 1];
    const pairs = !!next && !next.twoUp && !takers.has(next.key) && (next.key === "stack" || (!next.wide && next.words <= SHORT));
    if (block.words <= SHORT && pairs) {
      const n2 = String(i + 2).padStart(2, "0");
      flow.push(
        <div key={block.key} className={ROW}>
          <Part n={n} label={block.label} className="lg:col-start-1 lg:col-span-6">
            {block.body}
          </Part>
          <Part n={n2} label={next.label} measure={next.key !== "stack"} className="lg:col-start-7 lg:col-span-6">
            {next.body}
          </Part>
        </div>,
      );
      i++;
      continue;
    }
    flow.push(
      <div key={block.key} className={ROW}>
        <Part n={n} label={block.label} className={at.prose}>
          {block.body}
        </Part>
      </div>,
    );
    flip();
  }
  // Anything still over (a block list with no taker): wide rows at the end
  widenSpare(stills.length);

  return (
    <LenisProvider>
      <WarpStage />
      <div className="min-h-screen flex flex-col justify-between">
        <Header />

        <main className="w-full flex-1 pt-28 sm:pt-36">
          <div className="max-w-5xl mx-auto px-6 sm:px-10 flex items-center justify-between border-b border-rule pb-6 font-mono text-xs uppercase tracking-widest text-ink-muted">
            <Link
              href="/projects"
              className="hit flex items-center gap-2"
            >
              <Swap>← All Projects</Swap>
            </Link>
            <span>
              {project.type} · {project.year}
            </span>
          </div>

          {/* The opening: the title at display size, sticky; the media
              follow it in flow (clear of it at rest) and cross it as the
              page scrolls */}
          <section aria-labelledby="case-title" className="relative">
            <div className={`sticky top-0 pt-[14svh] pb-[6svh] ${PAD}`}>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 font-mono text-label text-ink-muted mb-4">
                <span>Case Study // 0{currentIndex + 1}</span>
                <RecoveredMark slug={project.slug} />
              </div>
              <h1 id="case-title" className="text-display text-ink">
                <TitleWithAccent project={project} />
              </h1>
            </div>

            {/* It scrolls over the held title: the row itself takes no
                pointer (its empty columns never catch a click or a text
                selection meant for what is under it); its figures do */}
            <div className={`relative pb-[10svh] ${PAD} ${ROW} lg:gap-y-0 pointer-events-none`}>
              {/* The walkthrough: a recording of the project running locally.
                  It is private and not hosted, so there is no live link */}
              <figure className={`pointer-events-auto flex flex-col gap-3 ${OPENING[0].box}`}>
                <WarpMedia
                  video={{ src: project.video.walkthrough, label: project.video.walkthroughLabel }}
                  sizes={OPENING[0].sizes}
                  order={openOrder++}
                  priority
                />
                <figcaption className={`${OVER_TITLE} flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 font-[family-name:var(--font-sans)] text-small text-ink/80 leading-relaxed [text-wrap:pretty] lg:pr-16`}>
                  <span>
                    <span className="font-mono text-label text-ink tabular-nums mr-2">Fig. 0{openFig++}</span>
                    Walkthrough, recorded running locally. The captions are part of the video.
                    {project.dataNoteDetail && ` ${project.dataNoteDetail}`}
                  </span>
                  <span className="font-mono text-label text-ink/80">Code on request</span>
                </figcaption>
              </figure>
              {opening.map((image, i) => (
                <figure key={image.src} className={`pointer-events-auto flex flex-col gap-3 ${OPENING[i + 1].box}`}>
                  <WarpMedia image={image} sizes={OPENING[i + 1].sizes} order={openOrder++} />
                  <Caption n={openFig++} over>
                    {image.caption}
                  </Caption>
                </figure>
              ))}
            </div>
          </section>

          <div className={`${PAD} flex flex-col gap-[10svh] pt-[4svh]`}>
            {/* At a glance: the summary left, the facts right */}
            <div className={ROW}>
              {project.subtitle && (
                <p className="lg:col-start-1 lg:col-span-6 max-w-[40ch] font-[family-name:var(--font-sans)] text-xl sm:text-2xl text-ink leading-relaxed">
                  {project.subtitle}
                </p>
              )}
              {!cs && project.placeholder && (
                <div className="lg:col-start-1 lg:col-span-6 self-start justify-self-start font-mono text-xs text-ink-muted border border-rule px-3 py-1 bg-ink/[0.02]">
                  Details pending
                </div>
              )}
              <dl className="lg:col-start-8 lg:col-span-5 lg:row-start-1 grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8 font-mono text-label">
                <div>
                  <dt className="text-ink-muted mb-2">Year</dt>
                  <dd className="text-ink">{project.year}</dd>
                </div>
                <div>
                  <dt className="text-ink-muted mb-2">Discipline</dt>
                  <dd className="text-ink">{project.type}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-ink-muted mb-2">Role</dt>
                  <dd className="text-ink">{project.roles.join(" · ")}</dd>
                </div>
              </dl>
            </div>

            <article
              aria-label={cs ? `${project.title} case study` : `${project.title} overview`}
              className="flex flex-col gap-[10svh]"
            >
              {flow}
            </article>

            <div className="font-mono text-xs uppercase tracking-widest border-t border-rule pt-8">
              <Link
                href="/projects"
                className="hit text-ink-muted"
              >
                <Swap>← Back to all projects</Swap>
              </Link>
            </div>
          </div>

          {/* NEXT PROJECT: its name at display size, its first image below
              it (never over it: the name is read at rest), curling up into
              place as it scrolls in; the whole block is the link (the last
              project's next is the first). Top padding and scroll margin are
              the header (h-20, 80px) + 48px, so the name never starts under
              the header, landed on or scrolled to */}
          <section aria-labelledby="next-project" className={`scroll-mt-32 pt-32 pb-[16svh] ${PAD}`}>
            <Link href={`/project/${nextProject.slug}`} className="group block">
              <span className="block font-mono text-label text-ink-muted mb-4">
                Next project · {String(((currentIndex + 1) % projects.length) + 1).padStart(2, "0")} →
              </span>
              <h2 id="next-project" className="text-display text-ink">
                <TitleWithAccent project={nextProject} />
              </h2>
              {nextImage && (
                <WarpMedia
                  // The link names it; the still is decoration here
                  image={{ ...nextImage, alt: "" }}
                  sizes={NEXT_SIZES}
                  order={order++}
                  entry="curl"
                  className="lg:w-[60%] mx-auto mt-[10svh]"
                />
              )}
            </Link>
          </section>
        </main>

        <Footer />
      </div>
    </LenisProvider>
  );
}
