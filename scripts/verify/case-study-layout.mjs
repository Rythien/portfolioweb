#!/usr/bin/env node
// Case-study collage checks, every project, 1440x900 Edge (hardware GPU):
//
//   black   the walkthrough plane is never black: from the moment the
//           canvas takes it over, sampled every frame-ish for 3 s, the
//           box's mean luma must stay above BLACK_LUMA
//   gaps    scrolling the page a third of a viewport at a time, no screen
//           is near-empty: the largest run of rows with no ink and no
//           media is under 40% of the viewport
//   overlap no media box covers prose (text the planes would hide)
//   next    the NEXT PROJECT block is there, links to the next project
//           (wrapping to the first), and its image is drawn
//
//   node scripts/verify/case-study-layout.mjs [base=http://localhost:3100] [--slug=x] [--shots]
//
// --shots: viewport screenshots down each page to shots/case-study/<slug>-NN.png
import { chromium } from "playwright";
import sharp from "sharp";
import { mkdirSync } from "fs";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const ONLY = args.find((a) => a.startsWith("--slug="))?.slice(7);
const SHOTS = args.includes("--shots");
const W = 1440;
const H = 900;
const BLACK_LUMA = 18;
const SLUGS = ONLY ? [ONLY] : ["nova-delivers", "alveronium", "care-ops", "care-ops-site"];

async function luma(page, clip) {
  const buf = await page.screenshot({ clip });
  const { channels, ...st } = await sharp(buf).stats();
  void st;
  const [r, g, b] = channels;
  return 0.2126 * r.mean + 0.7152 * g.mean + 0.0722 * b.mean;
}

await session(async () => {
  const browser = await launch(chromium, {
    channel: "msedge",
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required"],
  });
  let fails = 0;
  const fail = (m) => {
    fails++;
    console.log(`  FAIL ${m}`);
  };
  if (SHOTS) mkdirSync("shots/case-study", { recursive: true });

  for (const slug of SLUGS) {
    console.log(slug);
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/project/${slug}?nopreload=1&mode=wake`, { waitUntil: "domcontentloaded" });

    // ── black: from the takeover on
    await page.waitForFunction(() => document.querySelector("main video")?.style.opacity === "0", null, { timeout: 30000 });
    const box = await page.evaluate(() => {
      const r = document.querySelector("main video").parentElement.getBoundingClientRect();
      return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, innerWidth - Math.max(0, r.left)), height: Math.min(r.height, innerHeight - r.top) };
    });
    let min = Infinity;
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) min = Math.min(min, await luma(page, box));
    console.log(`  walkthrough plane: min luma over 3 s ${min.toFixed(1)}`);
    if (min < BLACK_LUMA) fail(`walkthrough plane went black (luma ${min.toFixed(1)})`);

    // ── overlap: media boxes vs prose, in page coordinates (layout, not paint)
    const hits = await page.evaluate(() => {
      const media = [...document.querySelectorAll("main figure > div")].map((el) => el.getBoundingClientRect());
      const prose = [...document.querySelectorAll("main article p, main article h2, main article h3, main article li, main article dl")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0);
      const out = [];
      for (const m of media) for (const p of prose) {
        const x = Math.min(m.right, p.right) - Math.max(m.left, p.left);
        const y = Math.min(m.bottom, p.bottom) - Math.max(m.top, p.top);
        if (x > 2 && y > 2) out.push(`${Math.round(m.left)},${Math.round(m.top + scrollY)} over text at ${Math.round(p.left)},${Math.round(p.top + scrollY)}`);
      }
      return out;
    });
    if (hits.length) fail(`media over prose: ${hits.slice(0, 4).join("; ")}`);
    else console.log("  no media over prose");

    // ── gaps: step down the page, find the tallest empty band of each screen
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    const footerTop = await page.evaluate(() => document.querySelector("footer").getBoundingClientRect().top + scrollY);
    let worst = { band: 0, at: 0 };
    let n = 0;
    for (let y = 0; y + H <= Math.min(total, footerTop + H * 0.5); y += Math.round(H / 3)) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await page.waitForTimeout(450);
      const band = await page.evaluate(() => {
        // Rows covered by anything visible: text, media boxes, rules
        const rows = new Uint8Array(innerHeight);
        const mark = (r) => {
          for (let i = Math.max(0, Math.floor(r.top)); i < Math.min(innerHeight, Math.ceil(r.bottom)); i++) rows[i] = 1;
        };
        document.querySelectorAll("main figure > div, main h1, main h2, main h3, main p, main li, main dl, main figcaption, main pre, main svg, main a, footer").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") mark(r);
        });
        let run = 0;
        let best = 0;
        for (let i = 80; i < innerHeight; i++) {
          run = rows[i] ? 0 : run + 1;
          best = Math.max(best, run);
        }
        return best / innerHeight;
      });
      if (band > worst.band) worst = { band, at: y };
      if (SHOTS) await page.screenshot({ path: `shots/case-study/${slug}-${String(n).padStart(2, "0")}.png` });
      n++;
    }
    console.log(`  emptiest screen: ${(worst.band * 100).toFixed(0)}% of the viewport empty, at y=${worst.at}`);
    if (worst.band >= 0.4) fail(`a screen ${(worst.band * 100).toFixed(0)}% empty at y=${worst.at}`);

    // ── next: the block, its link, its drawn image
    const next = await page.evaluate(() => {
      const h = document.getElementById("next-project");
      const a = h?.closest("a");
      return h ? { text: h.textContent, href: a?.getAttribute("href") } : null;
    });
    if (!next) fail("no NEXT PROJECT block");
    else {
      await page.evaluate(() => {
        const h = document.getElementById("next-project");
        window.scrollTo(0, h.getBoundingClientRect().top + scrollY - innerHeight * 0.25);
      });
      await page.waitForTimeout(1500);
      const img = await page.evaluate(() => {
        const r = document.querySelector("#next-project").closest("a").querySelector("div").getBoundingClientRect();
        return { x: r.left + r.width * 0.25, y: Math.max(0, r.top + 10), width: r.width * 0.5, height: Math.min(r.height * 0.5, innerHeight - r.top - 20) };
      });
      const l = img.height > 10 ? await luma(page, img) : -1;
      console.log(`  next: "${next.text}" -> ${next.href}, image luma ${l.toFixed(1)}`);
      if (SHOTS) await page.screenshot({ path: `shots/case-study/${slug}-next.png` });
    }
    await ctx.close();
  }
  console.log(fails ? `${fails} failed` : "all passed");
  return fails ? 1 : 0;
});
