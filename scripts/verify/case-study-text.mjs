#!/usr/bin/env node
// Case-study text is never covered or cut, and every control answers a
// click (src/app/project/[slug]/page.tsx).
// For every case study at 1440x900, 1024x768 and 390x844, scrolling the
// whole page half a viewport at a time (sticky media move), at each step:
//
//   overlap  no media box ([data-media]) intersects any paragraph, list
//            item, caption, label or heading box. Each box is grown by
//            where its plane can reach (WarpCanvas): MEDIA_BLEED px at
//            rest (bend, shadow edge), plus, in motion, the velocity bow
//            (8% of its height, at most 64 px) up and down and the 2%
//            velocity scale sideways. Its own caption, directly under
//            it, is held to the resting reach only; a DOM player
//            (data-media="dom") to its box. The display-size
//            titles (.text-display) are the one thing media may cross
//   clipped  no text node is cut by an ancestor: every text rect lies
//            inside each ancestor that clips (overflow hidden / clip /
//            auto / scroll, or clip-path). Skipped: aria-hidden subtrees
//            (Swap's second copy is clipped by design) and .sr-only
//   blocked  every link, button, input and video with controls on screen
//            answers a click at its centre: elementFromPoint there is the
//            element or inside it. Exempt only when what answers is fixed
//            chrome that is itself clickable (the header's links, the
//            mode pill, a plane's Pause button) floating over it, as
//            fixed chrome does over anything scrolled beneath it
//
// Exits 1 on any failure; `npm run build` ends with it. --serve builds nothing but starts `next start`
// on PORT itself (the build script uses it) and stops it after.
//
//   node scripts/verify/case-study-text.mjs [base=http://localhost:3100] [--serve] [--slug=x]
//
// No browser (a CI image without Edge or Chromium): it fails and says how
// to skip on purpose: CASE_STUDY_CHECK=skip.
import { chromium } from "playwright";
import { spawn } from "child_process";
import { launch, session } from "../_browser.mjs";

const args = process.argv.slice(2);
const SERVE = args.includes("--serve");
const PORT = 3197;
const BASE = SERVE ? `http://localhost:${PORT}` : (args.find((a) => a.startsWith("http")) ?? "http://localhost:3100");
const ONLY = args.find((a) => a.startsWith("--slug="))?.slice(7);
const SLUGS = ONLY ? [ONLY] : ["nova-delivers", "alveronium", "care-ops", "care-ops-site"];
const SIZES = [[1440, 900], [1024, 768], [390, 844]];
/** The planes reach this far past their box at rest (bend, shadow edge). */
const MEDIA_BLEED = 8;
/** ... and in motion (warpShader WARP.bowMax / bowCap, VELOCITY.warpScaleMax). */
const BOW = { share: 0.08, cap: 64, scale: 1.02 };

if (process.env.CASE_STUDY_CHECK === "skip") {
  console.log("case-study-text: skipped (CASE_STUDY_CHECK=skip)");
  process.exit(0);
}

async function startServer() {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("next start did not come up in 60 s")), 60000);
    const on = (d) => {
      if (/ready|started|Local:/i.test(String(d))) {
        clearTimeout(t);
        resolve();
      }
    };
    child.stdout.on("data", on);
    child.stderr.on("data", on);
    child.on("exit", (code) => reject(new Error(`next start exited (${code})`)));
  });
  return child;
}

/** In the page: everything wrong at the current scroll position. */
function inspect({ bleed, bow }) {
  const out = [];
  out.checked = new Set();
  const main = document.querySelector("main");
  const vis = (r) => r.width > 0 && r.height > 0;
  const name = (el) => {
    const t = (el.textContent || "").trim().replace(/\s+/g, " ");
    return `<${el.tagName.toLowerCase()}> "${t.slice(0, 60)}${t.length > 60 ? "…" : ""}"`;
  };
  const hiddenTree = (el) => !!el.closest("[aria-hidden=true], .sr-only");
  const shown = (el) => {
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0;
  };

  // Overlap: media vs text blocks, both on screen
  // (before data-media existed: the WarpMedia box by its classes)
  const marked = main.querySelectorAll("[data-media]");
  const media = [...(marked.length ? marked : main.querySelectorAll("figure div.relative.w-full.overflow-hidden"))]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => vis(r) && r.bottom > 0 && r.top < innerHeight);
  const texts = [...main.querySelectorAll("p, li, figcaption, dt, dd, h2, h3, blockquote, pre")]
    .filter((el) => !el.closest(".text-display") && !el.matches(".text-display") && !hiddenTree(el) && shown(el))
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => vis(r) && r.bottom > 0 && r.top < innerHeight);
  for (const m of media) {
    const own = m.el.closest("figure")?.querySelector(":scope > figcaption");
    // A DOM player (data-media="dom": the phone clips) is no plane: it draws inside its box
    if (m.el.dataset.media === "dom") {
      for (const x of texts) {
        if (m.el.contains(x.el)) continue;
        const w = Math.min(m.r.right, x.r.right) - Math.max(m.r.left, x.r.left);
        const h = Math.min(m.r.bottom, x.r.bottom) - Math.max(m.r.top, x.r.top);
        if (w > 0 && h > 0) out.push(`overlap: player over ${name(x.el)} (${Math.round(w)}x${Math.round(h)} px)`);
      }
      continue;
    }
    const by = bleed + Math.min(bow.share * m.r.height, bow.cap);
    const bx = bleed + ((bow.scale - 1) / 2) * m.r.width;
    for (const x of texts) {
      if (m.el.contains(x.el) || x.el.contains(m.el)) continue;
      const near = x.el === own || own?.contains(x.el);
      const a = near
        ? { l: m.r.left - bleed, t: m.r.top - bleed, r: m.r.right + bleed, b: m.r.bottom + bleed }
        : { l: m.r.left - bx, t: m.r.top - by, r: m.r.right + bx, b: m.r.bottom + by };
      const w = Math.min(a.r, x.r.right) - Math.max(a.l, x.r.left);
      const h = Math.min(a.b, x.r.bottom) - Math.max(a.t, x.r.top);
      if (w > 0 && h > 0) {
        const label = m.el.querySelector("img,video")?.getAttribute("alt") || m.el.querySelector("video")?.getAttribute("aria-label") || "media";
        out.push(`overlap: media "${label.slice(0, 40)}" over ${name(x.el)} (${Math.round(w)}x${Math.round(h)} px)`);
      }
    }
  }

  // Blocked: every control on screen answers at its centre
  const fixedOf = (el) => {
    for (let a = el; a; a = a.parentElement) if (getComputedStyle(a).position === "fixed") return a;
    return null;
  };
  // (the header's own links and buttons too: nothing may sit over the nav)
  const controls = document.querySelectorAll(
    "header a[href], header button, main a[href], main button, main input, main select, main textarea, main video[controls], main summary",
  );
  for (const el of controls) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (!vis(r)) continue;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    out.checked.add(el);
    if (!hit || el === hit || el.contains(hit)) continue;
    // Fixed chrome that is itself clickable, floating over what scrolls beneath it
    const chrome = fixedOf(hit);
    if (chrome && hit.closest("a[href], button, input, select, textarea, summary, [role=button]")) continue;
    const hd = `<${hit.tagName.toLowerCase()} class="${String(hit.className).slice(0, 50)}">`;
    out.push(`blocked: ${name(el)} at (${Math.round(x)},${Math.round(y)}) answered by ${hd}`);
  }

  // Clipping: every text node against every clipping ancestor
  const clippers = new Map();
  const clipsOf = (el) => {
    if (clippers.has(el)) return clippers.get(el);
    const cs = getComputedStyle(el);
    const c = /hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY) || (cs.clipPath && cs.clipPath !== "none");
    clippers.set(el, c);
    return c;
  };
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || hiddenTree(el) || !shown(el)) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (!vis(r) || r.bottom < 0 || r.top > innerHeight) continue;
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      if (!clipsOf(a)) continue;
      const c = a.getBoundingClientRect();
      const over = Math.max(c.left - r.left, r.right - c.right, c.top - r.top, r.bottom - c.bottom);
      if (over > 1) {
        out.push(`clipped: ${name(el)} cut by <${a.tagName.toLowerCase()} class="${String(a.className).slice(0, 50)}"> by ${Math.round(over)} px`);
        break;
      }
    }
  }
  // (how many controls were tried, by a stable key, so a pass is never vacuous)
  const keys = [...out.checked].map((el) => el.outerHTML.slice(0, 120));
  return { found: [...out], keys };
}

let server = null;
await session(async () => {
  if (SERVE) server = await startServer();
  let browser;
  try {
    browser = await launch(chromium, { channel: "msedge", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
  } catch (e) {
    try {
      browser = await launch(chromium, {});
    } catch {
      console.error(`case-study-text: no browser to check with (${e.message.split("\n")[0]}). Install Edge or run \`npx playwright install chromium\`; to skip on purpose, set CASE_STUDY_CHECK=skip.`);
      server?.kill();
      return 1;
    }
  }
  let failed = 0;
  for (const slug of SLUGS) {
    for (const [W, H] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/project/${slug}?nopreload=1`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1200);
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      const seen = new Map();
      const tried = new Set();
      for (let y = 0; y <= height; y += H / 2) {
        await page.evaluate((y) => (window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : window.scrollTo(0, y)), y);
        await page.waitForTimeout(60);
        const res = await page.evaluate(inspect, { bleed: MEDIA_BLEED, bow: BOW });
        res.keys.forEach((k) => tried.add(k));
        for (const f of res.found) if (!seen.has(f)) seen.set(f, Math.round(y));
      }
      const tag = `${slug} @ ${W}x${H}`;
      if (seen.size) {
        failed += seen.size;
        console.log(`FAIL ${tag}: ${seen.size}`);
        for (const [f, y] of seen) console.log(`  y=${y}  ${f}`);
      } else {
        console.log(`ok   ${tag} (${tried.size} controls answered a click at their centre)`);
      }
      await ctx.close();
    }
  }
  server?.kill();
  console.log(failed ? `case-study-text: ${failed} failure(s)` : "case-study-text: no media over text, no text clipped, every control answers");
  return failed ? 1 : 0;
});
