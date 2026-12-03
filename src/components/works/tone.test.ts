import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_CONTRAST, TONE, hexToRgb, oklchToRgb, rgbToHex, rgbToOklch, toneAt } from "./tone.ts";

test("OKLCH round-trips sRGB", () => {
  for (const hex of ["#e9e7e2", "#1a1a1e", "#07062b", "#f2efe9", "#ff8800"]) {
    assert.equal(rgbToHex(oklchToRgb(rgbToOklch(hexToRgb(hex)))), hex);
  }
});

test("the ends are the site's own colours", () => {
  const paper = toneAt(0);
  assert.equal(paper.top, "#e9e7e2");
  assert.equal(paper.ink, TONE.inkDark);
  assert.equal(toneAt(1).ink, TONE.inkLight);
  assert.equal(toneAt(2).ink, TONE.inkDark);
});

test("ink and muted ink hold 4.5:1 at every tone, as served (hex)", () => {
  // 20 000 steps over 0..2: far finer than a frame of scroll
  let worst = { ink: Infinity, muted: Infinity, faint: Infinity };
  const N = 20000;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * 2;
    const c = toneAt(t).check;
    worst = { ink: Math.min(worst.ink, c.ink), muted: Math.min(worst.muted, c.muted), faint: Math.min(worst.faint, c.faint) };
    assert.ok(c.ink >= MIN_CONTRAST.body, `ink ${c.ink.toFixed(3)} at t=${t}`);
    assert.ok(c.muted >= MIN_CONTRAST.body, `muted ${c.muted.toFixed(3)} at t=${t}`);
    // Faint is the decorative tier (large text), as on the rest of the site
    assert.ok(c.faint >= MIN_CONTRAST.large, `faint ${c.faint.toFixed(3)} at t=${t}`);
  }
  console.log(`  lowest across the range: ink ${worst.ink.toFixed(2)}:1, muted ${worst.muted.toFixed(2)}:1, faint ${worst.faint.toFixed(2)}:1`);
});

test("the ink switches once each way, outright", () => {
  // Dark-ish to light-ish and back: one flip per leg, no flicker between them
  const lum = (hex: string) => rgbToOklch(hexToRgb(hex)).l;
  let flips = 0;
  let prev = lum(toneAt(0).ink) > 0.5;
  for (let i = 1; i <= 4000; i++) {
    const light = lum(toneAt((i / 4000) * 2).ink) > 0.5;
    if (light !== prev) flips++;
    prev = light;
  }
  assert.equal(flips, 2);
});
