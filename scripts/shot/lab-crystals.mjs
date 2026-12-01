#!/usr/bin/env node
/**
 * Renders every hero-crystal candidate on /lab/crystals at 1440x900 (Edge),
 * full frame and a contact sheet of the crystal crops, and prints each
 * one's triangle count.
 *
 *   node scripts/shot/lab-crystals.mjs [--url=http://localhost:3000] [--ry=0.6]
 *
 * Writes shots/lab-crystals/<id>.png and shots/lab-crystals/sheet.png.
 * Needs public/lab-candidates/ (scripts/gen/lab-candidates.mjs).
 */
import { chromium } from "playwright";
import sharp from "sharp";
import { mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { launch, session } from "../_browser.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const base = arg("url", "http://localhost:3000");
const ry = arg("ry", "0.6");
const IDS = ["rock_07", "rock_09", "moon_rock_06", "stone_01", "rock_07+ice002", "rock_07+onyx006"];
const outDir = resolve(__dirname, "..", "..", "shots", "lab-crystals");
mkdirSync(outDir, { recursive: true });
const CROP = { left: 360, top: 120, width: 720, height: 660 };

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge" });
  const crops = [];
  for (const id of IDS) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(`${base}/lab/crystals?c=${encodeURIComponent(id)}&ry=${ry}`, { waitUntil: "load" });
    await p.mouse.move(1439, 899);
    await p.waitForFunction(() => window.__candidateReady === true, null, { timeout: 90000 });
    await p.waitForTimeout(1500);
    const info = await p.evaluate(() => window.__candidate);
    const file = resolve(outDir, `${id}.png`);
    await p.screenshot({ path: file });
    console.log(`${id.padEnd(18)} ${String(info?.tris ?? "?").padStart(7)} tris  ${errors.length ? "errors: " + errors.join("; ") : ""}`);
    const crop = await sharp(file).extract(CROP).toBuffer();
    const label = Buffer.from(`<svg width="${CROP.width}" height="40"><text x="16" y="28" font-family="monospace" font-size="20" fill="#1a1a1e">${id}  ·  ${info?.tris ?? "?"} tris</text></svg>`);
    crops.push(await sharp(crop).composite([{ input: label, top: 0, left: 0 }]).toBuffer());
    await ctx.close();
  }
  const cols = 3;
  const sheet = sharp({
    create: { width: CROP.width * cols, height: CROP.height * Math.ceil(crops.length / cols), channels: 3, background: "#ffffff" },
  }).composite(crops.map((input, i) => ({ input, left: (i % cols) * CROP.width, top: Math.floor(i / cols) * CROP.height })));
  await sheet.png().toFile(resolve(outDir, "sheet.png"));
  console.log(resolve(outDir, "sheet.png"));
  return 0;
});
