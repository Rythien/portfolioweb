"use client";

import { Environment, Lightformer } from "@react-three/drei";

/**
 * The studio the ice reflects, one structure for WAKE and DREAM (only the
 * tints change). Every panel aims at the crystal (Lightformer's default
 * target is the origin). Wet ice looks wet because it mirrors a HIGH-
 * CONTRAST room: a uniformly pale room (the old rig: mid-grey surround,
 * grey fills, a broad warm key) only made the smooth surface pale and
 * soapy. So:
 *
 * - DARK:   three large near-black panels, behind, left and low front-
 *           right. The wet surface mirrors them as dark bands: the ice's
 *           darks come from here, never from dark material.
 * - STRIP:  one narrow, very bright strip high on the left, raking across
 *           the melted faces: small hard highlights, not a sheen.
 * - EDGE:   a narrow hard strip behind-right, for the line along the right
 *           silhouette (a facet at angle t in from the silhouette reflects
 *           direction (sin 2t, -cos 2t): ~(0.45, -1) lands ~12 deg in).
 * - PIN:    a small, very hot card up front-right: point glints.
 * - FILL:   one soft mid-grey panel up front-left, so the dark side never
 *           goes murky.
 * - BOUNCE: a low neutral card that lifts the underside (it was pale blue:
 *           part of the blue cast).
 *
 * The backlight behind the crystal is not an environment panel: the glass
 * refracts its backdrop render, not the environment, so GlassCrystal draws
 * it in the backdrop pass (BACKLIGHT).
 */
const STRIP = 10;
const EDGE = 3.5;
const PIN = 14;
const FILL = 0.9;
/** Near black, not 0: a pure black panel still has to read as a surface. */
const DARK = "#0a0a0c";

const RIG = {
  wake: {
    surround: "#4a4b50",
    fill: "#9a9ca2",
    strip: "#ffffff",
    edge: "#eef3ff",
    bounce: "#b9bcc2",
    bounceIntensity: 0.9,
  },
  dream: {
    surround: "#2c2842",
    fill: "#8a82b8",
    strip: "#f4f0ff",
    edge: "#e6f0ff",
    bounce: "#b8b4d8",
    bounceIntensity: 0.12,
  },
} as const;

export default function StudioEnvironment({ variant }: { variant: "wake" | "dream" }) {
  const c = RIG[variant];
  return (
    <Environment background={false} resolution={512}>
      <color attach="background" args={[c.surround]} />
      {/* DARK: large near-black panels behind, left and low front-right */}
      <Lightformer form="rect" intensity={1} position={[0, 0.5, -6]} scale={[12, 9, 1]} color={DARK} />
      <Lightformer form="rect" intensity={1} position={[-6.5, 0, 0.5]} scale={[6, 10, 1]} color={DARK} />
      <Lightformer form="rect" intensity={1} position={[6, -1.5, 2]} scale={[5, 7, 1]} color={DARK} />
      {/* FILL: one soft mid-grey panel, up front-left */}
      <Lightformer form="rect" intensity={FILL} position={[-3, 5, 4]} scale={[8, 5, 1]} color={c.fill} />
      {/* STRIP: narrow and very bright, high on the left, raking across the faces */}
      <Lightformer form="rect" intensity={STRIP} position={[-4, 3.5, 2.5]} scale={[0.3, 7, 1]} color={c.strip} />
      {/* EDGE: narrow strip behind-right, for the right silhouette line. In
          front of the back panel (z -6) so it is not hidden by it */}
      <Lightformer form="rect" intensity={EDGE} position={[2.4, 0.4, -5.2]} scale={[0.3, 9, 1]} color={c.edge} />
      {/* PIN: small and hot, up front-right: point glints */}
      <Lightformer form="rect" intensity={PIN} position={[2.6, 3.4, 4.2]} scale={[0.35, 0.35, 1]} color={c.edge} />
      {/* BOUNCE: low neutral card */}
      <Lightformer form="rect" intensity={c.bounceIntensity} position={[0, -4, 0.4]} scale={[9, 5, 1]} color={c.bounce} />
    </Environment>
  );
}
