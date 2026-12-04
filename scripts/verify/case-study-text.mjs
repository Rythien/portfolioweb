#!/usr/bin/env node
// Case-study text is never covered or cut, and every control takes a REAL
// click, on the case studies (src/app/project/[slug]/page.tsx) and on the
// home page. For every case study at 1440x900, 1024x768 and 390x844,
// scrolling the whole page half a viewport at a time (sticky media move),
// at each step:
//
//   overlap  no media box ([data-media]) intersects any paragraph, list
//            item, caption, label or heading box. Each box is grown by
//            where its plane can reach (WarpCanvas): MEDIA_BLEED px at
//            rest (bend, shadow edge), plus, in motion, the velocity bow
//            (8% of its height, at most 64 px) up and down and the 2%
//            velocity scale sideways. Its own caption, directly under
//            it, is held to the resting reach only; a DOM player
//            (data-media="dom") to its box. Headings (h1-h4) and the
//            display-size titles (.text-display: the opening title, the
//            next project's) are held to it too, their box grown by 0.1em
//            above and below (display ink runs past a 0.92 line box). The
//            one exception: a title held by a sticky ancestor while that
//            box is out of its flow place (stuck, or pushed up by its
//            section's end: the opening title, which its media cross as
//            the page scrolls). In its flow place, at rest, it must be
//            clear of the media at their resting reach
//   header   the next project's title, landed on (scrollIntoView, which
//            honours scroll-margin-top), starts below the header; its
//            section's scroll-margin-top is the header height + 48 px
//   clipped  no text node is cut by an ancestor: every text rect lies
//            inside each ancestor that clips (overflow hidden / clip /
//            auto / scroll, or clip-path). Skipped: aria-hidden subtrees
//            (Swap's second copy is clipped by design) and .sr-only
//   missed   every link, button, input and video with controls on screen
//            takes a real click at its centre, the way a person makes
//            one: the mouse moves there, rests HOVER_MS (the hover has
//            started: labels swap, panels tilt, magnets lean), presses,
//            holds HOLD_MS, and lets go at the same point. Passes only if
//            the click event is delivered to the control (its own click
//            listener runs). That is what failed: a hover moved the label
//            from under the pointer between press and release, so the
//            click went to an ancestor, while elementFromPoint (no hover,
//            no press) still said the link was there. The click is then
//            stopped at the control, so nothing navigates or toggles;
//            the Works grid below lets its clicks through. Exempt only
//            when the click lands on fixed chrome that is itself
//            clickable (the header, the mode pill, a plane's Pause)
//            floating over the control, as it floats over anything
//            scrolled beneath it
//
// The home page (/), at the same three widths, at HOME_STOPS scroll
// positions from top to bottom: missed only (the overlap and clipping
// rules are the case-study layout's; the home page clips by design).
//
// Then the Works grid, at the same three widths: each project in turn is
// brought to the centre of the screen (the pinned carousel scrolled until
// that slide is centred; stacked, below 1024, its control centred), and
// its title, its panel and its Case Study link each take a real click,
// hover first, from a fresh load. Passes only if the page then navigates
// to that project's case study.
//
// Exits 1 on any failure; `npm run build` ends with it. --serve builds nothing but starts `next start`
// on PORT itself (the build script uses it) and stops it after.
//
//   node scripts/verify/case-study-text.mjs [base=http://localhost:3100] [--serve] [--slug=x | --home | --works]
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
/** --home: the home page only (its controls, then the Works grid). --works: the Works grid only. */
const HOME_ONLY = args.includes("--home");
const WORKS_ONLY = args.includes("--works");
const SLUGS = ONLY ? [ONLY] : ["nova-delivers", "alveronium", "care-ops", "care-ops-site"];
const SIZES = [[1440, 900], [1024, 768], [390, 844]];
/** The planes reach this far past their box at rest (bend, shadow edge). */
const MEDIA_BLEED = 8;
/** Scroll positions on the home page, evenly from the top to the bottom. */
const HOME_STOPS = 10;
/** ... and in motion (warpShader WARP.bowMax / bowCap, VELOCITY.warpScaleMax). */
const BOW = { share: 0.08, cap: 64, scale: 1.02 };
/**
 * A click: the pointer rests this long before the press (the hover is
 * under way: --dur-hover-in is 400ms, so the label is mid-swap, moving
 * fastest), and the button is held this long (a quick human click).
 */
const HOVER_MS = 120;
const HOLD_MS = 90;
/** Works: how long a centred slide is given to settle (its reveal is DURATION.standard, 0.8 s). */
const WORKS_SETTLE_MS = 1400;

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

/** A real click at (x, y): hover first, then press and release at the same point. */
async function realClick(page, x, y) {
  await page.mouse.move(x, y);
  await page.waitForTimeout(HOVER_MS);
  await page.mouse.down();
  await page.waitForTimeout(HOLD_MS);
  await page.mouse.up();
}

/** In the page: overlap and clipping at the current scroll position. */
function inspect({ bleed, bow }) {
  const out = [];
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
  // A title held by a sticky ancestor: "held" (0 = none). While the
  // sticky box is displaced from where it would sit in flow (stuck to the
  // top, or pushed up by its section's end), the page is scrolling through
  // the pass-over and the opening media cross it by design: -1, skipped.
  // In its flow place (at rest, before it sticks) it must be clear of the
  // media at their resting reach (the bow is a scrolling shape): 1
  const held = (el) => {
    for (let a = el.parentElement; a && a !== main; a = a.parentElement) {
      if (getComputedStyle(a).position !== "sticky") continue;
      const at = a.getBoundingClientRect().top;
      const keep = a.style.position;
      a.style.position = "static";
      const flow = a.getBoundingClientRect().top;
      a.style.position = keep;
      return Math.abs(at - flow) > 1 ? -1 : 1;
    }
    return 0;
  };
  const texts = [...main.querySelectorAll("p, li, figcaption, dt, dd, h1, h2, h3, h4, blockquote, pre, .text-display")]
    .filter((el) => !hiddenTree(el) && shown(el))
    // (a heading inside a display title is the title itself: checked once)
    .filter((el) => !el.parentElement?.closest(".text-display"))
    .map((el) => {
      const r = el.getBoundingClientRect();
      const title = el.matches(".text-display");
      const h = title ? held(el) : 0;
      if (!title) return { el, r, rest: false };
      // Display type is set at line-height 0.92: its ink runs past its box.
      // Grow the box by 0.1em above and below, so "the tops of the letters"
      // (and the descenders) count as covered
      const g = 0.1 * parseFloat(getComputedStyle(el).fontSize);
      return { el, skip: h < 0, rest: h > 0, r: { left: r.left, right: r.right, top: r.top - g, bottom: r.bottom + g, width: r.width, height: r.height + 2 * g } };
    })
    .filter((x) => !x.skip)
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
      const near = x.el === own || own?.contains(x.el) || x.rest;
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
  return out;
}

/**
 * In the page: land on the next project (scrollIntoView honours the
 * section's scroll-margin-top) and say what is wrong: a margin under the
 * header height + 48 px, or the title's ink (0.1em above its box) under
 * the header.
 */
function landNext() {
  const out = [];
  const h = document.getElementById("next-project");
  if (!h) return ["header: no #next-project title"];
  const sec = h.closest("section");
  const header = document.querySelector("header").getBoundingClientRect().height;
  const margin = parseFloat(getComputedStyle(sec).scrollMarginTop) || 0;
  if (margin < header + 48) out.push(`header: next project scroll-margin-top ${margin}px, wants >= ${header + 48}px (header ${header} + 48)`);
  sec.scrollIntoView({ block: "start", behavior: "instant" });
  return new Promise((ok) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const r = h.getBoundingClientRect();
        const ink = r.top - 0.1 * parseFloat(getComputedStyle(h).fontSize);
        if (ink < header) out.push(`header: next project title starts at ${Math.round(ink)}px, under the ${header}px header`);
        ok(out);
      }),
    ),
  );
}

/** In the page: the controls on screen, tagged (data-clk) so a click can be checked against them. */
function listControls() {
  const shown = (el) => {
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0;
  };
  window.__clkN ??= 0;
  const out = [];
  // Every control in the document (header, main, footer, fixed chrome)
  // Seen at under half opacity through its ancestors (a Works slide fading
  // out as it leaves, which then takes no pointer): not a click target
  const faded = (el) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o < 0.5;
  };
  for (const el of document.querySelectorAll("a[href], button, input, select, textarea, summary, video[controls]")) {
    // inert (a suspended page under the game) is not meant to be clicked
    if (!shown(el) || el.closest("[inert]") || faded(el)) continue;
    const r = el.getBoundingClientRect();
    // Visually hidden until focused (the skip link: .sr-only, 1 px): not a click target
    if (r.width <= 1 || r.height <= 1 || el.matches(".sr-only")) continue;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
    const t = (el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
    const name = `<${el.tagName.toLowerCase()}${el.getAttribute("href") ? ` href="${el.getAttribute("href")}"` : ""}> "${t.slice(0, 50)}"`;
    if (!el.dataset.clk) el.dataset.clk = String(++window.__clkN);
    out.push({ id: el.dataset.clk, name, key: `${name}|${el.getAttribute("aria-label") ?? ""}` });
  }
  return out;
}

/**
 * In the page: arm the click check for one control and return its centre
 * now. A click delivered to the control is recorded and stopped there
 * (nothing navigates or toggles); a click anywhere else is recorded and
 * stopped at the window, so a miss acts on nothing either.
 */
function arm(id) {
  const el = document.querySelector(`[data-clk="${id}"]`);
  if (!el) return null;
  const desc = (t) => (t ? `<${t.tagName.toLowerCase()} class="${String(t.className?.baseVal ?? t.className ?? "").slice(0, 50)}">` : "nothing");
  if (!window.__clkWin) {
    window.__clkWin = true;
    window.addEventListener(
      "click",
      (e) => {
        const s = window.__clk;
        if (!s || s.done) return;
        s.target = desc(e.target);
        if (s.el.contains(e.target)) return; // on its way to the control's own listener
        s.done = true;
        // Fixed chrome that is itself clickable, floating over what scrolls beneath it
        let fixed = null;
        for (let a = e.target; a && a.nodeType === 1; a = a.parentElement) if (getComputedStyle(a).position === "fixed") { fixed = a; break; }
        s.exempt = !!(fixed && e.target.closest("a[href], button, input, select, textarea, summary, [role=button]"));
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true
    );
  }
  if (!el.__clkListener) {
    el.__clkListener = (e) => {
      const s = window.__clk;
      if (!s || s.el !== el || s.done) return;
      s.got = true;
      s.done = true;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    el.addEventListener("click", el.__clkListener);
  }
  window.__clk = { el, got: false, done: false, exempt: false, target: null, url: location.href };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function clickResult() {
  const s = window.__clk;
  return { got: s.got, exempt: s.exempt, target: s.target, moved: location.href !== s.url };
}

/**
 * Every control on screen takes a real click. `passedAt` remembers where
 * each passed, so fixed chrome (the same place at every stop) is clicked
 * once a page, not at every stop.
 */
async function clickEverything(page, passedAt, tried) {
  const fails = [];
  const list = await page.evaluate(listControls);
  for (const c of list) {
    const at = await page.evaluate(arm, c.id);
    if (!at || at.x < 0 || at.y < 0 || at.x >= page.viewportSize().width || at.y >= page.viewportSize().height) continue;
    const pos = `${Math.round(at.x)},${Math.round(at.y)}`;
    if (passedAt.get(c.key) === pos) continue;
    await realClick(page, at.x, at.y);
    await page.waitForTimeout(30);
    const r = await page.evaluate(clickResult);
    tried.add(c.key);
    if (r.got || r.exempt) passedAt.set(c.key, pos);
    else fails.push(`missed: ${c.name} at (${pos}): the click went to ${r.target ?? "nothing (no click event)"}`);
    if (r.moved) return { fails: [...fails, `navigated: clicking ${c.name} left the page`], left: true };
  }
  return { fails, left: false };
}

/** In the page: the Works projects, in order (their title links). */
function worksSlugs() {
  return [...document.querySelectorAll("#works .work-slide h3 a[href]")].map((a) => a.getAttribute("href").replace("/project/", ""));
}

/**
 * In the page: the scroll position that brings slide i's control `part`
 * to the middle: in the pinned carousel the slide's centre to the screen's
 * centre (the pan is 1:1 with scroll from the pin's top); stacked, the
 * control's centre to the screen's middle.
 */
function worksScrollFor({ i, part }) {
  const slide = document.querySelectorAll("#works .work-slide")[i];
  const pin = document.querySelector("#works .work-pin");
  const track = document.querySelector("#works .work-track");
  const ctl = worksControl(slide, part);
  if (pin && "h" in pin.dataset) {
    const spacer = pin.parentElement.classList.contains("pin-spacer") ? pin.parentElement : pin;
    const start = spacer.getBoundingClientRect().top + scrollY;
    const distance = Math.max(0, track.scrollWidth - innerWidth);
    const s = slide.getBoundingClientRect();
    const t = track.getBoundingClientRect();
    const off = s.left - t.left + s.width / 2 - innerWidth / 2;
    return { y: start + Math.min(distance, Math.max(0, off)), carousel: true };
  }
  const r = ctl.getBoundingClientRect();
  return { y: scrollY + r.top + r.height / 2 - innerHeight / 2, carousel: false };
  function worksControl(s, p) {
    if (p === "title") return s.querySelector("h3 a[href]");
    if (p === "panel") return s.querySelector(".work-panel-wrap a[href]");
    return [...s.querySelectorAll("a[href]")].find((a) => /case study/i.test(a.textContent));
  }
}

/** In the page: where slide i's control is now, and how far its slide is from the centre. */
function worksWhere({ i, part }) {
  const slide = document.querySelectorAll("#works .work-slide")[i];
  const ctl =
    part === "title"
      ? slide.querySelector("h3 a[href]")
      : part === "panel"
        ? slide.querySelector(".work-panel-wrap a[href]")
        : [...slide.querySelectorAll("a[href]")].find((a) => /case study/i.test(a.textContent));
  const r = ctl.getBoundingClientRect();
  const s = slide.getBoundingClientRect();
  window.__worksClick = [];
  if (!window.__worksLog) {
    window.__worksLog = true;
    for (const type of ["pointerdown", "pointerup", "click"]) {
      window.addEventListener(type, (e) => window.__worksClick?.push(`${type} → <${e.target.tagName.toLowerCase()} class="${String(e.target.className?.baseVal ?? e.target.className).slice(0, 40)}">`), true);
    }
  }
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, off: s.left + s.width / 2 - innerWidth / 2 };
}

/**
 * In the page: slide i's control the moment it is shown (every ancestor
 * visible, none at opacity 0, its centre on screen), or null. Logs the
 * pointer events from then on.
 */
function worksShown({ i, part }) {
  const slide = document.querySelectorAll("#works .work-slide")[i];
  const ctl =
    part === "title"
      ? slide.querySelector("h3 a[href]")
      : part === "panel"
        ? slide.querySelector(".work-panel-wrap a[href]")
        : [...slide.querySelectorAll("a[href]")].find((a) => /case study/i.test(a.textContent));
  for (let e = ctl; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return null;
  }
  const r = ctl.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (x < 10 || y < 10 || x > innerWidth - 10 || y > innerHeight - 10) return null;
  window.__worksClick = [];
  if (!window.__worksLog) {
    window.__worksLog = true;
    for (const type of ["pointerdown", "pointerup", "click"]) {
      window.addEventListener(type, (e) => window.__worksClick?.push(`${type} → <${e.target.tagName.toLowerCase()} class="${String(e.target.className?.baseVal ?? e.target.className).slice(0, 40)}">`), true);
    }
  }
  return { x, y, off: 0 };
}

/**
 * Each project in turn, each of its title, panel and Case Study link, two
 * real clicks from fresh loads, both of which must navigate:
 *   arriving  scrolled toward it like a reader (40 px every 50 ms, from a
 *             screen before), clicked the moment it is shown: its entrance
 *             (the rise, the reveal) still playing, the carousel still
 *             bringing it in. Where it first failed: the head rose out from
 *             under the pointer between press and release
 *   centred   the carousel scrolled until its slide is centred (stacked:
 *             the control centred), settled, then clicked
 */
async function worksGrid(browser) {
  let failed = 0;
  const PARTS = ["title", "panel", "case"];
  const lines = [];
  for (const [W, H] of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const home = async () => {
      await page.goto(`${BASE}/?nopreload=1&mode=wake`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(2500);
    };
    await home();
    const slugs = await page.evaluate(worksSlugs);
    if (slugs.length !== 4) {
      lines.push(`FAIL works @ ${W}x${H}: expected 4 projects, found ${slugs.length}`);
      failed++;
    }
    const grid = [];
    for (let i = 0; i < slugs.length; i++) {
      const row = [];
      for (const part of PARTS) {
        const url = new RegExp(`/project/${slugs[i]}(\\?|$)`);
        const verdicts = [];
        for (const how of ["arriving", "centred"]) {
          if (i || part !== PARTS[0] || how !== "arriving") await home();
          let at = null;
          if (how === "arriving") {
            const { y: goal, carousel } = await page.evaluate(worksScrollFor, { i, part });
            let y = Math.max(0, goal - (carousel ? W : H));
            for (; !at && y <= goal + H; y += 40) {
              await page.evaluate((y) => window.scrollTo(0, y), y);
              await page.waitForTimeout(50);
              at = await page.evaluate(worksShown, { i, part });
            }
            if (!at) {
              failed++;
              lines.push(`  never shown: ${slugs[i]} ${part} @ ${W}x${H}, scrolling toward it`);
              verdicts.push(false);
              continue;
            }
          } else {
            // Scroll there, then once more by what is left (the first scroll
            // can start the pin's own layout settling)
            for (let pass = 0; pass < 2; pass++) {
              const { y } = await page.evaluate(worksScrollFor, { i, part });
              await page.evaluate((y) => window.scrollTo(0, y), y);
              await page.waitForTimeout(pass ? WORKS_SETTLE_MS : 400);
            }
            at = await page.evaluate(worksWhere, { i, part });
          }
          await realClick(page, at.x, at.y);
          let ok = true;
          try {
            await page.waitForURL(url, { timeout: 6000 });
          } catch {
            ok = false;
          }
          if (!ok) {
            failed++;
            const log = await page.evaluate(() => window.__worksClick ?? []).catch(() => []);
            lines.push(`  missed (${how}): ${slugs[i]} ${part} @ ${W}x${H} at (${Math.round(at.x)},${Math.round(at.y)}): ${log.join(", ") || "no events"}; url ${page.url()}`);
          }
          verdicts.push(ok);
        }
        row.push(verdicts.every(Boolean) ? "pass" : verdicts[0] ? "FAIL c" : verdicts[1] ? "FAIL a" : "FAIL");
      }
      grid.push([slugs[i], row]);
    }
    console.log(`works @ ${W}x${H}${" ".repeat(Math.max(1, 20 - `${W}x${H}`.length))}title   panel   case     (a: arriving click failed, c: centred)`);
    for (const [slug, row] of grid) console.log(`  ${slug.padEnd(24)} ${row.map((c) => c.padEnd(7)).join(" ")}`);
    await ctx.close();
  }
  for (const l of lines) console.log(l);
  return failed;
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
  const pages = WORKS_ONLY
    ? []
    : [
        ...(HOME_ONLY ? [] : SLUGS.map((slug) => ({ tag: slug, path: `/project/${slug}?nopreload=1`, home: false }))),
        ...(ONLY ? [] : [{ tag: "home", path: "/?nopreload=1&mode=wake", home: true }]),
      ];
  for (const { tag: pageTag, path, home } of pages) {
    for (const [W, H] of SIZES) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const open = async () => {
        await page.goto(`${BASE}${path}`, { waitUntil: "load" });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(home ? 3000 : 1200);
      };
      await open();
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      const seen = new Map();
      const tried = new Set();
      const passedAt = new Map();
      // Case studies: every half viewport. Home: HOME_STOPS positions, top to bottom
      const stops = home
        ? Array.from({ length: HOME_STOPS }, (_, i) => ((height - H) * i) / (HOME_STOPS - 1))
        : Array.from({ length: Math.floor(height / (H / 2)) + 1 }, (_, i) => (i * H) / 2);
      for (const y of stops) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        // (the home page's pins and scrubbed reveals settle on the next frames)
        await page.waitForTimeout(home ? 500 : 60);
        // Clipping is read at rest: the last click left the pointer on a
        // control, its label mid-swap (one copy out through the clip, by
        // design). Off everything, and the swap back (--dur-hover-out) done
        if (!home) {
          await page.mouse.move(W / 2, H - 2);
          await page.mouse.move(W / 2, H - 1);
          await page.waitForTimeout(300);
        }
        const found = home ? [] : await page.evaluate(inspect, { bleed: MEDIA_BLEED, bow: BOW });
        const clicks = await clickEverything(page, passedAt, tried);
        for (const f of [...found, ...clicks.fails]) if (!seen.has(f)) seen.set(f, Math.round(y));
        if (clicks.left) await open();
      }
      if (!home) for (const f of await page.evaluate(landNext)) if (!seen.has(f)) seen.set(f, -1);
      const tag = `${pageTag} @ ${W}x${H}`;
      if (seen.size) {
        failed += seen.size;
        console.log(`FAIL ${tag}: ${seen.size}`);
        for (const [f, y] of seen) console.log(`  y=${y}  ${f}`);
      } else {
        console.log(`ok   ${tag} (${tried.size} controls each took a real click: hover, press, release)`);
      }
      await ctx.close();
    }
  }
  if (!ONLY) failed += await worksGrid(browser);
  server?.kill();
  console.log(
    failed
      ? `case-study-text: ${failed} failure(s)`
      : "case-study-text: no media over text, no text clipped, every control takes a real click, every Works project navigates"
  );
  return failed ? 1 : 0;
});
