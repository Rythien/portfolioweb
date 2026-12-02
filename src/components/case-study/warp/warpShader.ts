/**
 * The bending sheet. One 32x32 plane per medium, sized in CSS px (the
 * camera puts z = 0 at one unit per px), with all of the bend in the
 * vertex shader:
 *
 *   bend   a constant cylinder about the vertical axis: the vertical
 *          centre line sits WARP.bend x width nearer the camera than the
 *          left and right edges, so the panel is never flat
 *   bow    scroll velocity: every column shifts along y by bow x (1 - x^2),
 *          so the top and bottom edges arc the way the page is going
 *          (down: the middle trails below the corners), and lifts a little
 *          toward the camera with it. Clamped to WARP.bowMax of the height
 *   scale  1 to VELOCITY.warpScaleMax with speed
 *   curl   entry only (the NEXT PROJECT image): the top edge leans back,
 *          by curl x v^2, and stands up as it scrolls into place
 *
 * The same vertex shader draws the shadow, a pass under the panel grown by
 * WARP.spread and dropped by WARP.drop, so the shadow bows with the sheet.
 *
 * A video plane shows its poster (uPoster, decoded like a still) until the
 * video has presented a frame, then crossfades to it (uMix): the video
 * texture is empty until that first frame, and drawing it would be black.
 *
 * Colour: the texture is sampled raw (NoColorSpace) and written raw (no
 * colorspace chunk, no tone mapping), so a plane at rest shows the same
 * bytes as the <img> it replaces.
 */

export const WARP = {
  /** Plane subdivisions, both ways. */
  segments: 32,
  /** Perspective: low, so the bend reads as depth without distorting type in the stills. */
  fov: 30,
  /** Constant bend: centre line nearer than the edges, share of width. */
  bend: 0.03,
  /** The bow at full speed: share of the plane's height ... */
  bowMax: 0.08,
  /** ... and never more than this, px (tall panels would arc too far). */
  bowCap: 64,
  /** The bow also lifts the middle toward the camera, share of the bow. */
  bowLift: 0.35,
  /** NEXT PROJECT: how far the top edge leans back on entry, share of height. */
  curl: 0.7,
  /** Chromatic offset at the bowed edges at full speed, share of UV. */
  aberration: 0.006,
  /** Wipe: the image settles from this much zoom as it is uncovered. */
  wipeZoom: 0.12,
  /** Shadow: grown past the panel, dropped below it (px), and its strength. */
  spread: 28,
  drop: 18,
  shadow: 0.14,
  /** How much stronger the shadow gets at full bow (the sheet lifts). */
  shadowLift: 0.6,
} as const;

const VERTEX = /* glsl */ `
  uniform vec2 uSize;
  uniform float uBend;
  uniform float uBow;
  uniform float uLift;
  uniform float uScale;
  uniform float uCurl;
  uniform float uShadow;
  uniform float uSpread;
  uniform float uDrop;
  varying vec2 vUv;
  varying vec2 vPx;
  varying float vAcross;

  void main() {
    vUv = uv;
    vec2 n = uv * 2.0 - 1.0;
    vec2 size = uSize + uShadow * 2.0 * uSpread;
    vec3 p = vec3(n * 0.5 * size, 0.0);
    // 1 on the vertical centre line, 0 at the left and right edges
    float across = 1.0 - n.x * n.x;
    p.z += uBend * across;
    p.y -= uBow * across;
    p.z += abs(uBow) * uLift * across;
    p.z -= uCurl * uv.y * uv.y;
    p.xy *= uScale;
    p.y -= uShadow * uDrop;
    p.z -= uShadow;
    vPx = n * 0.5 * size;
    vAcross = across;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const MEDIA_FRAGMENT = /* glsl */ `
  uniform sampler2D uTex;
  uniform sampler2D uPoster;
  uniform float uMix;
  uniform vec2 uCover;
  uniform float uReveal;
  uniform float uBowN;
  uniform float uAberration;
  uniform float uZoom;
  varying vec2 vUv;
  varying float vAcross;

  void main() {
    // The wipe rises from the bottom edge
    if (vUv.y > uReveal) discard;
    float zoom = 1.0 + uZoom * (1.0 - uReveal);
    vec2 uv = (vUv - 0.5) / zoom * uCover + 0.5;
    // Chromatic offset only where the sheet bows: the top and bottom
    // bands, strongest mid-width, scaled by speed
    float yn = vUv.y * 2.0 - 1.0;
    float ca = uAberration * abs(uBowN) * smoothstep(0.55, 1.0, abs(yn)) * vAcross;
    vec2 d = vec2(0.0, ca * sign(yn));
    vec3 c = vec3(texture2D(uTex, uv + d).r, texture2D(uTex, uv).g, texture2D(uTex, uv - d).b);
    // A still has no poster: uMix stays 1 and the poster is never sampled
    if (uMix < 1.0) {
      vec3 p = vec3(texture2D(uPoster, uv + d).r, texture2D(uPoster, uv).g, texture2D(uPoster, uv - d).b);
      c = mix(p, c, uMix);
    }
    gl_FragColor = vec4(c, 1.0);
  }
`;

const SHADOW_FRAGMENT = /* glsl */ `
  uniform vec2 uSize;
  uniform float uSpread;
  uniform vec3 uShadowColor;
  uniform float uShadowAlpha;
  uniform float uReveal;
  varying vec2 vPx;

  float box(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  void main() {
    float d = box(vPx, uSize * 0.5 - uSpread * 0.25);
    float a = 1.0 - smoothstep(-uSpread * 0.5, uSpread, d);
    // Only under what the wipe has uncovered: its edge rises from the bottom
    float edge = -uSize.y * 0.5 + uReveal * uSize.y;
    a *= 1.0 - smoothstep(edge - uSpread, edge + uSpread * 0.5, vPx.y);
    gl_FragColor = vec4(uShadowColor, a * uShadowAlpha);
  }
`;

export const SHADERS = {
  vertex: VERTEX,
  media: MEDIA_FRAGMENT,
  shadow: SHADOW_FRAGMENT,
} as const;
