#!/usr/bin/env node
// Every clip under public/projects has a poster (the first step of `npm run build`).
//
// A video plane draws its poster until the video has a frame of its own
// (case-study/warp/WarpCanvas.tsx), and the DOM player shows it before
// playing: a clip without one would show black. For each <name>.mp4 with
// no <name>-poster.webp beside it, this makes one from the clip's first
// frame with ffmpeg. Posters already there are left alone (they may be a
// chosen frame). Fails the build if one is missing and ffmpeg is not
// installed to make it.
//
//   node scripts/gen/posters.mjs [--check]   (--check: report, make nothing)
import { existsSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { execFileSync } from "child_process";

const ROOT = "public/projects";
const CHECK = process.argv.includes("--check");

const clips = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".mp4")) clips.push(p);
  }
};
walk(ROOT);

const missing = clips.filter((c) => !existsSync(c.replace(/\.mp4$/, "-poster.webp")));
if (!missing.length) {
  console.log(`posters: all ${clips.length} clips have one`);
  process.exit(0);
}
if (CHECK) {
  console.error(`posters: missing for ${missing.join(", ")}`);
  process.exit(1);
}
try {
  execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
} catch {
  console.error(`posters: ${missing.length} clip(s) have no poster and ffmpeg is not installed to make one:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
for (const clip of missing) {
  const out = clip.replace(/\.mp4$/, "-poster.webp");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", clip, "-frames:v", "1", "-c:v", "libwebp", "-quality", "82", out]);
  console.log(`posters: made ${out} from the first frame`);
}
