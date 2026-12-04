#!/usr/bin/env node
// The foot of every case study: the NEXT PROJECT block landed on
// (scrollIntoView, which honours its scroll-margin-top) and the page's
// very bottom, at 1440x900 and 390x844. Viewport shots (the planes are
// drawn on a fixed canvas), after the planes have settled.
//
//   node scripts/shot/next-project.mjs <outDir> [base=http://localhost:3100]
import { chromium } from "playwright";
import { mkdirSync } from "fs";
import { launch, session } from "../_browser.mjs";

const out = process.argv[2];
if (!out) throw new Error("usage: next-project.mjs <outDir> [base]");
const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const SLUGS = ["nova-delivers", "alveronium", "care-ops", "care-ops-site"];
const SIZES = [[1440, 900], [390, 844]];
mkdirSync(out, { recursive: true });

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
  for (const slug of SLUGS) {
    for (const [W, H] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/project/${slug}?nopreload=1`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      // Walk down like a reader so every plane has been seen and loaded
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += H / 2) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        await page.waitForTimeout(80);
      }
      for (const [tag, go] of [
        ["landed", () => document.getElementById("next-project").closest("section").scrollIntoView({ block: "start", behavior: "instant" })],
        ["bottom", () => window.scrollTo(0, document.documentElement.scrollHeight)],
      ]) {
        await page.evaluate(go);
        await page.mouse.move(W / 2, H - 1);
        await page.waitForTimeout(2500);
        const file = `${out}/${slug}-${W}-${tag}.png`;
        await page.screenshot({ path: file });
        console.log(file);
      }
      await ctx.close();
    }
  }
  return 0;
});
