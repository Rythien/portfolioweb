"use client";

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import * as THREE from "three";
import { gsap } from "gsap";
import { useCrystalData } from "@/components/crystal/GlassCrystal";
import StudioEnvironment from "@/components/crystal/StudioEnvironment";
import { CRYSTAL_MATERIAL, applyCrystalShader, crystalCheapProps } from "@/components/crystal/crystalMaterial";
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
 * Glass: the non-transmissive crystal stand-in (crystalCheapProps), lit
 * by the same studio. Refraction would need a backdrop pass per canvas,
 * and these shards are small and moving.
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
/** The intact crystal's glass: a little denser than a shard's, so it holds on navy. */
const WHOLE_ALPHA = 0.6;
/** The hero crystal's screen box is re-read every this many frames while they break out. */
const BOX_EVERY = 12;
/** Where the parked crystal is, should it not report (share of the viewport). */
const BOX_FALLBACK = { x: 0.8, y: 0.6, r: 0.12 };

/** The crystal stand-in glass, with the crystal's own rim and frost shading. */
function glassFor(variant: "wake" | "dream") {
  const m = new THREE.MeshPhysicalMaterial(crystalCheapProps(variant));
  applyCrystalShader(m);
  return m;
}

export type ShardLayer = "back" | "front";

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
  const material = useMemo(() => glassFor(variant), [variant]);
  // The intact mesh fades on its own
  const wholeMaterial = useMemo(() => glassFor(variant), [variant]);
  const intactRadius = useMemo(() => {
    intact.computeBoundingSphere();
    return intact.boundingSphere?.radius ?? 1.2;
  }, [intact]);
  const group = useRef<THREE.Group>(null);
  const whole = useRef<THREE.Mesh>(null);
  const size = useThree((s) => s.size);
  /** The hero crystal on screen (centre and radius, px), while they break out of it. */
  const origin = useRef({ x: 0, y: 0, r: 0, frame: -1 });
  useEffect(() => () => {
    material.dispose();
    wholeMaterial.dispose();
  }, [material, wholeMaterial]);

  useFrame((state) => {
    const g = group.current;
    if (!g) return;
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
    const glass = CRYSTAL_MATERIAL.cheap[variant].opacity;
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
    const shardAlpha = glass * THREE.MathUtils.smoothstep(out, 0, 0.35) * (layer === "back" ? 1 - join : 1 - THREE.MathUtils.smoothstep(c, 0.82, 0.95));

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
      (mesh.material as THREE.MeshPhysicalMaterial).opacity = shardAlpha;
    });
    const m = whole.current;
    if (m) {
      m.visible = join > 0.002;
      m.position.set(0, cy, 0);
      m.quaternion.copy(_qf);
      m.scale.setScalar(S);
      (m.material as THREE.MeshPhysicalMaterial).opacity = WHOLE_ALPHA * join;
    }
  });

  return (
    <>
      <group ref={group}>
        {paths.map((p) => (
          <mesh key={p.index} geometry={shards[p.index].geometry} material={material} frustumCulled={false} />
        ))}
      </group>
      {layer === "back" && <mesh ref={whole} geometry={intact} material={wholeMaterial} visible={false} />}
    </>
  );
}

/** Test hook (scripts/shot/works-choreo.mjs --frames): window.__worksGpu, when a run sets it to []. */
type GpuSample = { layer: ShardLayer; gpu: number; cpu: number };
type TimerExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

/**
 * Renders the layer (R3F's own render, taken over at priority 1 so it can
 * be timed): with window.__worksGpu set, each frame's CPU time and, where
 * EXT_disjoint_timer_query_webgl2 is there, its GPU time are pushed to it.
 */
function Render({ layer }: { layer: ShardLayer }) {
  const pending = useRef<{ q: WebGLQuery; cpu: number }[]>([]);
  useFrame((state) => {
    const out = (window as unknown as { __worksGpu?: GpuSample[] }).__worksGpu;
    if (!out) {
      state.gl.render(state.scene, state.camera);
      return;
    }
    const ctx = state.gl.getContext() as WebGL2RenderingContext;
    const ext = ctx.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null;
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
    const t0 = performance.now();
    state.gl.render(state.scene, state.camera);
    const cpu = performance.now() - t0;
    if (q && ext) {
      ctx.endQuery(ext.TIME_ELAPSED_EXT);
      pending.current.push({ q, cpu });
    } else {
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
      <Canvas
        dpr={[1, 1.5]}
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
