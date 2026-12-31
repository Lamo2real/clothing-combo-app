// Signed distance primitives, smooth unions and a surface-nets mesher. The mannequin, the hands and the
// shoe lasts are all implicit surfaces, so junctions blend and normals come from one field: no seams.
import { clamp, cross, dot, norm, sub, type V3 } from "./math";

export type Box = [number, number, number, number, number, number];

export interface Sdf {
  box: Box;
  d(x: number, y: number, z: number): number;
  /** A copy that only holds what can matter inside `b`. */
  prune?(b: Box): Sdf | null;
}

/** t along the axis, half-width, front depth, back depth, centre offset side, centre offset front, exponent. */
export type Station = readonly [t: number, a: number, bf: number, bb: number, cx: number, cz: number, n: number];

export interface Frame { o: V3; t: V3; u: V3; v: V3 }

const STEP = 0.002;

/** Smooth interpolation of the stations, sampled once into a table. */
export function sampleStations(st: readonly Station[]) {
  const t0 = st[0]![0], t1 = st[st.length - 1]![0];
  const count = Math.max(2, Math.ceil((t1 - t0) / STEP) + 1);
  const data = new Float64Array(count * 6);
  let i = 0;
  for (let k = 0; k < count; k++) {
    const t = t0 + ((t1 - t0) * k) / (count - 1);
    while (i < st.length - 2 && t > st[i + 1]![0]) i++;
    const p0 = st[Math.max(0, i - 1)]!, p1 = st[i]!, p2 = st[i + 1]!, p3 = st[Math.min(st.length - 1, i + 2)]!;
    const h = p2[0] - p1[0];
    const s = clamp((t - p1[0]) / h, 0, 1);
    for (let c = 1; c <= 6; c++) {
      const v1 = p1[c as 1], v2 = p2[c as 1];
      // Catmull-Rom tangents, flattened at local extremes so widths never overshoot.
      const slope = (a: number, b: number, c_: number, ta: number, tc: number) =>
        (b - a) * (c_ - b) <= 0 ? 0 : (c_ - a) / (tc - ta || 1);
      const m1 = i === 0 ? (v2 - v1) / h : slope(p0[c as 1], v1, v2, p0[0], p2[0]);
      const m2 = i === st.length - 2 ? (v2 - v1) / h : slope(v1, v2, p3[c as 1], p1[0], p3[0]);
      const s2 = s * s, s3 = s2 * s;
      data[k * 6 + c - 1] =
        (2 * s3 - 3 * s2 + 1) * v1 + (s3 - 2 * s2 + s) * h * m1 + (-2 * s3 + 3 * s2) * v2 + (s3 - s2) * h * m2;
    }
  }
  return {
    t0, t1,
    /** channel: 0 a, 1 bf, 2 bb, 3 cx, 4 cz, 5 n */
    at(t: number, channel: number): number {
      const f = clamp((t - t0) / (t1 - t0), 0, 1) * (count - 1);
      const k = Math.min(count - 2, Math.floor(f));
      const a = data[k * 6 + channel]!;
      return a + (data[(k + 1) * 6 + channel]! - a) * (f - k);
    },
  };
}

/** Superellipse cross sections swept along a straight axis, with flat (small) end caps. */
export function loft(frame: Frame, stations: readonly Station[]): Sdf {
  const s = sampleStations(stations);
  const { o, t: T, u: U, v: V } = frame;
  const box: Box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const [t, a, bf, bb, cx, cz] of stations) {
    for (const x of [-a, a]) for (const z of [-bb, bf]) {
      for (let c = 0; c < 3; c++) {
        const p = o[c]! + T[c]! * t + U[c]! * (cx + x) + V[c]! * (cz + z);
        box[c] = Math.min(box[c]!, p);
        box[c + 3] = Math.max(box[c + 3]!, p);
      }
    }
  }
  return {
    box,
    d(x, y, z) {
      const px = x - o[0], py = y - o[1], pz = z - o[2];
      const t = px * T[0] + py * T[1] + pz * T[2];
      const X = px * U[0] + py * U[1] + pz * U[2] - s.at(t, 3);
      const Z = px * V[0] + py * V[1] + pz * V[2] - s.at(t, 4);
      const side = Z > 0 ? 1 : 2;
      const a = s.at(t, 0), b = s.at(t, side), n = s.at(t, 5);
      const ax = Math.abs(X), az = Math.abs(Z);
      const k = Math.pow(Math.pow(ax / a, n) + Math.pow(az / b, n), 1 / n);
      let dr = -Math.min(a, b);
      if (k > 1e-6) {
        const rr = Math.hypot(X, Z);
        // Where the section widens or narrows quickly, the radial distance overstates the true one.
        const t2 = t + 0.004 <= s.t1 ? t + 0.004 : t - 0.004;
        const k2 = Math.pow(Math.pow(ax / s.at(t2, 0), n) + Math.pow(az / s.at(t2, side), n), 1 / n);
        const slope = (rr / k2 - rr / k) / (t2 - t);
        dr = (rr * (1 - 1 / k)) / Math.sqrt(1 + Math.min(slope * slope, 9));
      }
      const dt = Math.max(s.t0 - t, t - s.t1);
      return Math.min(Math.max(dr, dt), 0) + Math.hypot(Math.max(dr, 0), Math.max(dt, 0));
    },
  };
}

/** A frame for a segment from `a` to `b`, with v as close to +Z (the front) as possible. */
export function segmentFrame(a: V3, b: V3): Frame {
  const t = norm(sub(b, a));
  const k = dot([0, 0, 1], t);
  const v = norm([-t[0] * k, -t[1] * k, 1 - t[2] * k]);
  let u = norm(cross(v, t));
  if (u[0] < 0) u = [-u[0], -u[1], -u[2]];
  return { o: a, t, u, v };
}

export const upright: Frame = { o: [0, 0, 0], t: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] };

export function ellipsoid(c: V3, r: V3): Sdf {
  return {
    box: [c[0] - r[0], c[1] - r[1], c[2] - r[2], c[0] + r[0], c[1] + r[1], c[2] + r[2]],
    d(x, y, z) {
      const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
      const k0 = Math.hypot(px, py, pz);
      const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
      return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
    },
  };
}

/** Capsule whose radius changes from ra to rb. */
export function cone(a: V3, b: V3, ra: number, rb: number): Sdf {
  const r = Math.max(ra, rb);
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz || 1;
  return {
    box: [
      Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r,
      Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r,
    ],
    d(x, y, z) {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = clamp((px * bx + py * by + pz * bz) / l2, 0, 1);
      return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
    },
  };
}

const touches = (a: Box, b: Box, pad: number) =>
  a[0] - pad <= b[3] && a[3] + pad >= b[0] && a[1] - pad <= b[4] && a[4] + pad >= b[1] &&
  a[2] - pad <= b[5] && a[5] + pad >= b[2];

export const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Smooth union, applied in order. Each part says how widely it blends into what came before. */
export function union(parts: readonly (readonly [Sdf, number])[]): Sdf {
  const box: Box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const [p] of parts) {
    for (let c = 0; c < 3; c++) {
      box[c] = Math.min(box[c]!, p.box[c]!);
      box[c + 3] = Math.max(box[c + 3]!, p.box[c + 3]!);
    }
  }
  const n = parts.length;
  return {
    box,
    d(x, y, z) {
      let d = 1;
      for (let i = 0; i < n; i++) {
        const part = parts[i]!;
        d = smin(d, part[0].d(x, y, z), part[1]);
      }
      return d;
    },
    prune(b) {
      const kept: [Sdf, number][] = [];
      for (const [p, k] of parts) {
        if (!touches(p.box, b, k + 0.02)) continue;
        const q = p.prune ? p.prune(b) : p;
        if (q) kept.push([q, k]);
      }
      return kept.length ? union(kept) : null;
    },
  };
}

export function gradient(f: Sdf, x: number, y: number, z: number, e = 0.0015): V3 {
  // Tetrahedron sampling: four evaluations.
  const a = f.d(x + e, y - e, z - e), b = f.d(x - e, y - e, z + e);
  const c = f.d(x - e, y + e, z - e), d = f.d(x + e, y + e, z + e);
  return norm([a - b - c + d, -a - b + c + d, -a + b - c + d]);
}

export interface SurfaceMesh { positions: number[]; indices: number[] }

/**
 * Surface nets: one vertex per cell the surface crosses, then projected onto the surface.
 * The result is closed when the surface stays inside the box.
 */
export function surfaceNets(f: Sdf, box: Box, h: number): SurfaceMesh {
  const nx = Math.ceil((box[3] - box[0]) / h) + 1;
  const ny = Math.ceil((box[4] - box[1]) / h) + 1;
  const nz = Math.ceil((box[5] - box[2]) / h) + 1;
  const val = new Float32Array(nx * ny * nz).fill(NaN);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const B = 6;
  const local = new Map<number, Sdf | null>();
  const block = (i: number, j: number, k: number): Sdf | null => {
    const key = i + 1000 * (j + 1000 * k);
    let s = local.get(key);
    if (s === undefined) {
      const lo: V3 = [box[0] + i * B * h, box[1] + j * B * h, box[2] + k * B * h];
      const b: Box = [lo[0] - h, lo[1] - h, lo[2] - h, lo[0] + (B + 1) * h, lo[1] + (B + 1) * h, lo[2] + (B + 1) * h];
      s = f.prune ? f.prune(b) : f;
      local.set(key, s);
    }
    return s;
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const s = block((i / B) | 0, (j / B) | 0, (k / B) | 0);
    let d = s ? s.d(box[0] + i * h, box[1] + j * h, box[2] + k * h) : 1;
    if (d === 0) d = 1e-7;
    val[at(i, j, k)] = d;
  }
  const positions: number[] = [];
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  const c = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let q = 0; q < 8; q++) {
      const v = val[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]!;
      c[q] = v;
      if (v < 0) mask |= 1 << q;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [p, q] of edges) {
      if (c[p]! < 0 === c[q]! < 0) continue;
      const t = c[p]! / (c[p]! - c[q]!);
      sx += (p & 1) + ((q & 1) - (p & 1)) * t;
      sy += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t;
      sz += (p >> 2) + ((q >> 2) - (p >> 2)) * t;
      n++;
    }
    cell[at(i, j, k)] = positions.length / 3;
    positions.push(box[0] + (i + sx / n) * h, box[1] + (j + sy / n) * h, box[2] + (k + sz / n) * h);
  }
  const indices: number[] = [];
  const quad = (a: number, b: number, c_: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c_ < 0 || d < 0) return;
    if (flip) indices.push(a, c_, b, a, d, c_);
    else indices.push(a, b, c_, a, c_, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = val[at(i, j, k)]! < 0;
    if (i < nx - 1 && v0 !== val[at(i + 1, j, k)]! < 0)
      quad(cell[at(i, j - 1, k - 1)]!, cell[at(i, j, k - 1)]!, cell[at(i, j, k)]!, cell[at(i, j - 1, k)]!, !v0);
    if (j < ny - 1 && v0 !== val[at(i, j + 1, k)]! < 0)
      quad(cell[at(i - 1, j, k - 1)]!, cell[at(i - 1, j, k)]!, cell[at(i, j, k)]!, cell[at(i, j, k - 1)]!, !v0);
    if (k < nz - 1 && v0 !== val[at(i, j, k + 1)]! < 0)
      quad(cell[at(i - 1, j - 1, k)]!, cell[at(i, j - 1, k)]!, cell[at(i, j, k)]!, cell[at(i - 1, j, k)]!, !v0);
  }
  // Put every vertex on the surface (Newton steps along the gradient).
  for (let p = 0; p < positions.length; p += 3) {
    let x = positions[p]!, y = positions[p + 1]!, z = positions[p + 2]!;
    const s = block(((x - box[0]) / h / B) | 0, ((y - box[1]) / h / B) | 0, ((z - box[2]) / h / B) | 0) ?? f;
    for (let it = 0; it < 2; it++) {
      const d = s.d(x, y, z);
      if (Math.abs(d) < 2e-4) break;
      const g = gradient(s, x, y, z);
      const step = clamp(d, -h * 0.6, h * 0.6);
      x -= g[0] * step; y -= g[1] * step; z -= g[2] * step;
    }
    positions[p] = x; positions[p + 1] = y; positions[p + 2] = z;
  }
  return { positions, indices };
}
