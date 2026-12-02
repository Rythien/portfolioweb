/**
 * The case study's bending media: every <WarpMedia> registers its DOM box
 * here, and the page's one <WarpCanvas> draws a plane for each. The DOM
 * box keeps the layout (nothing in the canvas measures anything but its
 * rect), and the DOM <img>/<video> inside it is both the fallback and the
 * texture source: the canvas hands each one over (hides the DOM copy)
 * only once its plane can draw it, and hands it back if WebGL goes away.
 */

export type WarpEntry = "none" | "curl";

export interface WarpItem {
  /** The placeholder whose rect the plane follows, every frame. */
  box: HTMLElement;
  /** The texture source, already in the DOM. */
  media: HTMLImageElement | HTMLVideoElement;
  /** "curl": the plane curls in from the bottom as it scrolls into place
   * (the NEXT PROJECT image); "none": only the shared bend. */
  entry: WarpEntry;
  /** Page order, for the draw order of overlapping planes. */
  order: number;
}

const items = new Set<WarpItem>();
const listeners = new Set<() => void>();
let snapshot: WarpItem[] = [];
let active = false;

function emit() {
  snapshot = [...items].sort((a, b) => a.order - b.order);
  listeners.forEach((l) => l());
}

export function registerWarp(item: WarpItem) {
  items.add(item);
  emit();
  return () => {
    items.delete(item);
    handOver(item, false);
    emit();
  };
}

export function subscribeWarp(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getWarpItems = () => snapshot;
export const getWarpActive = () => active;
export const getServerWarpActive = () => false;
const NONE: WarpItem[] = [];
export const getServerWarpItems = () => NONE;

/** The canvas is up (true) or gone (false: every item is handed back). */
export function setWarpActive(on: boolean) {
  if (active === on) return;
  active = on;
  if (!on) items.forEach((item) => handOver(item, false));
  emit();
}

/**
 * GL draws this item (true): the DOM copy goes invisible (it stays in the
 * accessibility tree and takes the pointer) and the box drops its
 * placeholder fill, which the bowed plane would otherwise show past.
 */
export function handOver(item: WarpItem, gl: boolean) {
  item.media.style.opacity = gl ? "0" : "";
  item.box.style.backgroundColor = gl ? "transparent" : "";
}
