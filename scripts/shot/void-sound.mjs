#!/usr/bin/env node
// THE VOID with Sound on: a recording of real play WITH its audio, for
// judging the sound pass by ear. Edge, headless. The bot (_voidbot.mjs)
// plays through the real keys and mouse.
//
//   node scripts/shot/void-sound.mjs [--url=http://localhost:3100] [--seconds=30] [--room=N] [--out=shots/void] [--name=sound]
//
// The flow a visitor takes: WAKE, the header's Sound toggle, "Switch to
// dream mode". Playwright's video has no audio track, so the page records
// its own: the master bus (crystalAudio getOut(), exposed as __audioOut)
// into a MediaRecorder. ffmpeg then lays that under the video, trimmed so
// both start at the audio's first sample. Writes <out>/<name>.mp4 (H.264 +
// AAC, plays anywhere) and prints which sounds fired (__sfx).
import { chromium } from "playwright";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { execFileSync } from "child_process";
import { createVoidBot } from "./_voidbot.mjs";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = opt("url", "http://localhost:3100");
const SECONDS = Number(opt("seconds", "30"));
const OUT = opt("out", "shots/void");
const NAME = opt("name", "sound");
const ROOM = opt("room", "");
const [VW, VH] = [1280, 720];
mkdirSync(OUT, { recursive: true });
const tmp = join(OUT, "_video");
rmSync(tmp, { recursive: true, force: true });

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge", args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({
    viewport: { width: VW, height: VH },
    deviceScaleFactor: 1,
    recordVideo: { dir: tmp, size: { width: VW, height: VH } },
  });
  const page = await ctx.newPage();
  const videoT0 = Date.now();
  await page.goto(`${BASE}/?nopreload=1&mode=wake`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.removeItem("archive-progress-v1"));
  await page.goto(`${BASE}/?nopreload=1&mode=wake${ROOM ? `&voidroom=${ROOM}` : ""}`, { waitUntil: "load" });
  await page.waitForTimeout(3000);
  await page.locator("header button", { hasText: /sound/i }).first().click();
  await page.getByRole("button", { name: "Switch to dream mode" }).click();
  // The tap, as soon as the pad (the first thing on the bus) starts with the flood
  await page.waitForFunction(() => !!window.__audioOut, null, { timeout: 20000 });
  await page.evaluate(() => {
    const out = window.__audioOut;
    if (!out) throw new Error("no __audioOut: crystalAudio's master bus was not created");
    const dest = out.context.createMediaStreamDestination();
    out.connect(dest);
    const rec = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 160000 });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    window.__rec = { rec, parts, startedAt: performance.timeOrigin + performance.now() };
    rec.start();
  });
  const audioT0 = await page.evaluate(() => window.__rec.startedAt);
  await page.waitForFunction(() => window.__void?.count?.() > 30 && document.documentElement.classList.contains("archive-open"), null, { timeout: 30000 });

  const bot = createVoidBot(page);
  const t0 = Date.now();
  while (Date.now() - t0 < SECONDS * 1000) await bot.tick();
  await bot.release();

  const audio = await page.evaluate(async () => {
    const { rec, parts } = window.__rec;
    await new Promise((r) => { rec.onstop = r; rec.stop(); });
    const buf = await new Blob(parts, { type: "audio/webm" }).arrayBuffer();
    let s = "";
    const b = new Uint8Array(buf);
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const sfx = await page.evaluate(() => window.__sfx ?? {});
  const video = page.video();
  await ctx.close();
  const webm = join(OUT, NAME + "-video.webm");
  const opus = join(OUT, NAME + "-audio.webm");
  renameSync(await video.path(), webm);
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(opus, Buffer.from(audio, "base64"));

  // Start both at the audio's first sample; keep the take to the play time
  const skip = Math.max(0, (audioT0 - videoT0) / 1000);
  const mp4 = join(OUT, NAME + ".mp4");
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error",
    "-ss", skip.toFixed(3), "-i", webm,
    "-i", opus,
    "-map", "0:v", "-map", "1:a",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "veryfast",
    "-c:a", "aac", "-b:a", "192k",
    "-shortest", mp4,
  ]);
  rmSync(webm, { force: true });
  rmSync(opus, { force: true });
  const { deaths, sealTimes, boons } = bot.stats;
  console.log(`recorded -> ${mp4} (video trimmed ${skip.toFixed(2)} s to the audio's start)`);
  console.log(`sounds fired: ${Object.entries(sfx).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
  console.log(`play: ${SECONDS} s, seals freed ${sealTimes.length}, deaths ${deaths}, boons ${boons.map((b) => b.took).join(", ") || "-"}`);
});
