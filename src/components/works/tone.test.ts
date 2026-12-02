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

test("contrast holds at every tone", () => {
  // The ink switches where the two inks tie: on a mid-tone background
  // the best either can do is ~3.7-3.9:1, so body text there is AA large only
  let worstInk = Infinity;
  for (let i = 0; i <= 400; i++) {
    const t = (i / 400) * 2;
    const c = toneAt(t);
    worstInk = Math.min(worstInk, c.check.ink);
    assert.ok(c.check.ink >= 3.6, `ink ${c.check.ink.toFixed(2)} at t=${t}`);
    assert.ok(c.check.faint >= MIN_CONTRAST.large, `faint ${c.check.faint.toFixed(2)} at t=${t}`);
    // Muted holds body contrast wherever the ink itself can
    if (c.check.ink >= MIN_CONTRAST.body + 0.05) {
      assert.ok(c.check.muted >= MIN_CONTRAST.body, `muted ${c.check.muted.toFixed(2)} at t=${t}`);
    }
  }
  // At the stops themselves, everything is AA body
  for (const t of [0, 1, 2]) {
    const c = toneAt(t);
    assert.ok(c.check.muted >= MIN_CONTRAST.body, `muted at stop ${t}`);
  }
  console.log(`  lowest ink contrast across the range: ${worstInk.toFixed(2)}:1`);
});
