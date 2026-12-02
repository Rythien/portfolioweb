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
 * The page is a collage, not a document. Media at varied widths (about
 * 45% to 95% of the column) and offsets, ranged left and right, a few
 * running past the margin to the viewport edge; the prose keeps its
 * measure but alternates sides, and a still sits beside a block of prose
 * (sharing its rows) wherever there is room, so media and text overlap
 * vertically instead of taking turns. Nothing is ever laid over the
 * prose: the planes are drawn above the page (WarpCanvas), so a figure
 * shares rows with text only on the other side of the column.
 *
 * The opening: the title at display size, held (sticky) while the
 * walkthrough and two stills pass over it; the walkthrough starts ON the
 * title, over its right half.
 *
 * Every width class has its sizes string beside it, so the srcset stays
 * small. Gaps between blocks stay under 40vh. Below lg everything stacks
 * at full width.
 */

/** The margin the column sits in (px-6 / sm:px-10 / lg:px-16). */
const PAD = "px-6 sm:px-10 lg:px-16";

const OPENING = [
  // Over the right half of the title, out to the viewport edge
  { box: "w-[92%] ml-auto lg:w-[64%] lg:-mr-16", sizes: "(min-width: 1024px) 68vw, 92vw" },
  { box: "w-[80%] lg:w-[46%] lg:-ml-16 mt-[8svh] lg:mt-[6svh]", sizes: "(min-width: 1024px) 50vw, 80vw" },
  { box: "lg:w-[78%] lg:ml-[14%] mt-[8svh] lg:mt-[10svh]", sizes: "(min-width: 1024px) 78vw, calc(100vw - 48px)" },
] as const;

/**
 * A still sharing rows with a block of prose, on the other side. Widths
 * leave the prose (lg:w-[52%]) its room; the vertical offset drops the
 * still part-way down the block. `edge` runs it out past the margin.
 */
const BESIDE = [
  { w: "lg:w-[46%]", mt: "lg:mt-[10svh]", edge: true, sizes: "(min-width: 1024px) 50vw, calc(100vw - 48px)" },
  { w: "lg:w-[44%]", mt: "lg:mt-[22svh]", edge: false, sizes: "(min-width: 1024px) 44vw, calc(100vw - 48px)" },
  { w: "lg:w-[45%]", mt: "lg:mt-[4svh]", edge: true, sizes: "(min-width: 1024px) 49vw, calc(100vw - 48px)" },
] as const;

/** The one wide still, after the third block: nearly the full width, off one edge. */
const WIDE = { box: "lg:w-[95%] lg:-mr-16 lg:ml-auto", sizes: "(min-width: 1024px) 100vw, calc(100vw - 48px)" };
const WIDE_AFTER = 2;

const NEXT_SIZES = "(min-width: 1024px) 60vw, calc(100vw - 48px)";

/** Figure caption: mono figure number, then the caption. Small, tight under its media. */
function Caption({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <figcaption className="max-w-[62ch] font-[family-name:var(--font-sans)] text-small text-ink/80 leading-relaxed [text-wrap:pretty]">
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
}

/** A block of prose: mono label over a rule, then the text at its measure. */
function Part({ n, label, wide, children }: { n: string; label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`part-${n}`} className={`w-full flex flex-col gap-6 ${wide ? "lg:w-[72%]" : "lg:w-[52%]"}`}>
      <h2
        id={`part-${n}`}
        className="font-mono text-label text-ink-muted tabular-nums border-t border-rule pt-5"
      >
        <span className="text-ink">{n}</span>&ensp;{label}
      </h2>
      <div className="flex flex-col gap-5 font-[family-name:var(--font-sans)] text-body-lg text-ink/80 leading-relaxed max-w-[62ch] [text-wrap:pretty]">
        {children}
      </div>
    </section>
  );
}

const paras = (list: string[]) => list.map((p, i) => <p key={i}>{p}</p>);

function StackList({ project }: { project: Project }) {
  const groups: [string, string[] | undefined][] = [
    ["Frontend", project.stack.frontend],
    ["Backend", project.stack.backend],
    ["Tools", project.stack.tools],
  ];
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-8">
      {groups
        .filter(([, items]) => items && items.length > 0)
        .map(([label, items]) => (
          <div key={label}>
            <dt className="font-mono text-label text-ink-muted mb-3">{label}</dt>
            <dd>
              <ul className="flex flex-col gap-1.5 text-body text-ink">
                {items!.map((item) => (
                  <li key={item}>{item}</li>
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
  const stack = { key: "stack", label: "Stack", body: <StackList project={project} /> };
  if (!cs) {
    // No written case study yet: the short account and the stack
    return [
      { key: "overview", label: "Overview", body: <p>{project.overview}</p> },
      ...(project.mainFeatures?.length
        ? [{
            key: "features",
            label: "Key features",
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
    { key: "problem", label: "The problem", body: paras(cs.problem) },
    { key: "role", label: "My role", body: paras(cs.role) },
    { key: "approach", label: "Approach", body: paras(cs.approach) },
  ];
  if (project.phoneClips?.length) {
    out.push({ key: "phone", label: "On a phone", wide: true, body: <PhoneClips clips={project.phoneClips} /> });
  }
  if (hasArchitecture(project.slug)) {
    out.push({ key: "architecture", label: "Architecture", wide: true, body: <Architecture slug={project.slug} /> });
  }
  out.push({
    key: "decisions",
    label: "Decisions",
    body: (
      <ol className="flex flex-col gap-10">
        {cs.decisions.map((d, i) => (
          <li key={d.title} className="flex flex-col gap-3">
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
      body: (
        <>
          <p>
            The repository is private, so here are a few short excerpts instead, copied as
            written. A &ldquo;// &hellip;&rdquo; line marks where something was left out.
          </p>
          <div className="flex flex-col gap-10 mt-2">
            {cs.excerpts.map((e, i) => (
              <CodeExcerpt key={e.source} excerpt={e} n={i + 1} />
            ))}
          </div>
        </>
      ),
    });
  }
  if (cs.outcome?.length) out.push({ key: "outcome", label: "Outcome", body: paras(cs.outcome) });
  if (cs.differently?.length) {
    out.push({ key: "differently", label: "What I'd do differently", body: paras(cs.differently) });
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

  // The body: blocks of prose alternating sides, stills beside them, and
  // one wide still after the third block. Built in page order, so the
  // figure numbers and the planes' draw order follow it
  const blocks = blocksFor(project);
  const flow: React.ReactNode[] = [];
  let side: "left" | "right" = "left";
  let pairs = 0;
  let wideDone = stills.length < 3;
  blocks.forEach((block, i) => {
    const n = String(i + 1).padStart(2, "0");
    const part = (
      <Part n={n} label={block.label} wide={block.wide}>
        {block.body}
      </Part>
    );
    // A still beside it: the first two blocks, then any left over after
    // the wide one (never beside a wide block, never the last still the
    // wide one needs)
    const spare = stills.length - (wideDone ? 0 : 1);
    const beside = !block.wide && spare > 0 && (i < WIDE_AFTER || wideDone) ? stills.shift() : undefined;
    const right = side === "right";
    if (beside) {
      const at = BESIDE[pairs++ % BESIDE.length];
      const edge = at.edge ? (right ? "lg:-ml-16" : "lg:-mr-16") : "";
      flow.push(
        <div key={block.key} className={`flex flex-col gap-10 lg:gap-0 lg:items-start lg:justify-between ${right ? "lg:flex-row-reverse" : "lg:flex-row"}`}>
          {part}
          <figure className={`w-full flex flex-col gap-3 ${at.w} ${at.mt} ${edge}`}>
            <WarpMedia image={beside} sizes={at.sizes} order={order++} />
            <Caption n={fig++}>{beside.caption}</Caption>
          </figure>
        </div>,
      );
    } else {
      flow.push(
        <div key={block.key} className={`flex ${right ? "lg:justify-end" : ""}`}>
          {part}
        </div>,
      );
    }
    side = right ? "left" : "right";
    if (i === WIDE_AFTER && !wideDone) {
      const wide = stills.pop()!;
      wideDone = true;
      flow.push(
        <figure key="wide" className={`flex flex-col gap-3 ${WIDE.box}`}>
          <WarpMedia image={wide} sizes={WIDE.sizes} order={order++} />
          <Caption n={fig++}>{wide.caption}</Caption>
        </figure>,
      );
    }
  });
  // Any still the blocks did not take (a short case study): wide, alternating edges
  stills.forEach((image, i) => {
    flow.push(
      <figure key={image.src} className={`flex flex-col gap-3 lg:w-[70%] ${i % 2 ? "lg:-ml-16" : "lg:ml-auto lg:-mr-16"}`}>
        <WarpMedia image={image} sizes="(min-width: 1024px) 75vw, calc(100vw - 48px)" order={order++} />
        <Caption n={fig++}>{image.caption}</Caption>
      </figure>,
    );
  });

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

          {/* The opening: the title at display size, held while the
              walkthrough (starting over its right half) and the first
              stills pass over it */}
          <section aria-labelledby="case-title" className="relative">
            <div className={`sticky top-0 h-[100svh] flex flex-col justify-start pt-[14svh] ${PAD}`}>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 font-mono text-label text-ink-muted mb-4">
                <span>Case Study // 0{currentIndex + 1}</span>
                <RecoveredMark slug={project.slug} />
              </div>
              <h1 id="case-title" className="text-display text-ink">
                <TitleWithAccent project={project} />
              </h1>
            </div>

            <div className={`relative -mt-[100svh] pt-[30svh] lg:pt-[24svh] pb-[10svh] ${PAD} flex flex-col`}>
              {/* The walkthrough: a recording of the project running locally.
                  It is private and not hosted, so there is no live link */}
              <figure className={`flex flex-col gap-3 ${OPENING[0].box}`}>
                <WarpMedia
                  video={{ src: project.video.walkthrough, label: project.video.walkthroughLabel }}
                  sizes={OPENING[0].sizes}
                  order={openOrder++}
                  priority
                />
                <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 font-[family-name:var(--font-sans)] text-small text-ink/80 leading-relaxed [text-wrap:pretty] lg:pr-16">
                  <span>
                    <span className="font-mono text-label text-ink tabular-nums mr-2">Fig. 0{openFig++}</span>
                    Walkthrough, recorded running locally. The captions are part of the video.
                    {project.dataNoteDetail && ` ${project.dataNoteDetail}`}
                  </span>
                  <span className="font-mono text-label text-ink/80">Code on request</span>
                </figcaption>
              </figure>
              {opening.map((image, i) => (
                <figure key={image.src} className={`flex flex-col gap-3 ${OPENING[i + 1].box}`}>
                  <WarpMedia image={image} sizes={OPENING[i + 1].sizes} order={openOrder++} />
                  <Caption n={openFig++}>{image.caption}</Caption>
                </figure>
              ))}
            </div>
          </section>

          <div className={`${PAD} flex flex-col gap-[12svh] lg:gap-[14svh] pt-[4svh]`}>
            {/* At a glance, ranged right: the opening's last still ended left of centre */}
            <div className="flex flex-col gap-10 lg:w-[52%] lg:ml-auto">
              {project.subtitle && (
                <p className="max-w-[40ch] font-[family-name:var(--font-sans)] text-xl sm:text-2xl text-ink leading-relaxed">
                  {project.subtitle}
                </p>
              )}
              {!cs && project.placeholder && (
                <div className="self-start font-mono text-xs text-ink-muted border border-rule px-3 py-1 bg-ink/[0.02]">
                  Details pending
                </div>
              )}
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8 font-mono text-label">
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
              className="flex flex-col gap-[12svh] lg:gap-[14svh]"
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

          {/* NEXT PROJECT: its name at display size, its first image
              curling up over the name as it scrolls into place; the whole
              block is the link (the last project's next is the first) */}
          <section aria-labelledby="next-project" className={`pt-[12svh] pb-[16svh] ${PAD}`}>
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
                  className="lg:w-[60%] mx-auto -mt-[4svh] lg:-mt-[8svh]"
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
