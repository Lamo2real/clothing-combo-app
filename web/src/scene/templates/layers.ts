// Layering by construction (mannequin-3d.md 5.5): every garment is a radius on the same (height, angle)
// grid, never below what is under it plus a gap. Also the atlas layout (5.7), shared with the baker.
import { RadiusGrid, SEGS, bodyGrid, bodyParts, segPoint, type Grids, type Seg } from "../body";
import { PI, TAU, angDiff, clamp, type V3 } from "./math";
import { Builder, type Vtx } from "./mesh";
import { gradient, type Box, type Sdf } from "./sdf";

export const GAP = 0.0042;

export const segCode = (seg: Seg) => SEGS.indexOf(seg);

const WEAVE_ROUND: Record<Seg, number> = { torso: 0.145, armL: 0.05, armR: 0.05, legL: 0.078, legR: 0.078 };

/** The outermost radius so far on every segment. Starts as the bare body. */
export class Stack {
  readonly grids: Grids;
  /** The collar or neckband already round the neck: how far off the skin it stands, and how high. */
  neck: { out: number; top: number } | null = null;
  /** How high the shoe worn reaches at a place on the floor plan: what a trouser hem comes to rest on. */
  shoe: ((side: number, x: number, z: number) => number) | null = null;
  constructor() {
    const body = bodyGrid().body;
    this.grids = {
      torso: body.torso.clone(), armL: body.armL.clone(), armR: body.armR.clone(),
      legL: body.legL.clone(), legR: body.legR.clone(),
    };
  }

  /** A new layer's radius: its own shape, lifted clear of everything under it, without hard steps. */
  lay(own: RadiusGrid, gap = GAP, reach = 0): RadiusGrid {
    // A jacket's facets are flat between their corners, a few centimetres apart: clearing the highest
    // point nearby, not only the one straight below, keeps a belt or a rib from coming through between them.
    const under = reach ? widest(this.grids[own.seg], reach) : this.grids[own.seg];
    const out = own.clone();
    const { rows, cols, data } = out;
    for (let i = 0; i < data.length; i++) data[i] = Math.max(data[i]!, under.data[i]! + gap);
    const copy = data.slice();
    for (let i = 1; i < rows - 1; i++) for (let j = 0; j < cols; j++) {
      const l = (j + cols - 1) % cols, r = (j + 1) % cols;
      const s = copy[i * cols + j]! * 4 + copy[i * cols + l]! + copy[i * cols + r]! + copy[(i - 1) * cols + j]! + copy[(i + 1) * cols + j]!;
      data[i * cols + j] = Math.max(s / 8, under.data[i * cols + j]! + gap);
    }
    return out;
  }

  /** Records a laid garment, where it actually has cloth. */
  commit(g: RadiusGrid, has: (m: number, th: number) => boolean) {
    const under = this.grids[g.seg];
    for (let i = 0; i < g.rows; i++) {
      const m = g.m(i);
      for (let j = 0; j < g.cols; j++) {
        const k = i * g.cols + j;
        if (has(m, g.th(j))) under.data[k] = Math.max(under.data[k]!, g.data[k]!);
      }
    }
  }
}

/** Each radius replaced by the largest within `reach` rows and one column of it. */
function widest(g: RadiusGrid, reach: number): RadiusGrid {
  const out = g.clone();
  const { rows, cols, data } = g;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    // Over the shoulders the rays turn upward and the radius falls fast towards the neck: taking the
    // neighbours' there would hold a collar centimetres off the neck.
    if (g.seg === "torso" && g.m(i) > 1.43) continue;
    let most = 0;
    for (let a = Math.max(0, i - reach); a <= Math.min(rows - 1, i + reach); a++) {
      for (let c = -1; c <= 1; c++) most = Math.max(most, data[a * cols + ((j + c + cols) % cols)]!);
    }
    out.data[i * cols + j] = most;
  }
  return out;
}

/** Fill a grid from a radius function. */
export function gridOf(seg: Seg, f: (m: number, th: number, i: number, j: number) => number): RadiusGrid {
  const like = bodyGrid().body[seg];
  const g = new RadiusGrid(seg, like.rows, like.cols);
  for (let i = 0; i < g.rows; i++) {
    const m = g.m(i);
    for (let j = 0; j < g.cols; j++) g.data[i * g.cols + j] = f(m, g.th(j), i, j);
  }
  return g;
}

/** Side of the blocks the body is cut into, in metres: only the parts near a point are asked about it. */
const BLOCK = 0.08;
const near = new Map<number, Sdf>();
const nothing: Sdf = { box: [0, 0, 0, 0, 0, 0], d: () => 1 };

function bodyNear(x: number, y: number, z: number): Sdf {
  const i = Math.floor(x / BLOCK), j = Math.floor(y / BLOCK), k = Math.floor(z / BLOCK);
  const key = i + 64 * (j + 64 * k);
  let s = near.get(key);
  if (!s) {
    const all = bodyParts().all;
    const box: Box = [i * BLOCK - 0.01, j * BLOCK - 0.01, k * BLOCK - 0.01, (i + 1) * BLOCK + 0.01, (j + 1) * BLOCK + 0.01, (k + 1) * BLOCK + 0.01];
    s = all.prune ? (all.prune(box) ?? nothing) : all;
    near.set(key, s);
  }
  return s;
}

/** Moves a point out until it is at least `clear` from the body. */
export function pushOut(p: V3, clear: number): V3 {
  let [x, y, z] = p;
  for (let i = 0; i < 3; i++) {
    const f = bodyNear(x, y, z);
    const d = f.d(x, y, z);
    if (d >= clear - 2e-4) break;
    const g = gradient(f, x, y, z);
    x += g[0] * (clear - d);
    y += g[1] * (clear - d);
    z += g[2] * (clear - d);
  }
  return [x, y, z];
}

// --------------------------------------------------------------------------------------------- atlas

/**
 * A rectangle of the atlas that unrolls one segment. u follows the angle (0.5 = front, the wearer's
 * left on the higher side), v runs from `top` down to `bottom` (v = 0 is the top of the image).
 */
export interface Region { seg: Seg; u0: number; v0: number; u1: number; v1: number; top: number; bottom: number }

export function regionUV(r: Region, m: number, th: number): [number, number] {
  const u = r.u0 + (r.u1 - r.u0) * clamp(0.5 + th / TAU, 0, 1);
  const v = r.v0 + (r.v1 - r.v0) * clamp((m - r.top) / (r.bottom - r.top), 0, 1);
  return [u, v];
}

export function regionAt(regions: readonly Region[], u: number, v: number): { region: Region; m: number; th: number } | null {
  for (const r of regions) {
    if (u < r.u0 || u > r.u1 || v < r.v0 || v > r.v1) continue;
    const th = ((u - r.u0) / (r.u1 - r.u0) - 0.5) * TAU;
    return { region: r, th, m: r.top + ((v - r.v0) / (r.v1 - r.v0)) * (r.bottom - r.top) };
  }
  return null;
}

/** A vertex lying on a segment at (m, th), `lift` above the given radius grid. */
export function onGrid(b: Builder, g: RadiusGrid, region: Region, m: number, th: number, lift = 0, ao = 1): Vtx {
  const r = g.get(m, th) + lift;
  const [u, v] = regionUV(region, m, th);
  // The weave runs on a round of one size: measured on the true radius it swirls wherever that changes.
  return b.vtx(segPoint(g.seg, m, th, r), u, v, th * WEAVE_ROUND[g.seg], m, segCode(g.seg), m, th > PI || th < -PI ? angDiff(th, 0) : th, ao);
}
