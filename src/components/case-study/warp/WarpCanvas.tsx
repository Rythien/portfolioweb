"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import { gsap } from "gsap";
import { DURATION, EASE, ENTRANCE, VELOCITY, ease } from "@/lib/motion";
import { getVelocity } from "@/lib/scroll";
import { PALETTE } from "@/lib/palette";
import { WARP, SHADERS } from "./warpShader";
import {
  type WarpItem,
  getServerWarpItems,
  getWarpActive,
  getWarpItems,
  handOver,
  setWarpActive,
  subscribeWarp,
} from "./registry";

/**
 * The case study's one canvas: fixed over the page, under the header,
 * never taking the pointer. Each registered WarpMedia gets a plane that
 * follows its DOM box's rect every frame (read after Lenis has moved the
 * page this frame: Lenis steps on gsap's ticker, which runs first).
 */

/** Damping rate: the bend is 95% settled DURATION.quick after the page stops. */
const SETTLE = 3 / DURATION.quick;
/** A plane starts its wipe when its top crosses this share of the viewport (TRIGGER's 75%). */
const WIPE_LINE = 0.75;
/** Planes this far (px) outside the viewport still draw: the bow and shadow reach past the box. */
const CULL = WARP.bowCap + WARP.spread * 2;

/** Smoothed scroll velocity, px/s, shared by every plane this frame. */
const speed = { v: 0 };
/**
 * The canvas's own top-left in the viewport, read once a frame. Planes are
 * placed against it, not against the viewport's origin: should an ancestor
 * ever turn the canvas's position: fixed into something else (a transform,
 * a filter), the planes still land on their boxes.
 */
const origin = { x: 0, y: 0 };

/**
 * A video plane crossfades from its poster only once its texture holds a
 * picture: a decoded frame can still upload as black (some drivers'
 * hardware-decoded video), and a playing black plane was what showed.
 * Checked by drawing the texture into an 8x8 target and reading it back,
 * every PROBE_EVERY frames; a video still black PROBE_GIVE_UP s after its
 * first frame is handed back to the DOM player, which draws it fine.
 * ?warpblack=1 reads every video as black (to see that hand-back).
 */
const PROBE_EVERY = 6;
const PROBE_GIVE_UP = 4;
/** Black: under this share of the poster's mean luma (and under the floor). */
const BLACK = { share: 0.2, floor: 0.02 };
const FORCE_BLACK = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("warpblack") === "1";
const probe = (() => {
  let made: { target: THREE.WebGLRenderTarget; scene: THREE.Scene; camera: THREE.OrthographicCamera; material: THREE.ShaderMaterial; pixels: Uint8Array } | null = null;
  return (gl: THREE.WebGLRenderer, texture: THREE.Texture): number => {
    if (!made) {
      const material = new THREE.ShaderMaterial({
        uniforms: { uTex: { value: null } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        fragmentShader: "uniform sampler2D uTex; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb, 1.0); }",
        depthTest: false,
        depthWrite: false,
      });
      const scene = new THREE.Scene();
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      quad.frustumCulled = false;
      scene.add(quad);
      made = {
        target: new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false }),
        scene,
        camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
        material,
        pixels: new Uint8Array(8 * 8 * 4),
      };
    }
    made.material.uniforms.uTex.value = texture;
    const was = gl.getRenderTarget();
    gl.setRenderTarget(made.target);
    gl.render(made.scene, made.camera);
    gl.readRenderTargetPixels(made.target, 0, 0, 8, 8, made.pixels);
    gl.setRenderTarget(was);
    let sum = 0;
    for (let i = 0; i < made.pixels.length; i += 4) sum += 0.2126 * made.pixels[i] + 0.7152 * made.pixels[i + 1] + 0.0722 * made.pixels[i + 2];
    return sum / 64 / 255;
  };
})();

const GEOMETRY = new THREE.PlaneGeometry(1, 1, WARP.segments, WARP.segments);

function Rig() {
  const height = useThree((s) => s.size.height);
  // One unit per CSS px at z = 0
  const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(WARP.fov / 2));
  useFrame(({ gl }, dt) => {
    speed.v = THREE.MathUtils.damp(speed.v, getVelocity(), SETTLE, dt);
    const c = gl.domElement.getBoundingClientRect();
    origin.x = c.left;
    origin.y = c.top;
  }, -1);
  return (
    <PerspectiveCamera
      makeDefault
      fov={WARP.fov}
      near={1}
      far={distance * 4}
      position={[0, 0, distance]}
    />
  );
}

/** A texture a decoded ImageBitmap goes on (see WarpPlane). */
function bitmapTexture() {
  const t = new THREE.Texture();
  // Raw in, raw out: the plane at rest is the <img> byte for byte
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  // Bitmaps are decoded already flipped (WebGL ignores flipY for them)
  t.flipY = false;
  return t;
}

function build(media: WarpItem["media"]) {
  const video = media instanceof HTMLVideoElement;
  // A still is uploaded from an ImageBitmap decoded from the <img>'s
  // currentSrc (see WarpPlane), never from the <img> itself: Edge's lazy-load
  // intervention can report one size and decode another, and three's
  // immutable storage then rejects the upload (a black plane)
  const texture = video ? new THREE.VideoTexture(media) : bitmapTexture();
  if (video) {
    // Raw in, raw out, like the bitmaps
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
  }
  // A video's poster, drawn until the video has a frame of its own (a
  // still never samples it: its uMix starts at 1)
  const poster = video ? bitmapTexture() : texture;

  const shared = {
    uSize: { value: new THREE.Vector2(1, 1) },
    uBend: { value: 0 },
    uBow: { value: 0 },
    uLift: { value: WARP.bowLift },
    uScale: { value: 1 },
    uCurl: { value: 0 },
    uSpread: { value: WARP.spread },
    uDrop: { value: WARP.drop },
    uReveal: { value: 0 },
  };
  const common = {
    vertexShader: SHADERS.vertex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  };
  const mediaMat = new THREE.ShaderMaterial({
    ...common,
    fragmentShader: SHADERS.media,
    uniforms: {
      ...shared,
      uShadow: { value: 0 },
      uTex: { value: texture },
      uPoster: { value: poster },
      uMix: { value: video ? 0 : 1 },
      uCover: { value: new THREE.Vector2(1, 1) },
      uBowN: { value: 0 },
      uAberration: { value: WARP.aberration },
      uZoom: { value: WARP.wipeZoom },
    },
  });
  const shadowMat = new THREE.ShaderMaterial({
    ...common,
    fragmentShader: SHADERS.shadow,
    uniforms: {
      ...shared,
      uShadow: { value: 1 },
      uShadowColor: { value: new THREE.Color(PALETTE.wake.ink) },
      uShadowAlpha: { value: WARP.shadow },
    },
  });
  return { texture, poster, mediaMat, shadowMat, shared };
}

function WarpPlane({ item, index }: { item: WarpItem; index: number }) {
  const group = useRef<THREE.Group>(null);
  const gl = useMemo(() => build(item.media), [item]);
  const state = useRef({
    started: false,
    /** In or above the viewport when the canvas took over: no wipe. */
    present: false,
    ready: false,
    /** Drawn once with a ready texture: the DOM copy may go. */
    drawn: false,
    handed: false,
    wiping: false,
    /** A video has presented a frame: its texture has pixels from here. */
    framed: false,
    /** ... and the crossfade from its poster has started. */
    mixing: false,
    /** The video texture was read back and holds a picture. */
    verified: false,
    /** Given up on GL for this video: the DOM player draws it. */
    dom: false,
    /** When the first frame was presented (s), and frames since, for the probe. */
    framedAt: 0,
    probes: 0,
    /** The poster's mean luma (0-1), the reference for "black". */
    posterLuma: -1,
    /** Decoded size of the still (or the video's poster), once its bitmap is on the texture. */
    bitmap: null as { w: number; h: number } | null,
    /** A freshly decoded bitmap, put on the texture by the next frame. */
    pending: null as ImageBitmap | null,
  });

  useEffect(() => {
    const { media } = item;
    let alive = true;
    let loaded = "";
    const video = media instanceof HTMLVideoElement;
    // Decode the <img>'s current file (from the HTTP cache), or the video's
    // poster, into a bitmap. A still again whenever it loads a different
    // file (a srcset candidate on resize): the old GL texture is freed so
    // the new size gets new storage.
    const decode = async () => {
      if (!video && (!media.complete || !media.currentSrc)) return;
      const src = video ? media.poster : media.currentSrc;
      if (!src) return;
      if (src === loaded) return;
      loaded = src;
      try {
        const blob = await (await fetch(src)).blob();
        const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY" });
        if (!alive || src !== loaded) return bitmap.close();
        state.current.pending?.close();
        state.current.pending = bitmap;
      } catch {
        loaded = "";
      }
    };
    const onLoad = () => void decode();
    void decode();
    if (!video) media.addEventListener("load", onLoad);
    // The video's first presented frame: three's VideoTexture uploads on
    // each one, so from here the video texture is not empty
    let frameCb = 0;
    const framed = () => {
      if (alive) state.current.framed = true;
    };
    if (video) {
      // (Firefox before 132 has no requestVideoFrameCallback)
      if (typeof media.requestVideoFrameCallback === "function") frameCb = media.requestVideoFrameCallback(framed);
      else (media as HTMLVideoElement).addEventListener("timeupdate", framed, { once: true });
    }
    return () => {
      alive = false;
      if (video) {
        if (frameCb) media.cancelVideoFrameCallback(frameCb);
        media.removeEventListener("timeupdate", framed);
      }
      media.removeEventListener("load", onLoad);
      gsap.killTweensOf(gl.shared.uReveal);
      gsap.killTweensOf(gl.mediaMat.uniforms.uMix);
      gl.texture.dispose();
      gl.poster.dispose();
      gl.mediaMat.dispose();
      gl.shadowMat.dispose();
    };
  }, [item, gl]);

  useFrame(({ size, gl: renderer, clock }) => {
    const g = group.current;
    if (!g || !getWarpActive()) return;
    const s = state.current;
    if (s.dom) {
      g.visible = false;
      return;
    }
    // Through the scene graph, not the memo: the frame loop owns these
    const u = ((g.children[1] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
    const sh = ((g.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
    const { media, box } = item;
    const r = box.getBoundingClientRect();
    const vw = size.width;
    const vh = size.height;

    if (!s.started) {
      s.started = true;
      s.present = r.top < vh;
      if (item.entry === "curl") {
        // The curl is its entrance: no wipe on top of it. Its DOM copy goes
        // now, so it never shows flat before the plane takes over
        s.present = true;
        u.uReveal.value = 1;
        handOver(item, true);
        s.handed = true;
      } else if (s.present) u.uReveal.value = 1;
      // Below the fold: hidden now, uncovered by the wipe when it arrives
      else {
        handOver(item, true);
        s.handed = true;
      }
    }

    if (s.pending) {
      // A still's own texture, or a video's poster
      const tex = u.uPoster.value as THREE.Texture;
      const old = tex.image as ImageBitmap | null;
      tex.dispose();
      tex.image = s.pending;
      tex.needsUpdate = true;
      old?.close?.();
      s.bitmap = { w: s.pending.width, h: s.pending.height };
      s.pending = null;
    }
    const isVideo = media instanceof HTMLVideoElement;
    // A video's frames: read back before they are shown (see PROBE_EVERY)
    if (isVideo && s.framed && !s.verified) {
      if (!s.framedAt) s.framedAt = clock.elapsedTime;
      if (s.bitmap && s.posterLuma < 0) s.posterLuma = probe(renderer, u.uPoster.value as THREE.Texture);
      if (s.probes++ % PROBE_EVERY === 0) {
        const luma = FORCE_BLACK ? 0 : probe(renderer, u.uTex.value as THREE.Texture);
        const floor = Math.max(BLACK.floor, BLACK.share * Math.max(0, s.posterLuma));
        if (luma > floor) s.verified = true;
        else if (clock.elapsedTime - s.framedAt > PROBE_GIVE_UP) {
          // Never had a picture on GL: the DOM player shows it instead
          s.dom = true;
          handOver(item, false);
          g.visible = false;
        }
        // Test hook (scripts/verify/case-study-layout.mjs): the walkthrough's state
        (window as unknown as { __warpVideo?: object }).__warpVideo = { luma, floor, verified: s.verified, dom: s.dom };
        if (s.dom) return;
      }
    }
    // Ready once there is a picture: the still, or the video's poster (or,
    // should the poster fail, the video's own frames once read back). Never black
    if (!s.ready) s.ready = s.bitmap !== null || s.verified;
    if (s.framed && !s.mixing && (s.verified || !isVideo)) {
      s.mixing = true;
      // From the poster, if it is showing, over a state change's ease
      if (s.bitmap) gsap.to(u.uMix, { value: 1, duration: DURATION.standard, ease: EASE.state });
      else u.uMix.value = 1;
    }
    // The frame after the first draw: the plane is on screen, the DOM copy can go
    if (s.drawn && !s.handed) {
      handOver(item, true);
      s.handed = true;
    }

    const onScreen = r.bottom > -CULL && r.top < vh + CULL;
    g.visible = s.ready && onScreen;
    if (!g.visible) return;

    if (!s.present && !s.wiping && r.top < vh * WIPE_LINE) {
      s.wiping = true;
      // Scrolled straight past it (a jump, an anchor): already uncovered
      if (r.bottom < 0) u.uReveal.value = 1;
      else gsap.to(u.uReveal, { value: 1, ...ENTRANCE, duration: DURATION.grand });
    }

    const w = r.width;
    const h = r.height;
    // Against the canvas's own origin (see origin)
    g.position.set(r.left - origin.x + w / 2 - vw / 2, vh / 2 - (r.top - origin.y + h / 2), 0);

    u.uSize.value.set(w, h);
    u.uBend.value = WARP.bend * w;
    const bowN = THREE.MathUtils.clamp(speed.v / VELOCITY.warpFull, -1, 1);
    const lift = Math.abs(bowN);
    u.uBow.value = bowN * Math.min(WARP.bowMax * h, WARP.bowCap);
    u.uScale.value = 1 + lift * (VELOCITY.warpScaleMax - 1);
    if (item.entry === "curl") {
      // 0 as its top enters at the bottom, 1 once it has risen 80% of the viewport
      const p = THREE.MathUtils.clamp((vh - r.top) / (vh * 0.8), 0, 1);
      u.uCurl.value = (1 - ease.scroll(p)) * WARP.curl * h;
    }

    u.uBowN.value = bowN;
    const vid = media instanceof HTMLVideoElement && media.videoWidth > 0;
    const tw = vid ? media.videoWidth : (s.bitmap?.w ?? 1);
    const th = vid ? media.videoHeight : (s.bitmap?.h ?? 1);
    const ta = tw / th;
    const ba = w / h;
    u.uCover.value.set(ta > ba ? ba / ta : 1, ta > ba ? 1 : ta / ba);
    sh.uShadowAlpha.value = WARP.shadow * (1 + WARP.shadowLift * lift);

    if (s.ready) s.drawn = true;
  });

  return (
    <group ref={group} visible={false}>
      <mesh geometry={GEOMETRY} material={gl.shadowMat} renderOrder={index * 2} frustumCulled={false} />
      <mesh geometry={GEOMETRY} material={gl.mediaMat} renderOrder={index * 2 + 1} frustumCulled={false} />
    </group>
  );
}

export default function WarpCanvas() {
  const items = useSyncExternalStore(subscribeWarp, getWarpItems, getServerWarpItems);
  useEffect(() => () => setWarpActive(false), []);
  return (
    <Canvas
      aria-hidden="true"
      flat
      dpr={[1, 1.75]}
      gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 30, pointerEvents: "none" }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener("webglcontextlost", () => setWarpActive(false));
        setWarpActive(true);
      }}
    >
      <Rig />
      {items.map((item, i) => (
        <WarpPlane key={item.order} item={item} index={i} />
      ))}
    </Canvas>
  );
}
