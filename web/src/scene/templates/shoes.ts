// Four shoes on one last: loafer, lace-up, boot and sneaker. The last's curves (toe shape, vamp, topline,
// cross sections, heel and welt) are measured from CC0 shoes (shoe-last.ts). A pair is built from one shape
// and its mirror, so the outer side of the atlas is on the outside of both shoes.
import { RadiusGrid, bodyGrid, legAxis, segCoords, segPoint } from "../body";
import type { SceneGarment } from "../../shared/scene";
import { PI, TAU, angDiff, lerp, smoothstep, sub, table, type V3 } from "./math";
import { Builder, Group, WHITE, type Hidden, type Rgb, type Vtx } from "./mesh";
import { Stack, segCode, type Region } from "./layers";
import { BEND, HEEL_BREAST, NX, NY, PLAN, TOPLINE, VAMP, WELT } from "./shoe-last";
import { shoeKind, type ShoeKind } from "./styles";
import type { Built } from "./tops";

export const HEEL_Z = -0.076;
export const TOE_Z = 0.214;
const YAW = 0.105;
const ANKLE: V3 = [0.108, 0, -0.026];

export const shoeRegions: Region[] = [{ seg: "legL", u0: 0, v0: 0, u1: 1, v1: 1, top: 0, bottom: 1 }];

interface Last {
  /** All along t from heel (0) to toe (1): half-width, middle line, top of the upper, top and bottom of the sole. */
  w(t: number): number;
  mid(t: number): number;
  h(t: number): number;
  sole(t: number): number;
  ground(t: number): number;
  /** Exponents of the cross section. */
  nx(t: number): number;
  ny(t: number): number;
  /** How far the welt stands out, and where the separate heel ends (0: a flat cup sole). */
  welt: number;
  heel: number;
  opening: { z: number; rz: number; rx: number };
}

interface Build {
  /** Half-width at the ball, height of the collar, and the share of the reference vamp's height. */
  width: number;
  top: number;
  vamp: number;
  /** Feather line above the floor at the heel and at the forepart, sole thickness above the heel block, lift of the toe. */
  heelUp: number;
  foreUp: number;
  thick: number;
  spring: number;
  welt: number;
}

const BUILDS: Record<ShoeKind, Build> = {
  oxford: { width: 0.0465, top: 0.099, vamp: 0.93, heelUp: 0.03, foreUp: 0.013, thick: 0.01, spring: 0.008, welt: WELT * 0.65 },
  derby: { width: 0.047, top: 0.099, vamp: 0.96, heelUp: 0.03, foreUp: 0.0135, thick: 0.0105, spring: 0.008, welt: WELT * 0.72 },
  loafer: { width: 0.0465, top: 0.091, vamp: 0.88, heelUp: 0.025, foreUp: 0.0105, thick: 0.008, spring: 0.007, welt: WELT * 0.5 },
  chelsea: { width: 0.046, top: 0.098, vamp: 0.93, heelUp: 0.033, foreUp: 0.0135, thick: 0.0105, spring: 0.009, welt: WELT * 0.65 },
  chukka: { width: 0.048, top: 0.098, vamp: 0.98, heelUp: 0.03, foreUp: 0.0155, thick: 0.0125, spring: 0.008, welt: WELT * 0.72 },
  sneaker: { width: 0.0455, top: 0.091, vamp: 0.84, heelUp: 0.026, foreUp: 0.017, thick: 0, spring: 0.009, welt: 0.0016 },
  runner: { width: 0.05, top: 0.097, vamp: 0.98, heelUp: 0.04, foreUp: 0.026, thick: 0, spring: 0.015, welt: 0.003 },
};

export function lastOf(kind: ShoeKind): Last {
  const b = BUILDS[kind];
  const sporty = b.thick === 0;
  const spring = (t: number) => b.spring * smoothstep(0.7, 1, t) ** 2;
  const flat = (t: number) => sporty
    ? lerp(b.heelUp, b.foreUp, smoothstep(0.2, 0.7, t))
    : lerp(b.heelUp, b.foreUp, smoothstep(0.24, 0.56, t));
  const sole = (t: number) => flat(t) + spring(t);
  // Behind the instep the collar and tongue are the measured topline; ahead of it the vamp falls to the toe.
  const from = 0.42;
  const rise = (b.top * table(TOPLINE, from) - sole(from)) / table(VAMP, from);
  const behind = (t: number) => b.top * table([[0, 0.6], ...TOPLINE], t);
  const ahead = (t: number) => sole(t) + rise * table([...VAMP, [1, 0.13]], t) * lerp(1, b.vamp, smoothstep(from, 0.6, t));
  return {
    // The heel is fuller than the reference's, to go round the mannequin's ankle; both ends close round.
    w: (t) => b.width * table([[0, 0.13], ...PLAN, [1, 0.13]], t) ** lerp(0.45, 1, smoothstep(0.3, 0.66, t)),
    mid: (t) => -0.0042 * table(BEND, t),
    h: (t) => (t <= from ? behind(t) : ahead(t)),
    sole,
    // Under the waist the sole lifts clear of the floor, between the heel and the ball.
    ground: (t) => (sporty ? spring(t) + 0.002 * smoothstep(0.1, 0, t) : spring(t) + Math.max(0, flat(t) - lerp(b.thick, b.foreUp, smoothstep(0.35, 0.56, t)))),
    nx: (t) => table(NX, t) + (sporty ? 0.15 : 0),
    ny: (t) => table(NY, t),
    welt: b.welt,
    heel: sporty ? 0 : HEEL_BREAST,
    // Close round the ankle: a gap wider than a finger shows as a black hole. A loafer is cut longer in front.
    opening: kind === "loafer" ? { z: 0.007, rz: 0.051, rx: 0.036 } : { z: 0.001, rz: 0.044, rx: 0.036 },
  };
}

const zOf = (t: number) => lerp(HEEL_Z, TOE_Z, t);
const tOf = (z: number) => (z - HEEL_Z) / (TOE_Z - HEEL_Z);

/** Shoe-local (x toward the outer side, up, along the foot) to the world. */
function world(side: number, x: number, y: number, z: number): V3 {
  const c = Math.cos(YAW), s = Math.sin(YAW);
  return [side * (ANKLE[0] + x * c + z * s), y, ANKLE[2] - x * s + z * c];
}

/** A point of the upper: psi = 0 at the outer sole edge, PI/2 on top, PI at the inner edge. */
export function upperAt(last: Last, t: number, psi: number, lift = 0): [number, number, number] {
  const c = Math.cos(psi), s = Math.abs(Math.sin(psi));
  const w = last.w(t) + lift, sole = last.sole(t), h = last.h(t) + lift;
  return [last.mid(t) + w * Math.sign(c) * Math.abs(c) ** (2 / last.nx(t)), sole + (h - sole) * s ** (2 / last.ny(t)), zOf(t)];
}

/** Height of the upper over a point of the floor plan; 0 outside it. */
function heightAt(last: Last, x: number, t: number): number {
  const u = Math.abs(x - last.mid(t)) / last.w(t);
  return u >= 1 ? 0 : last.sole(t) + (last.h(t) - last.sole(t)) * (1 - u ** last.nx(t)) ** (1 / last.ny(t));
}

export interface ShoeColours { sole: Rgb; lace: Rgb; trim: Rgb; lining: Rgb; metal: Rgb; skin: Rgb }

/** How high the shoe's own ankle reaches: well up inside a trouser hem. */
const ANKLE_TOP = 0.165;

/**
 * `ankle`: without socks the shoe brings a smooth ankle of its own up out of its mouth, "shaded" like a
 * sock under a trouser leg or "bare" in the mannequin's colour. Socks are their own ankle.
 */
export function buildShoes(g: SceneGarment, stack: Stack, colours: ShoeColours, detail = 1, ankle?: "shaded" | "bare"): Built {
  const kind = shoeKind(g.sub);
  const last = lastOf(kind);
  const b = new Builder();
  const boot = kind === "chelsea" || kind === "chukka";
  const shaftTop = kind === "chelsea" ? 0.185 : 0.132;

  for (const side of [1, -1]) {
    const at = (x: number, y: number, z: number) => world(side, x, y, z);
    const vtx = (p: [number, number, number], u: number, v: number, ao = 1) =>
      b.vtx(at(...p), u, v, p[2], p[0] + p[1], -1, 0, 0, ao);
    const up = (t: number, psi: number, lift = 0, ao = 1) => vtx(upperAt(last, t, psi, lift), t, psi / PI, ao);
    const centre = (p: V3): V3 => {
      const z = (p[0] * side - ANKLE[0]) * Math.sin(YAW) + (p[2] - ANKLE[2]) * Math.cos(YAW);
      return sub(p, at(0, 0.035, Math.max(HEEL_Z + 0.02, Math.min(TOE_Z - 0.03, z))));
    };

    // ---- upper, with the opening the ankle goes into
    const K = Math.round(32 * detail), N = 2 * Math.round(11 * detail);
    const rows: Vtx[][] = Array.from({ length: K + 1 }, (_, i) => {
      // Stations crowd at the heel and toe, where the outline turns.
      const f = i / K, t = f - 0.11 * Math.sin(TAU * f) / TAU * 3;
      return Array.from({ length: N + 1 }, (_, j) => up(t, (PI * j) / N, 0, j < 2 || j > N - 2 ? 0.82 : 1));
    });
    const o = last.opening;
    const inOpening = (x: number, z: number) => (x / o.rx) ** 2 + ((z - o.z) / o.rz) ** 2 < 1;
    const local = (i: number, j: number) => {
      const f = i / K;
      return upperAt(last, f - 0.11 * Math.sin(TAU * f) / TAU * 3, (PI * j) / N);
    };
    const removed = new Set<number>();
    for (let i = 0; i < K; i++) for (let j = 4; j < N - 4; j++) {
      const a = local(i, j), c = local(i + 1, j + 1);
      if (inOpening((a[0] + c[0]) / 2, (a[2] + c[2]) / 2)) removed.add(i * N + j);
    }
    // The rim of the opening, snapped to a clean oval, then turned in as a dark lining.
    const next = new Map<string, [number, number]>();
    for (const key of removed) {
      const i = Math.floor(key / N), j = key % N;
      const ring: [number, number][] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
      const around = [[i - 1, j], [i, j + 1], [i + 1, j], [i, j - 1]] as const;
      for (let e = 0; e < 4; e++) {
        const n = around[e]!;
        if (!removed.has(n[0] * N + n[1])) next.set(ring[e]!.join(), ring[(e + 1) % 4]!);
      }
    }
    const loop: Vtx[] = [], loopLocal: [number, number, number][] = [];
    let key = next.keys().next().value as string | undefined;
    for (let guard = 0; key && guard < next.size; guard++) {
      const to: [number, number] | undefined = next.get(key);
      if (!to) break;
      const [i, j] = to;
      const p = local(i, j);
      const a = p[0] / o.rx, c = (p[2] - o.z) / o.rz, l = Math.hypot(a, c) || 1;
      const x = (a / l) * o.rx, z = o.z + (c / l) * o.rz;
      const t = tOf(z), mid = last.mid(t);
      const y = heightAt(last, mid + Math.max(-0.999, Math.min(0.999, (x - mid) / last.w(t))) * last.w(t), t);
      b.move(rows[i]![j]!.p, at(x, y, z));
      loop.push(rows[i]![j]!);
      loopLocal.push([x, y, z]);
      key = to.join();
    }
    b.surface(rows, centre, Group.Cloth, WHITE, (i, j) => removed.has(i * N + j));
    if (loop.length > 3) {
      const ring = (shrink: number, drop: number, ao: number) => {
        const r = loopLocal.map(([x, y, z]) => vtx([x * shrink, y - drop, o.z + (z - o.z) * shrink], tOf(z), 0.5, ao));
        r.push(r[0]!);
        return r;
      };
      const rim = [...loop, loop[0]!];
      const collar = ring(0.95, -0.002, 0.9), inner = ring(0.9, 0.003, 0.55);
      b.surface([rim, collar, inner], () => [0, 1, 0]);
      // Inside the shoe the foot goes on up into the ankle: the instep, or the sock over it.
      // Shared out evenly round the leg, so that the ankle comes out round and not faceted.
      const leg = side > 0 ? "legL" : "legR";
      const round = loopLocal.map(([x, y, z]) => segCoords(leg, at(x, y, z)).th);
      const turn = Math.sign(round.reduce((s, th, i) => s + angDiff(round[(i + 1) % round.length]!, th), 0)) || 1;
      const start = round.reduce((s, th, i) => s + angDiff(th, round[0]! + (turn * TAU * i) / round.length), round[0]!) ;
      // Never lower than just under the rim beside it, so that the mouth is closed and nothing is seen into.
      const meet = (grow: number, level: number, ao: number) => {
        const r = loopLocal.map((q, i) => {
          const th = round[0]! + (start - round[0]!) / round.length + (turn * TAU * i) / round.length;
          const y = Math.max(level, q[1] - 0.004);
          const p = segPoint(leg, y, th, stack.grids[leg].get(y, th) + grow);
          return b.vtx(p, 0.5, 0.5, 0, 0, -1, 0, 0, ao);
        });
        r.push(r[0]!);
        return r;
      };
      // Under a trouser leg the ankle goes on up as one smooth tube in the sock's shade: the mannequin's own,
      // cut off where the shoe ends, showed as a torn grey patch. A bare leg is the mannequin's all the way
      // into the shoe: the tube stays inside it, where its edge cannot read as a band round the ankle.
      const up = ankle === "shaded"
        ? [meet(0.0008, 0.064, 0.9), meet(0.0008, 0.085, 0.9), meet(0.0008, 0.11, 0.8), meet(0.0008, 0.138, 0.55), meet(0.0012, ANKLE_TOP, 0.55)]
        : ankle
          ? [meet(-0.018, 0.064, 0.96), meet(-0.018, 0.115, 1), meet(-0.018, ANKLE_TOP, 1)]
          : [meet(-0.002, 0.068, 0.96)];
      // Between the lining and the ankle is the inside of the shoe, in its own shade: in the skin's colour
      // it read as a pale band lying round the leg.
      const inside: Rgb = ankle ? [colours.trim[0] * 0.6, colours.trim[1] * 0.6, colours.trim[2] * 0.6] : colours.skin;
      b.surface([inner, up[0]!], () => [0, 1, 0], Group.Detail, inside);
      b.surface(up, () => [0, 1, 0], Group.Detail, colours.skin);
    }
    // Heel and toe ends.
    for (const [row, t, dir] of [[rows[0]!, 0, -1], [rows[K]!, 1, 1]] as const) {
      const mid = vtx([0, lerp(last.sole(t), last.h(t), 0.45), zOf(t) + dir * 0.0015], t, 0.5);
      // All round, the bottom edge included: a missing last wedge showed as a black notch.
      for (let j = 0; j <= N; j++) b.facing(mid, row[j]!, row[(j + 1) % (N + 1)]!, sub(at(0, 0.04, TOE_Z * dir + 0), at(0, 0.04, 0)), Group.Cloth, WHITE);
    }

    // ---- sole: its edge, a groove, the welt's lip; on a sneaker a cup with a tread line
    const sporty = !last.heel;
    const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
    const M = Math.round(21 * detail);
    const outline: [number, number][] = [];
    for (let i = 0; i <= M; i++) outline.push([1, 0.5 - 0.5 * Math.cos((PI * i) / M)]);
    for (let i = M; i >= 0; i--) outline.push([-1, 0.5 - 0.5 * Math.cos((PI * i) / M)]);
    const rim = (s: number, t: number, grow: number, y: number, ao: number) => {
      const end = t < 1e-4 ? -0.0035 : t > 1 - 1e-4 ? 0.0022 : 0;
      return vtx([last.mid(t) + s * (last.w(t) + grow), y, zOf(t) + end], t, 0.98, ao);
    };
    const edge = (grow: number, y: (t: number) => number, ao: number) => {
      const r = outline.map(([s, t]) => rim(s, t, grow, y(t), ao));
      r.push(r[0]!);
      return r;
    };
    const axis = (p: V3): V3 => sub(p, at(0, p[1], Math.max(HEEL_Z + 0.03, Math.min(TOE_Z - 0.04, (p[2] - ANKLE[2]) / Math.cos(YAW)))));
    const welt = last.welt, low = (t: number) => last.ground(t), high = (t: number) => last.sole(t);
    const between = (k: number) => (t: number) => lerp(low(t), high(t), k);
    const wall = sporty
      ? [
        edge(welt - 0.005, low, 0.6), edge(welt, (t) => low(t) + 0.0035, 0.9), edge(welt - 0.0008, between(0.28), 0.6),
        edge(welt + 0.0004, between(0.4), 1), edge(welt, (t) => high(t) - 0.0025, 1), edge(welt - 0.0022, (t) => high(t) + 0.002, 1),
        edge(-0.004, (t) => high(t) + 0.003, 0.55),
      ]
      : [
        edge(welt - 0.0022, low, 0.55), edge(welt, (t) => low(t) + 0.0018, 0.9), edge(welt, (t) => Math.max(low(t) + 0.0025, high(t) - 0.0042), 1),
        edge(welt - 0.0015, (t) => high(t) - 0.0027, 0.4), edge(welt + 0.0002, (t) => high(t) - 0.0008, 1.25), edge(-0.003, (t) => high(t) + 0.0018, 0.5),
      ];
    if (sporty) {
      // The tread's own strip, a shade darker than the cup above it.
      b.surface(wall.slice(0, 3), axis, Group.Detail, shade(colours.sole, kind === "runner" ? 0.45 : 0.8));
      b.surface(wall.slice(2), axis, Group.Detail, colours.sole);
    } else b.surface(wall, axis, Group.Detail, colours.sole);
    const under = (ring: Vtx[], count: number, colour: Rgb) => {
      const n = ring.length - 2;
      for (let i = 0; i < count; i++) {
        const a = ring[i]!, c = ring[i + 1]!, d = ring[n - i]!, e = ring[n - i - 1] ?? ring[n - i]!;
        b.facing(a, c, e, [0, -1, 0], Group.Detail, colour);
        b.facing(a, e, d, [0, -1, 0], Group.Detail, colour);
      }
    };
    under(wall[0]!, M, shade(colours.sole, sporty ? 0.35 : 0.8));

    // ---- the heel, a block of its own under the back of the sole, with a top lift
    if (last.heel) {
      const H = Math.round(6 * detail);
      const half: [number, number][] = Array.from({ length: H + 1 }, (_, i) => [1, last.heel * (1 - Math.cos((PI * i) / (2 * H)))]);
      // From the breast on the inner side, round the back, to the breast on the outer side.
      const round: [number, number][] = [...half.map(([, t]) => [-1, t] as [number, number]).reverse(), ...half];
      // The breast slopes back toward the floor: upright and flat, it mirrored the low sun as a pale patch.
      const under0 = low(last.heel) + 0.0012;
      const ring = (grow: number, y: (t: number) => number, ao: number) =>
        round.map(([s, t]) => rim(s, t * (1 - 0.14 * Math.max(0, 1 - y(t) / under0)), grow, y(t), ao));
      const top = (t: number) => low(t) + 0.0012;
      const levels = [
        ring(welt - 0.0008, top, 0.9), ring(welt - 0.0022, (t) => low(t) - 0.001, 0.35), ring(welt - 0.0006, (t) => low(t) - 0.0028, 1),
        ring(welt - 0.0012, () => 0.0048, 0.45), ring(welt - 0.0012, () => 0.0036, 1), ring(welt - 0.0024, () => 0, 0.7),
      ];
      const lift = shade(colours.sole, 0.5);
      b.surface(levels.slice(0, 4), axis, Group.Detail, colours.sole);
      b.surface(levels.slice(3), axis, Group.Detail, lift);
      const ahead = sub(at(0, 0, 1), at(0, 0, 0));
      // Its front face has its own corners, or the light bends round them from the sides.
      const corner = (v: Vtx) => b.vtx(b.at(v.p), v.u, v.v, v.s, v.t, -1, 0, 0, 0.55);
      const face = levels.map((r) => [corner(r[0]!), corner(r[r.length - 1]!)] as const);
      for (let i = 0; i + 1 < face.length; i++) {
        const [a, c] = face[i]!, [d, e] = face[i + 1]!;
        b.facing(a, c, e, ahead, Group.Detail, i < 3 ? colours.sole : lift);
        b.facing(a, e, d, ahead, Group.Detail, i < 3 ? colours.sole : lift);
      }
      const base = levels[levels.length - 1]!;
      for (let i = 0; i < H; i++) {
        const a = base[i]!, c = base[i + 1]!, d = base[base.length - 1 - i]!, e = base[base.length - 2 - i]!;
        b.facing(a, c, e, [0, -1, 0], Group.Detail, lift);
        b.facing(a, e, d, [0, -1, 0], Group.Detail, lift);
      }
    }

    // ---- details
    const dark = (k: number): Rgb => shade(colours.trim, k);
    const line = (pts: [number, number][], lift: number, r: number, group: Group, colour: Rgb, sides = 4) =>
      b.tube(pts.map(([t, psi]) => at(...upperAt(last, t, psi, lift))), r, sides, group, colour, [pts[0]![0], pts[0]![1] / PI]);
    /** A seam on both sides of the shoe, mirrored over the top. */
    const both = (pts: [number, number][], lift: number, r: number, colour: Rgb) => {
      // Bent once between each pair of points, so that a curve does not show as a zigzag.
      const soft = pts.flatMap((p, i): [number, number][] => {
        const q = pts[i + 1];
        if (!q) return [p];
        const o = pts[i - 1] ?? p, n = pts[i + 2] ?? q;
        const mid = (k: 0 | 1) => (9 * (p[k] + q[k]) - o[k] - n[k]) / 16;
        return [p, [mid(0), mid(1)]];
      });
      for (const s of [1, -1]) line(soft.map(([t, a]) => [t, PI / 2 + s * a]), lift, r, Group.Detail, colour, 3);
    };
    const strip = (t0: number, t1: number, psi0: number, psi1: number, lift: number, group: Group = Group.Cloth, colour: Rgb = WHITE) => {
      // Across the whole shoe (a saddle, a heel tab) it needs more points than down one side.
      const n = psi1 - psi0 > 1.5 ? 12 : 6;
      const cells = Array.from({ length: 6 }, (_, i) => {
        const t = lerp(t0, t1, i / 5);
        return Array.from({ length: n + 1 }, (_, j) => {
          const rim = i === 0 || i === 5 || j === 0 || j === n;
          return up(t, lerp(psi0, psi1, j / n), rim ? 0.0002 : lift, rim ? 0.62 : 1);
        });
      });
      b.surface(cells, centre, group, colour);
    };
    /** Eyelets in two rows, the lace through them in straight bars or crosses, and the bow. */
    const laces = (t0: number, t1: number, n: number, half: number, colour: Rgb, cross: boolean) => {
      const eye = (i: number, s: number): [number, number] => [lerp(t0, t1, i / (n - 1)), PI / 2 + s * half];
      for (let i = 0; i < n; i++) {
        for (const s of [1, -1]) {
          const p = at(...upperAt(last, ...eye(i, s), 0.0028));
          b.disc(p, sub(at(...upperAt(last, ...eye(i, s), 0.01)), p), 0.0029, 0.0016, 6, Group.Metal, shade(colours.metal, 0.55));
        }
        const bar = (from: [number, number], to: [number, number], lift: number) =>
          line([from, [(from[0] + to[0]) / 2, PI / 2], to], lift, 0.0017, Group.Detail, colour);
        if (cross && i + 1 < n) {
          bar(eye(i, 1), eye(i + 1, -1), 0.0046);
          bar(eye(i, -1), eye(i + 1, 1), 0.0052);
        } else bar(eye(i, -1), eye(i, 1), 0.0046);
      }
      // A small flat bow at the top eyelets: two loops lying out to the sides, two ends falling forward.
      for (const s of [1, -1]) {
        const y = (t: number, a: number): [number, number] => [t, PI / 2 + s * a];
        line([y(t0, 0), y(t0 - 0.022, 0.3), y(t0 - 0.012, 0.56), y(t0 + 0.012, 0.42), y(t0 + 0.004, 0.06)], 0.0062, 0.0015, Group.Detail, colour);
        line([y(t0, 0.02), y(t0 + 0.035, 0.24), y(t0 + 0.066, 0.46)], 0.0056, 0.0014, Group.Detail, colour);
      }
      b.disc(at(...upperAt(last, t0, PI / 2, 0.0045)), [0, 1, 0], 0.0035, 0.003, 6, Group.Detail, colour);
    };
    // The topline, bound: a clean edge round the mouth.
    if (loop.length > 3) {
      b.tube([...loopLocal, loopLocal[0]!].map(([x, y, z]) => at(x, y + 0.0004, z)), sporty ? 0.0024 : 0.0016, 3, Group.Detail, dark(1.1), [0.3, 0.5]);
    }

    if (kind === "loafer") {
      // The apron: one raised seam in a clean U from under the saddle round the toe.
      const seam: [number, number][] = [];
      for (let i = 0; i <= 3; i++) seam.push([lerp(0.6, 0.81, i / 3), PI / 2 - 0.74]);
      for (let i = 1; i < 10; i++) {
        const a = -PI / 2 + (PI * i) / 10;
        seam.push([0.81 + 0.1 * Math.cos(a) ** 0.8, PI / 2 + 0.74 * Math.sin(a)]);
      }
      for (let i = 3; i >= 0; i--) seam.push([lerp(0.6, 0.81, i / 3), PI / 2 + 0.74]);
      line(seam, 0.0006, 0.002, Group.Cloth, WHITE);
      line(seam, -0.0002, 0.0028, Group.Detail, dark(0.8), 3);
      // The saddle, down to the welt on both sides, with the slot cut in it.
      strip(0.53, 0.635, 0.1, PI - 0.1, 0.0036);
      both([[0.53, 0], [0.532, 0.45], [0.53, 1], [0.53, 1.42]], 0.0012, 0.0009, dark(0.7));
      both([[0.635, 0], [0.633, 0.45], [0.635, 1], [0.635, 1.42]], 0.0012, 0.0009, dark(0.7));
      line([[0.584, PI / 2 - 0.3], [0.582, PI / 2], [0.584, PI / 2 + 0.3]], 0.0036, 0.0022, Group.Detail, colours.lining);
      // The back seam of the heel.
      both([[0.17, 1.45], [0.15, 0.9], [0.13, 0.4]], 0.0004, 0.0009, dark(0.9));
    }
    if (kind === "oxford" || kind === "derby") {
      // Two facings over the tongue, each with its stitched edge.
      strip(0.43, 0.65, PI / 2 - 0.62, PI / 2 - 0.13, 0.0024);
      strip(0.43, 0.65, PI / 2 + 0.13, PI / 2 + 0.62, 0.0024);
      strip(0.41, 0.64, PI / 2 - 0.13, PI / 2 + 0.13, 0.0006, Group.Detail, dark(0.55));
      both([[0.43, 0.13], [0.54, 0.13], [0.65, 0.14]], 0.0026, 0.0009, dark(0.8));
      laces(0.45, 0.615, 5, 0.25, colours.lace, false);
      if (kind === "oxford") {
        // Closed lacing: the quarters run down into one seam, and a straight toe cap.
        both([[0.65, 0.14], [0.655, 0.6], [0.56, 0.85], [0.36, 1.2], [0.22, 1.45]], 0.0005, 0.001, dark(0.8));
        line(Array.from({ length: 13 }, (_, i) => [0.82, 0.08 + ((PI - 0.16) * i) / 12] as [number, number]), 0.0006, 0.0012, Group.Detail, dark(0.8), 3);
              } else {
        // Open lacing: the quarters lie over the vamp and sweep back to the sole.
        both([[0.65, 0.15], [0.66, 0.55], [0.62, 0.72], [0.5, 1], [0.42, 1.56]], 0.0012, 0.0016, dark(0.75));
      }
      both([[0.17, 1.45], [0.16, 0.9], [0.12, 0.3], [0.1, 0]], 0.0004, 0.0009, dark(0.9));
    }
    if (kind === "sneaker" || kind === "runner") {
      strip(0.43, 0.7, PI / 2 - 0.6, PI / 2 - 0.15, 0.0026);
      strip(0.43, 0.7, PI / 2 + 0.15, PI / 2 + 0.6, 0.0026);
      laces(0.455, 0.67, 5, 0.27, colours.lace, true);
      // The heel tab; a running shoe has its toe and side overlays, a leather sneaker is left clean.
      strip(0.01, 0.12, 0.3, PI - 0.3, 0.0024, kind === "runner" ? Group.Detail : Group.Cloth, kind === "runner" ? colours.trim : WHITE);
      if (kind === "runner") {
        line(Array.from({ length: 13 }, (_, i) => {
          const a = -PI / 2 + (PI * i) / 12;
          return [0.76 + 0.09 * Math.cos(a), PI / 2 + 1.46 * Math.sin(a)] as [number, number];
        }), 0.0004, 0.0011, Group.Detail, dark(1.1), 3);
      }
      both([[0.7, 0.62], [0.55, 0.85], [0.34, 0.95], [0.16, 0.75], [0.1, 0.45]], 0.0005, kind === "runner" ? 0.0026 : 0.0007, dark(1.1));
    }

    // A chukka's two quarters lie over the vamp, laced open through two eyelets in front of where a trouser
    // hem falls, and run back to the sole.
    if (kind === "chukka") {
      strip(0.43, 0.62, PI / 2 - 0.66, PI / 2 - 0.14, 0.0026);
      strip(0.43, 0.62, PI / 2 + 0.14, PI / 2 + 0.66, 0.0026);
      laces(0.47, 0.57, 2, 0.26, colours.lace, false);
      both([[0.62, 0.14], [0.62, 0.5], [0.52, 0.75], [0.4, 1.05], [0.33, 1.56]], 0.0016, 0.0016, dark(0.7));
    }
    if (boot) {
      // The shaft round the ankle, over the top of the upper.
      const n = 40;
      const ankleZ = (y: number) => legAxis(side, y)[2] - ANKLE[2];
      const ankleX = (y: number) => Math.abs(legAxis(side, y)[0]) - ANKLE[0];
      const ring = (y: number, rx: number, rz: number, zo: number, ao: number, dip = 0) => {
        const r = Array.from({ length: n }, (_, k) => {
          const a = -PI + (TAU * k) / n;
          const front = Math.max(0, Math.cos(a));
          const yy = y - dip * front ** 6;
          return vtx([ankleX(y) + Math.sin(a) * rx, yy, ankleZ(y) + zo + Math.cos(a) * rz], 0.2 + 0.16 * (a / PI), 0.5 + (0.1 - y) * 2, ao);
        });
        r.push(r[0]!);
        return r;
      };
      // A chelsea's shaft is close; a chukka's is short and stands a little open.
      const slim = kind === "chelsea" ? 0.0022 : 0;
      const stations: [number, number, number, number, number][] = ([
        [0.058, 0.0435, 0.058, 0.005, 0.9], [0.075, 0.043, 0.055, 0.004, 1], [0.095, 0.0405, 0.0485, 0.001, 1],
        [0.12, 0.0405, 0.046, 0, 1], [shaftTop - 0.02, 0.042, 0.047, 0, 1], [shaftTop, 0.0432, 0.0485, 0, 0.95],
      ] as const).map(([y, rx, rz, zo, ao]) => [y, rx - (y > 0.08 ? slim : 0), rz - (y > 0.08 ? slim : 0), zo, ao]);
      const shaft = stations.map(([y, rx, rz, zo, ao]) => ring(y, rx, rz, zo, ao));
      const axis = (p: V3): V3 => sub(p, legAxis(side, p[1]));
      b.surface(shaft, axis);
      const lip = ring(shaftTop + 0.001, 0.04 - slim, 0.045 - slim, 0, 0.7), deep = ring(shaftTop - 0.03, 0.038 - slim, 0.043 - slim, 0, 0.25);
      b.surface([shaft[shaft.length - 1]!, lip, deep], axis);
      const onShaft = (y: number, a: number, lift: number): V3 => {
        const rx = table(stations.map((q) => [q[0], q[1]] as const), y) + lift;
        const rz = table(stations.map((q) => [q[0], q[2]] as const), y) + lift;
        return at(ankleX(y) + Math.sin(a) * rx, y, ankleZ(y) + table(stations.map((q) => [q[0], q[3]] as const), y) + Math.cos(a) * rz);
      };
      if (kind === "chelsea") {
        // Elastic gussets at both sides, and the pull tab at the back.
        for (const a0 of [PI / 2, -PI / 2]) {
          const cells = Array.from({ length: 9 }, (_, i) => {
            const y = lerp(0.064, shaftTop - 0.003, i / 8), half = lerp(0.16, 0.66, i / 8);
            return Array.from({ length: 9 }, (_, j) => {
              const p = onShaft(y, a0 + lerp(-half, half, j / 8), j === 0 || j === 8 ? 0.0004 : 0.0018 + (j % 2) * 0.0007);
              return b.vtx(p, 0.2, 0.5, 0, 0, -1, 0, 0, j % 2 ? 1 : 0.75);
            });
          });
          b.surface(cells, axis, Group.Detail, dark(0.75));
        }
        b.tube([onShaft(shaftTop - 0.028, PI + 0.17, 0.0016), onShaft(shaftTop + 0.012, PI + 0.14, 0.001), onShaft(shaftTop + 0.019, PI, 0.001), onShaft(shaftTop + 0.012, PI - 0.14, 0.001), onShaft(shaftTop - 0.028, PI - 0.17, 0.0016)], 0.0022, 6, Group.Detail, colours.trim);
      } else {
        // The shaft's edge, bound like the low shoes' mouth.
        b.tube(Array.from({ length: 21 }, (_, i) => onShaft(shaftTop, (TAU * i) / 20, 0.0006)), 0.0015, 4, Group.Detail, colours.trim);
      }
    }
  }

  // ---- what trousers must clear: a boot's shaft, and the heel exactly as this last has it
  for (const side of [1, -1]) {
    const seg = side > 0 ? "legL" : "legR";
    const grid = new RadiusGrid(seg, bodyGrid().body[seg].rows, bodyGrid().body[seg].cols, stack.grids[seg].data.slice());
    if (boot) liftShaft(grid, shaftTop);
    for (let i = 0; i <= 40; i++) {
      for (let j = 0; j <= 24; j++) {
        const t = (0.5 * i) / 40;
        const c = segCoords(seg, world(side, ...upperAt(last, t, (PI * j) / 24, 0.003)));
        if (Math.abs(c.th) < 1.15 || c.r > 0.1) continue;
        clear(grid, c.m, c.th, c.r + 0.0025);
      }
    }
    stack.commit(grid, () => true);
  }
  stack.shoe = (side, wx, wz) => {
    const c = Math.cos(YAW), s = Math.sin(YAW);
    const X = wx * side - ANKLE[0], Z = wz - ANKLE[2];
    const x = X * c - Z * s, t = tOf(X * s + Z * c);
    return t < 0 || t > 1 ? 0 : heightAt(last, x, t);
  };

  // The ankle runs on down into the shoe: an edge cut in the body above the shoe's mouth would show as teeth.
  const bare = ankle === "shaded" ? ANKLE_TOP - 0.02 : boot ? shaftTop - 0.025 : 0.045;
  // The whole foot goes: the lining and the ankle above it close the mouth, and no toe can come through.
  const covers: Hidden = (seg, m) => seg === 5 || ((seg === segCode("legL") || seg === segCode("legR")) && m < bare);
  return { builder: b, covers };
}

/** Raises the four grid points round (m, th) to at least r. */
function clear(g: RadiusGrid, m: number, th: number, r: number) {
  const fi = ((m - g.lo) / (g.hi - g.lo)) * (g.rows - 1), fj = ((th + PI) / TAU) * g.cols;
  for (const i of [Math.floor(fi), Math.ceil(fi)]) {
    for (const j of [Math.floor(fj), Math.ceil(fj)]) {
      if (i < 0 || i >= g.rows) continue;
      const k = i * g.cols + (((j % g.cols) + g.cols) % g.cols);
      g.data[k] = Math.max(g.data[k]!, r);
    }
  }
}

/** The radius a trouser leg must clear round a boot's shaft. */
function liftShaft(g: RadiusGrid, top: number) {
  for (let i = 0; i < g.rows; i++) {
    const m = g.m(i);
    if (m > top + 0.005) continue;
    for (let j = 0; j < g.cols; j++) {
      const k = i * g.cols + j;
      g.data[k] = Math.max(g.data[k]!, 0.052 + 0.012 * smoothstep(0.095, 0.06, m) * Math.abs(Math.cos(g.th(j))));
    }
  }
}
