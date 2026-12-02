#!/usr/bin/env node
// Case-study bending media (WarpMedia): a 10 s capture of wheel-scrolling
// one case study at 1440x900 (Edge, hardware GPU), and frame times for the
// same scroll in a second, uncaptured pass (the screencast costs frames).
//
// The scroll (~1250 px/s of wheel, a brisk read): hold on the opening, wheel down, stop (the bend
// should settle to the constant curve ~0.4 s after the page stops), wheel
// back up (the bow flips), stop, one fast flick down, stop.
//
//   node scripts/shot/warp-capture.mjs [base=http://localhost:3100] [--slug=nova-delivers]
//        [--off] [--novideo] [--size=WxH] [--out=shots/warp]
//
// --off: the same run with ?warp=off (the plain fallback), for comparing.
// Writes <out>/<slug>[-off].mp4 and a few stills; prints rAF interval
// p50/p95/p99, frames over 20 ms, and how many WarpMedia boxes were on
// screen (max, and the frames with 3+ / 4+).
import { chromium } from "playwright";
import { mkdirSync, rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { execFileSync } from "child_process";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const SLUG = args.find((a) => a.startsWith("--slug="))?.slice(7) ?? "nova-delivers";
const OFF = args.includes("--off");
const VIDEO = !args.includes("--novideo");
/** --paused: press the walkthrough's Pause first (isolates the video texture's cost). */
const PAUSED = args.includes("--paused");
/** --start=next: begin a viewport above NEXT PROJECT (its curl-in), not at the top. */
const START = args.find((a) => a.startsWith("--start="))?.slice(8) ?? "";
const OUT = resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "shots/warp");
const URL = `${BASE}/project/${SLUG}?nopreload=1&mode=wake${OFF ? "&warp=off" : ""}`;
/** --size=WxH (default 1440x900); a tall one puts 4+ media on screen for the frame-time check. */
const [W, H] = (args.find((a) => a.startsWith("--size="))?.slice(7) ?? "1440x900").split("x").map(Number);
const NAME = `${SLUG}${OFF ? "-off" : ""}${args.some((a) => a.startsWith("--size=")) ? `-${W}x${H}` : ""}${START ? `-${START}` : ""}`;
const SECONDS = 10;

/** [start ms, end ms, wheel deltaY per step] ; steps every 40 ms. */
const SCRIPT = [
  [900, 2900, 50],
  [4300, 5500, -50],
  [6800, 6960, 200],
];

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: "load" });
  if (!OFF) {
    // The canvas has taken over the walkthrough (its DOM copy hidden)
    await page.waitForFunction(() => document.querySelector("main video")?.style.opacity === "0", null, { timeout: 30000 });
  }
  if (START === "next") {
    await page.evaluate(() => {
      const y = document.getElementById("next-project").getBoundingClientRect().top + scrollY;
      window.scrollTo(0, y - innerHeight * 1.1);
    });
    await page.waitForTimeout(1500);
  }
  if (PAUSED) await page.getByRole("button", { name: /^Pause/ }).click();
  await page.waitForTimeout(800);
  await page.mouse.move(W / 2, H / 2);
  return { ctx, page };
}

/** Plays SCRIPT in real time; resolves at SECONDS. */
async function scroll(page) {
  const t0 = Date.now();
  for (const [a, b, dy] of SCRIPT) {
    while (Date.now() - t0 < a) await page.waitForTimeout(10);
    while (Date.now() - t0 < b) {
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(40);
    }
  }
  while (Date.now() - t0 < SECONDS * 1000) await page.waitForTimeout(20);
}

const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

await session(async () => {
  const browser = await launch(chromium, {
    channel: "msedge",
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required"],
  });
  mkdirSync(OUT, { recursive: true });

  // ── Pass 1: frame times, nothing recording ──
  {
    const { ctx, page } = await open(browser);
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const ext = gl?.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    await page.evaluate(() => {
      const w = (window.__warpTiming = { dts: [], onScreen: [] });
      let last = performance.now();
      const boxes = () => [...document.querySelectorAll("main figure > div, #next-project ~ div")];
      const tick = (now) => {
        w.dts.push(now - last);
        last = now;
        w.onScreen.push(boxes().filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; }).length);
        w.raf = requestAnimationFrame(tick);
      };
      w.raf = requestAnimationFrame(tick);
    });
    await scroll(page);
    const t = await page.evaluate(() => { cancelAnimationFrame(window.__warpTiming.raf); return window.__warpTiming; });
    const dts = t.dts.slice(1).sort((a, b) => a - b);
    const max = Math.max(...t.onScreen);
    const n3 = t.onScreen.filter((n) => n >= 3).length;
    const n4 = t.onScreen.filter((n) => n >= 4).length;
    // Frame times only while 3+ media are on screen
    const busy = t.dts.slice(1).filter((_, i) => t.onScreen[i + 1] >= 3).sort((a, b) => a - b);
    console.log(`${NAME}: renderer ${renderer}`);
    console.log(`  frames ${dts.length}, rAF interval p50 ${pct(dts, 50).toFixed(1)} / p95 ${pct(dts, 95).toFixed(1)} / p99 ${pct(dts, 99).toFixed(1)} ms, max ${dts.at(-1).toFixed(1)}, over 20 ms: ${dts.filter((d) => d > 20).length}`);
    console.log(`  media on screen: max ${max}; frames with 3+: ${n3}, 4+: ${n4}`);
    // When the long frames fell (s from the start of the scroll), to trace spikes
    let at = 0;
    const longAt = [];
    t.dts.slice(1).forEach((d) => { at += d; if (d > 20) longAt.push((at / 1000).toFixed(2)); });
    if (longAt.length) console.log(`  long frames at (s): ${longAt.slice(0, 40).join(" ")}${longAt.length > 40 ? " ..." : ""}`);
    if (busy.length) console.log(`  with 3+ on screen: p50 ${pct(busy, 50).toFixed(1)} / p95 ${pct(busy, 95).toFixed(1)} / p99 ${pct(busy, 99).toFixed(1)} ms`);
    await ctx.close();
  }

  if (!VIDEO) return 0;

  // ── Pass 2: the capture, CDP screencast frames at their own timestamps ──
  const dir = join(OUT, `_frames-${NAME}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { ctx, page } = await open(browser);
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
    frames.push({ file, ts: metadata.timestamp });
    writeFileSync(file, Buffer.from(data, "base64"));
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await scroll(page);
  await cdp.send("Page.stopScreencast");
  await ctx.close();

  // Each frame held until the next one's timestamp
  const list = frames.map((f, i) => {
    const d = i + 1 < frames.length ? frames[i + 1].ts - f.ts : 1 / 30;
    return `file '${f.file.replaceAll("\\", "/")}'\nduration ${Math.max(d, 0.001).toFixed(4)}`;
  });
  list.push(`file '${frames.at(-1).file.replaceAll("\\", "/")}'`);
  const concat = join(dir, "list.txt");
  writeFileSync(concat, list.join("\n"));
  const mp4 = join(OUT, `${NAME}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat,
    "-vf", "fps=60,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "slow", mp4]);
  const span = frames.at(-1).ts - frames[0].ts;
  console.log(`  capture: ${frames.length} frames over ${span.toFixed(1)} s (${(frames.length / span).toFixed(0)} fps captured) -> ${mp4}`);
  // Stills: rest, mid scroll down, scrolling up
  for (const [label, at] of [["rest", 0.5], ["down", 2.0], ["settled", 4.0], ["up", 5.0], ["flick", 7.1]]) {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(at), "-i", mp4, "-frames:v", "1", join(OUT, `${NAME}-${label}.png`)]);
  }
  // Filmstrip for review: one frame every 0.25 s, 8 across
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", "fps=4,scale=360:-1,tile=8x5", "-frames:v", "1", join(OUT, `${NAME}-strip.png`)]);
  rmSync(dir, { recursive: true, force: true });
  return 0;
});
