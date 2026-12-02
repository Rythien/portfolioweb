import type { Project } from "@/content/projects";

/** A project title with its accent word set in Newsreader italic lowercase. */
export default function TitleWithAccent({ project }: { project: Pick<Project, "title" | "titleAccent"> }) {
  const { title, titleAccent } = project;
  if (!titleAccent) return <>{title}</>;
  const idx = title.indexOf(titleAccent);
  if (idx === -1) return <>{title}</>;
  return (
    <>
      {title.slice(0, idx)}
      <span className="accent-word">{titleAccent}</span>
      {title.slice(idx + titleAccent.length)}
    </>
  );
}
