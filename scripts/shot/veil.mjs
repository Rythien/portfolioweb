#!/usr/bin/env node
// A cold first load (fresh context: the veil plays), recorded for judging
// by eye: 3 s from navigation at 1440x900 and 390x844 (Edge, headless).
//
//   node scripts/shot/veil.mjs [--url=http://localhost:3100] [--out=shots/veil] [--seconds=3]
//
// Writes <out>/veil-1440.mp4 and <out>/veil-390.mp4 (H.264): the recording
// starts with the page, which navigates at once, and is cut to <seconds>.
import { chromium } from "playwright";
import { mkdirSync, renameSync, rmSync } from "fs";
import { join } from "path";
import { execFileSync } from "child_process";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = opt("url", "http://localhost:3100");
const OUT = opt("out", "shots/veil");
const SECONDS = Number(opt("seconds", "3"));
mkdirSync(OUT, { recursive: true });

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge" });
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const tmp = join(OUT, `_video-${w}`);
    rmSync(tmp, { recursive: true, force: true });
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, recordVideo: { dir: tmp, size: { width: w, height: h } } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: "commit" });
    await page.waitForTimeout(SECONDS * 1000 + 300);
    const video = page.video();
    await ctx.close();
    const raw = join(OUT, `veil-${w}.webm`);
    renameSync(await video.path(), raw);
    rmSync(tmp, { recursive: true, force: true });
    const mp4 = join(OUT, `veil-${w}.mp4`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-t", String(SECONDS), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "veryfast", mp4]);
    rmSync(raw, { force: true });
    console.log(`${w}x${h}: ${mp4}`);
  }
});
