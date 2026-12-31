// Builds one garment's triangles: shared positions give seamless normals, per-corner UVs allow atlas
// seams, and every position remembers its body coordinates so that hidden parts can be dropped.
import { BufferAttribute, BufferGeometry } from "three";
import { add, addm, cross, dot, mul, norm, sub, type V3, TAU } from "./math";

/** A corner: position id, atlas uv (top-left origin) and fabric uv in metres. */
export interface Vtx { p: number; u: number; v: number; s: number; t: number }

export const enum Group { Cloth = 0, Detail = 1, Metal = 2 }
export type Rgb = [number, number, number];
export const WHITE: Rgb = [1, 1, 1];

/** Segment of a point that no outer layer may take away, and that `claim` leaves alone. */
export const KEEP = -2;

/** True where an outer layer hides the point, so it need not be drawn. */
export type Hidden = (seg: number, m: number, th: number) => boolean;

export class Builder {
  readonly pos: number[] = [];
  private seg: number[] = [];
  private sm: number[] = [];
  private sth: number[] = [];
  /** Per position: brightness baked into the vertex colour (occlusion in folds and openings). */
  readonly ao: number[] = [];
  private corners: Vtx[] = [];
  private group: Group[] = [];
  private colour: Rgb[] = [];

  point(p: V3, seg = -1, m = 0, th = 0, ao = 1): number {
    this.pos.push(p[0], p[1], p[2]);
    this.seg.push(seg);
    this.sm.push(m);
    this.sth.push(th);
    this.ao.push(ao);
    return this.seg.length - 1;
  }
  get points() { return this.seg.length; }
  /**
   * Gives body coordinates to the positions made since `from` that have none (buttons, cords, buckles),
   * so that an outer layer hides them together with the cloth they sit on.
   */
  claim(from: number, coords: (p: V3) => { seg: number; m: number; th: number }) {
    for (let i = from; i < this.seg.length; i++) {
      if (this.seg[i]! >= 0 || this.seg[i] === KEEP) continue;
      const c = coords(this.at(i));
      this.seg[i] = c.seg;
      this.sm[i] = c.m;
      this.sth[i] = c.th;
    }
  }
  at(id: number): V3 {
    return [this.pos[id * 3]!, this.pos[id * 3 + 1]!, this.pos[id * 3 + 2]!];
  }
  move(id: number, p: V3) {
    this.pos[id * 3] = p[0];
    this.pos[id * 3 + 1] = p[1];
    this.pos[id * 3 + 2] = p[2];
  }
  tag(id: number): { seg: number; m: number; th: number } {
    return { seg: this.seg[id]!, m: this.sm[id]!, th: this.sth[id]! };
  }
  vtx(p: V3, u = 0, v = 0, s = 0, t = 0, seg = -1, m = 0, th = 0, ao = 1): Vtx {
    return { p: this.point(p, seg, m, th, ao), u, v, s, t };
  }

  tri(a: Vtx, b: Vtx, c: Vtx, group: Group = Group.Cloth, colour: Rgb = WHITE) {
    if (a.p === b.p || b.p === c.p || a.p === c.p) return;
    this.corners.push(a, b, c);
    this.group.push(group);
    this.colour.push(colour);
  }

  /** a, b, c, d in order round the quad. */
  quad(a: Vtx, b: Vtx, c: Vtx, d: Vtx, group: Group = Group.Cloth, colour: Rgb = WHITE) {
    this.tri(a, b, c, group, colour);
    this.tri(a, c, d, group, colour);
  }

  /**
   * A surface from rows of equal length. `outward` says, for a point, which way the front face should
   * look; the winding of the whole surface follows the majority.
   */
  surface(rows: Vtx[][], outward: (p: V3) => V3, group: Group = Group.Cloth, colour: Rgb = WHITE, skip?: (i: number, j: number) => boolean) {
    let score = 0;
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j + 1 < rows[i]!.length; j++) {
        const a = this.at(rows[i]![j]!.p), b = this.at(rows[i]![j + 1]!.p), c = this.at(rows[i + 1]![j + 1]!.p), d = this.at(rows[i + 1]![j]!.p);
        const n = cross(sub(c, a), sub(d, b));
        score += dot(n, outward(mul(add(add(a, b), add(c, d)), 0.25)));
      }
    }
    for (let i = 0; i + 1 < rows.length; i++) {
      const r0 = rows[i]!, r1 = rows[i + 1]!;
      for (let j = 0; j + 1 < r0.length; j++) {
        if (skip?.(i, j)) continue;
        if (score >= 0) this.quad(r0[j]!, r0[j + 1]!, r1[j + 1]!, r1[j]!, group, colour);
        else this.quad(r0[j]!, r1[j]!, r1[j + 1]!, r0[j + 1]!, group, colour);
      }
    }
  }

  /** A round tube along a path: laces, cords, straps, seams. */
  tube(path: V3[], radius: number | ((t: number) => number), sides: number, group: Group, colour: Rgb, uv: [number, number] = [0.5, 0.05]) {
    const rows: Vtx[][] = [];
    const n = path.length;
    let ref: V3 = [0, 0, 1];
    for (let i = 0; i < n; i++) {
      const t = norm(sub(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!));
      let side = cross(t, ref);
      if (dot(side, side) < 1e-6) side = cross(t, [1, 0, 0]);
      side = norm(side);
      const up = cross(side, t);
      ref = up;
      const r = typeof radius === "number" ? radius : radius(i / (n - 1));
      const ring: Vtx[] = [];
      for (let k = 0; k < sides; k++) {
        const a = (TAU * k) / sides;
        const p = addm(addm(path[i]!, side, Math.cos(a) * r), up, Math.sin(a) * r);
        ring.push(this.vtx(p, uv[0], uv[1], a * r, i * 0.01));
      }
      ring.push(ring[0]!);
      rows.push(ring);
    }
    const centre = (p: V3): V3 => {
      let best = path[0]!, d = Infinity;
      for (const q of path) {
        const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
        if (e < d) { d = e; best = q; }
      }
      return sub(p, best);
    };
    this.surface(rows, centre, group, colour);
    for (const end of [0, n - 1]) {
      const c = this.vtx(path[end]!, uv[0], uv[1]);
      const ring = rows[end]!;
      const out = norm(sub(path[end]!, path[end === 0 ? 1 : n - 2]!));
      for (let k = 0; k < sides; k++) this.facing(c, ring[k]!, ring[k + 1]!, out, group, colour);
    }
  }

  /** A triangle wound so that it looks along `out`. */
  facing(a: Vtx, b: Vtx, c: Vtx, out: V3, group: Group, colour: Rgb) {
    const n = cross(sub(this.at(b.p), this.at(a.p)), sub(this.at(c.p), this.at(a.p)));
    if (dot(n, out) >= 0) this.tri(a, b, c, group, colour);
    else this.tri(a, c, b, group, colour);
  }

  /** A button, stud or watch case: a short closed cylinder standing on a surface. */
  disc(centre: V3, normal: V3, radius: number, height: number, sides: number, group: Group, colour: Rgb, uv: [number, number] = [0.5, 0.05]) {
    const n = norm(normal);
    let a = cross(n, [0, 1, 0]);
    if (dot(a, a) < 1e-6) a = cross(n, [1, 0, 0]);
    a = norm(a);
    const b = cross(n, a);
    const ring = (h: number, r: number) =>
      Array.from({ length: sides }, (_, k) => {
        const t = (TAU * k) / sides;
        return this.vtx(addm(addm(addm(centre, a, Math.cos(t) * r), b, Math.sin(t) * r), n, h), uv[0], uv[1]);
      });
    const base = ring(0, radius), rim = ring(height * 0.75, radius), top = ring(height, radius * 0.72);
    const c = this.vtx(addm(centre, n, height), uv[0], uv[1]);
    const under = this.vtx(centre, uv[0], uv[1]);
    for (let k = 0; k < sides; k++) {
      const l = (k + 1) % sides;
      const out = norm(sub(this.at(rim[k]!.p), addm(centre, n, height * 0.75)));
      for (const [lo, hi] of [[base, rim], [rim, top]] as const) {
        this.facing(lo[k]!, lo[l]!, hi[l]!, out, group, colour);
        this.facing(lo[k]!, hi[l]!, hi[k]!, out, group, colour);
      }
      this.facing(c, top[k]!, top[l]!, n, group, colour);
      this.facing(under, base[k]!, base[l]!, mul(n, -1), group, colour);
    }
  }

  get triangles() { return this.group.length; }

  /**
   * Indexed geometry with one group per material, without what `hidden` covers. `shade` darkens what is
   * left, by the brightness it returns for a place on the body.
   */
  build(hidden?: Hidden, shade?: (seg: number, m: number, th: number) => number): BufferGeometry {
    const count = this.seg.length;
    const gone = new Uint8Array(count);
    if (hidden) for (let i = 0; i < count; i++) if (this.seg[i]! >= 0 && hidden(this.seg[i]!, this.sm[i]!, this.sth[i]!)) gone[i] = 1;
    const normals = new Float32Array(count * 3);
    const order: number[] = [];
    for (let t = 0; t < this.group.length; t++) {
      const a = this.corners[t * 3]!.p, b = this.corners[t * 3 + 1]!.p, c = this.corners[t * 3 + 2]!.p;
      const n = cross(sub(this.at(b), this.at(a)), sub(this.at(c), this.at(a)));
      for (const p of [a, b, c]) for (let k = 0; k < 3; k++) normals[p * 3 + k] = normals[p * 3 + k]! + n[k]!;
      if (!(gone[a] && gone[b] && gone[c])) order.push(t);
    }
    order.sort((x, y) => this.group[x]! - this.group[y]!);

    // Each position's vertices so far, as a chain: an outfit has too many corners to name each by a string.
    const first = new Int32Array(count).fill(-1);
    const chain: number[] = [], us: number[] = [], vs: number[] = [], tints: Rgb[] = [];
    const position: number[] = [], normal: number[] = [], uv: number[] = [], uv1: number[] = [], color: number[] = [];
    const index: number[] = [];
    const geometry = new BufferGeometry();
    let start = 0, current = -1;
    const close = () => {
      if (current >= 0 && index.length > start) geometry.addGroup(start, index.length - start, current);
      start = index.length;
    };
    for (const t of order) {
      const g = this.group[t]!;
      if (g !== current) { close(); current = g; }
      const col = this.colour[t]!;
      for (let k = 0; k < 3; k++) {
        const c = this.corners[t * 3 + k]!;
        const u = Math.round(c.u * 1e4), v = Math.round(c.v * 1e4);
        let id = first[c.p]!;
        while (id >= 0 && !(us[id] === u && vs[id] === v && (tints[id] === col || (tints[id]![0] === col[0] && tints[id]![1] === col[1] && tints[id]![2] === col[2])))) id = chain[id]!;
        if (id < 0) {
          id = position.length / 3;
          chain[id] = first[c.p]!;
          first[c.p] = id;
          us[id] = u;
          vs[id] = v;
          tints[id] = col;
          position.push(this.pos[c.p * 3]!, this.pos[c.p * 3 + 1]!, this.pos[c.p * 3 + 2]!);
          const n = norm([normals[c.p * 3]!, normals[c.p * 3 + 1]!, normals[c.p * 3 + 2]!]);
          normal.push(n[0], n[1], n[2]);
          uv.push(c.u, c.v);
          uv1.push(c.s, c.t);
          const ao = this.ao[c.p]! * (shade && this.seg[c.p]! >= 0 ? shade(this.seg[c.p]!, this.sm[c.p]!, this.sth[c.p]!) : 1);
          color.push(col[0] * ao, col[1] * ao, col[2] * ao);
        }
        index.push(id);
      }
    }
    close();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normal), 3));
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    geometry.setAttribute("uv1", new BufferAttribute(new Float32Array(uv1), 2));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
    geometry.setIndex(index);
    return geometry;
  }
}
