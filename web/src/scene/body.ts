// The tailor's mannequin, built in code, and the body grid every garment is cut from.
// Units are metres, +Z is the front, feet stand at y = 0, "left" is the wearer's left (+X).
// The figure that is seen is a human mesh fitted to this body (body-mesh.ts, docs/CONTRACTS.md, "3D"); the
// one built here stands in when that file cannot be loaded.
import { BufferAttribute, BufferGeometry } from "three";
import { PI, TAU, add, addm, clamp, lerp, mix, mul, norm, smoothstep, sub, cross, dot, type V3 } from "./templates/math";
import {
  cone, ellipsoid, gradient, loft, sampleStations, segmentFrame, surfaceNets, union, upright,
  type Sdf, type Station,
} from "./templates/sdf";

export type Seg = "torso" | "armL" | "armR" | "legL" | "legR";
export const SEGS: readonly Seg[] = ["torso", "armL", "armR", "legL", "legR"];
/** Which way a segment's side lies: +1 wearer's left, -1 right. */
export const sideOf = (seg: Seg) => (seg === "armR" || seg === "legR" ? -1 : 1);

/** Landmark sizes of the figure, in metres. */
export const BODY = {
  height: 1.85,
  crotchY: 0.855,
  hipY: 0.955,
  waistY: 1.12,
  chestY: 1.33,
  armpitY: 1.335,
  shoulderY: 1.49,
  neckBaseY: 1.545,
  chinY: 1.628,
  kneeY: 0.5,
  ankleY: 0.085,
} as const;

export const ARM = {
  shoulder: [0.182, 1.45, -0.016] as V3,
  elbow: [0.248, 1.123, -0.022] as V3,
  wrist: [0.31, 0.867, 0.014] as V3,
};
const LEG = {
  hip: [0.092, 0.95, -0.008] as V3,
  knee: [0.100, 0.5, -0.006] as V3,
  ankle: [0.108, 0.085, -0.026] as V3,
};

const mirror = (p: V3, s: number): V3 => [p[0] * s, p[1], p[2]];

// ---------------------------------------------------------------------------------------------- torso

// y, half-width, front depth, back depth, 0, centre z, superellipse exponent
const TORSO: Station[] = [
  [0.838, 0.07, 0.05, 0.06, 0, -0.006, 2],
  [0.865, 0.132, 0.082, 0.094, 0, -0.008, 2.2],
  [0.915, 0.166, 0.099, 0.114, 0, -0.007, 2.3],
  [0.965, 0.171, 0.102, 0.106, 0, -0.005, 2.4],
  [1.03, 0.163, 0.102, 0.102, 0, -0.002, 2.4],
  [1.12, 0.156, 0.102, 0.099, 0, 0.0, 2.4],
  [1.20, 0.163, 0.106, 0.101, 0, 0.0, 2.45],
  [1.27, 0.173, 0.111, 0.108, 0, -0.002, 2.5],
  [1.335, 0.178, 0.113, 0.110, 0, -0.005, 2.55],
  [1.40, 0.184, 0.108, 0.108, 0, -0.01, 2.55],
  [1.452, 0.182, 0.096, 0.101, 0, -0.016, 2.4],
  [1.487, 0.158, 0.077, 0.088, 0, -0.021, 2.2],
  [1.515, 0.115, 0.064, 0.078, 0, -0.023, 2.1],
  [1.542, 0.08, 0.056, 0.067, 0, -0.023, 2.1],
  [1.562, 0.055, 0.048, 0.058, 0, -0.021, 2],
  [1.572, 0.040, 0.032, 0.040, 0, -0.02, 2],
];
const torsoTable = sampleStations(TORSO);
/** Depth of the torso's centre line at a height. */
export const torsoZ = (y: number) => torsoTable.at(clamp(y, 0.838, 1.572), 4);

const NECK_A: V3 = [0, 1.49, -0.026];
const NECK_B: V3 = [0, 1.69, 0.004];
const neckFrame = segmentFrame(NECK_A, NECK_B);
// Slim and nearly straight above its root, so that the jaw has something to stand out from.
const NECK: Station[] = [
  [0, 0.069, 0.058, 0.066, 0, 0, 2],
  [0.055, 0.059, 0.056, 0.061, 0, 0, 2],
  [0.11, 0.0535, 0.0535, 0.057, 0, 0, 2],
  [0.2, 0.052, 0.052, 0.056, 0, 0, 2],
];
const neckTable = sampleStations(NECK);
/** The neck's cross section at a height: centre depth, half-width, front and back depth. */
export function neckAt(y: number): { z: number; a: number; bf: number; bb: number } {
  const t = clamp((y - NECK_A[1]) / neckFrame.t[1], 0, 0.2);
  return { z: NECK_A[2] + neckFrame.t[2] * t, a: neckTable.at(t, 0), bf: neckTable.at(t, 1), bb: neckTable.at(t, 2) };
}

const both = (f: (s: number) => Sdf, k: number): [Sdf, number][] => [[f(1), k], [f(-1), k]];

/** Torso, neck and the muscles that shape it: no head, arms or legs. */
function torsoSdf(): Sdf {
  return union([
    [loft(upright, TORSO), 0],
    [loft(neckFrame, NECK), 0.03],
    // Trapezius: the slope from the neck to the shoulder.
    ...both((s) => cone([s * 0.028, 1.535, -0.032], [s * 0.15, 1.462, -0.024], 0.021, 0.025), 0.036),
    // Deltoid root: carries the shoulder out to the arm.
    ...both((s) => ellipsoid([s * 0.166, 1.43, -0.018], [0.04, 0.048, 0.05]), 0.03),
    // A form, not a physique: a smooth union swells wherever two surfaces run close, so these stay inside
    // the loft and blend narrowly.
    ...both((s) => ellipsoid([s * 0.074, 1.375, 0.056], [0.092, 0.085, 0.048]), 0.028), // chest
    ...both((s) => ellipsoid([s * 0.076, 1.35, -0.074], [0.076, 0.11, 0.032]), 0.025), // shoulder blades
    ...both((s) => ellipsoid([s * 0.068, 0.945, -0.05], [0.08, 0.092, 0.054]), 0.02), // seat
  ]);
}

/**
 * A display mannequin's abstract head: cranium, a jaw that comes to a chin, and the faintest ridge of a
 * nose. Planes to catch the light, and no features to read as a face.
 */
function headSdf(): Sdf {
  return union([
    [ellipsoid([0, 1.751, -0.01], [0.077, 0.099, 0.097]), 0],
    // The face, flatter than the cranium, and the jaw running back from the chin to below the ears. All
    // blended widely: any sharper, and the small forms read as lumps and a notched chin in profile.
    [ellipsoid([0, 1.716, 0.022], [0.06, 0.074, 0.064]), 0.052],
    [cone([0, 1.668, 0.052], [0.041, 1.695, 0.0], 0.017, 0.019), 0.048],
    [cone([0, 1.668, 0.052], [-0.041, 1.695, 0.0], 0.017, 0.019), 0.048],
    // The faintest ridge where a nose would be.
    [cone([0, 1.748, 0.075], [0, 1.722, 0.082], 0.0062, 0.0055), 0.038],
  ]);
}

// ---------------------------------------------------------------------------------------------- limbs

export const ARM_UPPER = Math.hypot(...sub(ARM.elbow, ARM.shoulder));
export const ARM_FORE = Math.hypot(...sub(ARM.wrist, ARM.elbow));
/** Arc length from the shoulder joint to the wrist. */
export const ARM_LENGTH = ARM_UPPER + ARM_FORE;

/** `handed`: the forearm stops short of the wrist, where the hand's own finer mesh carries it on. */
function armSdf(side: number, handed = false): Sdf {
  const S = mirror(ARM.shoulder, side), E = mirror(ARM.elbow, side), W = mirror(ARM.wrist, side);
  const upper: Station[] = [
    [-0.022, 0.02, 0.026, 0.026, 0, 0, 2],
    [0.005, 0.038, 0.049, 0.049, 0, 0, 2],
    [0.07, 0.048, 0.06, 0.058, 0, 0, 2.1],
    [0.17, 0.045, 0.057, 0.054, 0, 0, 2.1],
    [0.265, 0.044, 0.048, 0.047, 0, 0, 2],
    [ARM_UPPER, 0.0405, 0.0415, 0.0445, 0, 0, 2],
    [ARM_UPPER + 0.02, 0.033, 0.034, 0.035, 0, 0, 2],
  ];
  const fore: Station[] = [
    [-0.02, 0.033, 0.034, 0.036, 0, 0, 2],
    [0.0, 0.0405, 0.0415, 0.0445, 0, 0, 2],
    [0.065, 0.0425, 0.049, 0.046, 0, 0, 2.1],
    [0.15, 0.034, 0.043, 0.039, 0, 0, 2.1],
    [0.23, 0.023, 0.031, 0.030, 0, 0, 2.2],
    [ARM_FORE - 0.004, 0.0212, 0.030, 0.030, 0, 0, 2.3],
    [ARM_FORE + 0.008, 0.015, 0.022, 0.022, 0, 0, 2],
  ];
  if (handed) fore.splice(-3, 3, [0.215, 0.0257, 0.0334, 0.0322, 0, 0, 2.15], [ARM_FORE - 0.028, 0.0222, 0.0303, 0.0298, 0, 0, 2.25]);
  return union([
    [loft(segmentFrame(S, E), upper), 0],
    // Barely blended: a wide blend of two equal ends swells into a ball at the elbow.
    [loft(segmentFrame(E, W), fore), 0.003],
    [ellipsoid([side * 0.183, 1.418, -0.016], [0.042, 0.072, 0.056]), 0.022],
  ]);
}

/** Where the leg's centre line is at a height. */
export function legAxis(side: number, y: number): V3 {
  const [a, b] = y > LEG.knee[1] ? [LEG.knee, LEG.hip] : [LEG.ankle, LEG.knee];
  const t = (y - a[1]) / (b[1] - a[1]);
  return [side * lerp(a[0], b[0], clamp(t, -0.3, 1.1)), y, lerp(a[2], b[2], clamp(t, -0.3, 1.1))];
}

function legSdf(side: number): Sdf {
  // y, half-width, front depth, back depth
  const rows: [number, number, number, number, number?][] = [
    [0.04, 0.031, 0.033, 0.040],
    [0.085, 0.033, 0.033, 0.040],
    [0.15, 0.033, 0.033, 0.037],
    [0.25, 0.043, 0.041, 0.051, -0.001],
    [0.355, 0.053, 0.048, 0.063, -0.002],
    [0.44, 0.050, 0.049, 0.055],
    [0.50, 0.052, 0.059, 0.049],
    [0.565, 0.055, 0.061, 0.053],
    [0.68, 0.070, 0.076, 0.069, 0.002],
    [0.79, 0.082, 0.087, 0.086],
    [0.87, 0.084, 0.088, 0.091],
    [0.93, 0.074, 0.075, 0.080],
    [0.965, 0.04, 0.04, 0.05],
  ];
  const st: Station[] = rows.map(([y, a, bf, bb, dz]) => {
    const c = legAxis(side, y);
    return [y, a, bf, bb, c[0], c[2] + (dz ?? 0), 2.15];
  });
  return loft(upright, st);
}

function footSdf(side: number): Sdf {
  const yaw = side * 0.105;
  const frame = {
    o: [side * LEG.ankle[0], 0, LEG.ankle[2]] as V3,
    t: [Math.sin(yaw), 0, Math.cos(yaw)] as V3,
    u: [Math.cos(yaw), 0, -Math.sin(yaw)] as V3,
    v: [0, 1, 0] as V3,
  };
  // along the foot, half-width, up from centre, down from centre, 0, centre height
  const st: Station[] = [
    [-0.068, 0.008, 0.012, 0.012, 0, 0.032, 2],
    [-0.062, 0.024, 0.034, 0.028, 0, 0.034, 2.2],
    [-0.045, 0.035, 0.052, 0.042, 0, 0.043, 2.3],
    [0.0, 0.038, 0.058, 0.046, 0, 0.047, 2.3],
    [0.05, 0.042, 0.038, 0.036, 0, 0.037, 2.4],
    [0.11, 0.049, 0.023, 0.026, 0, 0.027, 2.5],
    [0.15, 0.045, 0.017, 0.019, 0, 0.020, 2.5],
    [0.178, 0.026, 0.010, 0.011, 0, 0.014, 2.2],
  ];
  return loft(frame, st);
}

/** A relaxed hand hanging by the side, palm toward the thigh, thumb forward. */
export function handSdf(side: number): Sdf {
  const W = mirror(ARM.wrist, side);
  const t = norm([side * 0.07, -1, 0.05]);
  const palmFrame = segmentFrame(W, add(W, t));
  const X = (dx: number) => dx * -side; // toward the thigh
  const P = (down: number, x: number, z: number): V3 => add(addm(W, t, down), [X(x), 0, z]);
  const parts: [Sdf, number][] = [
    // The end of the forearm again: it starts just inside the body's and comes out through it. Both are
    // shaded from the same field there, so where the two meshes cross cannot be seen.
    [loft(segmentFrame(mirror(ARM.elbow, side), W), [
      [0.175, 0.0276, 0.0362, 0.0336, 0, 0, 2.1],
      [0.222, 0.0252, 0.0332, 0.0321, 0, 0, 2.15],
      [ARM_FORE - 0.028, 0.0228, 0.031, 0.0305, 0, 0, 2.25],
      [ARM_FORE - 0.004, 0.0219, 0.0307, 0.0307, 0, 0, 2.3],
      [ARM_FORE + 0.006, 0.0195, 0.0285, 0.0285, 0, 0, 2.3],
    ]), 0],
    [loft(palmFrame, [
      [-0.006, 0.0185, 0.028, 0.028, 0, 0, 2.3],
      [0.018, 0.019, 0.035, 0.032, 0, 0, 2.5],
      [0.05, 0.0172, 0.042, 0.037, 0, 0, 2.7],
      [0.082, 0.013, 0.0415, 0.036, 0, 0, 2.7],
      [0.095, 0.0085, 0.034, 0.031, 0, 0, 2.4],
    ]), 0.014],
  ];
  // Thumb: two joints and the muscle at its root, lying easily beside the forefinger.
  const th0 = P(0.02, 0.005, 0.02), th1 = P(0.058, 0.011, 0.044), th2 = P(0.096, 0.017, 0.048);
  parts.push([cone(th0, th1, 0.0158, 0.0116), 0.014], [cone(th1, th2, 0.0112, 0.0085), 0.006]);
  const fingers: [number, number, number][] = [
    [0.0285, 0.93, 0.0108], [0.0094, 1.0, 0.0108], [-0.0098, 0.95, 0.0104], [-0.0282, 0.8, 0.0095],
  ];
  for (const [z, scale, r] of fingers) {
    const a = P(0.082, 0.001, z);
    const b = P(0.082 + 0.042 * scale, 0.006, z * 1.02);
    const c = P(0.082 + 0.077 * scale, 0.019, z * 1.01);
    parts.push([cone(a, b, r * 1.04, r * 0.92), 0.0045], [cone(b, c, r * 0.92, r * 0.74), 0.004]);
  }
  return union(parts);
}

// ---------------------------------------------------------------------------------------- the figure

interface Parts {
  torso: Sdf; head: Sdf; armL: Sdf; armR: Sdf; legL: Sdf; legR: Sdf; footL: Sdf; footR: Sdf;
  /** Everything but the head and hands, which are meshed on their own. */
  figure: Sdf;
  all: Sdf;
}
let parts: Parts | undefined;
export function bodyParts(): Parts {
  if (parts) return parts;
  const torso = torsoSdf(), head = headSdf(), armL = armSdf(1), armR = armSdf(-1);
  const legL = legSdf(1), legR = legSdf(-1), footL = footSdf(1), footR = footSdf(-1);
  const figure = union([
    [torso, 0],
    [union([[legL, 0], [footL, 0.02]]), 0.022], [union([[legR, 0], [footR, 0.02]]), 0.022],
    [armSdf(1, true), 0.011], [armSdf(-1, true), 0.011],
  ]);
  const all = union([[figure, 0], [head, 0.01], [armL, 0.011], [armR, 0.011]]);
  parts = { torso, head, armL, armR, legL, legR, footL, footR, figure, all };
  return parts;
}

// ------------------------------------------------------------------------------------ segment coords

/** Above this height the torso's rays tilt upward, so that they still meet the top of the shoulder. */
export const Y0 = 1.385;
/** Radians of tilt per metre of the torso coordinate above Y0. */
const TILT = 6.6;

export const SEG_RANGE: Record<Seg, readonly [number, number]> = {
  torso: [0.44, 1.615],
  armL: [-0.04, 0.66],
  armR: [-0.04, 0.66],
  legL: [0.02, 0.92],
  legR: [0.02, 0.92],
};

const T1 = norm(sub(ARM.elbow, ARM.shoulder)), T2 = norm(sub(ARM.wrist, ARM.elbow));

export interface ArmFrame { o: V3; t: V3; u: V3; v: V3 }
export function armFrame(side: number, s: number): ArmFrame {
  const o = s <= ARM_UPPER
    ? addm(mirror(ARM.shoulder, side), mirror(T1, side), s)
    : addm(mirror(ARM.elbow, side), mirror(T2, side), s - ARM_UPPER);
  const t = norm(mix(mirror(T1, side), mirror(T2, side), smoothstep(ARM_UPPER - 0.07, ARM_UPPER + 0.07, s)));
  const k = t[2];
  const v = norm([-t[0] * k, -t[1] * k, 1 - t[2] * k]);
  let u = norm(cross(v, t));
  if (u[0] < 0) u = mul(u, -1);
  return { o, t, u, v };
}

/** The ray of a segment at coordinate m (height, or arc length down the arm) and angle th (0 = front). */
export function segRay(seg: Seg, m: number, th: number): { o: V3; d: V3 } {
  const s = Math.sin(th), c = Math.cos(th);
  if (seg === "torso") {
    if (m <= Y0) return { o: [0, m, torsoZ(m)], d: [s, 0, c] };
    const phi = Math.min(1.45, (m - Y0) * TILT), cp = Math.cos(phi);
    return { o: [0, Y0, torsoZ(Y0)], d: [s * cp, Math.sin(phi), c * cp] };
  }
  if (seg === "armL" || seg === "armR") {
    const f = armFrame(sideOf(seg), m);
    return { o: f.o, d: [f.u[0] * s + f.v[0] * c, f.u[1] * s + f.v[1] * c, f.u[2] * s + f.v[2] * c] };
  }
  return { o: legAxis(sideOf(seg), m), d: [s, 0, c] };
}

export function segPoint(seg: Seg, m: number, th: number, r: number): V3 {
  const { o, d } = segRay(seg, m, th);
  return addm(o, d, r);
}

/** The reverse of `segPoint`: segment coordinates and radius of a point. */
export function segCoords(seg: Seg, p: V3): { m: number; th: number; r: number } {
  if (seg === "torso") {
    if (p[1] <= Y0) {
      const z = p[2] - torsoZ(p[1]);
      return { m: p[1], th: Math.atan2(p[0], z), r: Math.hypot(p[0], z) };
    }
    const q: V3 = [p[0], p[1] - Y0, p[2] - torsoZ(Y0)];
    const h = Math.hypot(q[0], q[2]);
    return { m: Y0 + Math.atan2(q[1], h) / TILT, th: Math.atan2(q[0], q[2]), r: Math.hypot(h, q[1]) };
  }
  if (seg === "armL" || seg === "armR") {
    const side = sideOf(seg);
    const s1 = dot(sub(p, mirror(ARM.shoulder, side)), mirror(T1, side));
    const s2 = ARM_UPPER + dot(sub(p, mirror(ARM.elbow, side)), mirror(T2, side));
    let s = s1 <= ARM_UPPER ? s1 : Math.max(ARM_UPPER, s2);
    for (let i = 0; i < 2; i++) {
      const f = armFrame(side, s);
      s += dot(sub(p, f.o), f.t);
    }
    const f = armFrame(side, s), q = sub(p, f.o);
    const x = dot(q, f.u), z = dot(q, f.v);
    return { m: s, th: Math.atan2(x, z), r: Math.hypot(x, z) };
  }
  const o = legAxis(sideOf(seg), p[1]);
  return { m: p[1], th: Math.atan2(p[0] - o[0], p[2] - o[2]), r: Math.hypot(p[0] - o[0], p[2] - o[2]) };
}

// ------------------------------------------------------------------------------------------ the grid

/** Radii of one segment on a fixed (m, angle) grid. Column 0 is the back (angle -PI). */
export class RadiusGrid {
  readonly data: Float32Array;
  constructor(readonly seg: Seg, readonly rows: number, readonly cols: number, data?: Float32Array) {
    this.data = data ?? new Float32Array(rows * cols);
  }
  get lo() { return SEG_RANGE[this.seg][0]; }
  get hi() { return SEG_RANGE[this.seg][1]; }
  m(i: number) { return this.lo + ((this.hi - this.lo) * i) / (this.rows - 1); }
  th(j: number) { return -PI + (TAU * j) / this.cols; }
  clone() { return new RadiusGrid(this.seg, this.rows, this.cols, this.data.slice()); }
  /** Bilinear lookup, periodic in the angle. */
  get(m: number, th: number): number {
    const fi = clamp((m - this.lo) / (this.hi - this.lo), 0, 1) * (this.rows - 1);
    let fj = ((th + PI) / TAU) * this.cols;
    fj -= Math.floor(fj / this.cols) * this.cols;
    const i = Math.min(this.rows - 2, Math.floor(fi)), j = Math.floor(fj) % this.cols, j1 = (j + 1) % this.cols;
    const a = fi - i, b = fj - Math.floor(fj);
    const d = this.data, r0 = i * this.cols, r1 = r0 + this.cols;
    return (d[r0 + j]! * (1 - b) + d[r0 + j1]! * b) * (1 - a) + (d[r1 + j]! * (1 - b) + d[r1 + j1]! * b) * a;
  }
}

export type Grids = Record<Seg, RadiusGrid>;
export interface BodyGrid {
  /** Where the ray from the segment's axis leaves the body. */
  body: Grids;
  /** The same, with each cross section made convex: cloth does not sink into hollows. */
  hull: Grids;
}

const GRID_SIZE: Record<Seg, [number, number]> = {
  torso: [119, 96], armL: [71, 48], armR: [71, 48], legL: [91, 48], legR: [91, 48],
};

function march(f: Sdf, o: V3, d: V3): number {
  let t = 0, prev = 0;
  if (f.d(o[0], o[1], o[2]) > 0) return 0;
  for (let i = 0; i < 200 && t < 0.6; i++) {
    const v = f.d(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
    if (v > 0) break;
    prev = t;
    t += Math.max(-v * 0.8, 0.004);
  }
  let lo = prev, hi = t;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    if (f.d(o[0] + d[0] * mid, o[1] + d[1] * mid, o[2] + d[2] * mid) > 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Ray radii of the convex hull of one ring of (angle, radius) samples. */
export function hullRing(r: Float32Array, start: number, cols: number): void {
  const pts: [number, number][] = [];
  for (let j = 0; j < cols; j++) {
    const th = -PI + (TAU * j) / cols;
    pts.push([Math.sin(th) * r[start + j]!, Math.cos(th) * r[start + j]!]);
  }
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(sorted), ...half([...sorted].reverse())];
  if (hull.length < 3) return;
  for (let j = 0; j < cols; j++) {
    const th = -PI + (TAU * j) / cols, dx = Math.sin(th), dz = Math.cos(th);
    for (let e = 0; e < hull.length; e++) {
      const a = hull[e]!, b = hull[(e + 1) % hull.length]!;
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const det = ex * dz - ez * dx;
      if (Math.abs(det) < 1e-12) continue;
      const u = (a[1] * dx - a[0] * dz) / det;
      const t = (ex * a[1] - ez * a[0]) / det;
      if (u >= -1e-6 && u <= 1 + 1e-6 && t > 0) {
        r[start + j] = Math.max(r[start + j]!, t);
        break;
      }
    }
  }
}

let grid: BodyGrid | undefined;
export function bodyGrid(): BodyGrid {
  if (grid) return grid;
  const p = bodyParts();
  const source: Record<Seg, Sdf> = { torso: p.torso, armL: p.armL, armR: p.armR, legL: p.legL, legR: p.legR };
  const body = {} as Grids, hull = {} as Grids;
  for (const seg of SEGS) {
    const [rows, cols] = GRID_SIZE[seg];
    const g = new RadiusGrid(seg, rows, cols);
    for (let i = 0; i < rows; i++) {
      const m = g.m(i);
      for (let j = 0; j < cols; j++) {
        const th = g.th(j);
        const { o, d } = segRay(seg, m, th);
        let r = march(source[seg], o, d);
        if (seg === "torso" && m < 0.95) {
          // Below the hips the "torso" is the outline around both thighs: what a coat falls over.
          const leg = legAxis(1, m);
          const thigh = p.legL;
          const a = leg[0] + march(thigh, [leg[0], m, leg[2]], [1, 0, 0]);
          const bf = march(thigh, [leg[0], m, leg[2]], [0, 0, 1]) + leg[2] - torsoZ(m);
          const bb = march(thigh, [leg[0], m, leg[2]], [0, 0, -1]) - leg[2] + torsoZ(m);
          const b = d[2] > 0 ? bf : bb;
          const e = 1 / Math.pow(Math.pow(Math.abs(d[0]) / a, 2.4) + Math.pow(Math.abs(d[2]) / b, 2.4), 1 / 2.4);
          r = Math.max(r, lerp(e, r, smoothstep(0.88, 0.95, m)));
        }
        g.data[i * cols + j] = r;
      }
    }
    const h = g.clone();
    for (let i = 0; i < rows; i++) if (seg !== "torso" || g.m(i) <= Y0 + 0.02) hullRing(h.data, i * cols, cols);
    body[seg] = g;
    hull[seg] = h;
  }
  grid = { body, hull };
  return grid;
}

// -------------------------------------------------------------------------------------- the mannequin

/** Segment codes on body vertices: index into SEGS, or FOOT, or NONE for head and hands. */
export const FOOT = 5;
export const NONE = -1;

export interface Mannequin {
  geometry: BufferGeometry;
  /** Per vertex: segment code, coordinate along it and angle. */
  seg: Int8Array;
  m: Float32Array;
  th: Float32Array;
}

/** Surface net meshes come out with a consistent winding; make it counter-clockwise seen from outside. */
function outward(positions: number[], indices: number[]) {
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    volume +=
      positions[a]! * (positions[b + 1]! * positions[c + 2]! - positions[b + 2]! * positions[c + 1]!) +
      positions[a + 1]! * (positions[b + 2]! * positions[c]! - positions[b]! * positions[c + 2]!) +
      positions[a + 2]! * (positions[b]! * positions[c + 1]! - positions[b + 1]! * positions[c]!);
  }
  if (volume < 0) for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2]!, indices[i + 1]!];
}

/** Taubin smoothing: takes out the mesher's ripples without shrinking the figure. */
function relax(p: number[], index: number[], passes: number) {
  const n = p.length / 3;
  const sum = new Float64Array(n * 3), count = new Uint16Array(n);
  for (let pass = 0; pass < passes * 2; pass++) {
    const f = pass % 2 ? -0.53 : 0.5;
    sum.fill(0);
    count.fill(0);
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = index[i + k]!, b = index[i + ((k + 1) % 3)]!;
      for (let c = 0; c < 3; c++) {
        sum[a * 3 + c] = sum[a * 3 + c]! + p[b * 3 + c]!;
        sum[b * 3 + c] = sum[b * 3 + c]! + p[a * 3 + c]!;
      }
      count[a] = count[a]! + 1;
      count[b] = count[b]! + 1;
    }
    for (let i = 0; i < n * 3; i++) p[i] = p[i]! + f * (sum[i]! / (count[(i / 3) | 0] || 1) - p[i]!);
  }
}

function smoothNormals(p: number[], index: number[]): Float32Array {
  const n = new Float32Array(p.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]! * 3, b = index[i + 1]! * 3, c = index[i + 2]! * 3;
    const f = cross([p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!], [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]);
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) n[q + k] = n[q + k]! + f[k]!;
  }
  const unit = (a: Float32Array) => {
    for (let i = 0; i < a.length; i += 3) a.set(norm([a[i]!, a[i + 1]!, a[i + 2]!]), i);
    return a;
  };
  // Two rounds of averaging with the neighbours hide the last of the mesher's ripples.
  let out = unit(n);
  for (let pass = 0; pass < 2; pass++) {
    const next = out.slice();
    for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = index[i + k]! * 3, b = index[i + ((k + 1) % 3)]! * 3;
      for (let c = 0; c < 3; c++) {
        next[a + c] = next[a + c]! + out[b + c]! * 0.5;
        next[b + c] = next[b + c]! + out[a + c]! * 0.5;
      }
    }
    out = unit(next);
  }
  return out;
}

let mannequin: Mannequin | undefined;
/**
 * Puts a loaded figure in the code-built one's place. Refused once a figure is in use: outfits already
 * built hold it, and one session shows one body.
 */
export function wearMannequin(made: Mannequin): boolean {
  if (mannequin) return false;
  mannequin = made;
  return true;
}

export function buildMannequin(): Mannequin {
  if (mannequin) return mannequin;
  const p = bodyParts();
  const body = surfaceNets(p.figure, [-0.41, -0.015, -0.175, 0.41, 1.875, 0.215], 0.015);
  outward(body.positions, body.indices);
  relax(body.positions, body.indices, 3);
  const bodyNormals = smoothNormals(body.positions, body.indices);
  const meshes = [{ mesh: body, sdf: p.figure }];
  // Head and hands on a finer net: they are what is looked at. The head meets the neck in a clean jaw line.
  for (const [part, cell] of [[p.head, 0.0105], [handSdf(1), 0.0061], [handSdf(-1), 0.0061]] as const) {
    const b = part.box;
    const mesh = surfaceNets(part, [b[0] - 0.032, b[1] - 0.032, b[2] - 0.032, b[3] + 0.032, b[4] + 0.032, b[5] + 0.032], cell);
    outward(mesh.positions, mesh.indices);
    meshes.push({ mesh, sdf: part });
  }
  const count = meshes.reduce((n, x) => n + x.mesh.positions.length / 3, 0);
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3);
  const seg = new Int8Array(count).fill(NONE), mm = new Float32Array(count), th = new Float32Array(count);
  const index: number[] = [];
  const wrist = new Map<number, 0 | 1>();
  let at = 0;
  meshes.forEach(({ mesh, sdf }, part) => {
    const n = mesh.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const v: V3 = [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!];
      position.set(v, (at + i) * 3);
      if (part !== 0) normal.set(gradient(sdf, v[0], v[1], v[2], 0.002), (at + i) * 3);
      if (part !== 0) continue;
      const d = [p.torso.d(...v), p.armL.d(...v), p.armR.d(...v), p.legL.d(...v), p.legR.d(...v),
        Math.min(p.footL.d(...v), p.footR.d(...v))];
      let best = 0;
      for (let k = 1; k < d.length; k++) if (d[k]! < d[best]!) best = k;
      seg[at + i] = best;
      // The lower forearm is shaded from the hand's own field, so that the hand joins it unseen.
      if ((best === 1 || best === 2) && segCoords(SEGS[best]!, v).m > ARM_UPPER + 0.202) wrist.set(at + i, best === 1 ? 0 : 1);
      if (best < 5) {
        const c = segCoords(SEGS[best]!, v);
        mm[at + i] = c.m;
        th[at + i] = c.th;
      } else mm[at + i] = v[1];
    }
    for (const i of mesh.indices) index.push(i + at);
    at += n;
  });
  normal.set(bodyNormals, 0);
  for (const [i, hand] of wrist) {
    normal.set(gradient(meshes[2 + hand]!.sdf, position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!, 0.004), i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  mannequin = { geometry, seg, m: mm, th };
  return mannequin;
}
