"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import { gsap } from "gsap";
import { DURATION, ENTRANCE, VELOCITY, ease } from "@/lib/motion";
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

const GEOMETRY = new THREE.PlaneGeometry(1, 1, WARP.segments, WARP.segments);

function Rig() {
  const height = useThree((s) => s.size.height);
  // One unit per CSS px at z = 0
  const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(WARP.fov / 2));
  useFrame((_, dt) => {
    speed.v = THREE.MathUtils.damp(speed.v, getVelocity(), SETTLE, dt);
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

function build(media: WarpItem["media"]) {
  const video = media instanceof HTMLVideoElement;
  // A still is uploaded from an ImageBitmap decoded from the <img>'s
  // currentSrc (see WarpPlane), never from the <img> itself: Edge's lazy-load
  // intervention can report one size and decode another, and three's
  // immutable storage then rejects the upload (a black plane)
  const texture = video ? new THREE.VideoTexture(media) : new THREE.Texture();
  // Raw in, raw out: the plane at rest is the <img> byte for byte
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = video ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = !video;
  texture.anisotropy = 4;
  // Bitmaps are decoded already flipped (WebGL ignores flipY for them)
  if (!video) texture.flipY = false;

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
  return { texture, mediaMat, shadowMat, shared };
}

function videoReady(video: HTMLVideoElement) {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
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
    /** A still's decoded size, once its bitmap is on the texture. */
    bitmap: null as { w: number; h: number } | null,
    /** A freshly decoded bitmap, put on the texture by the next frame. */
    pending: null as ImageBitmap | null,
  });

  useEffect(() => {
    const { media } = item;
    let alive = true;
    let loaded = "";
    // Decode the <img>'s current file (from the HTTP cache) into a bitmap.
    // Again whenever it loads a different file (a srcset candidate on
    // resize): the old GL texture is freed so the new size gets new storage.
    const decode = async () => {
      if (media instanceof HTMLVideoElement || !media.complete || !media.currentSrc) return;
      const src = media.currentSrc;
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
    media.addEventListener("load", onLoad);
    return () => {
      alive = false;
      media.removeEventListener("load", onLoad);
      gsap.killTweensOf(gl.shared.uReveal);
      gl.texture.dispose();
      gl.mediaMat.dispose();
      gl.shadowMat.dispose();
    };
  }, [item, gl]);

  useFrame(({ size }) => {
    const g = group.current;
    if (!g || !getWarpActive()) return;
    const s = state.current;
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
      const tex = u.uTex.value as THREE.Texture;
      const old = tex.image as ImageBitmap | null;
      tex.dispose();
      tex.image = s.pending;
      tex.needsUpdate = true;
      old?.close?.();
      s.bitmap = { w: s.pending.width, h: s.pending.height };
      s.pending = null;
    }
    if (!s.ready) s.ready = media instanceof HTMLVideoElement ? videoReady(media) : s.bitmap !== null;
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
    g.position.set(r.left + w / 2 - vw / 2, vh / 2 - (r.top + h / 2), 0);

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
    const tw = media instanceof HTMLVideoElement ? media.videoWidth : (s.bitmap?.w ?? 1);
    const th = media instanceof HTMLVideoElement ? media.videoHeight : (s.bitmap?.h ?? 1);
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
