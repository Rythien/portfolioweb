#!/usr/bin/env node
// The Works pan (sections/Works.tsx, horizontal at >= 1024 px): a slide
// has fully left the screen before the next is more than half in. Steps
// through the whole pan (every 0.5% of it) at each width and, for every
// pair of neighbours, fails where the next is over half visible while the
// one before it is still on screen, and wherever a slide that can be seen
// (opacity, through its ancestors, 0.05 or more) is cut by the screen's
// left edge while another slide is on screen: two panels at once, one
// sliced at the left, is what was reported. Also prints the most of two
// visible slides ever on screen at once.
//
//   node scripts/verify/works-panels.mjs [base=http://localhost:3100] [--sizes=1440x900,1280x800,1920x1080]
import { chromium } from "playwright";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const BASE = args.find((a) => a.startsWith("http")) ?? "http://localhost:3100";
const SIZES = (args.find((a) => a.startsWith("--sizes="))?.slice(8) ?? "1440x900,1280x800,1920x1080").split(",").map((s) => s.split("x").map(Number));
const STEPS = 200;

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
  let failed = 0;
  for (const [W, H] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/?nopreload=1&mode=wake`, { waitUntil: "load" });
    await page.waitForTimeout(2000);
    // The pan's scroll range: the pin's start to the converge stage reaching the viewport bottom
    const [from, to] = await page.evaluate(() => {
      const doc = (el) => el.getBoundingClientRect().top + scrollY;
      return [doc(document.querySelector(".work-pin").parentElement), doc(document.getElementById("works-converge")) - innerHeight];
    });
    let worstPair = 0;
    let bad = 0;
    for (let i = 0; i <= STEPS; i++) {
      const y = from + ((to - from) * i) / STEPS;
      await page.evaluate((y) => (window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : window.scrollTo(0, y)), y);
      await page.waitForTimeout(40);
      const rects = await page.evaluate(() => [...document.querySelectorAll(".work-slide")].map((s) => {
        const r = s.getBoundingClientRect();
        let o = 1;
        for (let e = s; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return { l: r.left, r: r.right, w: r.width, o };
      }));
      const seen = (x) => (x.o < 0.05 ? 0 : Math.max(0, Math.min(W, x.r) - Math.max(0, x.l)) / x.w);
      rects.forEach((a, n) => {
        const others = rects.some((b, m) => m !== n && seen(b) > 0);
        if (seen(a) > 0 && a.l < -1 && others) {
          bad++;
          if (bad <= 5) console.log(`FAIL ${W}x${H} at ${((i / STEPS) * 100).toFixed(1)}% of the pan: slide ${n + 1} cut by the left edge (left ${a.l.toFixed(0)}, opacity ${a.o.toFixed(2)}) beside another`);
        }
      });
      for (let n = 0; n + 1 < rects.length; n++) {
        const a = rects[n];
        const b = rects[n + 1];
        const aOn = seen(a);
        const bIn = seen(b);
        if (aOn > 0 && bIn > 0) worstPair = Math.max(worstPair, Math.min(aOn, bIn));
        if (bIn > 0.5 && aOn > 0) {
          bad++;
          if (bad <= 5) console.log(`FAIL ${W}x${H} at ${((i / STEPS) * 100).toFixed(1)}% of the pan: slide ${n + 2} ${(bIn * 100).toFixed(0)}% in while slide ${n + 1} is still ${(aOn * 100).toFixed(0)}% on screen (left ${a.l.toFixed(0)}, right ${a.r.toFixed(0)})`);
        }
      }
    }
    failed += bad;
    console.log(`${W}x${H}: ${STEPS + 1} steps, ${bad} bad; at worst two slides both on screen, the lesser ${(worstPair * 100).toFixed(0)}% visible`);
    await ctx.close();
  }
  console.log(failed ? `works-panels: ${failed} step(s) with an outgoing slide still on screen` : "works-panels: every slide gone before the next is half in; none seen cut by the left edge");
  return failed ? 1 : 0;
});
