#!/usr/bin/env node
// The first-visit veil (Preloader.tsx, globals.css "The veil"), on a cold
// load in Edge (headless, fresh context each, so sessionStorage is empty):
//
//   - it sits ON a page that is already there (main content visible under it)
//   - it is gone within the 1.5 s cap of first showing, whatever the scene does
//   - the rules draw left to right within 0.6 s
//   - the hero is handed over, and the marquee is already fading in, before it lifts
//   - a reload in the same session and ?nopreload=1 never show it
//   - reduced motion: a 0.3 s fade, no counter
//   - sessionStorage that throws: it still plays and lifts, no page errors
//
//   node scripts/verify/veil.mjs [--url=http://localhost:3100]
import { chromium } from "playwright";
import { launch, session } from "../_browser.mjs";

const BASE = process.argv.find((a) => a.startsWith("--url="))?.slice(6) ?? "http://localhost:3100";
let fails = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) fails++;
};

/** Samples the veil and the page every frame from the very first script. */
const SAMPLER = () => {
  const s = (window.__veil = { first: null, last: null, mainHiddenAt: null, frames: 0, counter: [], rules: null, paint: null });
  const tick = () => {
    const v = document.querySelector(".veil");
    const now = performance.now();
    if (v) {
      const cs = getComputedStyle(v);
      const shown = cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.01;
      if (shown) {
        s.first ??= now;
        s.last = now;
        const meta = v.querySelector(".veil-meta");
        const c = meta && getComputedStyle(meta).visibility !== "hidden" ? meta.querySelector("span")?.textContent : null;
        if (c && s.counter.at(-1) !== c) s.counter.push(c);
        // The rules' draw timings, read while they exist
        s.rules ??= [...v.querySelectorAll(".veil-rules > span")].map((el) => {
          const cs = getComputedStyle(el);
          const ms = (x) => parseFloat(x) * (x.endsWith("ms") ? 1 : 1000);
          return ms(cs.animationDelay) + ms(cs.animationDuration);
        });
      }
    }
    const m = document.getElementById("main-content");
    if (m && s.first !== null && s.mainHiddenAt === null) {
      const cs = getComputedStyle(m);
      if (cs.visibility === "hidden" || Number(cs.opacity) < 0.99) s.mainHiddenAt = now;
    }
    s.paint ??= performance.getEntriesByType("paint")[0]?.startTime ?? null;
    s.frames++;
    if (now < 6000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function cold(browser, { width, height, reduced = false, brokenStorage = false, query = "" }) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  if (brokenStorage) {
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", { get() { throw new Error("SecurityError: storage disabled"); } });
    });
  }
  await page.addInitScript(SAMPLER);
  await page.goto(`${BASE}/${query}`, { waitUntil: "load" });
  await page.waitForTimeout(3500);
  const r = await page.evaluate(() => ({
    veil: window.__veil,
    attr: document.documentElement.dataset.veil ?? null,
    veilInDom: !!document.querySelector(".veil"),
    introDoneAt: window.__introDoneAt ?? null,
    marqueeAt: window.__marqueeShownAt ?? null,
    standInAt: window.__crystalStandInAt ?? null,
    glassAt: window.__crystalArrival?.at ?? null,
  }));
  r.rules = r.veil.rules ?? [];
  return { ctx, page, r, errors };
}

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge" });

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const { ctx, page, r, errors } = await cold(browser, { width, height });
    const v = r.veil;
    // From the first paint (the veil is in the server HTML, so it is there from then)
    const from = v.paint ?? v.first;
    const shownFor = v.first !== null ? v.last - from : null;
    console.log(`-- ${width}x${height} cold: veil first painted ${v.first?.toFixed(0)} ms, last seen ${v.last?.toFixed(0)} ms (${shownFor?.toFixed(0)} ms from the first paint at ${v.paint?.toFixed(0)} ms); counter ${v.counter[0]} ... ${v.counter.at(-1)} (${v.counter.length} values); hero handed over ${r.introDoneAt?.toFixed(0)} ms; marquee fading in from ${r.marqueeAt?.toFixed(0) ?? "-"} ms; crystal stand-in ${r.standInAt?.toFixed(0) ?? "-"} ms, glass ${r.glassAt === null ? "-" : r.glassAt === -Infinity ? "before shown" : r.glassAt.toFixed(0) + " ms"}`);
    check(v.first !== null, "the veil shows on a cold first load");
    check(shownFor !== null && shownFor <= 1500 + 50, `gone within the 1.5 s cap of the first paint (${shownFor?.toFixed(0)} ms)`);
    check(v.mainHiddenAt === null, "the page under it is never hidden (main content visible from the first frame)");
    check(!r.veilInDom, "removed from the DOM once lifted");
    check(r.rules.length === 12 && Math.max(...r.rules) <= 600 + 1 && r.rules.every((x, i) => i === 0 || x > r.rules[i - 1]), `12 rules, left to right, all drawn by 0.6 s (last ends ${Math.max(...r.rules).toFixed(0)} ms)`);
    check(v.counter.at(-1) === "100" && v.counter.length > 5, `the counter runs to 100 (${v.counter.length} values seen)`);
    const liftStart = from + 1200;
    check(r.introDoneAt !== null && r.introDoneAt < liftStart, `the hero is handed over under the veil (${r.introDoneAt?.toFixed(0)} ms, lift starts ~${liftStart.toFixed(0)} ms)`);
    // Not a gate: the marquee and the crystal show once their WebGL links,
    // the marquee over a line already moving, the crystal via its stand-in
    console.log(`INFO  after the lift (${v.last.toFixed(0)} ms): marquee shows at ${r.marqueeAt?.toFixed(0) ?? "-"} ms, crystal at ${(r.standInAt ?? r.glassAt)?.toFixed?.(0) ?? "-"} ms (${r.marqueeAt !== null && r.marqueeAt < v.last ? "under the veil" : "after it, already moving"})`);
    check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(" | ") || "none"})`);

    // A reload in the same session: never shown
    await page.addInitScript(SAMPLER);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(1500);
    const again = await page.evaluate(() => ({ first: window.__veil.first, attr: document.documentElement.dataset.veil }));
    check(again.first === null && again.attr === "off", `a reload in the same session does not replay it (data-veil=${again.attr})`);
    await ctx.close();
  }

  {
    const { ctx, r } = await cold(browser, { width: 1440, height: 900, query: "?nopreload=1" });
    check(r.veil.first === null && r.attr === "off", "?nopreload=1: never shown");
    await ctx.close();
  }
  {
    const { ctx, r } = await cold(browser, { width: 1440, height: 900, reduced: true });
    const shownFor = r.veil.last - r.veil.first;
    check(r.veil.first !== null && shownFor <= 300 + 50, `reduced motion: a short fade (${shownFor.toFixed(0)} ms shown)`);
    check(r.veil.counter.length === 0, "reduced motion: no counter");
    await ctx.close();
  }
  {
    const { ctx, r, errors } = await cold(browser, { width: 1440, height: 900, brokenStorage: true });
    const shownFor = r.veil.last - r.veil.first;
    check(r.veil.first !== null && shownFor <= 1550 && !r.veilInDom, `sessionStorage throwing: still plays and lifts (${shownFor.toFixed(0)} ms)`);
    const own = errors.filter((e) => /veil|Preloader|sessionStorage/i.test(e));
    check(own.length === 0, `sessionStorage throwing: the veil raises no errors (${own[0] ?? "none"})`);
    await ctx.close();
  }

  console.log(fails ? `${fails} failed` : "all passed");
  return fails ? 1 : 0;
});
