#!/usr/bin/env node
// The hero crystal's value range, measured: L* histogram of the glass's
// own pixels (WAKE and DREAM, 1440x900, frozen pose).
//
//   node scripts/verify/crystal-values.mjs [--url=http://localhost:3000] [--freeze=2] [--wait=16]
//
// The glass's exact silhouette comes from a crystalview=matte frame (every
// crystal glass fragment flat magenta); the same pose is then loaded as it
// really looks and every pixel inside that silhouette is converted to L*.
// Edge pixels (antialiased into the page) are dropped by eroding the mask
// 2 px. Passes when, in each mode:
//   - the range spans L* <= 10 (p0.5) to L* >= 95 (p99.5)
//   - a dark population of 20-25% of the glass below L* 30 (streaks, not a mass)
//   - scattered: the largest connected dark region (8-connected, below L* 30)
//     is at most 15% of the glass; over that it is still one mass
// A frosted ball sits almost entirely between 70 and 95 and fails both.
// Edge (Chromium): headless Firefox can hand screenshots a stale WebGL frame.
import { chromium } from "playwright";
import sharp from "sharp";
import { launch, session } from "../_browser.mjs";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = arg("url", "http://localhost:3000");
const FREEZE = arg("freeze", "2");
const WAIT = Number(arg("wait", "16")) * 1000;
/** --shots=<name>: also writes shots/<name>-<mode>.png and -<mode>-dark.png (dark red, the largest region yellow). */
const SHOTS = arg("shots", "");

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function Lstar(r, g, b) {
  const Y = 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
  return Y > 216 / 24389 ? 116 * Math.cbrt(Y) - 16 : (24389 / 27) * Y;
}

async function frame(browser, mode, extra) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/?nopreload=1&noarchive=1&mode=${mode}&crystalfreeze=${FREEZE}${extra}`, { waitUntil: "load" });
  await p.mouse.move(1439, 899);
  await p.waitForTimeout(WAIT);
  const png = await p.screenshot();
  await ctx.close();
  const out = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  out.png = png;
  return out;
}

await session(async () => {
  const browser = await launch(chromium, { channel: "msedge" });
  let ok = true;
  for (const mode of ["wake", "dream"]) {
    const m = await frame(browser, mode, "&crystalview=matte");
    const f = await frame(browser, mode, "");
    const vf = await frame(browser, mode, "&crystalview=veins");
    const { width: W, height: H, channels: C } = m.info;
    const raw = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = m.data[i * C], g = m.data[i * C + 1], b = m.data[i * C + 2];
      raw[i] = r > 200 && g < 60 && b > 200 ? 1 : 0;
    }
    // Erode 2 px: keep only pixels whose 5x5 neighbourhood is all glass
    const L = [];
    /** Per pixel: 1 glass, 2 glass and dark (below L* 30), for the region count. */
    const kind = new Uint8Array(W * H);
    /** The material itself (crystalview=veins: white = vein), whatever is behind the glass. */
    const vein = new Uint8Array(W * H);
    let glassN = 0, veinN = 0;
    for (let y = 2; y < H - 2; y++)
      for (let x = 2; x < W - 2; x++) {
        if (!raw[y * W + x]) continue;
        let all = true;
        for (let dy = -2; dy <= 2 && all; dy++) for (let dx = -2; dx <= 2; dx++) if (!raw[(y + dy) * W + x + dx]) { all = false; break; }
        if (!all) continue;
        const i = (y * W + x) * C;
        const l = Lstar(f.data[i], f.data[i + 1], f.data[i + 2]);
        L.push(l);
        kind[y * W + x] = l < 30 ? 2 : 1;
        glassN++;
        if (vf.data[i] >= 128) { vein[y * W + x] = 2; veinN++; }
      }
    if (L.length < 5000) {
      console.log(`FAIL  ${mode}: only ${L.length} glass pixels found (matte view missing?)`);
      ok = false;
      continue;
    }
    L.sort((a, b) => a - b);
    const pct = (q) => L[Math.min(L.length - 1, Math.floor(q * L.length))];
    const share = (lo, hi) => L.filter((v) => v >= lo && v < hi).length / L.length;
    const bins = Array.from({ length: 10 }, (_, k) => share(k * 10, k === 9 ? 101 : k * 10 + 10));
    const lo = pct(0.005), hi = pct(0.995), dark = share(0, 30);
    // The largest 8-connected dark region, as a share of the glass
    const seen = new Uint8Array(W * H);
    let largest = 0, regions = 0, largestSeed = -1;
    const stack = [];
    for (let i0 = 0; i0 < W * H; i0++) {
      if (kind[i0] !== 2 || seen[i0]) continue;
      regions++;
      let n = 0;
      stack.push(i0);
      seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop();
        n++;
        const x = i % W, y = (i / W) | 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            const j = yy * W + xx;
            if (kind[j] === 2 && !seen[j]) { seen[j] = 1; stack.push(j); }
          }
      }
      if (n > largest) { largest = n; largestSeed = i0; }
    }
    const mass = largest / L.length;
    if (SHOTS) {
      await sharp(f.png).toFile(`shots/${SHOTS}-${mode}.png`);
      await sharp(vf.png).toFile(`shots/${SHOTS}-${mode}-veins.png`);
      // The dark map: the frame dimmed, dark glass red, the largest region yellow
      const map = Buffer.from(f.data);
      const big = new Uint8Array(W * H);
      if (largestSeed >= 0) {
        const st = [largestSeed];
        big[largestSeed] = 1;
        while (st.length) {
          const i = st.pop(), x = i % W, y = (i / W) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const j = (y + dy) * W + x + dx;
            if (j >= 0 && j < W * H && kind[j] === 2 && !big[j]) { big[j] = 1; st.push(j); }
          }
        }
      }
      for (let i = 0; i < W * H; i++) {
        const c = big[i] ? [255, 220, 0] : kind[i] === 2 ? [230, 30, 30] : null;
        for (let k = 0; k < 3; k++) map[i * C + k] = c ? c[k] : (map[i * C + k] * 0.35) | 0;
      }
      await sharp(map, { raw: { width: W, height: H, channels: C } }).png().toFile(`shots/${SHOTS}-${mode}-dark.png`);
    }
    // The material's own largest connected region
    const vSeen = new Uint8Array(W * H);
    let vLargest = 0, vRegions = 0;
    for (let i0 = 0; i0 < W * H; i0++) {
      if (vein[i0] !== 2 || vSeen[i0]) continue;
      vRegions++;
      let n = 0;
      const st = [i0];
      vSeen[i0] = 1;
      while (st.length) {
        const i = st.pop(), x = i % W, y = (i / W) | 0;
        n++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (vein[j] === 2 && !vSeen[j]) { vSeen[j] = 1; st.push(j); }
        }
      }
      vLargest = Math.max(vLargest, n);
    }
    console.log(`      material (crystalview=veins): ${((veinN / glassN) * 100).toFixed(1)}% of the glass in ${vRegions} regions, the largest ${((vLargest / glassN) * 100).toFixed(1)}%`);
    const pass = lo <= 10 && hi >= 95 && dark >= 0.2 && dark <= 0.25 && mass <= 0.15;
    ok &&= pass;
    console.log(
      `${pass ? "PASS" : "FAIL"}  ${mode}: ${L.length} px; p0.5 ${lo.toFixed(1)} p5 ${pct(0.05).toFixed(1)} p50 ${pct(0.5).toFixed(1)} p95 ${pct(0.95).toFixed(1)} p99.5 ${hi.toFixed(1)}; below L*30 ${(dark * 100).toFixed(1)}% in ${regions} regions, the largest ${(mass * 100).toFixed(1)}% of the glass; 70-95 ${(share(70, 95) * 100).toFixed(1)}%`,
    );
    console.log(`      ${bins.map((s, k) => `${k * 10}-${k * 10 + 10}: ${(s * 100).toFixed(1).padStart(4)}%`).join("  ")}`);
  }
  return ok ? 0 : 1;
});
