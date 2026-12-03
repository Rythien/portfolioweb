#!/usr/bin/env node
// Every case study as a full page, at each width, and how empty each
// screen of it is.
//
// The page is captured a viewport at a time and stitched (a browser
// full-page shot stretches the fixed WebGL canvas over the whole page,
// which no reader sees): each screen waits for its planes' wipes. Sticky things show where
// they sit at each screen, as when reading. The fixed chrome (header,
// scrim, mode pill) is hidden after the first screen, all but the canvas.
//
// Empty: a screen is cut into TILE px tiles; a tile is empty when its
// pixels are flat (luma spread under FLAT: paper, the faint grid rules)
// and it is not inside a media box.
// Prints each page's emptiest screen; fails (exit 1) over MAX_EMPTY.
//
//   node scripts/shot/case-study-pages.mjs [base=http://localhost:3100] [--sizes=1440x900,390x844] [--slug=x] [--out=shots/case-study-pages]
//
// Writes <out>/<slug>-<w>.png and <out>/sheet-<w>.png (all four side by side).
import { chromium } from "playwright";
import sharp from "sharp";
import { mkdirSync } from "fs";
import { join, resolve } from "path";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const SIZES = (args.find((a) => a.startsWith("--sizes="))?.slice(8) ?? "1440x900,390x844").split(",").map((s) => s.split("x").map(Number));
const ONLY = args.find((a) => a.startsWith("--slug="))?.slice(7);
const SLUGS = ONLY ? [ONLY] : ["nova-delivers", "alveronium", "care-ops", "care-ops-site"];
const OUT = resolve(args.find((a) => a.startsWith("--out="))?.slice(6) ?? "shots/case-study-pages");
const TILE = 40;
const FLAT = 6;
const MAX_EMPTY = 0.6;
/** The sheet: each page scaled to this width, cut into columns no taller than SHEET_H. */
const SHEET_W = 300;
const SHEET_H = 4200;

/** Share of a screen's tiles that are flat, from its raw greyscale pixels. */
function emptiness(px, w, h, filled = []) {
  let empty = 0;
  let total = 0;
  for (let ty = 0; ty + TILE <= h; ty += TILE) {
    for (let tx = 0; tx + TILE <= w; tx += TILE) {
      let lo = 255;
      let hi = 0;
      for (let y = ty; y < ty + TILE; y += 2) {
        for (let x = tx; x < tx + TILE; x += 2) {
          const v = px[y * w + x];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      total++;
      // Inside media it is never empty (a video's flat black is still the picture)
      const inMedia = filled.some((r) => tx < r.right && tx + TILE > r.left && ty < r.bottom && ty + TILE > r.top);
      if (!inMedia && hi - lo < FLAT) empty++;
    }
  }
  return empty / total;
}

await session(async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await launch(chromium, {
    channel: "msedge",
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required"],
  });
  let failed = 0;
  for (const [W, H] of SIZES) {
    const pages = [];
    for (const slug of SLUGS) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/project/${slug}?nopreload=1`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(2500);
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      const shots = [];
      let worst = { e: 0, y: 0 };
      for (let y = 0, i = 0; y < height; y += H, i++) {
        const top = Math.min(y, height - H);
        await page.evaluate((top) => (window.__lenis ? window.__lenis.scrollTo(top, { immediate: true }) : window.scrollTo(0, top)), top);
        // The fixed chrome (header, its scrim, the mode pill, side labels) once, on the first screen
        if (i === 1) {
          await page.evaluate(() => {
            for (const el of document.querySelectorAll("body *")) {
              if (getComputedStyle(el).position === "fixed" && !el.querySelector("canvas") && el.tagName !== "CANVAS") el.style.setProperty("visibility", "hidden", "important");
            }
          });
        }
        // The wipes (DURATION.grand) and lazy images
        await page.waitForTimeout(1600);
        const filled = await page.evaluate(() => {
          // (before data-media existed: the WarpMedia box by its classes)
          const marked = document.querySelectorAll("[data-media]");
          const els = marked.length ? marked : document.querySelectorAll("main figure div.relative.w-full.overflow-hidden");
          return [...els].map((el) => el.getBoundingClientRect().toJSON());
        });
        const buf = await page.screenshot();
        const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
        const e = emptiness(data, info.width, info.height, filled);
        if (e > worst.e) worst = { e, y: top };
        // The last screen overlaps the one before: keep only its new part
        shots.push({ buf, top, crop: y - top });
      }
      await ctx.close();
      const composites = shots.map((s) => ({ input: s.crop ? undefined : s.buf, s }));
      const parts = await Promise.all(
        composites.map(async ({ s }) =>
          s.crop ? sharp(s.buf).extract({ left: 0, top: s.crop, width: W, height: H - s.crop }).toBuffer() : s.buf,
        ),
      );
      const full = await sharp({ create: { width: W, height, channels: 3, background: "#e9e7e2" } })
        .composite(parts.map((input, i) => ({ input, left: 0, top: shots[i].top + shots[i].crop })))
        .png()
        .toBuffer();
      const file = join(OUT, `${slug}-${W}.png`);
      await sharp(full).toFile(file);
      pages.push({ slug, full, height });
      const bad = worst.e > MAX_EMPTY;
      if (bad) failed++;
      console.log(`${bad ? "FAIL" : "ok  "} ${slug} @ ${W}: ${height} px, emptiest screen ${(worst.e * 100).toFixed(0)}% empty at y=${worst.y} -> ${file}`);
    }
    // The sheet: each page scaled to SHEET_W, in columns of at most SHEET_H
    const cols = [];
    for (const p of pages) {
      const scaled = await sharp(p.full).resize({ width: SHEET_W }).png().toBuffer();
      const h = Math.round((p.height * SHEET_W) / W);
      for (let y = 0; y < h; y += SHEET_H) {
        cols.push(await sharp(scaled).extract({ left: 0, top: y, width: SHEET_W, height: Math.min(SHEET_H, h - y) }).toBuffer());
      }
    }
    const gap = 16;
    const sheetH = Math.min(SHEET_H, Math.max(...(await Promise.all(cols.map(async (c) => (await sharp(c).metadata()).height)))));
    const sheet = join(OUT, `sheet-${W}.png`);
    await sharp({ create: { width: cols.length * (SHEET_W + gap) - gap, height: sheetH, channels: 3, background: "#ff3b30" } })
      .composite(cols.map((input, i) => ({ input, left: i * (SHEET_W + gap), top: 0 })))
      .png()
      .toFile(sheet);
    console.log(`  sheet: ${sheet} (${cols.length} columns; red gaps separate them, a page continues in the next column)`);
  }
  console.log(failed ? `case-study-pages: ${failed} page(s) with a screen over ${MAX_EMPTY * 100}% empty` : `case-study-pages: no screen over ${MAX_EMPTY * 100}% empty`);
  return failed ? 1 : 0;
});
