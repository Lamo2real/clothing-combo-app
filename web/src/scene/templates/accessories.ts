// Belt, watch, tie, scarf, cap and socks.
import { ARM_LENGTH, Y0, armFrame, bodyGrid, buildMannequin, neckAt, segCoords, segPoint, segRay, torsoZ } from "../body";
import { PI, TAU, add, addm, angDiff, clamp, cross, dot, lerp, mix, mul, norm, smoothstep, sub, type V3 } from "./math";
import { Builder, Group, WHITE, type Hidden, type Rgb, type Vtx } from "./mesh";
import { Stack, gridOf, onGrid, pushOut, type Region } from "./layers";
import { waistY } from "./bottoms";
import { mAtY } from "./tops";
import type { Built } from "./tops";
import type { SceneGarment } from "../../shared/scene";

export interface AccessoryColours { metal: Rgb; dark: Rgb; face: Rgb; own: Rgb }

const none: Hidden = () => false;
const fromAxis = (p: V3): V3 => [p[0], Math.max(0, p[1] - Y0), p[2] - torsoZ(Math.min(p[1], Y0))];

const WHOLE = (seg: "torso" | "armL" | "legL", top: number, bottom: number): Region => ({ seg, u0: 0, v0: 0, u1: 1, v1: 1, top, bottom });

export function buildBelt(stack: Stack, colours: AccessoryColours): Built {
  const b = new Builder();
  const grid = stack.grids.torso.clone();
  const N = 80;
  const profile: [number, number, number][] = [[-0.037, 0.0006, 0.6], [-0.035, 0.0055, 0.95], [-0.021, 0.0064, 1], [-0.007, 0.0055, 1], [-0.005, 0.0006, 0.7]];
  const rows = profile.map(([dm, lift, ao], i) => Array.from({ length: N + 1 }, (_, j) => {
    const th = -PI + (TAU * j) / N;
    const m = waistY(th) + dm;
    const r = grid.get(m, th) + lift;
    return b.vtx(segPoint("torso", m, th, r), j / N, (i / (profile.length - 1)) * 0.5, th * r, dm, 0, m, angDiff(th, 0), ao);
  }));
  for (const r of rows) r[N] = { ...r[N]!, p: r[0]!.p };
  b.surface(rows, fromAxis);
  const at = (dm: number, x: number, lift: number) => {
    const th = x / grid.get(waistY(0) + dm, 0);
    const m = waistY(th) + dm;
    return segPoint("torso", m, th, grid.get(m, th) + lift);
  };
  // Buckle frame and prong.
  const frame = [[-0.04, -0.029], [-0.003, -0.029], [0.002, -0.025], [0.002, 0.022], [-0.003, 0.027], [-0.04, 0.027], [-0.044, 0.022], [-0.044, -0.025], [-0.04, -0.029]];
  b.tube(frame.map(([dm, x]) => at(dm!, x!, 0.0092)), 0.0028, 8, Group.Metal, colours.metal);
  b.tube([at(-0.021, -0.028, 0.01), at(-0.021, 0.0, 0.0115), at(-0.021, 0.025, 0.012)], 0.0017, 6, Group.Metal, colours.metal);
  // The tail of the strap and its keeper.
  const tail = (dm: number) => Array.from({ length: 11 }, (_, i) => {
    const t = i / 10, x = lerp(0.0, 0.105, t);
    const narrow = smoothstep(0.82, 1, t);
    const p = at(lerp(dm, -0.021, narrow * 0.8), x, 0.0086);
    return b.vtx(p, 0.5 + x, dm < -0.02 ? 0.45 : 0.05, x, dm, 0, waistY(0) + dm, x / 0.17, 1);
  });
  b.surface([tail(-0.034), tail(-0.008)], fromAxis);
  b.tube([at(-0.037, 0.064, 0.0098), at(-0.021, 0.064, 0.0108), at(-0.005, 0.064, 0.0098)], 0.0034, 6, Group.Cloth, WHITE, [0.56, 0.25]);
  // The buckle goes under a jacket with the strap.
  b.claim(0, (p) => ({ seg: 0, ...segCoords("torso", p) }));
  stack.commit(gridOf("torso", (m, th) => grid.get(m, th) + (Math.abs(th) < 0.9 ? 0.0145 : 0.0068)), (m, th) => m <= waistY(th) + 0.012 && m >= waistY(th) - 0.056);
  return { builder: b, covers: (seg, m, th) => seg === 0 && m < waistY(th) - 0.012 && m > waistY(th) - 0.03 };
}

export function buildWatch(g: SceneGarment, colours: AccessoryColours): Built {
  const b = new Builder();
  // Snug on the wrist itself, above the joint, where a shirt cuff can fall over it.
  const grid = bodyGrid().body.armL;
  const sport = g.sub === "sports watch";
  const s0 = ARM_LENGTH - 0.013;
  const N = 40;
  const radius = (s: number, th: number) => grid.get(s, th) + 0.0006;
  const profile: [number, number, number][] = [[-0.0095, -0.0006, 0.45], [-0.0085, 0.0019, 0.85], [-0.004, 0.0023, 1], [0.004, 0.0023, 1], [0.0085, 0.0019, 0.85], [0.0095, -0.0006, 0.45]];
  const rows = profile.map(([ds, lift, ao], i) => Array.from({ length: N + 1 }, (_, j) => {
    const th = -PI + (TAU * j) / N;
    const p = segPoint("armL", s0 + ds, th, radius(s0 + ds, th) + lift);
    return b.vtx(p, j / N, 0.6 + (0.4 * i) / 5, th * 0.03, ds, -1, 0, 0, ao);
  }));
  for (const r of rows) r[N] = { ...r[N]!, p: r[0]!.p };
  b.surface(rows, (p) => sub(p, armFrame(1, s0).o));

  const R = sport ? 0.0195 : 0.0175;
  const side = PI / 2;
  const frame = armFrame(1, s0);
  const out = segRay("armL", s0, side).d;
  const base = segPoint("armL", s0, side, radius(s0, side) + 0.0004);
  b.disc(base, out, R, 0.0068, 32, Group.Metal, colours.metal);
  // Worn on the left wrist: twelve toward the little finger, the crown toward the hand.
  const up = norm(sub(mul(frame.v, -1), mul(out, dot(mul(frame.v, -1), out))));
  const right = norm(cross(mul(out, -1), up));
  const onFace = (x: number, y: number, h: number) => addm(addm(addm(base, out, h), right, x), up, y);
  const face = (r: number, h: number) => Array.from({ length: 33 }, (_, k) => {
    const a = (TAU * k) / 32;
    return b.vtx(onFace(Math.sin(a) * r, Math.cos(a) * r, h), 0.25 + Math.sin(a) * (r / R) * 0.25, 0.25 - Math.cos(a) * (r / R) * 0.25, 0, 0);
  });
  const rim = face(R * 0.84, 0.0072), middle = face(R * 0.45, 0.0074);
  rim[32] = { ...rim[32]!, p: rim[0]!.p };
  middle[32] = { ...middle[32]!, p: middle[0]!.p };
  b.surface([middle, rim], () => out);
  const centre = b.vtx(onFace(0, 0, 0.0075), 0.25, 0.25);
  for (let k = 0; k < 32; k++) b.facing(centre, middle[k]!, middle[k + 1]!, out, Group.Cloth, WHITE);
  b.tube(Array.from({ length: 33 }, (_, k) => onFace(Math.sin((TAU * k) / 32) * R * 0.89, Math.cos((TAU * k) / 32) * R * 0.89, 0.0073)), sport ? 0.0022 : 0.0015, 6, Group.Metal, sport ? colours.dark : colours.metal);
  b.tube([onFace(0, 0, 0.0081), onFace(-0.0054, 0.0033, 0.0081)], 0.0008, 4, Group.Metal, colours.dark);
  b.tube([onFace(0, 0, 0.0086), onFace(0.0074, 0.0065, 0.0086)], 0.0006, 4, Group.Metal, colours.dark);
  b.disc(onFace(R * 0.99, 0, 0.0036), right, 0.0026, 0.003, 10, Group.Metal, colours.metal);
  return { builder: b, covers: none };
}

export const tieSpan = { top: 1.537, bottom: 1.072 };

export function buildTie(stack: Stack): Built {
  const b = new Builder();
  const grid = stack.grids.torso.clone();
  const region = WHOLE("torso", tieSpan.top, tieSpan.bottom);
  const half = (m: number) => (m > 1.13 ? lerp(0.038, 0.0125, clamp((m - 1.13) / 0.36, 0, 1)) : lerp(0.001, 0.038, clamp((m - tieSpan.bottom) / 0.058, 0, 1)));
  const top = mAtY(grid, 0, tieSpan.top);
  // Metres across as an angle: up by the neck the rays tilt, and the same angle spans less of the chest.
  const turn = (m: number, x: number) => x / segPoint("torso", m, PI / 2, grid.get(m, 0))[0];
  const at = (m: number, x: number, lift: number): V3 => segPoint("torso", m, turn(m, x), grid.get(m, turn(m, x)) + lift);
  const vtx = (m: number, x: number, lift: number, ao = 1) =>
    b.vtx(at(m, x, lift), clamp(0.5 + x / 0.09, 0, 1), clamp((region.top - m) / (region.top - region.bottom), 0, 1), x, m, 0, m, turn(m, x), ao);
  const xs: [number, number, number][] = [[-1.02, 0.0002, 0.7], [-0.9, 0.0042, 0.95], [-0.3, 0.0058, 1], [0.3, 0.0058, 1], [0.9, 0.0042, 0.95], [1.02, 0.0002, 0.7]];
  const rows = Array.from({ length: 27 }, (_, i) => {
    const m = lerp(tieSpan.bottom, top - 0.012, i / 26);
    return xs.map(([k, l, ao]) => vtx(m, k * half(m), l, ao));
  });
  b.surface(rows, fromAxis);
  // The knot.
  const knot = ([[-0.038, 0.0105, 0.003, 0.7], [-0.035, 0.012, 0.0095, 0.9], [-0.017, 0.015, 0.012, 1], [-0.004, 0.0162, 0.0095, 1], [0.003, 0.0105, 0.002, 0.7]] as const)
    .map(([dm, w, lift, ao]) => [-1.05, -0.8, 0, 0.8, 1.05].map((k, i) => vtx(top + dm, k * w, i === 0 || i === 4 ? 0.001 : lift, ao)));
  b.surface(knot, fromAxis);
  // The knot stands further out than the blade: a sweater over it has to clear that too, or it came through.
  stack.commit(gridOf("torso", (m, th) => grid.get(m, th) + (m > top - 0.05 ? 0.0125 : 0.0062)), (m, th) => m <= top + 0.004 && m >= tieSpan.bottom && Math.abs(th) < 0.3);
  return { builder: b, covers: none };
}

export function buildScarf(stack: Stack): Built {
  const b = new Builder();
  const grid = stack.grids.torso.clone();
  const N = 56, S = 14;
  // The loop round the neck: a soft roll lying on the collar.
  const rows: Vtx[][] = [];
  for (let i = 0; i <= N; i++) {
    const th = -PI + (TAU * i) / N;
    const front = smoothstep(2.2, 0, Math.abs(th));
    const y = lerp(1.598, 1.53, front) + 0.004 * Math.sin(th * 3);
    const e = neckAt(y);
    const m = mAtY(grid, angDiff(th, 0), y - 0.012);
    const onCloth = segPoint("torso", m, th, grid.get(m, th));
    const reach = Math.min(e.a + 0.027, Math.max(Math.hypot(onCloth[0], onCloth[2] - e.z) - 0.01, e.a + 0.012));
    const c: V3 = [Math.sin(th) * reach, y, e.z + Math.cos(th) * reach];
    const radial: V3 = [Math.sin(th), 0, Math.cos(th)];
    rows.push(Array.from({ length: S + 1 }, (_, k) => {
      const a = (TAU * k) / S;
      const wr = 1 + 0.14 * Math.sin(th * 9 + a * 2);
      const p = pushOut(add(addm(c, radial, Math.cos(a) * 0.021 * wr), [0, Math.sin(a) * 0.028 * wr, 0]), 0.009);
      return b.vtx(p, k / S, i / N * 0.4, a * 0.02, th * 0.12, -1, 0, 0, 0.86 + 0.14 * Math.sin(a));
    }));
  }
  for (const r of rows) r[S] = { ...r[S]!, p: r[0]!.p };
  rows[N] = rows[0]!.map((v, k) => ({ ...rows[N]![k]!, p: v.p }));
  b.surface(rows, (p) => [p[0], p[1] - 1.55, p[2] - neckAt(p[1]).z]);
  // Two ends down the front, one longer.
  for (const [x0, bottom, lift, v0] of [[0.043, 1.11, 0.017, 0.4], [-0.04, 1.2, 0.0115, 0.7]] as const) {
    const steps = 22;
    const end = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps, y = lerp(1.535, bottom, t);
      const m = mAtY(grid, 0, y);
      const width = lerp(0.05, 0.078, smoothstep(0, 0.45, t));
      return [-0.5, -0.3, 0, 0.3, 0.5].map((k, j) => {
        const x = x0 * (0.7 + 0.3 * t) + k * width;
        const th = x / grid.get(m, x / 0.15);
        const wave = 0.0032 * Math.sin(j * 2.2 + t * 7) + (j === 0 || j === 4 ? -0.0028 : 0);
        const p = pushOut(segPoint("torso", m, th, grid.get(m, th) + lift + wave), 0.009);
        return b.vtx(p, j / 4, v0 + t * 0.3, x, y, -1, m, th, j % 2 ? 0.9 : 1);
      });
    });
    b.surface(end, fromAxis);
    const last = end[steps]!;
    for (let j = 0; j <= 10; j++) {
      const p = mix(b.at(last[0]!.p), b.at(last[4]!.p), j / 10);
      b.tube([p, add(p, [0, -0.028, 0.001])], 0.0016, 4, Group.Cloth, WHITE, [j / 10, v0 + 0.3]);
    }
  }
  return { builder: b, covers: none };
}

export function buildCap(): Built {
  const b = new Builder();
  const C: V3 = [0, 1.752, -0.004];
  const R: V3 = [0.086, 0.11, 0.108];
  const N = 48, K = 12;
  const rim = (psi: number) => lerp(1.737, 1.782, (1 + Math.cos(psi)) / 2);
  const point = (psi: number, t: number): V3 => {
    const e0 = Math.asin(clamp((rim(psi) - C[1]) / R[1], -1, 1));
    const e = lerp(e0, PI / 2, t);
    return [C[0] + Math.sin(psi) * Math.cos(e) * R[0], C[1] + Math.sin(e) * R[1] + 0.004 * t, C[2] + Math.cos(psi) * Math.cos(e) * R[2]];
  };
  const rows = Array.from({ length: K }, (_, i) => Array.from({ length: N + 1 }, (_, j) => {
    const psi = -PI + (TAU * j) / N, t = i / K;
    const seam = j % 8 === 0 ? -0.0016 : 0;
    const p = point(psi, t);
    return b.vtx(add(p, mul(norm(sub(p, C)), seam)), j / N, 1 - t * 0.7, psi * 0.09, t * 0.14, -1, 0, 0, seam ? 0.82 : i === 0 ? 0.8 : 1);
  }));
  for (const r of rows) r[N] = { ...r[N]!, p: r[0]!.p };
  b.surface(rows, (p) => sub(p, C));
  const apex = b.vtx(point(0, 1), 0.5, 0.3);
  for (let j = 0; j < N; j++) b.facing(apex, rows[K - 1]![j]!, rows[K - 1]![j + 1]!, [0, 1, 0], Group.Cloth, WHITE);
  b.disc(point(0, 1), [0, 1, 0], 0.008, 0.005, 12, Group.Cloth, WHITE);
  // The peak: two skins with an edge.
  const peak = (under: boolean) => Array.from({ length: 7 }, (_, i) => Array.from({ length: 25 }, (_, j) => {
    const psi = lerp(-1.0, 1.0, j / 24), f = i / 6;
    const from = point(psi, 0.02);
    const reach = 0.078 * Math.sqrt(Math.max(0, 1 - (psi / 1.02) ** 2));
    const x = from[0] * (1 + 0.06 * f), z = from[2] + reach * f;
    const y = from[1] - 0.012 * f * f - 0.007 * f * psi * psi - (under ? 0.0045 : 0);
    return b.vtx([x, y, z], j / 24, 0.02 + f * 0.25, x, z, -1, 0, 0, under ? 0.55 : 1);
  }));
  const top = peak(false), bottom = peak(true);
  b.surface(top, () => [0, 1, 0]);
  b.surface(bottom, () => [0, -1, 0]);
  b.surface([top[6]!, bottom[6]!], () => [0, 0, 1]);
  return { builder: b, covers: none };
}

export function sockTop(sub: string) {
  return sub === "athletic socks" ? 0.215 : 0.3;
}

export function buildSocks(g: SceneGarment, stack: Stack, bare: boolean): Built {
  const b = new Builder();
  const top = sockTop(g.sub);
  const bottom = 0.06;
  for (const seg of ["legL", "legR"] as const) {
    const grid = stack.lay(gridOf(seg, (m, th) => stack.grids[seg].get(m, th) + 0.0024), 0.0024);
    const region: Region = { seg, u0: seg === "legL" ? 0.5 : 0, u1: seg === "legL" ? 1 : 0.5, v0: 0, v1: 1, top, bottom };
    const N = 40;
    const ms: [number, number, number][] = [];
    for (let i = 0; i <= 14; i++) ms.push([lerp(bottom, top - 0.04, i / 14), 0, 1]);
    for (let i = 1; i <= 4; i++) ms.push([top - 0.04 + 0.01 * i, 0.0016, 1]);
    ms.push([top + 0.002, -0.0018, 0.6]);
    const rows = ms.map(([m, lift, ao]) => Array.from({ length: N + 1 }, (_, j) => {
      const th = -PI + (TAU * j) / N;
      const rib = lift > 0 ? (j % 2 ? 0.0006 : -0.0004) : 0;
      return onGrid(b, grid, region, m, th, lift + rib, lift > 0 && j % 2 === 0 ? ao * 0.85 : ao);
    }));
    for (const r of rows) r[N] = { ...r[N]!, p: r[0]!.p };
    b.surface(rows, (p) => sub(p, segPoint(seg, clamp(p[1], 0.02, 0.9), 0, 0)));
    stack.commit(grid, (m) => m <= top);
  }
  // Without shoes the foot shows: a second skin over the mannequin's.
  if (bare) {
    const man = buildMannequin();
    const pos = man.geometry.getAttribute("position"), nor = man.geometry.getAttribute("normal"), index = man.geometry.index!.array;
    const made = new Map<number, Vtx>();
    const inSock = (i: number) => man.seg[i] === 5 || ((man.seg[i] === 3 || man.seg[i] === 4) && man.m[i]! < bottom + 0.02);
    const vertex = (i: number) => {
      let v = made.get(i);
      if (!v) {
        const p: V3 = [pos.getX(i) + nor.getX(i) * 0.0027, Math.max(0.0005, pos.getY(i) + nor.getY(i) * 0.0027), pos.getZ(i) + nor.getZ(i) * 0.0027];
        v = b.vtx(p, p[0] > 0 ? 0.75 : 0.25, 1, p[0], p[2]);
        made.set(i, v);
      }
      return v;
    };
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t]!, c = index[t + 1]!, d = index[t + 2]!;
      if (inSock(a) && inSock(c) && inSock(d)) b.tri(vertex(a), vertex(c), vertex(d));
    }
  }
  const covers: Hidden = (seg, m) => (seg === 3 || seg === 4 ? m < top - 0.025 : seg === 5);
  return { builder: b, covers };
}
