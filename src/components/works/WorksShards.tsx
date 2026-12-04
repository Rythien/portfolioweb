"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import { MeshTransmissionMaterial, useFBO } from "@react-three/drei";
import * as THREE from "three";
import { gsap } from "gsap";
import { useCrystalData } from "@/components/crystal/GlassCrystal";
import StudioEnvironment from "@/components/crystal/StudioEnvironment";
import {
  CRYSTAL_MATERIAL,
  UNUSED_FBO,
  applyCrystalShader,
  crystalCheapProps,
  crystalGlassProps,
  thicknessFor,
} from "@/components/crystal/crystalMaterial";
import { TARGET_SIZE } from "@/components/crystal/crystalGen";
import { guardScene, useGfxProfile, warmObject, whenSettled } from "@/components/scene/warm";
import { crystalBox } from "@/components/crystal/screenBox";
import { ease } from "@/lib/motion";
import { worksState } from "./worksState";

/**
 * The crystal's own shards (the Voronoi cells GlassCrystal breaks into)
 * drifting across Works, then coming back together into the intact
 * crystal at the end of the list. Two canvases share one camera and one
 * set of paths: BACK sits under the Works content (shards pass behind the
 * titles and panels), FRONT over it (a few smaller ones pass in front).
 * As Works arrives they break out of the parked hero crystal (which fades
 * as they leave it, crystalState), from where it is on screen.
 * At the end every shard flies to its place in the chunk, which is
 * exactly where it was cut from, so they close into the crystal; the
 * BACK canvas then crossfades them to the one intact mesh.
 *
 * Glass: the hero's own (crystalGlassProps, drei's transmission material
 * with the crystal shader), lit by the same studio. What it refracts is
 * the page behind it: the tone's backdrop (worksState.bgTop / bgBottom,
 * the gradient the fixed backdrop shows), drawn into one small backdrop
 * per canvas each frame. Shards under SHARD_CHEAP_PX across on screen
 * wear the non-transmissive stand-in (crystalCheapProps) instead, as the
 * hero's do; the re-formed crystal always wears the full glass.
 */

const FOV = 35;
const CAM_Z = 10;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
/** How far (viewport widths) the field slides across the list, at parallax 1. */
const SPAN = 1.3;
/** The converged crystal's radius, share of the viewport height. */
const FINAL_R = 0.3;
/** ... and never wider than this share of the viewport width. */
const FINAL_R_W = 0.42;
/** Its slow turn once together (rad/s), and its resting tilt. */
const FINAL_SPIN = 0.12;
const FINAL_TILT = 0.1;
/** Shards smaller than this across (px) wear the cheap glass; two thresholds so none flickers. */
const SHARD_CHEAP_PX = { off: 72, on: 80 };
/**
 * FRONT shards pass over titles, copy and screenshots, which no GL
 * backdrop holds (drei's glass is opaque to what is behind it: it shows
 * only its backdrop). At full opacity a front shard erased what it
 * crossed; at this the content reads through the glass.
 */
const FRONT_ALPHA = 0.6;
/** The backdrop the glass refracts: the tone's smooth gradient, so it can be small. */
const BACKDROP = CRYSTAL_MATERIAL.resolution.shard;
/**
 * The hero's backlight (GlassCrystal BACKLIGHT), for the re-formed crystal:
 * a glow up and right behind it, drawn only into the backdrop, so it shows
 * only through the ice. Offset and radius in shares of the crystal's
 * radius on screen; colour the hero's at 80% (linear; the refraction blur
 * spreads it wider than the hero's sprite, and at 0.45 x 100% it filled
 * the ice like milk). On flat navy the glass otherwise has nothing bright
 * to bend.
 */
const BACKLIGHT = {
  offset: [0.22, 0.2] as const,
  radius: 0.25,
  wake: [1.36, 1.33, 1.26] as const,
  dream: [0.66, 0.54, 0.96] as const,
};
/** The hero crystal's screen box is re-read every this many frames while they break out. */
const BOX_EVERY = 12;
/** Where the parked crystal is, should it not report (share of the viewport). */
const BOX_FALLBACK = { x: 0.8, y: 0.6, r: 0.12 };

/**
 * The page behind the glass: a full-screen quad of the tone's gradient
 * (top to bottom, mixed in sRGB as the CSS gradient is), written linear.
 */
function makeBackdrop() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Vector3() },
      uBottom: { value: new THREE.Vector3() },
      uGlowAt: { value: new THREE.Vector2() },
      uGlowR: { value: 0.1 },
      uGlowAspect: { value: 1 },
      uGlow: { value: new THREE.Vector3() },
    },
    vertexShader: `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec2 uGlowAt;
uniform float uGlowR;
uniform float uGlowAspect;
uniform vec3 uGlow;
varying vec2 vUv;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() {
  vec2 d = (vUv - uGlowAt) * vec2(uGlowAspect, 1.0) / uGlowR;
  gl_FragColor = vec4(toLinear(mix(uBottom, uTop, vUv.y)) + uGlow * exp(-dot(d, d)), 1.0);
}`,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material, quad, top: "", bottom: "" };
}
type Backdrop = ReturnType<typeof makeBackdrop>;

const setHex = (v: THREE.Vector3, hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  v.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export type ShardLayer = "back" | "front";

/**
 * Warm-up (scene/warm.ts), as the hero crystal's: once the hero's own
 * programs are linked (page phase up to HERO_SETTLED), each canvas's
 * programs (the shard glass, the re-formed crystal's, the cheap stand-in,
 * the backdrop) compile through the same queue, one per idle slot, and
 * then one hidden PRIME frame draws everything at no opacity, so the first
 * frame Works is seen uploads nothing (geometry, the backdrop target,
 * uniforms, the environment's PMREM). The scene is guarded from then on
 * (or from its first frame, if the reader gets there first): anything
 * still unlinked draws as a stand-in instead of blocking.
 */
const HERO_SETTLED = 11;
const WARM_PRIORITY = 25;
/** Layers drawing their prime frame (Render leaves it out of the timings). */
const priming = new Set<ShardLayer>();
const whenIdle = (cb: () => void) => {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(cb, { timeout: 500 });
  else window.setTimeout(cb, 50);
};

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

interface Path {
  index: number;
  /** Start across the field (viewport widths from centre), and height (share of half-height). */
  u: number;
  v: number;
  z: number;
  /** Slide speed against the list: nearer moves faster. */
  par: number;
  size: number;
  axis: THREE.Vector3;
  spin: number;
  freq: [number, number];
  phase: [number, number];
  amp: number;
}

/** Each shard's drift: which layer it is in, where it starts, how it turns. */
function pathsFor(count: number, layer: ShardLayer): Path[] {
  const rng = seeded(4127);
  const out: Path[] = [];
  for (let i = 0; i < count; i++) {
    // A quarter of the shards are FRONT ones (drawn smaller, over the titles)
    const front = i % 4 === 1;
    const p: Path = {
      index: i,
      u: -0.55 + rng() * (1.1 + SPAN),
      v: (rng() * 2 - 1) * 0.78,
      z: front ? 1.5 + rng() * 2 : -3 + rng() * 2.5,
      par: 0,
      size: front ? 0.45 + rng() * 0.2 : 0.7 + rng() * 0.45,
      axis: new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
      spin: 0.15 + rng() * 0.3,
      freq: [0.11 + rng() * 0.15, 0.09 + rng() * 0.13],
      phase: [rng() * Math.PI * 2, rng() * Math.PI * 2],
      amp: 0.08 + rng() * 0.1,
    };
    p.par = 0.85 + (p.z + 3) * 0.09;
    if ((layer === "front") === front) out.push(p);
  }
  return out;
}

const _q = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _t = new THREE.Vector3();

function Field({ layer, variant, still }: { layer: ShardLayer; variant: "wake" | "dream"; still: boolean }) {
  const { intact, shards } = useCrystalData();
  const paths = useMemo(() => pathsFor(shards.length, layer), [shards.length, layer]);
  const gfx = useGfxProfile();
  const shardGlass = useMemo(() => crystalGlassProps(variant, "shard", gfx), [variant, gfx]);
  const wholeGlass = useMemo(() => crystalGlassProps(variant, "intact", gfx), [variant, gfx]);
  const cheapGlass = useMemo(() => crystalCheapProps(variant), [variant]);
  const fbo = useFBO(BACKDROP, BACKDROP, { depthBuffer: false });
  const intactRadius = useMemo(() => {
    intact.computeBoundingSphere();
    return intact.boundingSphere?.radius ?? 1.2;
  }, [intact]);
  /** Each shard's own radius, for its size on screen. */
  const shardRadii = useMemo(
    () => shards.map((s) => {
      s.geometry.computeBoundingSphere();
      return s.geometry.boundingSphere?.radius ?? 0.3;
    }),
    [shards],
  );
  const group = useRef<THREE.Group>(null);
  const whole = useRef<THREE.Mesh>(null);
  /** Per path: its transmission glass, and whether it wears the cheap one now. */
  const realGlass = useRef<(THREE.Material | null)[]>([]);
  const cheap = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const wearsCheap = useRef<boolean[]>([]);
  const backdrop = useRef<Backdrop | null>(null);
  const holder = useRef<THREE.Mesh>(null);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const advance = useThree((s) => s.advance);
  /** The scene's guard (installed once), and the prime frame's flag. */
  const unguard = useRef<(() => void) | null>(null);
  const prime = useRef(false);
  /** The hero crystal on screen (centre and radius, px), while they break out of it. */
  const origin = useRef({ x: 0, y: 0, r: 0, frame: -1 });
  useEffect(() => {
    const b = makeBackdrop();
    backdrop.current = b;
    return () => {
      backdrop.current = null;
      b.material.dispose();
      b.quad.geometry.dispose();
    };
  }, []);

  // Warm-up: guard, compile in the queue, then the prime frame (see HERO_SETTLED)
  useEffect(() => {
    let live = true;
    let timer = 0;
    const guard = () => {
      unguard.current ??= guardScene(scene, gl, { phase: "page", priority: () => WARM_PRIORITY });
    };
    const poll = () => {
      if (!live) return;
      const targets: [THREE.Object3D, THREE.Scene, THREE.Camera, "screen" | "fbo"][] = [];
      group.current?.children.forEach((o) => targets.push([o, scene, camera, "screen"]));
      if (holder.current) targets.push([holder.current, scene, camera, "screen"]);
      if (whole.current) targets.push([whole.current, scene, camera, "screen"]);
      const b = backdrop.current;
      if (b) targets.push([b.quad, b.scene, b.camera, "fbo"]);
      const linked = targets.map(([o, sc, cam, kind]) => warmObject(gl, o, sc, cam, { kind, priority: WARM_PRIORITY })).every(Boolean);
      if (!linked || !b) {
        timer = window.setTimeout(poll, 120);
        return;
      }
      whenIdle(() => {
        if (!live) return;
        prime.current = true;
        priming.add(layer);
        advance(performance.now());
        priming.delete(layer);
        prime.current = false;
        // Test hook: when each layer was ready
        const w = window as unknown as { __worksWarm?: Record<string, number> };
        (w.__worksWarm ??= {})[layer] = performance.now();
      });
    };
    const stop = whenSettled("page", HERO_SETTLED, () => {
      guard();
      poll();
    });
    return () => {
      live = false;
      stop();
      window.clearTimeout(timer);
    };
  }, [gl, scene, camera, advance, layer, shardGlass, wholeGlass, cheapGlass]);
  useEffect(() => () => {
    unguard.current?.();
    unguard.current = null;
  }, []);

  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    // Seen before the warm-up got to it: guarded from this frame on
    unguard.current ??= guardScene(scene, gl, { phase: "page", priority: () => WARM_PRIORITY });
    const w = worksState;
    const aspect = size.width / size.height;
    const time = still ? 0 : state.clock.elapsedTime;
    // Reduced motion: the shards hold still, part-way across, and never converge
    const q = still ? 0.5 : w.q;
    const c = still ? 0 : w.c;
    const k = ease.state(THREE.MathUtils.smoothstep(c, 0.02, 0.9));
    // Together: one crystal at the centre (lifted with its stage once done)
    const half0 = CAM_Z * TAN;
    const S = Math.min((FINAL_R * 2 * half0) / intactRadius, (FINAL_R_W * 2 * half0 * aspect) / intactRadius);
    const cy = (-w.lift / size.height) * 2 * half0;
    _qf.setFromEuler(_e.set(FINAL_TILT, 0.3 + time * FINAL_SPIN, 0));
    // Shards give way to the one intact mesh over the last of the converge
    const join = THREE.MathUtils.smoothstep(c, 0.9, 1);
    // Breaking out: 0 = still the hero crystal, 1 = drifting
    const out = w.takeover;
    const o = origin.current;
    if (out < 1 && (o.frame < 0 || ++o.frame % BOX_EVERY === 0)) {
      // The last place it reported holds once it has faded (no box then)
      const box = crystalBox();
      if (box) {
        o.x = (box.left + box.right) / 2;
        o.y = (box.top + box.bottom) / 2;
        o.r = Math.max(box.right - box.left, box.bottom - box.top) / 2;
      } else if (o.r === 0) {
        o.x = BOX_FALLBACK.x * size.width;
        o.y = BOX_FALLBACK.y * size.height;
        o.r = BOX_FALLBACK.r * size.height;
      }
      o.frame = Math.max(o.frame, 0);
    }
    const SB = ((o.r / size.height) * 2 * half0) / intactRadius;
    const ox = (o.x / size.width * 2 - 1) * half0 * aspect;
    const oy = -(o.y / size.height * 2 - 1) * half0;
    const shardAlpha = THREE.MathUtils.smoothstep(out, 0, 0.35) * (layer === "back" ? 1 - join : 1 - THREE.MathUtils.smoothstep(c, 0.82, 0.95));
    const pxPerUnit = size.height / (2 * TAN);
    const cheapMat = cheap.current;
    if (cheapMat) cheapMat.opacity = CRYSTAL_MATERIAL.cheap[variant].opacity * shardAlpha;
    let refracting = false;
    const counted = [0, 0];

    paths.forEach((p, n) => {
      const mesh = g.children[n] as THREE.Mesh;
      const s = shards[p.index];
      const halfH = (CAM_Z - p.z) * TAN;
      const halfW = halfH * aspect;
      // Drifting: the field slides left as the list goes by, each shard
      // bobbing on its own and tumbling
      _p.set(
        (p.u - q * SPAN * p.par) * 2 * halfW + Math.sin(time * p.freq[0] + p.phase[0]) * p.amp * halfW,
        p.v * halfH + Math.sin(time * p.freq[1] + p.phase[1]) * p.amp * halfH,
        p.z,
      );
      _q.setFromAxisAngle(p.axis, (p.phase[0] + time * p.spin + q * Math.PI) * out);
      // Still in the hero crystal: its place there, at its size
      if (out < 1) {
        _t.copy(s.centroid).multiplyScalar(SB);
        _t.x += ox;
        _t.y += oy;
        _p.lerp(_t, 1 - ease.entrance(out));
      }
      // Its place in the crystal: where it was cut from, turned and scaled with it
      _t.copy(s.centroid).multiplyScalar(S).applyQuaternion(_qf);
      _t.y += cy;
      mesh.position.lerpVectors(_p, _t, k);
      mesh.quaternion.slerpQuaternions(_q, _qf, k);
      mesh.scale.setScalar(THREE.MathUtils.lerp(THREE.MathUtils.lerp(SB, p.size, out), S, k));
      mesh.visible = shardAlpha > 0.002;
      // Its size on screen picks its glass (hysteresis: no flicker at the line)
      const px = (2 * shardRadii[p.index] * mesh.scale.x * pxPerUnit) / Math.max(0.1, CAM_Z - mesh.position.z);
      const wasCheap = wearsCheap.current[n] ?? false;
      const isCheap = !!cheapMat && (wasCheap ? px < SHARD_CHEAP_PX.on : px < SHARD_CHEAP_PX.off);
      wearsCheap.current[n] = isCheap;
      const real = realGlass.current[n];
      const want = isCheap ? cheapMat : real;
      if (want && mesh.material !== want) mesh.material = want;
      if (!isCheap && real) {
        real.opacity = layer === "front" ? shardAlpha * FRONT_ALPHA : shardAlpha;
        if (mesh.visible) refracting = true;
      }
      if (mesh.visible) counted[isCheap ? 1 : 0]++;
    });
    // Test hook (works-choreo --frames): most shards on each glass at once, per layer
    const tally = (window as unknown as { __worksGlass?: Record<string, { real: number; cheap: number }> }).__worksGlass;
    if (tally) {
      const t = (tally[layer] ??= { real: 0, cheap: 0 });
      t.real = Math.max(t.real, counted[0]);
      t.cheap = Math.max(t.cheap, counted[1]);
    }
    const m = whole.current;
    if (m) {
      m.visible = join > 0.002;
      m.position.set(0, cy, 0);
      m.quaternion.copy(_qf);
      m.scale.setScalar(S);
      (m.material as THREE.Material).opacity = join;
      if (m.visible) refracting = true;
    }

    // The prime frame: every mesh and every glass drawn once, at no opacity
    const h = holder.current;
    if (h) h.visible = false;
    if (prime.current) {
      g.children.forEach((o, n) => {
        const real = realGlass.current[n];
        if (real) (o as THREE.Mesh).material = real;
        o.visible = true;
        if (real) real.opacity = 0;
      });
      if (h) h.visible = true;
      if (cheapMat) cheapMat.opacity = 0;
      if (m) {
        m.visible = true;
        (m.material as THREE.Material).opacity = 0;
      }
      wearsCheap.current = [];
      refracting = true;
    }

    // The page behind the glass, for the refraction (only while some glass is up)
    const b = backdrop.current;
    if (b && refracting) {
      if (b.top !== w.bgTop || b.bottom !== w.bgBottom) {
        b.top = w.bgTop;
        b.bottom = w.bgBottom;
        setHex(b.material.uniforms.uTop.value, w.bgTop);
        setHex(b.material.uniforms.uBottom.value, w.bgBottom);
      }
      // The backlight, as the crystal forms: centre and radius in viewport shares
      const u = b.material.uniforms;
      const R = (S * intactRadius * pxPerUnit) / CAM_Z / size.height;
      u.uGlowAt.value.set(0.5 + (BACKLIGHT.offset[0] * R) / aspect, 0.5 - w.lift / size.height + BACKLIGHT.offset[1] * R);
      u.uGlowR.value = BACKLIGHT.radius * R;
      u.uGlowAspect.value = aspect;
      const glow = BACKLIGHT[variant];
      u.uGlow.value.set(glow[0] * k, glow[1] * k, glow[2] * k);
      state.gl.setRenderTarget(fbo);
      state.gl.render(b.scene, b.camera);
      state.gl.setRenderTarget(null);
    }
  });

  return (
    <>
      <group ref={group}>
        {paths.map((p, n) => (
          <mesh key={p.index} geometry={shards[p.index].geometry} frustumCulled={false}>
            <MeshTransmissionMaterial
              {...shardGlass}
              ref={(m: unknown) => {
                applyCrystalShader(m as THREE.Material | null);
                realGlass.current[n] = m as THREE.Material | null;
              }}
              buffer={fbo.texture}
              thickness={thicknessFor(shards[p.index].size, true)}
              resolution={UNUSED_FBO}
            />
          </mesh>
        ))}
      </group>
      {/* Holder for the small shards' stand-in glass (worn under SHARD_CHEAP_PX);
          a shard's geometry, so its program is the one the shards will use */}
      <mesh ref={holder} geometry={shards[0]?.geometry} visible={false} frustumCulled={false}>
        <meshPhysicalMaterial
          ref={(m: THREE.MeshPhysicalMaterial | null) => {
            applyCrystalShader(m);
            cheap.current = m;
          }}
          {...cheapGlass}
        />
      </mesh>
      {layer === "back" && (
        <mesh ref={whole} geometry={intact} visible={false}>
          <MeshTransmissionMaterial
            {...wholeGlass}
            ref={(m: unknown) => applyCrystalShader(m as THREE.Material | null)}
            buffer={fbo.texture}
            thickness={thicknessFor(TARGET_SIZE)}
            resolution={UNUSED_FBO}
          />
        </mesh>
      )}
    </>
  );
}

/** Test hook (scripts/shot/works-choreo.mjs --frames): window.__worksGpu, when a run sets it to []. */
type GpuSample = { layer: ShardLayer; gpu: number; cpu: number };
type TimerExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

/**
 * Renders the layer (R3F's own render, taken over at priority 1 so it can
 * be timed): with window.__worksGpu set, each frame's CPU time and, where
 * EXT_disjoint_timer_query_webgl2 is there, its GPU time are pushed to it,
 * from before the first frame callback (the backdrop pass) to the end.
 */
function Render({ layer }: { layer: ShardLayer }) {
  const pending = useRef<{ q: WebGLQuery; cpu: number }[]>([]);
  /** This frame's query and start, opened before every other frame callback (the backdrop pass included). */
  const open = useRef<{ q: WebGLQuery | null; t0: number } | null>(null);
  const timer = (gl: THREE.WebGLRenderer) => {
    const ctx = gl.getContext() as WebGL2RenderingContext;
    return { ctx, ext: ctx.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null };
  };
  useFrame((state) => {
    const out = (window as unknown as { __worksGpu?: GpuSample[] }).__worksGpu;
    open.current = null;
    if (!out) return;
    const { ctx, ext } = timer(state.gl);
    // Results of earlier frames, as they come in (never waits)
    while (ext && pending.current.length) {
      const { q, cpu } = pending.current[0];
      if (!ctx.getQueryParameter(q, ctx.QUERY_RESULT_AVAILABLE)) break;
      pending.current.shift();
      if (!ctx.getParameter(ext.GPU_DISJOINT_EXT)) out.push({ layer, cpu, gpu: ctx.getQueryParameter(q, ctx.QUERY_RESULT) / 1e6 });
      ctx.deleteQuery(q);
    }
    const q = ext ? ctx.createQuery() : null;
    if (q && ext) ctx.beginQuery(ext.TIME_ELAPSED_EXT, q);
    open.current = { q, t0: performance.now() };
  }, -1);
  useFrame((state) => {
    state.gl.render(state.scene, state.camera);
    const o = open.current;
    const out = (window as unknown as { __worksGpu?: GpuSample[] }).__worksGpu;
    if (!o || !out) return;
    const cpu = performance.now() - o.t0;
    const { ctx, ext } = timer(state.gl);
    if (o.q && ext) {
      ctx.endQuery(ext.TIME_ELAPSED_EXT);
      // (the prime frame is closed but not counted: nobody sees it)
      if (priming.has(layer)) ctx.deleteQuery(o.q);
      else pending.current.push({ q: o.q, cpu });
    } else if (!priming.has(layer)) {
      out.push({ layer, cpu, gpu: NaN });
    }
  }, 1);
  return null;
}

/**
 * One layer's canvas: fixed over the viewport, shown (and rendering) only
 * while the choreography is on screen. Reduced motion renders once and
 * again only on resize.
 */
export default function WorksShards({
  layer,
  variant,
  still,
  className,
}: {
  layer: ShardLayer;
  variant: "wake" | "dream";
  still: boolean;
  className: string;
}) {
  const root = useRef<RootState | null>(null);
  const host = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let shown: boolean | null = null;
    const tick = () => {
      const on = worksState.visible;
      if (on === shown) return;
      shown = on;
      if (host.current) host.current.style.visibility = on ? "visible" : "hidden";
      const r = root.current;
      if (!r) return;
      r.setFrameloop(on && !still ? "always" : still ? "demand" : "never");
      if (on) r.invalidate();
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [still]);

  return (
    <div ref={host} aria-hidden="true" className={`fixed inset-0 pointer-events-none ${className}`} style={{ visibility: "hidden" }}>
      {/* pointer-events none on R3F's own wrapper: it sets auto there, over
          the host's none, and the FRONT layer (z-2) then took every click
          on the Works links. Nothing here uses R3F's pointer events */}
      {/* flat: the hero's glass is not tone-mapped either (it draws into the compositor's target) */}
      <Canvas
        style={{ pointerEvents: "none" }}
        dpr={[1, 1.5]}
        flat
        frameloop="never"
        camera={{ fov: FOV, position: [0, 0, CAM_Z], near: 0.1, far: 40 }}
        gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
        onCreated={(state) => {
          root.current = state;
          state.gl.setClearColor(0x000000, 0);
          state.setFrameloop(worksState.visible ? (still ? "demand" : "always") : "never");
        }}
      >
        <Suspense fallback={null}>
          <StudioEnvironment variant={variant} />
          <Field layer={layer} variant={variant} still={still} />
        </Suspense>
        <Render layer={layer} />
      </Canvas>
    </div>
  );
}
