import { test } from "node:test";
import assert from "node:assert/strict";
import { projects, archiveProjects, projectCounter } from "./projects.ts";
import { ROOMS } from "../components/void/engine.ts";

// THE VOID frees archiveProjects[i] at room i's seal (VoidGame SEAL_PROJECTS)
test("THE VOID holds exactly one project per room", () => {
  assert.equal(archiveProjects.length, ROOMS.length, "a project beyond the rooms must say archive: false");
  ROOMS.forEach((_, i) => assert.ok(archiveProjects[i], `room ${i} has a project`));
});

test("the Works counter is counted from the list", () => {
  const total = String(projects.length).padStart(2, "0");
  projects.forEach((p, i) => assert.equal(projectCounter(p), `${String(i + 1).padStart(2, "0")} / ${total}`));
});

test("slugs are unique", () => {
  assert.equal(new Set(projects.map((p) => p.slug)).size, projects.length);
});
