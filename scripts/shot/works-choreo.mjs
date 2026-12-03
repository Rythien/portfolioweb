#!/usr/bin/env node
// Works choreography (components/works): stills at fixed points of the
// list and the converge, and a 10 s capture of wheel-scrolling through it
// (1440x900 Edge, hardware GPU), with frame times.
//
//   node scripts/shot/works-choreo.mjs [base=http://localhost:3100] [--stills] [--video]
//        [--reduced] [--dream] [--size=WxH] [--out=shots/works]
//
// --stills: shots at q 0.05 / 0.35 / 0.7 / 0.98, converge c 0.35 / 0.7 / 1,
// and Contact, with worksState and the tone's custom properties printed.
// --video: the 10 s capture -> <out>/works[-reduced].mp4, a filmstrip, and
// rAF interval p50/p95/p99 from an uncaptured pass of the same scroll.
// --frames: only that uncaptured pass (no video), with frames over 32 ms
// and the longest frame while the shards arrive (q -0.1..0.25).
// --software: SwiftShader instead of the GPU (slow renderers show GPU cost
// in the frame times; a fast GPU at 60 Hz hides it). Both print the shard
// canvases' own render time per frame, CPU and GPU (timer queries), by layer.
import { chromium } from "playwright";
import { mkdirSync, rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { execFileSync } from "child_process";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const STILLS = args.includes("--stills");
const VIDEO = args.includes("--video");
const FRAMES = args.includes("--frames");
const SOFTWARE = args.includes("--software");
const REDUCED = args.includes("--reduced");
const DREAM = args.includes("--dream");
const OUT = resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "shots/works");
const [W, H] = (args.find((a) => a.startsWith("--size="))?.slice(7) ?? "1440x900").split("x").map(Number);
const NAME = `works${REDUCED ? "-reduced" : ""}${DREAM ? "-dream" : ""}${W !== 1440 ? `-${W}` : ""}`;
const SECONDS = 10;

async function open(browser, { gpu = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    reducedMotion: REDUCED ? "reduce" : "no-preference",
  });
  // The shard canvases' per-frame CPU and GPU render times (WorksShards Render)
  if (gpu) await ctx.addInitScript(() => { window.__worksGpu = []; window.__worksGlass = {}; });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?nopreload=1&mode=${DREAM ? "dream" : "wake"}`, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  return { ctx, page };
}

/** Page y for a point of the choreography. */
function yFor(page, where) {
  return page.evaluate((where) => {
    const doc = (el) => el.getBoundingClientRect().top + scrollY;
    const vh = innerHeight;
    const w = doc(document.getElementById("works"));
    const s = doc(document.getElementById("works-converge"));
    const c = doc(document.getElementById("contact"));
    const [kind, v] = where;
    // q = (vh - wTop) / (sTop - wTop): wTop = w - y, sTop = s - y
    if (kind === "q") return w - vh + v * (s - w);
    if (kind === "c") return s - vh + v * vh;
    return c - vh * v;
  }, where);
}

async function goTo(page, where) {
  const y = await yFor(page, where);
  await page.evaluate((y) => {
    const l = window.__lenis;
    if (l) l.scrollTo(y, { immediate: true });
    else window.scrollTo(0, y);
  }, y);
  await page.waitForTimeout(1200);
}

const pct = (xs, p) => xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))];

await session(async () => {
  const browser = await launch(chromium, {
    channel: "msedge",
    args: [
      ...(SOFTWARE ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]),
      "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required",
    ],
  });
  mkdirSync(OUT, { recursive: true });

  if (STILLS) {
    const { ctx, page } = await open(browser);
    const points = [
      ["q", -0.06], ["q", -0.02], ["q", 0.05], ["q", 0.35], ["q", 0.7], ["q", 0.98],
      ["c", 0.35], ["c", 0.7], ["c", 1], ["contact", 0.6],
    ];
    for (const p of points) {
      // Walk there in steps so the pin and the triggers keep up
      await goTo(page, p);
      await goTo(page, p);
      const info = await page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement);
        return { ink: cs.getPropertyValue("--t-ink").trim(), surface: cs.getPropertyValue("--t-surface").trim() };
      });
      const file = join(OUT, `${NAME}-${p[0]}-${p[1]}.png`);
      await page.screenshot({ path: file });
      console.log(`${p.join(" ")}: ink ${info.ink} surface ${info.surface} -> ${file}`);
    }
    await ctx.close();
  }

  if (!VIDEO && !FRAMES) return 0;

  // The scroll: from just before Works to Contact, at an even wheel rate
  // sized so it gets there in ~9 s (the pan's length depends on the width)
  const run = async (page, onStart) => {
    const from = await yFor(page, ["q", -0.02]);
    const to = await yFor(page, ["contact", 0.55]);
    await page.evaluate((y) => window.__lenis?.scrollTo(y, { immediate: true }) ?? window.scrollTo(0, y), from);
    await page.waitForTimeout(1500);
    await page.mouse.move(W / 2, H / 2);
    // Time-based: each step wheels what is due by now, so a slow step
    // never stretches the run (the wheel itself takes ~15 ms here)
    const RUN = 8600;
    await onStart?.();
    const t0 = Date.now();
    await page.waitForTimeout(400);
    let sent = 0;
    for (;;) {
      const k = Math.min(1, (Date.now() - t0 - 400) / RUN);
      const due = (to - from) * k - sent;
      if (due > 0) {
        await page.mouse.wheel(0, due);
        sent += due;
      }
      if (k >= 1) break;
      await page.waitForTimeout(30);
    }
    while (Date.now() - t0 < SECONDS * 1000) await page.waitForTimeout(20);
  };

  {
    const { ctx, page } = await open(browser, { gpu: true });
    await run(page, () =>
      page.evaluate(() => {
        const w = (window.__t = { dts: [], qs: [] });
        const works = document.getElementById("works");
        const stage = document.getElementById("works-converge");
        let last = performance.now();
        const tick = (now) => {
          w.dts.push(now - last);
          const wt = works.getBoundingClientRect().top;
          w.qs.push((innerHeight - wt) / Math.max(1, stage.getBoundingClientRect().top - wt));
          last = now;
          w.raf = requestAnimationFrame(tick);
        };
        w.raf = requestAnimationFrame(tick);
      }),
    );
    const t = await page.evaluate(() => { cancelAnimationFrame(window.__t.raf); return window.__t; });
    const arrival = t.dts.slice(1).filter((_, i) => t.qs[i + 1] > -0.1 && t.qs[i + 1] < 0.25);
    const dts = t.dts.slice(1).sort((a, b) => a - b);
    const gpu = await page.evaluate(() => window.__worksGpu ?? []);
    const glass = await page.evaluate(() => window.__worksGlass ?? {});
    for (const layer of ["back", "front"]) {
      const xs = gpu.filter((g) => g.layer === layer);
      if (!xs.length) continue;
      const stat = (k) => {
        const v = xs.map((x) => x[k]).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
        return v.length ? `p50 ${pct(v, 50).toFixed(2)} / p95 ${pct(v, 95).toFixed(2)} / max ${v.at(-1).toFixed(2)} ms` : "n/a";
      };
      const g = glass[layer];
      console.log(`  ${layer} canvas, ${xs.length} frames: GPU ${stat("gpu")}; CPU ${stat("cpu")}${g ? `; most shards at once: ${g.real} glass, ${g.cheap} cheap` : ""}`);
    }
    console.log(`${NAME}${SOFTWARE ? " (software)" : ""}: frames ${dts.length}, rAF p50 ${pct(dts, 50).toFixed(1)} / p95 ${pct(dts, 95).toFixed(1)} / p99 ${pct(dts, 99).toFixed(1)} ms, max ${dts.at(-1).toFixed(1)}, over 20 ms: ${dts.filter((d) => d > 20).length}, over 32 ms: ${dts.filter((d) => d > 32).length}; arrival max ${Math.max(...arrival).toFixed(1)} ms`);
    await ctx.close();
  }
  if (!VIDEO) return 0;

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
  await run(page, () => cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 }));
  await cdp.send("Page.stopScreencast");
  await ctx.close();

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
  console.log(`  capture: ${frames.length} frames over ${span.toFixed(1)} s -> ${mp4}`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp4, "-vf", "fps=4,scale=360:-1,tile=8x5", "-frames:v", "1", join(OUT, `${NAME}-strip.png`)]);
  rmSync(dir, { recursive: true, force: true });
  return 0;
});
