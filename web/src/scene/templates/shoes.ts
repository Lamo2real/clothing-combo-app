// Four lasts: loafer, lace-up, boot and sneaker. A pair is built from one shape and its mirror, so the
// outer side of the atlas is on the outside of both shoes.
import { RadiusGrid, bodyGrid, legAxis, segCoords, segPoint } from "../body";
import type { SceneGarment } from "../../shared/scene";
import { PI, TAU, angDiff, bump, lerp, smoothstep, sub, table, type V3 } from "./math";
import { Builder, Group, WHITE, type Hidden, type Rgb, type Vtx } from "./mesh";
import { Stack, segCode, type Region } from "./layers";
import { shoeKind, type ShoeKind } from "./styles";
import type { Built } from "./tops";

export const HEEL_Z = -0.076;
export const TOE_Z = 0.214;
const YAW = 0.105;
const ANKLE: V3 = [0.108, 0, -0.026];

export const shoeRegions: Region[] = [{ seg: "legL", u0: 0, v0: 0, u1: 1, v1: 1, top: 0, bottom: 1 }];

interface Last {
  /** half-width, top of the upper and top of the sole, all along t from heel (0) to toe (1). */
  w(t: number): number;
  h(t: number): number;
  sole(t: number): number;
  ground(t: number): number;
  opening: { z: number; rz: number; rx: number };
}

export function lastOf(kind: ShoeKind): Last {
  const sporty = kind === "sneaker" || kind === "runner";
  const toe = kind === "oxford" || kind === "derby" || kind === "chelsea" ? 0.028 : sporty ? 0.042 : 0.033;
  const low = kind === "loafer" ? -0.008 : 0;
  const welt = sporty ? 0.001 : 0;
  return {
    w: (t) => table([[0, 0.012], [0.008, 0.022], [0.025, 0.0315], [0.05, 0.0375], [0.085, 0.042], [0.22, 0.045], [0.42, 0.043], [0.6, sporty ? 0.053 : 0.051], [0.74, sporty ? 0.0535 : 0.0505], [0.86, sporty ? 0.048 : 0.043 + welt], [0.94, toe], [0.985, toe * 0.62], [1, 0.012]], t),
    h: (t) => table([[0, 0.066], [0.04, 0.083], [0.12, 0.086], [0.24, 0.083], [0.36, 0.099 + low], [0.47, 0.089 + low * 1.5], [0.6, 0.069 + low], [0.74, sporty ? 0.056 : 0.049 + low * 0.5], [0.87, sporty ? 0.052 : 0.039], [0.95, sporty ? 0.045 : 0.031], [1, 0.022]], t),
    sole: (t) => sporty
      ? lerp(kind === "runner" ? 0.04 : 0.033, kind === "runner" ? 0.028 : 0.027, smoothstep(0.2, 0.7, t))
      : lerp(0.024, kind === "loafer" ? 0.0095 : 0.012, smoothstep(0.25, 0.29, t)),
    ground: (t) => (sporty ? 0.011 * smoothstep(0.76, 1, t) ** 2 + 0.003 * smoothstep(0.1, 0, t) : 0.007 * bump(t - 0.4, 0.085) + 0.005 * smoothstep(0.8, 1, t) ** 2),
    // Close round the ankle: a gap wider than a finger shows as a black hole. A loafer is cut longer in front.
    opening: kind === "loafer" ? { z: 0.008, rz: 0.052, rx: 0.038 } : { z: 0.001, rz: 0.044, rx: 0.037 },
  };
}

const zOf = (t: number) => lerp(HEEL_Z, TOE_Z, t);
const tOf = (z: number) => (z - HEEL_Z) / (TOE_Z - HEEL_Z);

/** Shoe-local (x toward the outer side, up, along the foot) to the world. */
function world(side: number, x: number, y: number, z: number): V3 {
  const c = Math.cos(YAW), s = Math.sin(YAW);
  return [side * (ANKLE[0] + x * c + z * s), y, ANKLE[2] - x * s + z * c];
}

const NX = 2.7, NY = 2.3;
/** A point of the upper: psi = 0 at the outer sole edge, PI/2 on top, PI at the inner edge. */
export function upperAt(last: Last, t: number, psi: number, lift = 0): [number, number, number] {
  const c = Math.cos(psi), s = Math.abs(Math.sin(psi));
  const w = last.w(t) + lift, sole = last.sole(t), h = last.h(t) + lift;
  return [w * Math.sign(c) * Math.abs(c) ** (2 / NX), sole + (h - sole) * s ** (2 / NY), zOf(t)];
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
  const shaftTop = kind === "chelsea" ? 0.185 : 0.142;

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
    const K = Math.round(36 * detail), N = 2 * Math.round(11 * detail);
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
      const t = tOf(z), w = last.w(t), sole = last.sole(t);
      const cos = Math.min(0.999, (Math.abs(x) / w) ** (NX / 2));
      const y = sole + (last.h(t) - sole) * Math.sqrt(1 - cos * cos) ** (2 / NY);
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
      const meet = (grow: number, level: number, ao: number) => {
        const r = loopLocal.map((_, i) => {
          const th = round[0]! + (start - round[0]!) / round.length + (turn * TAU * i) / round.length;
          const p = segPoint(leg, level, th, stack.grids[leg].get(level, th) + grow);
          return b.vtx(p, 0.5, 0.5, 0, 0, -1, 0, 0, ao);
        });
        r.push(r[0]!);
        return r;
      };
      // Down to just inside the ankle, level all round, where the mannequin's own skin takes over.
      // It goes on up as one smooth tube: the mannequin's ankle, cut off where the shoe ends, showed as
      // a torn grey patch.
      const lit = ankle === "shaded" ? [0.9, 0.8, 0.55] : [1, 1, 1];
      const up = ankle
        ? [meet(0.0008, 0.064, lit[0]!), meet(0.0008, 0.085, lit[0]!), meet(0.0008, 0.11, lit[1]!), meet(0.0008, 0.138, lit[2]!), meet(0.0012, ANKLE_TOP, lit[2]!)]
        : [meet(-0.002, 0.068, 0.96)];
      b.surface([inner, ...up], () => [0, 1, 0], Group.Detail, colours.skin);
    }
    // Heel and toe ends.
    for (const [row, t, dir] of [[rows[0]!, 0, -1], [rows[K]!, 1, 1]] as const) {
      const mid = vtx([0, lerp(last.sole(t), last.h(t), 0.45), zOf(t) + dir * 0.0015], t, 0.5);
      // All round, the bottom edge included: a missing last wedge showed as a black notch.
      for (let j = 0; j <= N; j++) b.facing(mid, row[j]!, row[(j + 1) % (N + 1)]!, sub(at(0, 0.04, TOE_Z * dir + 0), at(0, 0.04, 0)), Group.Cloth, WHITE);
    }

    // ---- sole
    const outline: [number, number][] = [];
    const M = Math.round(26 * detail);
    for (let i = 0; i <= M; i++) outline.push([1, 0.5 - 0.5 * Math.cos((PI * i) / M)]);
    for (let i = M; i >= 0; i--) outline.push([-1, 0.5 - 0.5 * Math.cos((PI * i) / M)]);
    const welt = kind === "sneaker" || kind === "runner" ? 0.0028 : 0.0026;
    const edge = (grow: number, y: (t: number) => number, ao: number) => {
      const r = outline.map(([s, t]) => {
        const end = t < 1e-4 ? -0.0035 : t > 1 - 1e-4 ? 0.0022 : 0;
        return vtx([s * (last.w(t) + grow), y(t), zOf(t) + end], t, 0.98, ao);
      });
      r.push(r[0]!);
      return r;
    };
    const wall = [
      edge(welt - 0.005, (t) => last.ground(t), 0.6),
      edge(welt, (t) => last.ground(t) + 0.004, 0.85),
      edge(welt + 0.0006, (t) => (last.ground(t) + last.sole(t)) / 2, 1),
      edge(welt, (t) => last.sole(t) - 0.002, 1),
      edge(welt - 0.002, (t) => last.sole(t) + 0.0025, 1),
      edge(-0.004, (t) => last.sole(t) + 0.0035, 0.55),
    ];
    b.surface(wall, (p) => sub(p, at(0, p[1], Math.max(HEEL_Z + 0.03, Math.min(TOE_Z - 0.04, (p[2] - ANKLE[2]) / Math.cos(YAW))))), Group.Detail, colours.sole);
    const bottom = wall[0]!;
    for (let i = 0; i < M; i++) {
      const a = bottom[i]!, c = bottom[i + 1]!, d = bottom[2 * M + 1 - i]!, e = bottom[2 * M - i]!;
      b.facing(a, c, e, [0, -1, 0], Group.Detail, colours.sole);
      b.facing(a, e, d, [0, -1, 0], Group.Detail, colours.sole);
    }

    // ---- details
    const line = (pts: [number, number][], lift: number, r: number, group: Group, colour: Rgb) =>
      b.tube(pts.map(([t, psi]) => at(...upperAt(last, t, psi, lift))), r, 6, group, colour, [pts[0]![0], 0.5]);
    const strip = (t0: number, t1: number, psi0: number, psi1: number, lift: number, group: Group = Group.Cloth, colour: Rgb = WHITE) => {
      const cells = Array.from({ length: 7 }, (_, i) => {
        const t = lerp(t0, t1, i / 6);
        return Array.from({ length: 13 }, (_, j) => {
          const rim = i === 0 || i === 6 || j === 0 || j === 12;
          return up(t, lerp(psi0, psi1, j / 12), rim ? 0.0004 : lift, rim ? 0.72 : 1);
        });
      });
      b.surface(cells, centre, group, colour);
    };
    const laces = (t0: number, t1: number, n: number, half: number, colour: Rgb) => {
      for (let i = 0; i < n; i++) {
        const t = lerp(t0, t1, i / (n - 1)), t2 = lerp(t0, t1, Math.min(n - 1, i + 1) / (n - 1));
        for (const [a, c] of [[-half, half], [half, -half]] as const) {
          line([[t, PI / 2 + a], [(t + t2) / 2, PI / 2], [i === n - 1 ? t : t2, PI / 2 + c]], 0.0042, 0.0019, Group.Detail, colour);
        }
      }
      // The bow.
      for (const s of [1, -1]) {
        line([[t0, PI / 2], [t0 - 0.028, PI / 2 + s * 0.42], [t0 + 0.004, PI / 2 + s * 0.6], [t0 + 0.012, PI / 2 + s * 0.12]], 0.007, 0.002, Group.Detail, colour);
        line([[t0, PI / 2], [t0 + 0.04, PI / 2 + s * 0.3], [t0 + 0.085, PI / 2 + s * 0.5]], 0.0058, 0.0018, Group.Detail, colour);
      }
    };

    if (kind === "loafer") {
      // Moccasin seam round the apron, and the strap across it.
      const seam: [number, number][] = [];
      for (let i = 0; i <= 8; i++) seam.push([lerp(0.53, 0.82, i / 8), PI / 2 - 0.82 + 0.04 * i / 8]);
      for (let i = 1; i < 10; i++) {
        const a = -PI / 2 + (PI * i) / 10;
        seam.push([0.82 + 0.085 * Math.cos(a), PI / 2 + 0.78 * Math.sin(a)]);
      }
      for (let i = 8; i >= 0; i--) seam.push([lerp(0.53, 0.82, i / 8), PI / 2 + 0.82 - 0.04 * i / 8]);
      line(seam, 0.0006, 0.0024, Group.Cloth, WHITE);
      strip(0.565, 0.655, 0.28, PI - 0.28, 0.0044);
      line([[0.61, PI / 2 - 0.34], [0.612, PI / 2], [0.61, PI / 2 + 0.34]], 0.0052, 0.0022, Group.Detail, colours.trim);
    }
    if (kind === "oxford" || kind === "derby") {
      strip(0.47, 0.68, PI / 2 - 0.7, PI / 2 - 0.17, 0.0032);
      strip(0.47, 0.68, PI / 2 + 0.17, PI / 2 + 0.7, 0.0032);
      laces(0.505, 0.65, 4, 0.27, colours.lace);
      if (kind === "oxford") line(Array.from({ length: 13 }, (_, i) => [0.82, 0.12 + ((PI - 0.24) * i) / 12] as [number, number]), 0.0008, 0.0016, Group.Detail, colours.trim);
      line(Array.from({ length: 9 }, (_, i) => [0.16, 0.14 + ((PI - 0.28) * i) / 8] as [number, number]), 0.0005, 0.0012, Group.Detail, colours.trim);
    }
    if (kind === "sneaker" || kind === "runner") {
      strip(0.48, 0.7, PI / 2 - 0.6, PI / 2 - 0.16, 0.0036);
      strip(0.48, 0.7, PI / 2 + 0.16, PI / 2 + 0.6, 0.0036);
      laces(0.5, 0.68, 5, 0.26, colours.lace);
      strip(0.02, 0.13, 0.25, PI - 0.25, 0.003, kind === "runner" ? Group.Detail : Group.Cloth, kind === "runner" ? colours.trim : WHITE);
      // Toe bumper, in the sole's rubber.
      const bumper = [0.008, 0.02].map((dy) => Array.from({ length: 21 }, (_, i) => {
        const a = -PI / 2 + (PI * i) / 20;
        const t = 0.86 + 0.14 * Math.cos(a) ** 0.6;
        return vtx([Math.sin(a) * (last.w(Math.min(0.985, t)) + 0.0032), last.sole(t) + dy - 0.007, zOf(t) + 0.0012 * Math.cos(a)], t, 0.9);
      }));
      b.surface(bumper, centre, Group.Detail, colours.sole);
      if (kind === "runner") {
        for (const psi of [0.42, PI - 0.42]) line([[0.2, psi * 1], [0.38, psi < PI / 2 ? 0.75 : PI - 0.75], [0.62, psi < PI / 2 ? 0.3 : PI - 0.3]], 0.0012, 0.0035, Group.Detail, colours.trim);
      }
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
      const stations: [number, number, number, number, number][] = [
        [0.058, 0.047, 0.063, 0.007, 0.9], [0.075, 0.0465, 0.06, 0.006, 1], [0.095, 0.043, 0.051, 0.001, 1],
        [0.12, 0.0425, 0.047, 0, 1], [shaftTop - 0.02, 0.044, 0.048, 0, 1], [shaftTop, 0.0452, 0.0495, 0, 0.95],
      ];
      const shaft = stations.map(([y, rx, rz, zo, ao]) => ring(y, rx, rz, zo, ao));
      const axis = (p: V3): V3 => sub(p, legAxis(side, p[1]));
      b.surface(shaft, axis);
      const lip = ring(shaftTop + 0.001, 0.042, 0.046, 0, 0.7), deep = ring(shaftTop - 0.03, 0.04, 0.044, 0, 0.25);
      b.surface([shaft[shaft.length - 1]!, lip, deep], axis);
      const onShaft = (y: number, a: number, lift: number): V3 => {
        const rx = table([[0.058, 0.047], [0.095, 0.043], [0.12, 0.0425], [shaftTop, 0.0452]], y) + lift;
        const rz = table([[0.058, 0.063], [0.095, 0.051], [0.12, 0.047], [shaftTop, 0.0495]], y) + lift;
        return at(ankleX(y) + Math.sin(a) * rx, y, ankleZ(y) + Math.cos(a) * rz);
      };
      if (kind === "chelsea") {
        // Elastic gussets at both sides, and the pull tab at the back.
        for (const a0 of [PI / 2, -PI / 2]) {
          const cells = Array.from({ length: 9 }, (_, i) => {
            const y = lerp(0.082, shaftTop - 0.003, i / 8), half = lerp(0.18, 0.5, i / 8);
            return Array.from({ length: 9 }, (_, j) => {
              const p = onShaft(y, a0 + lerp(-half, half, j / 8), j === 0 || j === 8 ? 0.0004 : 0.0018 + (j % 2) * 0.0007);
              return b.vtx(p, 0.2, 0.5, 0, 0, -1, 0, 0, j % 2 ? 1 : 0.75);
            });
          });
          b.surface(cells, axis, Group.Detail, colours.trim);
        }
        b.tube([onShaft(shaftTop - 0.025, PI, 0.002), onShaft(shaftTop + 0.016, PI, 0.001), onShaft(shaftTop + 0.016, PI - 0.18, 0.001), onShaft(shaftTop - 0.025, PI - 0.18, 0.002)], 0.0028, 6, Group.Detail, colours.trim);
      } else {
        for (const y of [0.104, 0.124]) {
          for (const s of [1, -1]) b.disc(onShaft(y, s * 0.3, 0.001), sub(onShaft(y, s * 0.3, 0.02), onShaft(y, s * 0.3, 0)), 0.0042, 0.002, 8, Group.Metal, colours.metal);
          b.tube([onShaft(y, -0.3, 0.003), onShaft(y, 0, 0.005), onShaft(y, 0.3, 0.003)], 0.0019, 6, Group.Detail, colours.lace);
        }
        b.tube(Array.from({ length: 6 }, (_, i) => onShaft(lerp(0.075, shaftTop, i / 5), lerp(0.14, 0.5, i / 5), 0.0012)), 0.0016, 4, Group.Detail, colours.trim);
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
    if (t < 0 || t > 1) return 0;
    const u = Math.abs(x) / last.w(t);
    return u >= 1 ? 0 : last.sole(t) + (last.h(t) - last.sole(t)) * (1 - u ** NX) ** (1 / NY);
  };

  // The ankle runs on down into the shoe: an edge cut in the body above the shoe's mouth would show as teeth.
  const bare = ankle ? ANKLE_TOP - 0.02 : boot ? shaftTop - 0.025 : 0.045;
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
