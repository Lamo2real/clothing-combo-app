// Trousers and shorts: a pelvis that splits into two legs at the crotch, with waistband, pockets,
// pressed crease and the break of the cloth over the shoe.
import { RadiusGrid, bodyGrid, legAxis, segCoords, segPoint, torsoZ, type Seg } from "../body";
import type { SceneGarment } from "../../shared/scene";
import { PI, TAU, angDiff, bump, clamp, lerp, mix, noise3, smoothstep, sub, table, type V3 } from "./math";
import { Builder, Group, type Hidden, type Rgb, type Vtx } from "./mesh";
import { GAP, Stack, gridOf, onGrid, pushOut, regionUV, segCode, type Region } from "./layers";
import { legStyle, type LegStyle } from "./styles";
import type { Built } from "./tops";

export const WAIST_FRONT = 1.082;
export const WAIST_BACK = 1.096;
/** Where the pelvis ends and the legs begin. */
const SPLIT = 0.868;
const LEG_TOP = 0.79;
const CROTCH = 0.815;
const MEET = 0.0012;

export function legRegions(st: LegStyle): Region[] {
  const leg = { v0: 0.245, v1: 1, top: 0.9, bottom: Math.min(st.hemBack, st.hemFront) - 0.02 };
  return [
    { seg: "torso", u0: 0, v0: 0, u1: 1, v1: 0.235, top: 1.115, bottom: 0.8 },
    { seg: "legL", u0: 0.505, u1: 0.995, ...leg },
    { seg: "legR", u0: 0.005, u1: 0.495, ...leg },
  ];
}

export const waistY = (th: number) => lerp(WAIST_BACK, WAIST_FRONT, (1 + Math.cos(th)) / 2);
export const hemY = (st: LegStyle, th: number) => lerp(st.hemBack, st.hemFront, smoothstep(0, 1, (1 + Math.cos(th)) / 2));

export function pelvisShape(st: LegStyle, folds = true): RadiusGrid {
  const { hull, body } = bodyGrid();
  return gridOf("torso", (m, th, i, j) => {
    const k = i * body.torso.cols + j;
    const seat = st.seat * bump(Math.abs(th) - PI, 1.2) * bump(m - 0.93, 0.08);
    const ease = lerp(st.ease, 0.0075, smoothstep(1.0, 1.06, m));
    // Creases that fan from the crotch.
    const fan = folds ? st.crumple * 0.0028 * bump(m - 0.905, 0.035) * bump(Math.abs(th) - 0.55, 0.45) * Math.sin((m + Math.abs(th) * 0.09) * 150) : 0;
    let r = (m < 1.2 ? hull.torso.data[k]! : body.torso.data[k]!) + ease + seat + fan;
    // Behind, the cloth runs from the waistband over the seat in one easy line, not into the small of the back.
    const behind = smoothstep(2.0, 2.7, Math.abs(th)) * smoothstep(1.12, 1.03, m) * smoothstep(0.93, 0.98, m);
    if (behind) {
      const at = (y: number) => hull.torso.get(y, th);
      r += behind * Math.max(0, lerp(at(0.93), at(1.1), (m - 0.93) / 0.17) + lerp(st.ease, 0.0075, (m - 0.93) / 0.17) - r);
    }
    return r;
  });
}

function legFold(st: LegStyle, m: number, th: number, side: number): number {
  const at = Math.abs(th);
  let f = 0;
  // Behind the knee.
  f += bump(m - 0.49, 0.04) * bump(at - PI, 0.8) * 0.0024 * Math.sin(m * 135 + 2 * Math.sin(th * 2));
  // Slight bulge over the knee cap.
  f += bump(m - 0.515, 0.055) * bump(at, 0.7) * 0.0025;
  // The break: the front folds where it meets the shoe.
  if (st.break) {
    const y = m - st.hemFront;
    // One soft fold across the front where the hem rests on the shoe, slanting, with a hollow under it.
    // Front only: carried round the leg it read as a ring, or a bag.
    f += bump(th, 0.95) * st.break * (0.0105 * bump(y - 0.062 - 0.022 * th * side, 0.018) - 0.0068 * bump(y - 0.033 - 0.014 * th * side, 0.013));
    // And a shallower second one round the back of the ankle, so that the leg does not end as a pipe.
    f += bump(at - PI, 1.1) * st.break * 0.0045 * bump(y - 0.052 + 0.012 * th * side, 0.02);
  }
  // Creases across the front of the knee, where trousers have sat.
  if (!st.jogger) f += bump(m - 0.49, 0.06) * bump(at, 0.95) * 0.0022 * Math.sin((m + 0.018 * th * side) * 150);
  if (st.jogger) f += bump(m - 0.19, 0.05) * 0.005 * Math.sin(m * 135 + th * 3 * side);
  if (st.jeans) f += bump(m - 0.2, 0.09) * 0.0026 * Math.sin(m * 130 + 1.8 * Math.sin(th * side + m * 9));
  f += noise3(th * 2.2, m * 13, side * 3) * 0.0007;
  return f * st.crumple;
}

/** How much the back and the front of a leg hang straight from the seat and the belly, by fit. */
const hang = (st: LegStyle) => (st.jogger ? 0 : smoothstep(0.06, 0.11, st.hemR));

export function legShape(st: LegStyle, side: number, folds = true): RadiusGrid {
  const seg: Seg = side > 0 ? "legL" : "legR";
  const { hull } = bodyGrid();
  return gridOf(seg, (m, th, i, j) => {
    const leg = hull[seg].data[i * hull[seg].cols + j]!;
    const profile = st.jogger
      ? table([[0.09, st.hemR], [0.16, 0.052], [0.3, 0.06], [0.5, st.knee], [0.8, st.thigh]], m)
      : table([[0.06, st.hemR], [0.5, st.knee], [0.8, st.thigh], [0.92, st.thigh]], m);
    const hug = st.jogger ? lerp(0.006, st.ease, smoothstep(0.1, 0.3, m)) : lerp(0.007, st.ease, smoothstep(0.2, 0.55, m));
    let r = Math.max(leg + hug, lerp(profile, leg + st.ease, smoothstep(0.84, 0.91, m)));
    // Cloth leaves the seat and falls past the thigh and the back of the knee instead of tucking in.
    const fall = smoothstep(0.3, 0.74, m) * smoothstep(0.93, 0.83, m);
    r += fall * (0.008 + 0.012 * hang(st)) * bump(Math.abs(th) - PI, 0.85);
    if (folds) r += legFold(st, m, th, side);
    // A pressed line down the front and the back.
    if (st.crease) {
      const fade = smoothstep(0.9, 0.74, m);
      r += (0.007 * bump(th, 0.11) + 0.0055 * bump(Math.abs(th) - PI, 0.11)) * fade;
      r -= 0.0018 * (bump(th - 0.34, 0.16) + bump(th + 0.34, 0.16) + bump(Math.abs(th) - PI + 0.34, 0.16)) * fade;
    }
    // Cloth with room in it falls in a few long soft flutes rather than as a stiff pipe.
    // (Kept shallow: any deeper they shade as hard stripes, and the leg looks moulded in rubber.)
    if (folds) r += 0.0022 * hang(st) * Math.sin(th * 4 + side * 1.9 + m * 3.5) * smoothstep(0.78, 0.45, m) * (1 - bump(th, 0.4) - bump(Math.abs(th) - PI, 0.4));
    // Below the knee the whole leg swings a little outward: daylight between the legs, not a slot.
    r += (0.004 + 0.012 * hang(st)) * smoothstep(0.7, 0.2, m) * Math.sin(th) * side;
    return r;
  });
}

export interface LegColours { stitch: Rgb; button: Rgb; metal: Rgb; trim: Rgb }

export function buildBottom(g: SceneGarment, stack: Stack, colours: LegColours, detail = 1): Built {
  const st = legStyle(g);
  const b = new Builder();
  const regions = legRegions(st);
  const [pelvisR, legLR, legRR] = [regions[0]!, regions[1]!, regions[2]!];
  const pelvis = stack.lay(pelvisShape(st));
  const legs = [stack.lay(legShape(st, 1)), stack.lay(legShape(st, -1))];
  const outFromAxis = (p: V3): V3 => [p[0], 0, p[2] - torsoZ(p[1])];

  // ---- pelvis
  const N = 4 * Math.round(15 * detail), K = Math.max(7, Math.round(10 * detail));
  const rows: Vtx[][] = [];
  for (let i = 0; i <= K; i++) {
    const row: Vtx[] = [];
    for (let j = 0; j <= N; j++) {
      const th = -PI + (TAU * j) / N;
      const m = lerp(SPLIT, waistY(th), i / K);
      // Below the belt line the cloth parts a little round each thigh, so the two legs read.
      row.push(onGrid(b, pelvis, pelvisR, m, th, 0, 1 - 0.1 * bump(m - 0.87, 0.03) * bump(Math.abs(angDiff(th, 0)), 0.5)));
    }
    row[N] = { ...row[N]!, p: row[0]!.p };
    rows.push(row);
  }
  b.surface(rows, outFromAxis);

  // ---- crotch seam: from the front centre under to the back centre
  const front = b.at(rows[0]![N / 2]!.p), back = b.at(rows[0]![0]!.p);
  const C = Math.max(6, Math.round(8 * detail));
  const crotch: Vtx[] = [];
  for (let i = 1; i < C; i++) {
    const t = i / C;
    const p: V3 = [0, lerp(SPLIT, CROTCH, Math.sin(PI * t) ** 0.6), lerp(front[2], back[2], t)];
    crotch.push(b.vtx(pushOut(p, 0.0065), 0.5, pelvisR.v1, 0, p[1], 0, 0.85, t < 0.5 ? 0 : PI, 0.72));
  }

  // ---- legs
  for (const side of [1, -1]) {
    const seg: Seg = side > 0 ? "legL" : "legR";
    const region = side > 0 ? legLR : legRR;
    const grid = legs[side > 0 ? 0 : 1]!;
    const half = N / 2;
    const rim: Vtx[] = side > 0
      ? [...rows[0]!.slice(half, N), rows[0]![0]!, ...[...crotch].reverse()]
      : [...rows[0]!.slice(0, half), rows[0]![half]!, ...crotch];
    const M = rim.length;
    const beta: number[] = [];
    let prev = segCoords(seg, b.at(rim[0]!.p)).th;
    for (const v of rim) {
      prev += angDiff(segCoords(seg, b.at(v.p)).th, prev);
      beta.push(prev);
    }
    // Uniform angles with one column exactly at the front, for the crease.
    const step = TAU / M;
    const offset = Math.round(beta.reduce((s, x, j) => s + x - step * j, 0) / M / step) * step;
    const gamma = beta.map((_, j) => offset + step * j);
    const vertex = (p: V3, m: number, th: number, ao: number): Vtx => {
      const [u, v] = regionUV(region, m, th);
      return b.vtx(p, u, v, th * 0.08, m, segCode(seg), m, angDiff(th, 0), ao);
    };
    // Atlas columns run unwrapped from the back seam, so shift the angles to start near -PI.
    let shift = 0;
    for (let j = 1; j < M; j++) if (Math.abs(angDiff(gamma[j]!, -PI)) < Math.abs(angDiff(gamma[shift]!, -PI))) shift = j;
    const order = Array.from({ length: M + 1 }, (_, k) => (shift + k) % M);
    // Starting at -PI, not +PI: otherwise the whole leg falls off the atlas.
    const start = gamma[shift]! - TAU * Math.round((gamma[shift]! + PI) / TAU);
    const turns = order.map((_, k) => start + step * k);
    // A long hem comes to rest on the shoe in front, with the break that makes, and falls over the heel behind.
    const hem = (th: number) => {
      const front = smoothstep(2.1, 1.3, Math.abs(angDiff(th, 0)));
      // A long hem is worn a finger's width under its flat length, so that it settles on the shoe. The
      // flat pattern keeps the full length: the atlas is laid by height, so the print does not move.
      const long = st.hemFront < 0.2 && !st.jogger;
      const nominal = hemY(st, th) - (long ? lerp(0.004, 0.009, front) : 0);
      if (!stack.shoe || !long || !front) return nominal;
      // Averaged with its neighbours, so that the edge runs in a soft curve over the instep and not along
      // every line of the last; a little below the leather, so that no light shows between the two.
      let shoe = 0;
      for (const [k, weight] of [[-1, 0.25], [0, 0.5], [1, 0.25]] as const) {
        const p = segPoint(seg, nominal, th + k * 0.16, grid.get(nominal, th + k * 0.16) - 0.004);
        shoe += weight * stack.shoe(side, p[0], p[2]);
      }
      return lerp(nominal, Math.max(nominal - 0.022, shoe - 0.004), front);
    };
    const legRows: Vtx[][] = [];
    const ring0 = order.map((j, k) => {
      const [u, v] = regionUV(region, segCoords(seg, b.at(rim[j]!.p)).m, turns[k]!);
      return { p: rim[j]!.p, u, v, s: turns[k]! * 0.08, t: SPLIT };
    });
    legRows.push(ring0);
    const KT = 4;
    for (let k = 1; k <= KT; k++) {
      const t = k / KT;
      const row = order.map((j, c) => {
        const m = lerp(SPLIT - 0.01, LEG_TOP, t);
        const ring = segPoint(seg, LEG_TOP, gamma[j]!, grid.get(LEG_TOP, gamma[j]!));
        const from = b.at(rim[j]!.p);
        let p = mix(from, ring, smoothstep(0, 1, t));
        p[1] = lerp(from[1], LEG_TOP, t);
        const c3 = segCoords(seg, p);
        const floor = stack.grids[seg].get(c3.m, c3.th) + GAP * 0.6;
        if (c3.r < floor) p = segPoint(seg, c3.m, c3.th, floor);
        p = pushOut(p, 0.0065);
        if (p[0] * side < -MEET) p[0] = -side * MEET;
        const inner = bump(angDiff(turns[c]!, -side * PI / 2), 0.9);
        return vertex(p, m, turns[c]!, 1 - 0.3 * inner * (1 - t * 0.6));
      });
      row[M] = { ...row[M]!, p: row[0]!.p };
      legRows.push(row);
    }
    // Rows are denser at the knee and at the break.
    const stations: number[] = [];
    for (let m = LEG_TOP - 0.03; m > 0.62; m -= 0.042 / detail) stations.push(m);
    for (let m = 0.6; m > 0.4; m -= 0.016 / detail) stations.push(m);
    for (let m = 0.375; m > st.hemFront + 0.14; m -= 0.042 / detail) stations.push(m);
    const low = Math.max(st.hemFront, st.hemBack);
    while (stations.length && stations[stations.length - 1]! < low + 0.02) stations.pop();
    const last = stations.length ? stations[stations.length - 1]! : LEG_TOP;
    const tail = st.hemFront > 0.4 ? 3 : Math.max(6, Math.ceil((last - low) / (0.014 / detail)));
    const point = (m: number, th: number, lift = 0): V3 => {
      const p = segPoint(seg, m, th, grid.get(m, th) + lift);
      // The two legs may meet and overlap a little: a gap of a few millimetres reads as a slit of light.
      if (p[0] * side < -MEET) p[0] = -side * MEET;
      return p;
    };
    /** A pressed crease catches the light on its edge. */
    const pressed = (th: number) => (st.crease ? 1 + 0.14 * bump(angDiff(th, 0), 0.12) - 0.08 * bump(Math.abs(angDiff(th, 0)) - 0.3, 0.13) : 1);
    /** The shade in the folds of the leg (linear light, so it is gentler to the eye than it reads). */
    const shade = (m: number, th: number) => clamp(-legFold(st, m, th, side) * 45, -0.08, 0.3);
    for (const m of stations) {
      const row = turns.map((th) => vertex(point(m, th), m, th, pressed(th) - shade(m, th) - 0.2 * bump(angDiff(th, -side * PI / 2), 0.8) * smoothstep(0.6, 0.8, m)));
      row[M] = { ...row[M]!, p: row[0]!.p };
      legRows.push(row);
    }
    // The last stretch slopes from a level ring to the hem, which is higher at the front.
    for (let k = 1; k <= tail; k++) {
      const t = k / tail;
      const row = turns.map((th) => {
        const m = lerp(last, hem(th), t);
        return vertex(point(m, th), m, th, pressed(th) - shade(m, th));
      });
      row[M] = { ...row[M]!, p: row[0]!.p };
      legRows.push(row);
    }
    const out = (p: V3) => sub(p, legAxis(side, p[1]));
    b.surface(legRows, out);
    const end = legRows[legRows.length - 1]!;
    const ring = (dm: number, dr: number, ao: number) => {
      const row = turns.map((th) => vertex(point(hem(th) + dm, th, -dr), hem(th) + dm, th, ao));
      row[M] = { ...row[M]!, p: row[0]!.p };
      return row;
    };
    b.surface([end, ring(0, 0.0036, 0.7), ring(0.014, 0.0085, 0.45), ring(0.028, 0.014, 0.25)], out);

    if (st.jogger) {
      const n = 56;
      const band = ([[0.052, -0.001], [0.049, 0.0024], [0.004, 0.0022], [-0.002, -0.002]] as const).map(([dm, lift], i) => {
        const row = Array.from({ length: n + 1 }, (_, j) => {
          const th = -PI + (TAU * j) / n;
          const ridge = i === 1 || i === 2 ? (j % 2 ? 0.001 : -0.0004) : 0;
          return onGrid(b, grid, region, hem(th) + dm, th, lift + ridge, j % 2 ? 1 : 0.8);
        });
        row[n] = { ...row[n]!, p: row[0]!.p };
        return row;
      });
      b.surface(band, out);
    }
    if (st.jeans) {
      // Outseam and hem stitching.
      for (const th of [side * PI / 2, -side * PI / 2]) {
        b.tube(Array.from({ length: 20 }, (_, i) => point(lerp(st.hemBack + 0.05, 0.78, i / 19), th, 0.0014)), 0.0012, 4, Group.Detail, colours.stitch);
      }
      b.tube(Array.from({ length: 33 }, (_, i) => point(hem((TAU * i) / 32) + 0.018, (TAU * i) / 32, 0.0006)), 0.0011, 4, Group.Detail, colours.stitch);
    }
  }

  // ---- waistband and details
  const on = (m: number, th: number, lift: number, ao = 1) => onGrid(b, pelvis, pelvisR, m, th, lift, ao);
  const at = (m: number, th: number, lift: number) => segPoint("torso", m, th, pelvis.get(m, th) + lift);
  const band = ([[-0.043, 0.0002, 0.75], [-0.041, 0.0034, 1], [-0.002, 0.0034, 1], [0.0015, 0.001, 0.85], [-0.004, -0.0035, 0.4], [-0.04, -0.004, 0.25]] as const)
    .map(([dm, lift, ao]) => {
      const row = Array.from({ length: N + 1 }, (_, j) => {
        const th = -PI + (TAU * j) / N;
        return on(waistY(th) + dm, th, lift, ao);
      });
      row[N] = { ...row[N]!, p: row[0]!.p };
      return row;
    });
  b.surface(band, outFromAxis);

  const patch = (cells: [number, number, number, number][][]) => b.surface(cells.map((r) => r.map(([m, th, l, ao]) => on(m, th, l, ao))), outFromAxis);
  if (!st.jogger) {
    for (const th of [0.5, -0.5, 1.65, -1.65, PI]) {
      // Flat on the belt (which stands 6 mm out) and no taller than it: proud loops read as pegs.
      patch([-0.04, -0.037, -0.022, -0.005, -0.002].map((dm, i) => [-0.036, -0.028, 0.028, 0.036].map((dth, j) => {
        const rim = i === 0 || i === 4 || j === 0 || j === 3;
        return [waistY(th) + dm, th + dth, rim ? 0.0036 : 0.0074, rim ? 0.75 : 1] as [number, number, number, number];
      })));
    }
    // Fly: the overlap and its row of stitching.
    const fly = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8, m = lerp(0.915, WAIST_FRONT - 0.044, t);
      const x = 0.026 * smoothstep(0, 0.35, t);
      return [m, x / pelvis.get(m, 0)] as const;
    });
    patch(fly.map(([m, th]) => [[m, -0.012, 0.0002, 0.85], [m, -0.008, 0.0018, 1], [m, th - 0.012, 0.0022, 1], [m, th, 0.0004, 0.7]]));
    b.tube(fly.map(([m, th]) => at(m, th - 0.022, 0.0026)), 0.0008, 4, Group.Detail, colours.stitch);
    const p = at(WAIST_FRONT - 0.022, 0.015, 0.0036);
    b.disc(p, outFromAxis(p), 0.0075, 0.0032, 12, st.jeans ? Group.Metal : Group.Detail, st.jeans ? colours.metal : colours.button);
  }
  if (st.drawcord) {
    for (const s of [1, -1]) {
      const path = Array.from({ length: 7 }, (_, i) => at(WAIST_FRONT - 0.02 - i * 0.022, s * (0.08 + i * 0.012), 0.008));
      b.tube([at(WAIST_FRONT - 0.018, 0, 0.006), ...path], 0.003, 6, Group.Detail, colours.trim);
    }
  }
  // Slant front pockets and welted back pockets, drawn as their seams.
  for (const s of [1, -1]) {
    const mouth = Array.from({ length: 10 }, (_, i) => {
      const t = i / 9;
      return at(lerp(WAIST_FRONT - 0.045, 0.92, t), s * lerp(0.72, 1.38, st.jeans ? Math.pow(t, 2) : t), 0.0012);
    });
    b.tube(mouth, st.jeans ? 0.0014 : 0.0016, 4, Group.Detail, st.jeans ? colours.stitch : colours.trim);
    if (!st.jogger) {
      // A welt: a narrow lip of the cloth itself with the shadow of the opening above it, a button below.
      patch([[0.972, 0.55], [0.975, 1], [0.983, 1.08], [0.986, 0.5]].map(([m, ao]) =>
        Array.from({ length: 7 }, (_, i) => [m!, s * lerp(2.34, 2.82, i / 6), i === 0 || i === 6 ? 0.0004 : 0.0022, ao!] as [number, number, number, number])));
      const knob = at(0.964, s * 2.58, 0.0006);
      b.disc(knob, outFromAxis(knob), 0.0048, 0.0022, 8, Group.Detail, colours.button);
      if (st.jeans) {
        const pocket: [number, number][] = [[0.985, 2.25], [0.89, 2.32], [0.868, 2.58], [0.89, 2.86], [0.985, 2.92]];
        b.tube(pocket.map(([m, th]) => at(Math.max(m, SPLIT), s * th, 0.001)), 0.0013, 4, Group.Detail, colours.stitch);
      }
    }
  }

  // ---- record the layer
  // The waistband and a hanging drawcord stand proud of the cloth; a top worn over them must clear both.
  const relief = pelvis.clone();
  for (let i = 0; i < relief.rows; i++) {
    const m = relief.m(i);
    for (let j = 0; j < relief.cols; j++) {
      const th = relief.th(j);
      const cord = st.drawcord && m > 0.93 && Math.abs(th) < 0.7 ? 0.011 : 0;
      const bandLift = m > waistY(th) - 0.055 ? 0.004 : 0;
      relief.data[i * relief.cols + j] = relief.data[i * relief.cols + j]! + Math.max(cord, bandLift);
    }
  }
  stack.commit(relief, (m, th) => m >= 0.84 && m <= waistY(th) + 0.012);
  legs.forEach((grid) => stack.commit(grid, (m, th) => m >= hemY(st, th) - 0.012 && m <= 0.9));
  // Long jackets and coats fall over both thighs: the torso grid below the hips must clear the trousers.
  const low = Math.max(0.46, Math.max(st.hemFront, st.hemBack));
  const around = gridOf("torso", (m) => (m >= low && m < 0.9 ? 1 : 0));
  for (let i = 0; i < around.rows; i++) {
    const m = around.m(i);
    if (m < low || m >= 0.9) continue;
    const points: [number, number][] = [];
    for (const side of [1, -1]) {
      const grid = legs[side > 0 ? 0 : 1]!;
      for (let k = 0; k < 40; k++) {
        const p = segPoint(side > 0 ? "legL" : "legR", m, (TAU * k) / 40, grid.get(m, (TAU * k) / 40));
        points.push([p[0], p[2] - torsoZ(m)]);
      }
    }
    for (let j = 0; j < around.cols; j++) {
      const th = around.th(j), dx = Math.sin(th), dz = Math.cos(th);
      // The farthest reach of the two thighs in a narrow fan about this direction.
      let reach = 0;
      for (const [x, z] of points) {
        const along = x * dx + z * dz;
        if (along > reach && Math.abs(x * dz - z * dx) < 0.045) reach = along;
      }
      around.data[i * around.cols + j] = reach;
    }
  }
  stack.commit(around, (m) => m >= low && m < 0.9);

  const covers: Hidden = (seg, m, th) => {
    if (seg === 0) return m < waistY(th) - 0.035 && m > 0.5;
    if (seg === 3 || seg === 4) return m > hemY(st, th) + 0.04 && m < 1;
    return false;
  };
  return { builder: b, covers };
}
