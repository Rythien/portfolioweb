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
import { projects, getProjectBySlug, type Project } from "@/content/projects";
import Swap from "@/components/ui/Swap";
import { pageMeta } from "@/lib/meta";

/*
 * The opening and the gallery are laid out loose: large media at varied
 * widths and offsets, passing over the title, which is set at display
 * size and held (sticky) while they go by. Each width class below has its
 * sizes string beside it, so the srcset stays small.
 */
const OPENING = [
  { box: "lg:w-[70%] lg:ml-[4%]", sizes: "(min-width: 1024px) 70vw, calc(100vw - 48px)" },
  { box: "w-[84%] ml-auto lg:w-[40%] lg:mr-[6%] mt-[14svh]", sizes: "(min-width: 1024px) 40vw, 84vw" },
  { box: "lg:w-[54%] lg:ml-[20%] mt-[16svh]", sizes: "(min-width: 1024px) 54vw, calc(100vw - 48px)" },
] as const;

/** The rest of the stills, after the prose, repeating this pattern. */
const SCATTER = [
  { box: "lg:w-[50%] lg:ml-[3%]", sizes: "(min-width: 1024px) 50vw, calc(100vw - 48px)" },
  { box: "w-[84%] ml-auto lg:w-[36%] lg:mr-[7%] mt-[12svh] lg:-mt-[22svh]", sizes: "(min-width: 1024px) 36vw, 84vw" },
  { box: "lg:w-[62%] lg:ml-[24%] mt-[12svh] lg:mt-[18svh]", sizes: "(min-width: 1024px) 62vw, calc(100vw - 48px)" },
] as const;

const NEXT_SIZES = "(min-width: 1024px) 60vw, calc(100vw - 48px)";

/** Figure caption: mono figure number, then the caption. */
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

/** A labelled block of the case study: mono label, then the prose. */
function Part({ n, label, children }: { n: string; label: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`part-${n}`} className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-12 py-12 sm:py-16 border-t border-rule">
      <h2
        id={`part-${n}`}
        className="lg:col-span-4 font-mono text-label text-ink-muted tabular-nums"
      >
        <span className="text-ink">{n}</span>&ensp;{label}
      </h2>
      <div className="lg:col-span-8 flex flex-col gap-5 font-[family-name:var(--font-sans)] text-body-lg text-ink/80 leading-relaxed max-w-[62ch] [text-wrap:pretty]">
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
  const nextProject = projects[(currentIndex + 1) % projects.length];
  const cs = project.caseStudy;
  // Parts are numbered in render order, so an omitted one leaves no gap
  let part = 0;
  const num = () => String(++part).padStart(2, "0");

  const opening = project.images.slice(0, OPENING.length - 1);
  const rest = project.images.slice(OPENING.length - 1);
  const nextImage = nextProject.images[0];
  // Figures: the walkthrough is Fig. 01, the stills follow in page order
  let fig = 1;
  // Draw order of the planes: page order
  let order = 0;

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
              walkthrough and the first stills pass over it */}
          <section aria-labelledby="case-title" className="relative">
            <div className="sticky top-0 h-[100svh] flex flex-col justify-start pt-[14svh] px-6 sm:px-10 lg:px-16">
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 font-mono text-label text-ink-muted mb-4">
                <span>Case Study // 0{currentIndex + 1}</span>
                <RecoveredMark slug={project.slug} />
              </div>
              <h1 id="case-title" className="text-display text-ink">
                <TitleWithAccent project={project} />
              </h1>
            </div>

            <div className="relative -mt-[100svh] pt-[33svh] pb-[36svh] px-6 sm:px-10 lg:px-16 flex flex-col">
              {/* The walkthrough: a recording of the project running locally.
                  It is private and not hosted, so there is no live link */}
              <figure className={`flex flex-col gap-3 ${OPENING[0].box}`}>
                <WarpMedia
                  video={{ src: project.video.walkthrough, label: project.video.walkthroughLabel }}
                  sizes={OPENING[0].sizes}
                  order={order++}
                  priority
                />
                <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 font-[family-name:var(--font-sans)] text-small text-ink/80 leading-relaxed [text-wrap:pretty]">
                  <span>
                    <span className="font-mono text-label text-ink tabular-nums mr-2">Fig. 0{fig++}</span>
                    Walkthrough, recorded running locally. The captions are part of the video.
                    {project.dataNoteDetail && ` ${project.dataNoteDetail}`}
                  </span>
                  <span className="font-mono text-label text-ink/80">Code on request</span>
                </figcaption>
              </figure>
              {opening.map((image, i) => (
                <figure key={image.src} className={`flex flex-col gap-3 ${OPENING[i + 1].box}`}>
                  <WarpMedia image={image} sizes={OPENING[i + 1].sizes} order={order++} />
                  <Caption n={fig++}>{image.caption}</Caption>
                </figure>
              ))}
            </div>
          </section>

          <div className="max-w-5xl mx-auto px-6 sm:px-10">
            {project.subtitle && (
              <p className="pb-12 max-w-[40ch] font-[family-name:var(--font-sans)] text-xl sm:text-2xl text-ink leading-relaxed">
                {project.subtitle}
              </p>
            )}
            {!cs && project.placeholder && (
              <div className="mb-12 inline-block font-mono text-xs text-ink-muted border border-rule px-3 py-1 bg-ink/[0.02]">
                Details pending
              </div>
            )}
            {/* At a glance */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8 pb-12 font-mono text-label">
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


            {cs ? (
              <article aria-label={`${project.title} case study`}>
                <Part n={num()} label="The problem">{paras(cs.problem)}</Part>
                <Part n={num()} label="My role">{paras(cs.role)}</Part>
                <Part n={num()} label="Approach">{paras(cs.approach)}</Part>
                {project.phoneClips && project.phoneClips.length > 0 && (
                  <Part n={num()} label="On a phone">
                    <PhoneClips clips={project.phoneClips} />
                  </Part>
                )}
                {hasArchitecture(project.slug) && (
                  <Part n={num()} label="Architecture">
                    <Architecture slug={project.slug} />
                  </Part>
                )}
                <Part n={num()} label="Decisions">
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
                </Part>
                {cs.excerpts && cs.excerpts.length > 0 && (
                  <Part n={num()} label="In the code">
                    <p>
                      The repository is private, so here are a few short excerpts instead, copied as
                      written. A &ldquo;// &hellip;&rdquo; line marks where something was left out.
                    </p>
                    <div className="flex flex-col gap-10 mt-2">
                      {cs.excerpts.map((e, i) => (
                        <CodeExcerpt key={e.source} excerpt={e} n={i + 1} />
                      ))}
                    </div>
                  </Part>
                )}
                {cs.outcome && cs.outcome.length > 0 && (
                  <Part n={num()} label="Outcome">{paras(cs.outcome)}</Part>
                )}
                {cs.differently && cs.differently.length > 0 && (
                  <Part n={num()} label="What I'd do differently">
                    {paras(cs.differently)}
                  </Part>
                )}
                <Part n={num()} label="Stack">
                  <StackList project={project} />
                </Part>
              </article>
            ) : (
              // No written case study yet: the short account and the stack
              <article aria-label={`${project.title} overview`}>
                <Part n="01" label="Overview">
                  <p>{project.overview}</p>
                </Part>
                {project.mainFeatures && project.mainFeatures.length > 0 && (
                  <Part n="02" label="Key features">
                    <ul className="list-disc pl-5 space-y-2">
                      {project.mainFeatures.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </Part>
                )}
                {project.technicalChallenges && project.technicalChallenges.length > 0 && (
                  <Part n="03" label="Technical challenges">
                    <ul className="list-disc pl-5 space-y-2">
                      {project.technicalChallenges.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </Part>
                )}
                <Part n="04" label="Stack">
                  <StackList project={project} />
                </Part>
              </article>
            )}

          </div>

          {rest.length > 0 && (
            <section aria-labelledby="gallery" className="pt-16 sm:pt-24 pb-[16svh] px-6 sm:px-10 lg:px-16 flex flex-col">
              <h2 id="gallery" className="max-w-5xl w-full mx-auto font-mono text-label text-ink-muted mb-12 border-t border-rule pt-12">
                Gallery
              </h2>
              {rest.map((image, i) => {
                const at = SCATTER[i % SCATTER.length];
                return (
                  <figure key={image.src} className={`flex flex-col gap-3 ${at.box}`}>
                    <WarpMedia image={image} sizes={at.sizes} order={order++} />
                    <Caption n={fig++}>{image.caption}</Caption>
                  </figure>
                );
              })}
            </section>
          )}

          <div className="max-w-5xl mx-auto px-6 sm:px-10 pt-12 border-t border-rule font-mono text-xs uppercase tracking-widest">
            <Link
              href="/projects"
              className="hit text-ink-muted"
            >
              <Swap>← Back to all projects</Swap>
            </Link>
          </div>

          {/* NEXT PROJECT: its name at display size, its first image
              curling up over the name as it scrolls into place */}
          <section aria-labelledby="next-project" className="pt-[14svh] pb-[20svh] px-6 sm:px-10 lg:px-16">
            <Link href={`/project/${nextProject.slug}`} className="group block">
              <span className="block font-mono text-label text-ink-muted mb-4">Next project →</span>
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
