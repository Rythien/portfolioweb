/**
 * The page tone around Works (WAKE only): paper through the list, deep
 * navy as the crystal re-forms at its end, a warm gradient for Contact.
 * One number, t, says where: 0 paper, 1 navy, 2 warm. Colours are mixed
 * in OKLCH (perceptual lightness, so the move reads even), except that
 * navy -> warm, whose hue path runs through rose, passes through grey
 * instead (mixAvoidingRose); then the ink, muted ink, faint ink, rules and the
 * raised surface are derived from the background so contrast holds at
 * every t:
 *
 *   ink    the darker or the lighter ink, whichever has the higher
 *          contrast against the background (both ends of the gradient),
 *          and never under 4.5:1: on a mid-tone background the site's own
 *          inks reach only ~3.7:1, so there the ink deepens toward black
 *          (or lifts toward white) just as far as it must. Black holds
 *          4.5:1 on any background of luminance >= 0.175, white on any
 *          <= 0.183, so one of them always can. It switches outright, at
 *          a background both can hold, never as a fade: halfway through a
 *          fade the text is grey on a grey background
 *   muted  ink mixed toward the background as far as it can go and stay
 *          at 4.5:1 (body text) against both ends (at the switch, the ink)
 *   faint  the same, at 3:1 (large or decorative text)
 *   rules  the ink at 10% / 25%, as globals.css has them
 *
 * Pure functions, no DOM: src/components/works/tone.test.ts checks the
 * contrast over the whole range.
 */

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

type Rgb = [number, number, number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** sRGB (0..1, gamma) to OKLCH (Ottosson). */
export function rgbToOklch(rgb: Rgb): Oklch {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

/** OKLCH to sRGB (0..1, gamma), clipped to the gamut. */
export function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [r, g, b].map((v) => Math.min(1, Math.max(0, toGamma(Math.max(0, v))))) as Rgb;
}

/**
 * Mixed in OKLCH. With a near-grey end (its hue is noise) the mix runs
 * straight across OKLab instead: chroma grows along the other's hue, and
 * the grey end keeps its own slight cast.
 */
export function mixOklch(a: Oklch, b: Oklch, k: number): Oklch {
  const GREY = 0.02;
  if (a.c < GREY || b.c < GREY) {
    const rad = Math.PI / 180;
    const A = a.c * Math.cos(a.h * rad) * (1 - k) + b.c * Math.cos(b.h * rad) * k;
    const B = a.c * Math.sin(a.h * rad) * (1 - k) + b.c * Math.sin(b.h * rad) * k;
    return { l: a.l + (b.l - a.l) * k, c: Math.hypot(A, B), h: ((Math.atan2(B, A) / rad) + 360) % 360 };
  }
  const ha = a.h;
  const hb = b.h;
  let dh = hb - ha;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return { l: a.l + (b.l - a.l) * k, c: a.c + (b.c - a.c) * k, h: (ha + dh * k + 360) % 360 };
}

/**
 * The rose band (OKLCH hue, degrees, through 0): pinks and roses. Navy
 * (262) to the warm stops (78, 52) the short way round runs 262 -> 360 ->
 * 78, straight through it; the long way (via cyan and green, 184 deg) is
 * no shorter and no better. A blend between hues that would pass through
 * it with any colour left goes through grey instead (mixAvoidingRose).
 */
export const ROSE = { from: 300, to: 30 } as const;
export const inRose = (h: number) => h >= ROSE.from || h <= ROSE.to;

/**
 * mixOklch, unless the short hue path crosses the rose band: then the
 * chroma drops to zero at the halfway mark (the hue changes there, where
 * it cannot be seen) and comes back on the other hue. Lightness moves
 * evenly either way.
 */
export function mixAvoidingRose(a: Oklch, b: Oklch, k: number): Oklch {
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  let crosses = false;
  for (let i = 1; i < 32 && !crosses; i++) crosses = inRose((a.h + (dh * i) / 32 + 360) % 360);
  if (!crosses) return mixOklch(a, b, k);
  const l = a.l + (b.l - a.l) * k;
  return k < 0.5 ? { l, c: a.c * (1 - 2 * k), h: a.h } : { l, c: b.c * (2 * k - 1), h: b.h };
}

/** WCAG relative luminance and contrast ratio. */
export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The stops. Paper and the inks are globals.css's WAKE values. */
export const TONE = {
  paper: rgbToOklch(hexToRgb("#E9E7E2")),
  navy: { l: 0.22, c: 0.07, h: 262 },
  warmTop: { l: 0.9, c: 0.06, h: 78 },
  warmBottom: { l: 0.84, c: 0.1, h: 52 },
  inkDark: "#1a1a1e",
  inkLight: "#f2efe9",
} as const;

/**
 * Where (0..1 along navy -> warm) the warm gradient starts to open: past
 * the dark ink's switch, which falls near 0.5.
 */
const GRADIENT_FROM = 0.62;
const smooth01 = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/** Body text and large text minimums (WCAG AA). */
export const MIN_CONTRAST = { body: 4.5, large: 3 } as const;

export interface ToneColours {
  /** The background, top and bottom of the viewport (equal below t = 1). */
  top: string;
  bottom: string;
  ink: string;
  muted: string;
  faint: string;
  rule: string;
  ruleHover: string;
  surfaceEl: string;
  /** Lowest contrast of each ink against either end, for the test. */
  check: { ink: number; muted: number; faint: number };
}

/**
 * The ink, or if it falls under `min` against any background, the least
 * mix of it toward `extreme` (black or white) that holds `min`; null if
 * not even the extreme can.
 */
function held(ink: Rgb, extreme: Rgb, bgs: Rgb[], min: number): Rgb | null {
  if (minContrast(ink, bgs) >= min) return ink;
  if (minContrast(extreme, bgs) < min) return null;
  const at = (k: number) => ink.map((v, i) => v + (extreme[i] - v) * k) as Rgb;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const k = (lo + hi) / 2;
    if (minContrast(at(k), bgs) >= min) hi = k;
    else lo = k;
  }
  return at(hi);
}

/** Ink mixed toward bg as far as it stays at `min` against every background. */
function softened(ink: Rgb, bgs: Rgb[], min: number): Rgb {
  const inkL = rgbToOklch(ink);
  const bgL = rgbToOklch(bgs[0]);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const k = (lo + hi) / 2;
    const c = oklchToRgb(mixOklch(inkL, bgL, k));
    if (bgs.every((bg) => contrast(c, bg) >= min + 0.05)) lo = k;
    else hi = k;
  }
  return oklchToRgb(mixOklch(inkL, bgL, lo));
}

function minContrast(c: Rgb, bgs: Rgb[]) {
  return Math.min(...bgs.map((bg) => contrast(c, bg)));
}
/** Margin over a minimum, so it survives rounding to hex. */
const MARGIN = 0.05;

/** Every colour the page needs at tone t (0 paper, 1 navy, 2 warm). */
export function toneAt(t: number): ToneColours {
  const k = Math.min(2, Math.max(0, t));
  const top = k <= 1 ? mixOklch(TONE.paper, TONE.navy, k) : mixAvoidingRose(TONE.navy, TONE.warmTop, k - 1);
  // The warm gradient opens (bottom away from top) only once the ink has
  // switched back to dark: at the switch, a top and bottom of different
  // lightness could each need a different ink
  const split = k <= 1 ? 0 : smooth01((k - 1 - GRADIENT_FROM) / (1 - GRADIENT_FROM));
  const bottom = split <= 0 ? top : mixOklch(top, mixAvoidingRose(TONE.navy, TONE.warmBottom, k - 1), split);
  // Everything is derived from, and checked against, the colours as served (hex)
  const served = (c: Rgb) => hexToRgb(rgbToHex(c));
  const bgs = [oklchToRgb(top), oklchToRgb(bottom)].map(served);
  const dark = hexToRgb(TONE.inkDark);
  const light = hexToRgb(TONE.inkLight);
  // The better of the site's two inks, held at body contrast; the other
  // where the better one cannot be held (both bgs must agree)
  const min = MIN_CONTRAST.body + MARGIN;
  const darkHeld = held(dark, [0, 0, 0], bgs, min);
  const lightHeld = held(light, [1, 1, 1], bgs, min);
  const prefersDark = minContrast(dark, bgs) >= minContrast(light, bgs);
  const ink = (prefersDark ? darkHeld ?? lightHeld : lightHeld ?? darkHeld) ?? (prefersDark ? dark : light);
  const muted = softened(ink, bgs, MIN_CONTRAST.body);
  const faint = softened(ink, bgs, MIN_CONTRAST.large);
  const [r, g, b] = ink.map((v) => Math.round(v * 255));
  const el = oklchToRgb(mixOklch(top, rgbToOklch(ink), 0.05));
  return {
    top: rgbToHex(bgs[0]),
    bottom: rgbToHex(bgs[1]),
    ink: rgbToHex(ink),
    muted: rgbToHex(muted),
    faint: rgbToHex(faint),
    rule: `rgba(${r}, ${g}, ${b}, 0.1)`,
    ruleHover: `rgba(${r}, ${g}, ${b}, 0.25)`,
    surfaceEl: rgbToHex(el),
    check: {
      ink: minContrast(served(ink), bgs),
      muted: minContrast(served(muted), bgs),
      faint: minContrast(served(faint), bgs),
    },
  };
}
