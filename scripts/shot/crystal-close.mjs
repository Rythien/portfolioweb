#!/usr/bin/env node
/**
 * Close-ups of the hero crystal where it sits on the headline: the glass's
 * box (window.__crystalBox) plus a margin, at 2x, frozen pose, in Edge
 * (headless Firefox can hand over a stale WebGL frame).
 *
 *   node scripts/shot/crystal-close.mjs <label> [--url=http://localhost:3000]
 *        [--modes=wake,dream] [--freeze=0,2,4,6] [--size=1440x900] [--q=<extra query>]
 *
 * Writes shots/crystal-close/<label>-<mode>-<freeze>.png and prints the box.
 */
import { chromium } from "playwright";
import { mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { launch, session } from "../_browser.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const label = process.argv[2] ?? "close";
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const base = arg("url", "http://localhost:3000");
const modes = arg("modes", "wake,dream").split(",");
const freezes = arg("freeze", "0,2,4,6").split(",");
const [W, H] = arg("size", "1440x900").split("x").map(Number);
const extra = arg("q", "");
const outDir = resolve(__dirname, "..", "..", "shots", "crystal-close");
mkdirSync(outDir, { recursive: true });

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge" });
  for (const mode of modes) {
    for (const fz of freezes) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
      const p = await ctx.newPage();
      await p.goto(`${base}/?nopreload=1&noarchive=1&mode=${mode}&crystalfreeze=${fz}${extra ? `&${extra}` : ""}`, { waitUntil: "load" });
      await p.mouse.move(W - 1, H - 1);
      await p.waitForFunction(() => window.__crystalBox?.(), null, { timeout: 60000 });
      await p.waitForTimeout(mode === "dream" ? 16000 : 8000);
      const b = await p.evaluate(() => window.__crystalBox());
      const m = 40;
      const clip = {
        x: Math.max(0, b.left - m),
        y: Math.max(0, b.top - m),
        width: Math.min(W, b.right + m) - Math.max(0, b.left - m),
        height: Math.min(H, b.bottom + m) - Math.max(0, b.top - m),
      };
      const file = resolve(outDir, `${label}-${mode}-${fz}.png`);
      await p.screenshot({ path: file, clip });
      console.log(`${mode} t=${fz}: box ${Math.round(b.left)},${Math.round(b.top)} - ${Math.round(b.right)},${Math.round(b.bottom)}  ${file}`);
      await ctx.close();
    }
  }
  return 0;
});
