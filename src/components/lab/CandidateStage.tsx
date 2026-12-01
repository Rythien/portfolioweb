"use client";

import { Suspense, useEffect, useMemo, useSyncExternalStore } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { MeshTransmissionMaterial, Text, useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import StudioEnvironment from "@/components/crystal/StudioEnvironment";
import { CRYSTAL_MATERIAL, crystalGlassProps } from "@/components/crystal/crystalMaterial";
import { TARGET_SIZE } from "@/components/crystal/crystalGen";
import { PALETTE } from "@/lib/palette";

/**
 * Hero-crystal candidates, rendered as the hero would show them: WAKE paper,
 * the headline behind at the marquee's size and plane, the studio rig, the
 * hero's camera, the crystal at hero size (its longest side stood upright
 * and scaled to the hero crystal's on-screen height), wearing OUR
 * transmission material with the candidate's measured maps:
 *
 *   map           its albedo as value only (scripts/gen/lab-candidates.mjs):
 *                 dark detail becomes inclusions, light detail clear glass
 *   roughnessMap  its roughness, scaled by ROUGH_SCALE into our glass range
 *                 (raw scan roughness, ~0.6-0.9, frosts transmission to milk)
 *   normalMap     its normal map, as is
 *
 * Everything else is crystalGlassProps("wake"), except the procedural
 * crevice iridescence map, which belongs to the procedural mesh (here:
 * iridescence off). Test-only: /lab/crystals?c=<id>[&ry=<rad>].
 */

export interface Candidate {
  /** Mesh: a Poly Haven scan under public/lab-candidates/<mesh>/. */
  mesh: string;
  /** Maps: public/lab-candidates/<maps>/{value,rough,normal}.jpg. */
  maps: string;
  /** "mesh": the scan's own UVs; "sphere": projected (tileable maps). */
  uv: "mesh" | "sphere";
}

export const CANDIDATES: Record<string, Candidate> = {
  rock_07: { mesh: "rock_07", maps: "rock_07", uv: "mesh" },
  rock_09: { mesh: "rock_09", maps: "rock_09", uv: "mesh" },
  moon_rock_06: { mesh: "moon_rock_06", maps: "moon_rock_06", uv: "mesh" },
  stone_01: { mesh: "stone_01", maps: "stone_01", uv: "mesh" },
  "rock_07+ice002": { mesh: "rock_07", maps: "Ice002", uv: "sphere" },
  "rock_07+onyx006": { mesh: "rock_07", maps: "Onyx006", uv: "sphere" },
};

const ROUGH_SCALE = 0.35;
/** The hero's FBO camera (headlineLayout / marqueeLayout): fov 50 at z 6. */
const CAM_Z = 6;
const FOV = 50;
/** The hero crystal's on-screen height at 1440x900, ~460 px of 900. */
const HERO_SHARE = 460 / 900;
const TEXT_Z = -3;
const LINE = "Designing interfaces that breathe";

function Crystal({ c, ry }: { c: Candidate; ry: number }) {
  const gltf = useGLTF(`/lab-candidates/${c.mesh}/${c.mesh}.gltf`);
  const [value, rough, normal] = useTexture(
    [
      `/lab-candidates/${c.maps}/value.jpg`,
      `/lab-candidates/${c.maps}/rough.jpg`,
      `/lab-candidates/${c.maps}/normal.jpg`,
    ],
    (loaded) => {
      const [v, ...data] = loaded as THREE.Texture[];
      for (const t of loaded as THREE.Texture[]) {
        // glTF convention: no flip (projected UVs do not care); tileable maps repeat
        t.flipY = false;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
      }
      v.colorSpace = THREE.SRGBColorSpace;
      for (const t of data) t.colorSpace = THREE.NoColorSpace;
    },
  );
  const visH = 2 * CAM_Z * Math.tan(((FOV / 2) * Math.PI) / 180);
  const size = visH * HERO_SHARE;

  const { geometry, tris } = useMemo(() => {
    const geos: THREE.BufferGeometry[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) geos.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
    });
    const g = geos[0];
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    // Longest side upright
    if (s.x >= s.y && s.x >= s.z) g.rotateZ(Math.PI / 2);
    else if (s.z >= s.y && s.z >= s.x) g.rotateX(Math.PI / 2);
    g.center();
    g.computeBoundingBox();
    const s2 = g.boundingBox!.getSize(new THREE.Vector3());
    g.scale(size / s2.y, size / s2.y, size / s2.y);
    if (c.uv === "sphere") {
      const pos = g.getAttribute("position");
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const r = Math.hypot(x, y, z) || 1;
        uv[i * 2] = (0.5 + Math.atan2(z, x) / (2 * Math.PI)) * 2;
        uv[i * 2 + 1] = (0.5 + Math.asin(y / r) / Math.PI) * 2;
      }
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    }
    const tris = (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    return { geometry: g, tris };
  }, [gltf, size, c.uv]);

  useEffect(() => {
    (window as unknown as { __candidate?: object }).__candidate = { tris, mesh: c.mesh, maps: c.maps };
  }, [tris, c]);

  const glass = crystalGlassProps("wake", "intact", "full");
  return (
    <mesh geometry={geometry} rotation={[0.12, ry, 0]}>
      <MeshTransmissionMaterial
        {...glass}
        map={value}
        roughness={ROUGH_SCALE}
        roughnessMap={rough}
        normalMap={normal}
        normalScale={new THREE.Vector2(1, 1)}
        iridescence={0}
        iridescenceMap={null}
        thickness={CRYSTAL_MATERIAL.thicknessRatio * TARGET_SIZE * (size / TARGET_SIZE)}
        resolution={CRYSTAL_MATERIAL.resolution.intact}
      />
    </mesh>
  );
}

function Ready() {
  const { gl } = useThree();
  useEffect(() => {
    let n = 0;
    const tick = () => {
      // A few frames after everything suspended has resolved
      if (++n > 20) (window as unknown as { __candidateReady?: boolean }).__candidateReady = true;
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [gl]);
  return null;
}

const noSubscribe = () => () => {};

export default function CandidateStage() {
  // The query, client-side only (the page is prerendered without one)
  const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => null);
  if (search === null) return null;
  const q = new URLSearchParams(search);
  const id = q.get("c") ?? "rock_07";
  const ry = Number(q.get("ry") ?? 0.6);
  const c = CANDIDATES[id];
  if (!c) return <p className="p-10 font-mono">Unknown candidate: {id}</p>;
  const visH = 2 * (CAM_Z - TEXT_Z) * Math.tan(((FOV / 2) * Math.PI) / 180);
  return (
    <div className="fixed inset-0">
      <Canvas camera={{ position: [0, 0, CAM_Z], fov: FOV }} dpr={1} gl={{ antialias: true }}>
        <color attach="background" args={[PALETTE.wake.paper]} />
        <Suspense fallback={null}>
          <StudioEnvironment variant="wake" />
          <Text
            font="/fonts/inter-tight-bold-subset.woff"
            fontSize={visH * 0.22}
            letterSpacing={-0.04}
            color={PALETTE.wake.ink}
            position={[-0.6, 0, TEXT_Z]}
            anchorX="center"
            anchorY="middle"
          >
            {LINE}
          </Text>
          <Crystal c={c} ry={ry} />
          <Ready />
        </Suspense>
      </Canvas>
      <p className="fixed left-6 bottom-6 font-mono text-label text-ink/70">{id}</p>
    </div>
  );
}
