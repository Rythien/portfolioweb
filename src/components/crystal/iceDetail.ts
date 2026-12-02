import * as THREE from "three";
import { mulberry32 } from "./crystalGen";

/**
 * What makes the crystal read as melting ice rather than glass, besides
 * the material (crystalMaterial) and the melt geometry (crystalGen): the
 * structure inside it and the water on and under it. Built once from the
 * intact mesh, in its object space, so it turns with the crystal.
 *
 * - bubbles: trapped air, small white spheres in clusters and rising
 *   trails, denser toward the centre, a few large ones
 * - fractures: feathery white crack planes, thin and semi-transparent,
 *   at varied angles, kept inside the body (white, never dark)
 * - beads: drops of water hanging at the lower silhouette
 * - caustic: the small bright patch of light focused through the ice
 *   onto the page below it (a texture; GlassCrystal places it)
 *
 * Bubbles and fractures are siblings of the glass (never children), so the
 * glass's backdrop pass sees them and they show refracted, like the cloud.
 */
export const ICE = {
  /**
   * Air gathers where the ice froze last and where it cracked: streams
   * along the fracture planes and small clusters just under the surface,
   * near the edges; very few in the open body; a handful of large ones.
   * Sizes are tiny by default and wildly varied (log-uniform over `size`,
   * so most are near the small end), object units (largest side ~2.4).
   */
  bubbles: {
    /** Streams per fracture plane, bubbles per stream. */
    streams: [2, 3] as [number, number],
    perStream: [10, 22] as [number, number],
    /** A stream's length, as a share of its plane's radius. */
    streamLength: [0.35, 0.8] as [number, number],
    /** Off-plane jitter of a stream. */
    streamJitter: 0.006,
    /** Clusters just under the surface, and bubbles in each. */
    edgeClusters: 12,
    perEdgeCluster: [3, 7] as [number, number],
    edgeSpread: 0.03,
    /** How far out toward the surface edge clusters sit (share of reach). */
    edgeDepth: [0.82, 0.9] as [number, number],
    /** The open body: a few only. */
    open: 10,
    large: 4,
    /** Log-uniform with a pull to the small end: median ~0.006, a quarter
     * of the old median, the largest of them ~5x that. */
    size: [0.0035, 0.018] as [number, number],
    largeSize: [0.035, 0.06] as [number, number],
    /** Everything but the edge clusters stays within this share of the reach. */
    fill: 0.8,
    /** Over the glass, so partly see-through: they sit inside it. */
    opacity: 0.75,
  },
  fractures: {
    count: 4,
    /** Each plane's centre is at most this far from the middle. */
    offset: 0.5,
    /** Its feathered disc reaches this share of the way to the surface. */
    reach: 0.92,
    opacity: 0.6,
  },
  beads: {
    count: 4,
    /** Candidates: vertices within this band above the lowest point. */
    band: 0.12,
    size: [0.03, 0.05] as [number, number],
    /** Teardrop: taller than wide. */
    stretch: 1.3,
    opacity: 0.45,
  },
} as const;

const TAU = Math.PI * 2;

/** Distance from the centre to the surface along each of N directions. */
function surfaceTable(geo: THREE.BufferGeometry, n = 192) {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const dirs: THREE.Vector3[] = [];
  const dist: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const d = new THREE.Vector3(Math.cos(golden * i) * r, y, Math.sin(golden * i) * r);
    ray.set(new THREE.Vector3(), d);
    const hit = ray.intersectObject(mesh, false)[0];
    dirs.push(d);
    dist.push(hit ? hit.distance : 0.5);
  }
  (mesh.material as THREE.Material).dispose();
  /** The surface distance toward p: the nearest table directions, the least of them. */
  const reachAt = (p: THREE.Vector3) => {
    const u = p.clone().normalize();
    let best = Infinity;
    for (let i = 0; i < n; i++) if (dirs[i].dot(u) > 0.93) best = Math.min(best, dist[i]);
    return Number.isFinite(best) ? best : Math.min(...dist);
  };
  return { reachAt };
}

const randDir = (rng: () => number) => {
  const th = Math.acos(2 * rng() - 1);
  const ph = TAU * rng();
  return new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Standard normal (Box-Muller). */
const gauss = (rng: () => number) => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-6))) * Math.cos(TAU * rng());

export interface IceDetail {
  bubbles: THREE.Matrix4[];
  fractures: { matrix: THREE.Matrix4; texture: number }[];
  beads: THREE.Matrix4[];
}

export function buildIceDetail(geo: THREE.BufferGeometry, seed: number): IceDetail {
  const rng = mulberry32(seed + 7717);
  const { reachAt } = surfaceTable(geo);
  const B = ICE.bubbles;
  const within = (p: THREE.Vector3, share: number) => p.lengthSq() < 1e-8 || p.length() < share * reachAt(p);
  /** Log-uniform: most near the small end, a few much larger. */
  const logSize = (lo: number, hi: number) => lo * Math.pow(hi / lo, Math.pow(rng(), 1.5));

  // ── Fracture planes (first: the bubbles gather along them) ──
  const F = ICE.fractures;
  const fractures: IceDetail["fractures"] = [];
  const planes: { centre: THREE.Vector3; u: THREE.Vector3; w: THREE.Vector3; n: THREE.Vector3; radius: number }[] = [];
  for (let i = 0; i < F.count; i++) {
    const normal = randDir(rng);
    const centre = randDir(rng).multiplyScalar(rng() * F.offset);
    // The disc's radius: how far the surface is, in-plane, from its centre
    const u = new THREE.Vector3().crossVectors(normal, Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const w = new THREE.Vector3().crossVectors(normal, u);
    let reach = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU;
      const dir = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
      // March out to the surface along dir
      let s = 0;
      while (s < 2 && centre.clone().addScaledVector(dir, s + 0.02).length() < reachAt(centre.clone().addScaledVector(dir, s + 0.02))) s += 0.02;
      reach = Math.min(reach, s);
    }
    const radius = Math.max(0.15, reach * F.reach);
    const rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    rot.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rng() * TAU));
    fractures.push({
      matrix: new THREE.Matrix4().compose(centre, rot, new THREE.Vector3(radius * 2, radius * 2, 1)),
      texture: i % 2,
    });
    planes.push({ centre, u, w, n: normal, radius });
  }

  // ── Bubbles ──
  const bubbles: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const add = (p: THREE.Vector3, r: number, share: number = B.fill) => {
    if (within(p, share)) bubbles.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(r, r, r)));
  };
  const jitter = (s: number) => new THREE.Vector3(gauss(rng), gauss(rng), gauss(rng)).multiplyScalar(s);
  // Streams along each crack, in its plane
  for (const pl of planes) {
    const n = Math.round(lerp(B.streams[0], B.streams[1], rng()));
    for (let s = 0; s < n; s++) {
      const a0 = rng() * TAU, r0 = Math.sqrt(rng()) * pl.radius * 0.6;
      const start = pl.centre.clone().addScaledVector(pl.u, Math.cos(a0) * r0).addScaledVector(pl.w, Math.sin(a0) * r0);
      const a = rng() * TAU;
      const dir = pl.u.clone().multiplyScalar(Math.cos(a)).addScaledVector(pl.w, Math.sin(a));
      const len = lerp(B.streamLength[0], B.streamLength[1], rng()) * pl.radius;
      const count = Math.round(lerp(B.perStream[0], B.perStream[1], rng()));
      for (let i = 0; i < count; i++) {
        const k = i / Math.max(1, count - 1);
        // Slightly irregular spacing, hugging the plane
        const p = start.clone().addScaledVector(dir, (k + (rng() - 0.5) * 0.04) * len).add(jitter(B.streamJitter)).addScaledVector(pl.n, gauss(rng) * B.streamJitter * 0.5);
        add(p, logSize(B.size[0], B.size[1]));
      }
    }
  }
  // Small clusters just under the surface, near the edges
  for (let c = 0; c < B.edgeClusters; c++) {
    const d = randDir(rng);
    const centre = d.multiplyScalar(lerp(B.edgeDepth[0], B.edgeDepth[1], rng()) * reachAt(d));
    const count = Math.round(lerp(B.perEdgeCluster[0], B.perEdgeCluster[1], rng()));
    for (let i = 0; i < count; i++) add(centre.clone().add(jitter(B.edgeSpread)), logSize(B.size[0], B.size[1]), B.edgeDepth[1] + 0.02);
  }
  // A few in the open body, and a handful of large ones
  for (let i = 0; i < B.open; i++) {
    const d = randDir(rng);
    add(d.multiplyScalar(rng() * B.fill * reachAt(d)), logSize(B.size[0], B.size[1]));
  }
  for (let i = 0; i < B.large; i++) {
    const d = randDir(rng);
    add(d.multiplyScalar(lerp(0.2, 0.6, rng()) * reachAt(d)), lerp(B.largeSize[0], B.largeSize[1], rng()));
  }

  // ── Beads: at the lowest vertices, spread apart ──
  const D = ICE.beads;
  const pos = geo.getAttribute("position");
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) minY = Math.min(minY, pos.getY(i));
  const low: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    if (pos.getY(i) < minY + D.band) low.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  const picked: THREE.Vector3[] = [];
  if (low.length) picked.push(low.reduce((a, b) => (b.y < a.y ? b : a)));
  while (picked.length < Math.min(D.count, low.length)) {
    let best = low[0];
    let bestD = -1;
    for (const p of low) {
      const d = Math.min(...picked.map((x) => x.distanceToSquared(p)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    picked.push(best);
  }
  const beads = picked.map((p) => {
    const r = lerp(D.size[0], D.size[1], rng());
    // Clinging to the surface point, hanging a little below it: a teardrop
    const at = p.clone().add(new THREE.Vector3(0, -r * 0.2, 0));
    return new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(r, r * D.stretch, r));
  });

  return { bubbles, fractures, beads };
}

/**
 * Air bubbles in ice read by refraction: a dark cool outline (light bent
 * away at the edge), a bright core and one hard glint. White spheres alone
 * vanish against pale ice. Instanced; opacity via the uniform.
 */
export function bubbleMaterial(opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Drawn over the glass (GlassCrystal ICE_OVER)
    depthTest: false,
    uniforms: { opacity: { value: opacity } },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        vN = normalize( normalMatrix * mat3( instanceMatrix ) * normal );
        vV = normalize( -mv.xyz );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float opacity;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec3 n = normalize( vN );
        float facing = abs( dot( n, normalize( vV ) ) );
        float edge = smoothstep( 0.25, 0.75, 1.0 - facing );
        vec3 col = mix( vec3( 1.0 ), vec3( 0.22, 0.3, 0.36 ), edge );
        float glint = pow( max( dot( n, normalize( vec3( -0.45, 0.6, 0.66 ) ) ), 0.0 ), 60.0 );
        col += glint * 1.5;
        gl_FragColor = vec4( col, opacity * mix( 0.55, 1.0, max( edge, glint ) ) );
        #include <colorspace_fragment>
      }`,
  });
}

/** A feathery crack: a spine with fine barbs, fading to nothing at the rim. */
export function featherTexture(seed: number, size = 256): THREE.Texture {
  const rng = mulberry32(seed + 31);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const mid = size / 2;
  g.lineCap = "round";
  // Two or three spines, off-centre and roughly parallel (one crack, not a
  // starburst), each with barbs at a raked angle
  const a0 = rng() * Math.PI;
  const spines = 2 + Math.floor(rng() * 2);
  for (let s = 0; s < spines; s++) {
    const a = a0 + (rng() - 0.5) * 0.5;
    const len = size * (0.28 + rng() * 0.14);
    const dx = Math.cos(a), dy = Math.sin(a);
    // Offset across the spine
    const off = (rng() - 0.5) * size * 0.4;
    const ox = -dy * off, oy = dx * off;
    g.strokeStyle = `rgba(255,255,255,${0.7 + rng() * 0.25})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(mid + ox - dx * len, mid + oy - dy * len);
    g.lineTo(mid + ox + dx * len, mid + oy + dy * len);
    g.stroke();
    for (let i = 0; i < 70; i++) {
      const t = (rng() * 2 - 1) * len;
      const side = rng() < 0.5 ? -1 : 1;
      const rake = (0.5 + rng() * 0.5) * side;
      const bl = (1 - Math.abs(t) / len) * size * (0.05 + rng() * 0.12);
      const bx = Math.cos(a + rake), by = Math.sin(a + rake);
      g.strokeStyle = `rgba(255,255,255,${0.25 + rng() * 0.4})`;
      g.lineWidth = 0.8 + rng() * 1;
      g.beginPath();
      g.moveTo(mid + ox + dx * t, mid + oy + dy * t);
      g.lineTo(mid + ox + dx * t + bx * bl, mid + oy + dy * t + by * bl);
      g.stroke();
    }
  }
  // A faint frosted haze along the crack, and the feathered rim
  const haze = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
  haze.addColorStop(0, "rgba(255,255,255,0.3)");
  haze.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = haze;
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "destination-in";
  const rim = g.createRadialGradient(mid, mid, size * 0.18, mid, mid, mid);
  rim.addColorStop(0, "rgba(0,0,0,1)");
  rim.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = rim;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The focused light under the ice: a hot core and a web of caustic lines. */
export function causticTexture(seed = 3, w = 256, h = 128): THREE.Texture {
  const rng = mulberry32(seed + 501);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const core = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h / 2);
  core.addColorStop(0, "rgba(255,255,255,0.95)");
  core.addColorStop(0.25, "rgba(255,255,255,0.5)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = core;
  g.fillRect(0, 0, w, h);
  // Caustic web: bright looping filaments
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.12 + rng() * 0.25})`;
    g.lineWidth = 0.8 + rng() * 1.4;
    g.beginPath();
    const x0 = w * (0.3 + rng() * 0.4), y0 = h * (0.3 + rng() * 0.4);
    g.moveTo(x0, y0);
    g.bezierCurveTo(
      w * (0.2 + rng() * 0.6), h * (0.2 + rng() * 0.6),
      w * (0.2 + rng() * 0.6), h * (0.2 + rng() * 0.6),
      w * (0.25 + rng() * 0.5), h * (0.25 + rng() * 0.5),
    );
    g.stroke();
  }
  // Elliptical falloff to nothing at the edge
  g.globalCompositeOperation = "destination-in";
  g.save();
  g.scale(1, h / w);
  const fall = g.createRadialGradient(w / 2, w / 2, w * 0.12, w / 2, w / 2, w / 2);
  fall.addColorStop(0, "rgba(0,0,0,1)");
  fall.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = fall;
  g.fillRect(0, 0, w, w);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
