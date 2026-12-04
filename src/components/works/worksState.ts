/**
 * Where the reader is in the Works choreography, measured once a frame
 * (WorksChoreo, on gsap's ticker, after Lenis has moved the page) and read
 * by the shards' canvases and by the hero crystal (crystalState fades out
 * as the shards take over). No three.js here: crystalState is chrome.
 *
 *   q         0 -> 1 through the list: the Works section's top at the
 *             viewport bottom -> the converge stage's top at the viewport
 *             bottom (the pinned pan's whole length on desktop). Below 0
 *             before, above 1 after
 *   c         0 -> 1 over the converge stage (one viewport): the shards
 *             come together into the crystal
 *   lift      px the converged crystal has scrolled up with its stage
 *             (0 until c reaches 1, then follows the page)
 *   takeover  0 -> 1 as Works arrives: the shards in, the hero crystal out
 *   visible   anything of the choreography is on screen
 *   bgTop,    the page behind the shards (hex), top and bottom of the
 *   bgBottom  viewport: the tone's gradient in WAKE, the surface in DREAM.
 *             The glass refracts it (WorksShards draws it as its backdrop)
 */
export const worksState = {
  q: 0,
  c: 0,
  lift: 0,
  takeover: 0,
  visible: false,
  bgTop: "#e9e7e2",
  bgBottom: "#e9e7e2",
};
