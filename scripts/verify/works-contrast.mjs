#!/usr/bin/env node
// Text contrast through the Works tone (components/works/tone.ts), on the
// live page: every 2% of scroll from Works' top at the viewport bottom to
// Contact's top at the viewport top, at each width, the ink and muted ink
// as served (<html>'s --t-ink / --t-ink-muted) against the background as
// painted (the tone's fixed backdrop, top and bottom of the viewport, over
// the paper by its opacity). Fails under 4.5:1.
//
//   node scripts/verify/works-contrast.mjs [base=http://localhost:3100] [--sizes=1440x900,390x844] [--reduced]
import { chromium } from "playwright";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const SIZES = (args.find((a) => a.startsWith("--sizes="))?.slice(8) ?? "1440x900,390x844").split(",").map((s) => s.split("x").map(Number));
const REDUCED = args.includes("--reduced");
const MIN = 4.5;
const STEP = 0.02;
/** What the backdrop sits over in WAKE: the paper (globals.css --t-surface). */
const PAPER = [233, 231, 226];

const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * toLin(r / 255) + 0.7152 * toLin(g / 255) + 0.0722 * toLin(b / 255);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
  let failed = 0;
  for (const [W, H] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: REDUCED ? "reduce" : "no-preference" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?nopreload=1&mode=wake`, { waitUntil: "load" });
    await page.waitForTimeout(2500);
    const [from, to] = await page.evaluate(() => {
      const doc = (id) => document.getElementById(id).getBoundingClientRect().top + scrollY;
      return [doc("works") - innerHeight, doc("contact")];
    });
    let worst = { r: Infinity };
    const rows = [];
    for (let i = 0; i <= Math.round(1 / STEP); i++) {
      const p = i * STEP;
      const y = from + (to - from) * p;
      await page.evaluate((y) => (window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : window.scrollTo(0, y)), y);
      // The tone follows on gsap's ticker; reduced motion fades it in time
      await page.waitForTimeout(REDUCED ? 900 : 120);
      const s = await page.evaluate(() => {
        const rgb = (str) => (str.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const html = getComputedStyle(document.documentElement);
        const backdrop = [...document.querySelectorAll("div[aria-hidden=true].fixed")].find((d) => d.style.background.includes("gradient"));
        const shown = backdrop && backdrop.style.display !== "none";
        const stops = shown ? backdrop.style.background.match(/rgb\([^)]*\)/g).map(rgb) : null;
        return {
          ink: rgb(html.getPropertyValue("--t-ink").trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)},${parseInt(g, 16)},${parseInt(b, 16)})`)),
          muted: rgb(html.getPropertyValue("--t-ink-muted").trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)},${parseInt(g, 16)},${parseInt(b, 16)})`)),
          stops,
          opacity: shown ? Number(backdrop.style.opacity || 1) : 0,
        };
      });
      const bgs = s.stops ? s.stops.map((c) => mix(PAPER, c, s.opacity)) : [PAPER];
      const r = Math.min(...bgs.flatMap((bg) => [ratio(s.ink, bg), ratio(s.muted, bg)]));
      rows.push(`${(p * 100).toFixed(0).padStart(3)}%  ${r.toFixed(2)}:1`);
      if (r < worst.r) worst = { r, p, ink: s.ink, muted: s.muted, bgs };
      if (r < MIN) {
        failed++;
        console.log(`FAIL ${W}x${H} at ${(p * 100).toFixed(0)}%: ${r.toFixed(2)}:1 (ink ${s.ink}, muted ${s.muted}, bg ${bgs.map((b) => b.map(Math.round)).join(" / ")})`);
      }
    }
    console.log(`${W}x${H}${REDUCED ? " reduced" : ""}: ${rows.length} samples, lowest ${worst.r.toFixed(2)}:1 at ${(worst.p * 100).toFixed(0)}% of the section`);
    await ctx.close();
  }
  console.log(failed ? `works-contrast: ${failed} sample(s) under ${MIN}:1` : `works-contrast: every sample >= ${MIN}:1`);
  return failed ? 1 : 0;
});
