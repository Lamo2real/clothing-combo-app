// Everything worn on the torso: one tube from hem to neckline with real armholes, sleeves stitched into
// them, and the details that tell a polo from a shirt from a jacket.
import {
  ARM_LENGTH, ARM_UPPER, RadiusGrid, Y0, armFrame, bodyGrid, neckAt, segCoords, segPoint, torsoZ, type Seg,
} from "../body";
import type { SceneGarment } from "../../shared/scene";
import { PI, TAU, add, addm, angDiff, bump, clamp, lerp, mix, mul, noise3, norm, smoothstep, sub, dot, table, type V3 } from "./math";
import { Builder, Group, KEEP, WHITE, type Hidden, type Rgb, type Vtx } from "./mesh";
import { foldAt } from "./folds";
import { GAP, Stack, gridOf, onGrid, pushOut, regionUV, segCode, type Region } from "./layers";
import { topStyle, type TopStyle } from "./styles";

export interface TopContext {
  /** Tucked into the trousers: ends below the waistband and lies close there. */
  tucked: boolean;
  /** Another layer goes over this one. */
  covered: boolean;
  /** A sweater or hoodie with a closed neck goes over this one. */
  underKnit: boolean;
  /** A jacket, coat, blouson or overshirt, with a collar of its own, goes over this one. */
  underCollar: boolean;
  /** Something zipped or buttoned to the throat goes over this one. */
  shut: boolean;
  /** The lowest this garment may end without showing under a ribbed waist above it. */
  hemFloor: number;
  /** A tie is worn: the shirt collar stays closed. */
  tie: boolean;
  /** Mesh density: 1 full, less for weak phones. */
  detail: number;
}

export interface Built {
  builder: Builder;
  /** What this garment hides of the layers under it, well inside its own edges. */
  covers: Hidden;
}

const TUCK_HEM = 0.995;
/** How far a turned-back lapel stands off the cloth under it: the thickness of one fold. */
const LEAF = 0.0036;
/** A button is sewn down onto the cloth, not held off it. */
const SEWN = 0.0001;
const even = (x: number) => 2 * Math.round(x / 2);

export function hemOf(st: TopStyle, ctx: { tucked: boolean }) {
  return ctx.tucked ? TUCK_HEM : st.hem;
}

/** The atlas of a top: the body on top, the two sleeves side by side underneath. */
export function topRegions(st: TopStyle): Region[] {
  const bottom = st.hem - 0.07;
  if (!st.sleeve) return [{ seg: "torso", u0: 0, v0: 0, u1: 1, v1: 1, top: 1.59, bottom }];
  const sleeve = { v0: 0.66, v1: 1, top: -0.04, bottom: st.sleeve + 0.012 };
  return [
    { seg: "torso", u0: 0, v0: 0, u1: 1, v1: 0.645, top: 1.59, bottom },
    { seg: "armL", u0: 0.505, u1: 0.995, ...sleeve },
    { seg: "armR", u0: 0.005, u1: 0.495, ...sleeve },
  ];
}

// ------------------------------------------------------------------------------------------- shapes

/** How large a garment's folds are: by fabric and by how much cloth the fit has. */
const size = (st: TopStyle) => Math.min(1.5, st.crumple * st.full);

export function torsoFold(st: TopStyle, hem: number, m: number, th: number): number {
  let f = foldAt(`torso${st.cloth}`, m, th);
  // Below the measured stretch a free hem still ripples.
  if (!st.ribHem) f += smoothstep(hem + 0.14, hem, m) * 0.0034 * Math.sin(th * 7 + 1.3);
  f += noise3(th * 3.1, m * 11, st.ease * 100) * 0.0008;
  // Drape, broad enough to read on a phone: from under each arm the cloth falls forward and down.
  const a = Math.abs(th);
  f -= 0.0032 * bump(m - (1.3 - (1.45 - a) * 0.13), 0.03) * bump(a - 1.05, 0.5);
  f += 0.0018 * bump(m - (1.255 - (1.45 - a) * 0.13), 0.03) * bump(a - 1.05, 0.5);
  // A buttoned jacket draws a little at the button: one soft crease each way, rising to the sides.
  if (st.buttonY !== undefined && st.cloth === "Tailored") {
    f -= 0.003 * bump(m - (st.buttonY - 0.012 + (a - 0.2) * 0.07), 0.024) * bump(a - 0.55, 0.45);
    f += 0.0016 * bump(m - (st.buttonY + 0.028 + (a - 0.2) * 0.07), 0.024) * bump(a - 0.55, 0.45);
  }
  // Under a flap pocket the front is held flat, or the cloth comes through the flap.
  if (st.flapPockets) f *= 1 - bump(m - 0.995, 0.04) * bump(Math.abs(th) - 0.75, 0.45);
  return f * size(st);
}

export function armFold(st: TopStyle, s: number, th: number, side: number): number {
  // A long sleeve's lower half is measured from elbow to cuff, wherever this one ends.
  const at = st.sleeve > 0.4 && s > ARM_UPPER ? lerp(ARM_UPPER, 0.6, (s - ARM_UPPER) / (st.sleeve - ARM_UPPER)) : s;
  // The same cloth mirrored on the right, a little further down, so that the two arms are not twins.
  let f = foldAt(`arm${st.cloth}`, side > 0 ? at : at - 0.014, th * side);
  // A long sleeve breaks at the elbow: two slanting creases, deepest on the inside of the bend.
  if (st.sleeve > 0.4) {
    const d = at - ARM_UPPER - 0.018 * Math.sin(th * side);
    f += 0.0028 * bump(d, 0.075) * Math.sin((d * TAU) / 0.056) * (0.6 + 0.4 * Math.cos(th));
  }
  // A crease never sinks a full centimetre into the sleeve, however much the cloth creases.
  return Math.max(-0.0094, f * size(st));
}

/**
 * The garment's own torso shape, before it meets anything under it. Smooth unless handed the folds: passed
 * in, not looked up, so that the baker, which wants the flat shape, does not carry their data.
 * `worn` hangs a soft shoulder from its yoke. Without it this is the shape as cut, which the flat pattern is
 * read from: a shirt lying on a table has no drape, and its neck and shoulder points are where photos show them.
 */
export function torsoShape(st: TopStyle, ctx: { tucked: boolean; worn?: boolean }, fold: typeof torsoFold | false = false): RadiusGrid {
  const { body, hull } = bodyGrid();
  const hem = hemOf(st, ctx);
  const grid = gridOf("torso", (m, th, i, j) => {
    const k = i * body.torso.cols + j;
    let ease = st.ease;
    if (ctx.tucked) ease = lerp(0.0075, ease, smoothstep(1.085, 1.2, m));
    // Cloth rests on top of the shoulders: the room is lower down.
    ease *= 1 - 0.55 * smoothstep(1.36, 1.47, m);
    // Structured shoulders.
    ease += st.shoulder * bump(m - 1.47, 0.05) * bump(Math.abs(th) - PI / 2, 0.55);
    let r = (m <= Y0 ? hull.torso.data[k]! : body.torso.data[k]!) + ease;
    if (m < 0.95) r += 0.028 * smoothstep(0.92, 0.55, m);
    return r;
  });
  const { rows, cols, data } = grid;
  const step = (grid.hi - grid.lo) / (rows - 1);
  const yoke = ctx.worn ? st.yoke : 0;
  // Hung from the yoke it falls straighter.
  const taper = st.taper * (yoke ? 0.4 : 1);
  for (let j = 0; j < cols; j++) {
    for (let i = rows - 2; i >= 0; i--) {
      const m = grid.m(i);
      // Cloth hangs from the chest and the shoulder blades instead of following the waist in.
      if (m < 1.34) data[i * cols + j] = Math.max(data[i * cols + j]!, data[(i + 1) * cols + j]! - taper * step);
    }
  }
  // Cloth leaves the chest and the shoulder blades in a curve, not at a crease.
  for (let pass = 0; pass < 12; pass++) {
    const before = data.slice();
    for (let i = 1; i < rows - 1; i++) {
      const m = grid.m(i);
      if (m > 1.42) continue;
      for (let j = 0; j < cols; j++) {
        const k = i * cols + j;
        data[k] = Math.max(before[k]!, (before[k - cols]! + 2 * before[k]! + before[k + cols]!) / 4);
        // And round the body too, or a shirt is moulded to the muscles of the chest.
        if (yoke) data[k] = Math.max(data[k]!, (before[i * cols + ((j + cols - 2) % cols)]! + before[i * cols + ((j + 2) % cols)]!) / 2);
      }
    }
  }
  if (st.line || yoke) shoulderLine(grid, st.line || yoke, ctx.worn);
  for (let i = 0; i < rows; i++) {
    const m = grid.m(i);
    for (let j = 0; j < cols; j++) {
      const th = grid.th(j), k = i * cols + j;
      // A ribbed hem holds the cloth in, so the body of the garment blouses just above it.
      if (st.ribHem && !ctx.tucked && m < hem + 0.1) {
        const band = body.torso.data[k]! + 0.008 + st.ease * 0.3;
        data[k] = lerp(Math.min(band, data[k]!), data[k]!, smoothstep(hem + 0.04, hem + 0.1, m));
      }
      if (fold) data[k] = data[k]! + fold(st, hem, m, th);
    }
  }
  return grid;
}

/** The sewn-in top of the armhole, on the torso coordinate: the shoulder seam. */
const ARMHOLE = { mc: 1.36, dm: 0.085, dth: 0.43 } as const;
/** A short sleeve needs a deeper one, or the cloth under the arm folds back on itself. */
const SHORT_ARMHOLE = { mc: 1.349, dm: 0.096, dth: 0.43 } as const;

/**
 * A tailor's shoulder: from the neck an almost straight, gently falling line out to the shoulder point,
 * where the sleeve takes over. Without it the cloth follows the body into one dome from ear to elbow.
 */
function shoulderLine(g: RadiusGrid, half: number, worn = false) {
  // As cut the seam falls a little more and the corner is softer: the points photos are matched to.
  const slope = worn ? 0.26 : 0.3, power = worn ? 4.5 : 7, atNeck = 1.552 + slope * 0.07 - Y0;
  for (let i = 0; i < g.rows; i++) {
    const m = g.m(i);
    const phi = Math.min(1.45, Math.max(0, m - Y0) * 6.6);
    // Right up to the neck: whatever stands higher (the neck itself, a collar) is cleared when the layer is laid.
    const rise = smoothstep(1.375, 1.425, m);
    if (!rise) continue;
    for (let j = 0; j < g.cols; j++) {
      const across = bump(Math.abs(g.th(j)) - PI / 2, 0.5);
      const flat = Math.max(0.2, Math.abs(Math.sin(g.th(j))));
      const line = atNeck / (Math.sin(phi) + slope * Math.cos(phi) * flat);
      // Out to the shoulder point at the side only, round in front and behind: a flat end pushed the
      // whole corner forward into a hump.
      const end = 1 / Math.hypot((flat * Math.cos(phi)) / half, Math.cos(g.th(j)) / 0.125);
      // Worn, a low power: the shoulder point is rounded off, or the sleeve head ends in a hard point.
      const r = (line ** -power + end ** -power) ** (-1 / power);
      const k = i * g.cols + j;
      g.data[k] = lerp(g.data[k]!, r, rise * across);
    }
  }
}

/** The garment's own sleeve. */
export function armShape(st: TopStyle, side: number, fold: typeof armFold | false = false): RadiusGrid {
  const seg: Seg = side > 0 ? "armL" : "armR";
  const { hull } = bodyGrid();
  const long = st.sleeve > 0.4;
  return gridOf(seg, (s, th, i, j) => {
    const arm = hull[seg].data[i * hull[seg].cols + j]!;
    let r = arm + st.sleeveEase * (0.4 + 0.6 * smoothstep(0.03, 0.15, s));
    const t = smoothstep(0.1, st.sleeve, s);
    if (long) {
      // A sleeve falls almost straight from the upper arm to the cuff.
      const straight = lerp(st.sleeveTop, st.cuffR, Math.pow(clamp((s - 0.1) / (st.sleeve - 0.1), 0, 1), 1.15));
      r = Math.max(arm + lerp(st.sleeveEase, 0.0055, t), straight);
      if (st.ribCuff) {
        const rib = st.cuffR - 0.0015;
        r = lerp(r + bump(s - (st.sleeve - 0.09), 0.035) * 0.004, Math.max(arm + 0.006, rib), smoothstep(st.sleeve - 0.065, st.sleeve - 0.042, s));
      }
    } else if (st.sleeve > 0) {
      r = Math.max(r, lerp(arm + st.sleeveEase, st.cuffR, smoothstep(0.06, st.sleeve, s)));
    }
    // A made-up sleeve is deeper than it is wide, so that it hangs close beside the shoulder.
    if (st.line) r -= 0.006 * Math.sin(th) ** 2 * smoothstep(0, 0.08, s) * smoothstep(st.sleeve, st.sleeve - 0.2, s);
    return r + (fold ? fold(st, s, th, side) : 0);
  });
}

/** Half-width of an open front, in metres: a straight V above the button, shut just below it, then cut away. */
export function openHalf(st: TopStyle, hem: number, m: number): number {
  if (st.buttonY === undefined) return 0;
  if (m >= st.buttonY) return st.openTop * 0.13 * Math.pow(clamp((m - st.buttonY) / (1.53 - st.buttonY), 0, 1), 0.92);
  const from = st.buttonY - st.cutaway;
  // Rounded quarters: they leave the closure in a curve, not as the straight legs of a second V.
  return st.openHem * 0.13 * Math.pow(clamp((from - m) / (from - hem), 0, 1), st.cutaway > 0.1 ? 2 : 1.3);
}

/** The same as a half-angle on the cloth, so that the edges run straight on a round body. */
export function opening(st: TopStyle, hem: number, m: number, on: RadiusGrid): number {
  const x = openHalf(st, hem, m);
  return x ? Math.min(1, x / Math.max(0.05, on.get(m, x / 0.135))) : 0;
}

/** How far the neck's surface lies from its centre line, toward `psi`. */
function neckRadius(y: number, psi: number): number {
  const e = neckAt(y);
  return 1 / Math.hypot(Math.sin(psi) / e.a, Math.cos(psi) / (Math.cos(psi) > 0 ? e.bf : e.bb));
}

/** A point `out` from the neck's surface at height y, toward `psi`. */
function neckPoint(y: number, psi: number, out: number): V3 {
  const r = neckRadius(y, psi) + out;
  return [Math.sin(psi) * r, y, neckAt(y).z + Math.cos(psi) * r];
}

/** Hangs a tailored cloth straight: each column bridges the hollows between the chest and the hem. */
function drape(g: RadiusGrid, from: number, amount: number) {
  if (!amount) return;
  const { rows, cols, data } = g;
  const idx: number[] = [];
  for (let i = 0; i < rows; i++) if (g.m(i) >= from && g.m(i) <= Y0) idx.push(i);
  for (let j = 0; j < cols; j++) {
    const hull: [number, number][] = [];
    for (const i of idx) {
      const p: [number, number] = [g.m(i), data[i * cols + j]!];
      while (hull.length > 1) {
        const a = hull[hull.length - 2]!, b = hull[hull.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    for (const i of idx) {
      const k = i * cols + j;
      // Less at the sides, under the arms, where a jacket is cut in.
      data[k] = lerp(data[k]!, Math.max(data[k]!, table(hull, g.m(i))), amount * (1 - 0.6 * bump(Math.abs(g.th(j)) - PI / 2, 0.55)));
    }
  }
}

const NECKLINE: Record<TopStyle["neck"], [number, number, number]> = {
  crew: [1.532, 1.576, 1.59],
  polo: [1.52, 1.572, 1.588],
  shirt: [1.522, 1.574, 1.59],
  turndown: [1.515, 1.572, 1.59],
  stand: [1.528, 1.584, 1.6],
  // A jacket sits low round the neck, so that the shirt's collar shows above it.
  lapel: [1.505, 1.552, 1.566],
  cardigan: [1.515, 1.576, 1.596],
  waistcoat: [1.51, 1.57, 1.592],
  hood: [1.525, 1.584, 1.6],
};

/** Height of the neckline round the neck: front, side, back. */
export function necklineY(st: TopStyle & { vee?: number; throat?: number }, th: number): number {
  const [front, side, back] = NECKLINE[st.neck];
  const a = Math.abs(th);
  const notch = (st.vee ?? 0) * Math.max(0, 1 - a / 0.34);
  const round = a <= PI / 2 ? lerp(front, side, Math.sin(a) ** 2) : lerp(side, back, smoothstep(PI / 2, PI, a));
  return round - notch + (st.throat ?? 0) * smoothstep(0.7, 0.25, a);
}

/** The torso coordinate at which a ray at `th` reaches height `y` on a grid. */
export function mAtY(g: RadiusGrid, th: number, y: number): number {
  if (y <= Y0) return y;
  let lo = Y0, hi = 1.612;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (segPoint("torso", mid, th, g.get(mid, th))[1] > y) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Hem height round the body. */
function hemAt(st: TopStyle, template: string, hem: number, tucked: boolean, th: number): number {
  if (tucked) return hem;
  const side = bump(Math.abs(th) - PI / 2, 0.42);
  if (template === "shirt") return hem + side * 0.032;
  if (template === "waistcoat") {
    const x = Math.abs(angDiff(th, 0));
    return hem - 0.045 * bump(x - 0.28, 0.24);
  }
  return hem + (st.ribHem ? 0 : side * 0.004);
}

// -------------------------------------------------------------------------------------------- mesh

export interface TopColours { button: Rgb; metal: Rgb; trim: Rgb }

export function buildTop(g: SceneGarment, stack: Stack, ctx: TopContext, colours: TopColours): Built {
  const own = topStyle(g);
  // Under another layer the cloth lies flatter, so its folds do not print through.
  // Its sleeve too is pressed close: every layer's room added up would swell the arm of the coat on top.
  const flat = ctx.covered && g.slot !== "coat"
    ? { ...own, crumple: own.crumple * (g.slot === "outer" ? 1 : 0.45), sleeveEase: own.sleeveEase * 0.45, sleeveTop: Math.min(own.sleeveTop, 0.048),
      // Nor does a shirt hang full under another layer: its room would push that layer out through the next one.
      ...(g.slot === "base" ? { yoke: 0, drape: 0 } : {}) }
    : own;
  // A polo or an open shirt dips into a V at the throat. Not with a tie, nor under a sweater, where nothing
  // would show it. The flat pattern the baker reads keeps the plain neckline.
  const vee = (flat.neck === "polo" || flat.neck === "shirt") && !ctx.tie && !ctx.underKnit ? 0.022 : 0;
  // Under a jacket or coat only the shirt's cuff shows: a knit's ends short of it, or it stands round the
  // wrist as a second, loose ring.
  const length = ctx.underCollar && g.slot === "mid" ? Math.min(flat.sleeve, 0.562) : flat.sleeve;
  // A blouson's zip runs right up to the neck of a knit under it, so that only its neckband shows above.
  const throat = g.template === "blouson" ? 0.016 : 0;
  const st = { ...flat, vee, throat, sleeve: length };
  const b = new Builder();
  // The atlas is laid out for the garment's own cut, as the baker reads it, however it is worn.
  const regions = topRegions(own);
  const torsoR = regions[0]!;
  const tailored = g.slot === "outer" || g.slot === "coat";
  const hem = Math.max(hemOf(st, ctx), ctx.hemFloor);
  const gap = tailored ? GAP * 1.35 : GAP;
  const reach = tailored ? 2 : ctx.covered ? 0 : 1;
  const beneath = stack.grids.torso.clone();
  const torso = stack.lay(torsoShape(st, { tucked: ctx.tucked, worn: true }), gap, reach);
  // Tucked in, it hangs from the chest only down to where it blouses over the waistband.
  drape(torso, ctx.tucked ? 1.14 : hem, st.drape);
  if (st.waist) {
    for (let i = 0; i < torso.rows; i++) {
      const m = torso.m(i);
      for (let j = 0; j < torso.cols; j++) {
        const th = torso.th(j), k = i * torso.cols + j;
        const take = st.waist * bump(m - 1.11, 0.12) * (bump(Math.abs(th) - PI / 2, 0.75) + 0.3 * bump(th, 0.6));
        torso.data[k] = Math.max(torso.data[k]! - take, beneath.data[k]! + gap);
      }
    }
  }
  if (st.flare) {
    for (let i = 0; i < torso.rows; i++) {
      const out = st.flare * smoothstep(1.06, hem, torso.m(i));
      if (!out) continue;
      for (let j = 0; j < torso.cols; j++) torso.data[i * torso.cols + j] = torso.data[i * torso.cols + j]! + out * (0.35 + 0.65 * Math.abs(Math.sin(torso.th(j))));
    }
  }
  // The folds go on last, over the drape and the waist: hung or taken in afterwards, they were ironed out.
  for (let i = 0; i < torso.rows; i++) {
    const m = torso.m(i);
    // Tucked in, the cloth is held flat at the waistband and blouses above it.
    const held = ctx.tucked ? smoothstep(1.09, 1.17, m) : st.ribHem ? smoothstep(hem + 0.05, hem + 0.09, m) : 1;
    for (let j = 0; j < torso.cols; j++) {
      const k = i * torso.cols + j;
      // The edge of an open front is pressed flat, or it runs down in waves.
      const edge = st.buttonY === undefined ? 1 : smoothstep(0.1, 0.45, Math.abs(Math.abs(torso.th(j)) - opening(st, hem, m, torso)));
      torso.data[k] = Math.max(torso.data[k]! + held * edge * torsoFold(st, hem, m, torso.th(j)), beneath.data[k]! + gap);
    }
  }
  const hasSleeve = st.sleeve > 0;
  const hasArmhole = hasSleeve || g.template === "waistcoat";
  const armR = hasSleeve ? [stack.lay(armShape(st, 1, armFold), gap, tailored ? 1 : 0), stack.lay(armShape(st, -1, armFold), gap, tailored ? 1 : 0)] : [];

  const open = st.buttonY !== undefined;
  const top = (th: number) => mAtY(torso, th, necklineY(st, th));

  // ---- the body of the garment
  const fine = ctx.detail;
  const N = even(64 * fine), K = Math.round(32 * fine);
  const columns: { t0: number }[] = [];
  for (let j = 0; j <= N; j++) {
    const t0 = -PI + (TAU * j) / N;
    if (open && j === N / 2) columns.push({ t0: -1e-6 }, { t0: 1e-6 });
    else columns.push({ t0 });
  }
  const angle = (t0: number, m: number) => {
    const a = opening(st, hem, m, torso);
    return a ? Math.sign(t0) * (a + (Math.abs(t0) * (PI - a)) / PI) : t0;
  };
  const rows: Vtx[][] = [];
  const colBottom: number[] = [], colTop: number[] = [];
  for (const { t0 } of columns) {
    const th = angle(t0, 1.54);
    colBottom.push(hemAt(st, g.template, hem, ctx.tucked, th));
    colTop.push(top(th));
  }
  const aoAt = (m: number, th: number) => {
    const armpit = hasArmhole ? 0.12 * bump(m - 1.31, 0.04) * bump(Math.abs(th) - 1.35, 0.35) : 0;
    const fold = clamp(-torsoFold(st, hem, m, th) * 48, -0.06, 0.2);
    // The shade an arm throws on the side of the body: it is what sets a sleeve off from the cloth behind it.
    const beside = hasSleeve ? 0.34 * bump(Math.abs(th) - PI / 2, 0.6) * smoothstep(1.34, 1.25, m) * smoothstep(0.88, 1.04, m) : 0;
    // A tailored piece shows how it is cut: the centre back seam, open as a vent below the seat, the two
    // seams of the side panels, and a dart down each front.
    let seam = 0;
    if (st.neck === "lapel" && m < 1.45) {
      const vent = smoothstep(hem + 0.21, hem + 0.17, m);
      seam = (0.28 + 0.34 * vent) * bump(angDiff(th, PI), 0.06)
        + 0.24 * bump(Math.abs(th) - 2.25, 0.09) * smoothstep(1.33, 1.24, m)
        + 0.2 * bump(Math.abs(th) - 0.64, 0.09) * bump(m - 1.12, 0.14);
    }
    return 1 - armpit - fold - beside - seam;
  };
  for (let i = 0; i <= K; i++) {
    const f = i / K;
    const row: Vtx[] = [];
    for (let j = 0; j < columns.length; j++) {
      const t0 = columns[j]!.t0;
      // Rows crowd a little toward the hem and the shoulders, where the shape turns.
      let m = lerp(colBottom[j]!, colTop[j]!, f - 0.045 * Math.sin(TAU * f) * (1 - f * 0.4));
      if (open) {
        // One row runs exactly through the button, so that the V closes in a point.
        const at = st.buttonY!, iB = Math.round((K * (at - hem)) / (1.57 - hem));
        m = i <= iB ? lerp(colBottom[j]!, at, i / iB) : lerp(at, colTop[j]!, (i - iB) / (K - iB));
      }
      const th = angle(t0, m);
      row.push(onGrid(b, torso, torsoR, m, th, 0, aoAt(m, th)));
    }
    // Close the back seam: same position at -PI and PI, different atlas u.
    row[row.length - 1] = { ...row[row.length - 1]!, p: row[0]!.p };
    rows.push(row);
  }

  // ---- armholes
  const hole = g.template === "waistcoat"
    ? { mc: 1.388, dm: 0.1, dth: 0.52 }
    : hasSleeve && st.sleeve < 0.4 ? SHORT_ARMHOLE : ARMHOLE;
  const inHole = (m: number, th: number, scale = 1) =>
    ((Math.abs(th) - PI / 2) / (hole.dth * scale)) ** 2 + ((m - hole.mc) / (hole.dm * scale)) ** 2 < 1;
  const removed = new Set<number>();
  const W = columns.length - 1;
  if (hasArmhole) {
    for (let i = 0; i < K; i++) for (let j = 0; j < W; j++) {
      let m = 0, th = 0;
      for (const v of [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j]!, rows[i + 1]![j + 1]!]) {
        const t = b.tag(v.p);
        m += t.m / 4;
        th += Math.abs(t.th) / 4;
      }
      if (inHole(m, th)) removed.add(i * W + j);
    }
  }
  // The rim of each hole, as grid positions in order, snapped onto a clean oval.
  const loops: [number, number][][] = [];
  if (hasArmhole) {
    for (const side of [1, -1]) {
      const next = new Map<string, [number, number]>();
      const has = (i: number, j: number) => removed.has(i * W + j) && b.tag(rows[i]![j]!.p).th * side > 0;
      for (let i = 0; i < K; i++) for (let j = 0; j < W; j++) {
        if (!has(i, j)) continue;
        const ring: [number, number][] = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        const neighbour = [[i - 1, j], [i, j + 1], [i + 1, j], [i, j - 1]] as const;
        for (let e = 0; e < 4; e++) {
          const n = neighbour[e]!;
          if (!has(n[0], n[1])) next.set(ring[e]!.join(), ring[(e + 1) % 4]!);
        }
      }
      const start = next.keys().next().value;
      if (start === undefined) continue;
      const loop: [number, number][] = [];
      let key: string = start;
      for (let guard = 0; guard <= next.size; guard++) {
        const to: [number, number] | undefined = next.get(key);
        if (!to) break;
        loop.push(to);
        key = to.join();
        if (key === start) break;
      }
      loops.push(loop);
      for (const [i, j] of loop) {
        const v = rows[i]![j]!;
        const { m, th } = b.tag(v.p);
        const da = (Math.abs(th) - PI / 2) / hole.dth, dm = (m - hole.mc) / hole.dm;
        const l = Math.hypot(da, dm) || 1;
        const nm = hole.mc + (dm / l) * hole.dm, nth = Math.sign(th) * (PI / 2 + (da / l) * hole.dth);
        // The shoulder seam and the armhole: a made-up shoulder shows a line where the sleeve is set in.
        const moved = onGrid(b, torso, torsoR, nm, nth, 0);
        b.move(v.p, b.at(moved.p));
        // (These shades are linear light: half as dark to the eye as the numbers look.)
        b.ao[v.p] = aoAt(nm, nth) - (st.line ? 0.36 : 0.12);
        rows[i]![j] = { ...moved, p: v.p };
      }
    }
  }
  const outFromAxis = (p: V3): V3 => [p[0], Math.max(0, p[1] - Y0), p[2] - torsoZ(Math.min(p[1], Y0))];
  b.surface(rows, outFromAxis, Group.Cloth, WHITE, (i, j) => removed.has(i * W + j) || (open && columns[j]!.t0 < 0 && columns[j + 1]!.t0 > 0));

  // ---- sleeves, stitched to the rim
  if (hasSleeve) {
    for (const loop of loops) {
      // Each rim point's neighbour on the body side, for smoothing across the seam.
      const inner = loop.map(([i, j]) => {
        for (const [a, c] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1], [i - 1, j - 1], [i + 1, j + 1], [i - 1, j + 1], [i + 1, j - 1]] as const) {
          const v = rows[a]?.[c];
          if (v && !inHole(b.tag(v.p).m, Math.abs(b.tag(v.p).th))) return v;
        }
        return rows[i]![j]!;
      });
      sleeve(loop.map(([i, j]) => rows[i]![j]!), inner);
    }
  }

  function sleeve(rim: Vtx[], beside: Vtx[]) {
    const side = b.at(rim[0]!.p)[0] > 0 ? 1 : -1;
    const seg: Seg = side > 0 ? "armL" : "armR";
    const region = regions.find((r) => r.seg === seg)!;
    const grid = armR[side > 0 ? 0 : 1]!;
    // Angles are taken about the rim's own centre: the arm's axis may pass close to the rim itself.
    const middle = rim.reduce<V3>((c, v) => addm(c, b.at(v.p), 1 / rim.length), [0, 0, 0]);
    const across = armFrame(side, 0.02);
    let loop = rim.map((v, i) => {
      const q = sub(b.at(v.p), middle);
      return { v, inner: beside[i]!, th: Math.atan2(dot(q, across.u), dot(q, across.v)) };
    });
    let winding = 0;
    loop.forEach((l, i) => { winding += angDiff(loop[(i + 1) % loop.length]!.th, l.th); });
    if (winding < 0) loop = loop.reverse();
    const M = loop.length;
    // Start at the back, so the sleeve's atlas seam runs behind the arm.
    let first = 0;
    for (let i = 1; i < M; i++) if (Math.abs(angDiff(loop[i]!.th, -PI)) < Math.abs(angDiff(loop[first]!.th, -PI))) first = i;
    loop = [...loop.slice(first), ...loop.slice(0, first)];
    const beta: number[] = [];
    let prev = angDiff(loop[0]!.th, 0);
    for (const l of loop) {
      prev += angDiff(l.th, prev);
      beta.push(prev);
    }
    let offset = beta.reduce((s, x, j) => s + x - (TAU * j) / M, 0) / M;
    // The first column is the back seam at -PI, not +PI: otherwise the whole sleeve falls off the atlas.
    const turns = TAU * Math.round((offset + PI) / TAU);
    offset -= turns;
    for (let j = 0; j < M; j++) beta[j] = beta[j]! - turns;
    const gamma = beta.map((_, j) => offset + (TAU * j) / M);

    const long = st.sleeve > 0.4;
    const join = long ? 0.135 : 0.13;
    const stations: number[] = [];
    // Closer rings where the elbow folds.
    for (let s = join; s < st.sleeve - 0.005;) {
      s += (Math.abs(s - ARM_UPPER) < 0.07 ? 0.0125 : 0.023) / fine;
      stations.push(Math.min(s, st.sleeve));
    }
    const frame = armFrame(side, join);
    const sleeveRows: Vtx[][] = [];
    // Under the arm the rim already lies further down it than the join does at the shoulder. Every column
    // joins below its own rim and runs on from there: led down to one ring, the cloth doubled back on
    // itself at the armpit, into a pocket that showed as a pale patch.
    const rimS = loop.map((l) => segCoords(seg, b.at(l.v.p)).m);
    let joins = rimS.map((x) => Math.max(join, x + 0.03));
    // Eased round the arm, or neighbouring columns reach such different depths that the cloth pinches.
    for (let pass = 0; pass < 6; pass++) {
      joins = joins.map((x, j) => Math.max(rimS[j]! + 0.02, join, (joins[(j + M - 1) % M]! + 2 * x + joins[(j + 1) % M]!) / 4));
    }
    joins = joins.map((x) => Math.min(x, st.sleeve - 0.012));
    // The fold under the arm is in shade: without it the low light from behind picked it out as a pale patch.
    const hollow = (p: V3, th: number) => 1 - 0.42 * smoothstep(1.36, 1.29, p[1]) * smoothstep(1.2, 1.27, p[1]) * bump(angDiff(th, -side * PI / 2), 1.5);
    const vertex = (p: V3, s: number, th: number, ao: number): Vtx => {
      const [u, v] = regionUV(region, s, th);
      return b.vtx(p, u, v, th * 0.05, -s, segCode(seg), s, angDiff(th, 0), ao * hollow(p, th));
    };
    // Ring 0 is the rim itself, with the sleeve's own atlas coordinates.
    const ring0 = loop.map((l, j) => {
      const c = segCoords(seg, b.at(l.v.p));
      const [u, v] = regionUV(region, c.m, gamma[j]!);
      return { p: l.v.p, u, v, s: gamma[j]! * 0.05, t: -c.m };
    });
    const [u1] = regionUV(region, 0, gamma[0]! + TAU);
    ring0.push({ ...ring0[0]!, u: u1 });
    sleeveRows.push(ring0);
    const KT = Math.max(4, Math.round(6 * fine));
    for (let k = 1; k <= KT; k++) {
      const t = k / KT, u = 1 - t;
      const row: Vtx[] = [];
      for (let j = 0; j < M; j++) {
        const L = b.at(loop[j]!.v.p);
        const th = lerp(beta[j]!, gamma[j]!, t);
        const to = joins[j]!;
        const R = segPoint(seg, to, gamma[j]!, grid.get(to, gamma[j]!));
        const high = clamp((L[1] - 1.34) / 0.13, 0, 1);
        // Neither handle reaches past half the way there is to go.
        const room = 0.45 * Math.max(0, to - rimS[j]!);
        const c1 = add(addm(L, [side, 0, 0], (st.line ? 0.011 : 0.008) * high), mul(frame.t, Math.min(room, 0.014 + 0.024 * (1 - high))));
        const c2 = addm(R, frame.t, -Math.min(room, 0.055));
        let p: V3 = [0, 0, 0];
        for (let a = 0; a < 3; a++) p[a] = u * u * u * L[a]! + 3 * u * u * t * c1[a]! + 3 * u * t * t * c2[a]! + t * t * t * R[a]!;
        const c = segCoords(seg, p);
        if (c.m > 0 && c.m <= to + 0.01) {
          const floor = stack.grids[seg].get(c.m, c.th) + GAP;
          if (c.r < floor) p = segPoint(seg, c.m, c.th, floor);
        }
        p = pushOut(p, 0.0075);
        row.push(vertex(p, lerp(rimS[j]!, to, t), th, 1 - 0.1 * (1 - high) * bump(t - 0.3, 0.35)));
      }
      const wrap = vertex(b.at(row[0]!.p), lerp(rimS[0]!, joins[0]!, t), lerp(beta[0]!, gamma[0]!, t) + TAU, 1);
      row.push({ ...wrap, p: row[0]!.p });
      sleeveRows.push(row);
    }
    // Rounds off the shoulder: the seam and the first rings are averaged along the length.
    // More of it at a made-up shoulder, whose line otherwise turns down into the sleeve at a point.
    for (let pass = 0; pass < (st.line ? 5 : 3); pass++) {
      const before = sleeveRows.map((r) => r.slice(0, M).map((v) => b.at(v.p)));
      for (let k = 0; k < sleeveRows.length - 1; k++) {
        for (let j = 0; j < M; j++) {
          const prev = k ? before[k - 1]![j]! : b.at(loop[j]!.inner.p);
          const here = before[k]![j]!, next = before[k + 1]![j]!;
          const sideways = mix(before[k]![(j + 1) % M]!, before[k]![(j + M - 1) % M]!, 0.5);
          const p = mix(mix(mix(prev, next, 0.5), sideways, 0.3), here, 0.45);
          b.move(sleeveRows[k]![j]!.p, pushOut(p, 0.0075));
        }
      }
    }
    // Averaged, the cloth under the arm may have sunk into the sleeve beneath it.
    for (let k = 1; k < sleeveRows.length; k++) {
      for (let j = 0; j < M; j++) {
        const id = sleeveRows[k]![j]!.p;
        const c = segCoords(seg, b.at(id));
        if (c.m <= 0 || c.m > joins[j]! + 0.01) continue;
        const floor = stack.grids[seg].get(c.m, c.th) + GAP;
        if (c.r < floor) b.move(id, segPoint(seg, c.m, c.th, floor));
      }
    }
    // A set-in sleeve: the seam sits in a shallow valley and the head of the sleeve stands just over it.
    if (st.line) {
      for (let j = 0; j < M; j++) {
        const seam = b.at(sleeveRows[0]![j]!.p);
        const out = norm(sub(seam, [side * 0.13, 1.36, torsoZ(Y0)]));
        const up = smoothstep(1.27, 1.36, seam[1]);
        b.move(sleeveRows[0]![j]!.p, addm(seam, out, -0.0026 * up));
        b.move(sleeveRows[1]![j]!.p, addm(b.at(sleeveRows[1]![j]!.p), out, 0.0042 * up));
      }
    }
    for (const station of stations) {
      const row: Vtx[] = [];
      for (let j = 0; j <= M; j++) {
        const th = gamma[j % M]! + (j === M ? TAU : 0);
        const s = lerp(joins[j % M]!, st.sleeve, (station - join) / (st.sleeve - join));
        // The inner side of a sleeve hangs against the body, in its shade.
        const ao = 1 - clamp(-armFold(st, s, th, side) * 48, -0.06, 0.22) - 0.26 * bump(angDiff(th, -side * PI / 2), 1.1);
        const v = vertex(segPoint(seg, s, th, grid.get(s, th)), s, th, ao);
        row.push(j === M ? { ...v, p: row[0]!.p } : v);
      }
      sleeveRows.push(row);
    }
    const axis = (p: V3): V3 => {
      const c = segCoords(seg, p);
      return sub(p, armFrame(side, clamp(c.m, 0, ARM_LENGTH)).o);
    };
    b.surface(sleeveRows, axis);
    // The turned edge at the end of the sleeve, and the dark inside of the cuff.
    const last = sleeveRows[sleeveRows.length - 1]!;
    const inner = (ds: number, dr: number, ao: number) => last.map((_, j) => {
      const th = gamma[j % M]! + (j === M ? TAU : 0), s = st.sleeve - ds;
      return vertex(segPoint(seg, s, th, grid.get(st.sleeve, th) - dr), s, th, ao);
    });
    const lip = inner(0, 0.0035, 0.8), deep = inner(0.035, 0.006, 0.35);
    for (const r of [lip, deep]) r[M] = { ...r[M]!, p: r[0]!.p };
    b.surface([last, lip, deep], axis);

    if (st.cuffBand) armBand(seg, grid, region, st.sleeve - 0.058, st.sleeve - 0.002, 0.0028, even(32 * fine), 0, side);
    if (st.cuffBand && st.sleeve > 0.4) {
      const s = st.sleeve - 0.03, th = side > 0 ? 2.2 : -2.2;
      const p = segPoint(seg, s, th, grid.get(s, th) + 0.003);
      const from = b.points;
      b.disc(p, sub(p, armFrame(side, s).o), 0.0055, 0.003, 10, Group.Detail, colours.button);
      b.claim(from, () => ({ seg: segCode(seg), m: s, th }));
    }
    if (st.ribCuff) armBand(seg, grid, region, st.sleeve - (long ? 0.052 : 0.026), st.sleeve, 0.0012, even(32 * fine), 0.0011, side);
    // Jacket cuff buttons.
    if (st.neck === "lapel") {
      for (let i = 0; i < 3; i++) {
        const s = st.sleeve - 0.028 - i * 0.018, th = side > 0 ? 2.35 : -2.35;
        const p = segPoint(seg, s, th, grid.get(s, th) + 0.0012);
        const from = b.points;
        b.disc(p, sub(p, armFrame(side, s).o), 0.0062, 0.003, 7, Group.Detail, colours.button);
        b.claim(from, () => ({ seg: segCode(seg), m: s, th }));
      }
    }
  }

  /** A raised band round a sleeve: shirt cuff or knitted rib. */
  function armBand(seg: Seg, grid: RadiusGrid, region: Region, s0: number, s1: number, lift: number, n: number, rib: number, side: number) {
    const profile: [number, number][] = [[s0 - 0.001, -0.001], [s0 + 0.002, lift], [(s0 + s1) / 2, lift], [s1 - 0.003, lift], [s1 + 0.001, lift * 0.6], [s1, -0.002]];
    const band = profile.map(([s, l], i) => {
      const row: Vtx[] = [];
      for (let j = 0; j <= n; j++) {
        const th = -PI + (TAU * j) / n;
        const ridge = rib && i > 0 && i < profile.length - 1 ? (j % 2 ? rib : -rib * 0.4) : 0;
        const v = onGrid(b, grid, region, s, th, l + ridge, rib && j % 2 === 0 ? 0.82 : i === 0 ? 0.8 : 1);
        row.push(j === n ? { ...v, p: row[0]!.p } : v);
      }
      return row;
    });
    b.surface(band, (p) => sub(p, armFrame(side, segCoords(seg, p).m).o));
  }

  // ---- edges, neck and details
  const radial = (p: V3): V3 => outFromAxis(p);
  const topRow = rows[K]!;
  const bottomRow = rows[0]!;

  // Turned hem.
  {
    const ring = (dm: number, dr: number, ao: number) => bottomRow.map((v, j) => {
      const t = b.tag(v.p);
      const m = t.m + dm, th = angle(columns[j]!.t0, t.m);
      return onGrid(b, torso, torsoR, m, th, -dr, ao);
    });
    const lip = ring(-0.001, 0.0038, 0.75), deep = ring(0.038, 0.0065, 0.4);
    for (const r of [lip, deep]) r[r.length - 1] = { ...r[r.length - 1]!, p: r[0]!.p };
    b.surface([deep, lip, bottomRow], radial, Group.Cloth, WHITE, (_, j) => open && columns[j]!.t0 < 0 && columns[j + 1]!.t0 > 0);
  }

  // Turned facings down the edges of an open front.
  if (open) {
    const split = columns.findIndex((c) => c.t0 > 0);
    for (const [j, dir] of [[split - 1, -1], [split, 1]] as const) {
      const edge = rows.map((r) => r[j]!);
      const turn = (dth: number, dr: number, ao: number) => edge.map((v) => {
        const t = b.tag(v.p);
        return onGrid(b, torso, torsoR, t.m, t.th + dir * dth, -dr, ao);
      });
      b.surface([edge, turn(-0.004, 0.0035, 0.45), turn(0.09, 0.0046, 0.25)], radial);
    }
  }

  /** A band that follows the hem in ribbed knit. */
  if (st.ribHem && !ctx.tucked) {
    const n = even(76 * fine);
    const profile: [number, number][] = [[0, -0.001], [0.003, 0.002], [0.03, 0.0022], [0.055, 0.002], [0.058, -0.0005]];
    const band = profile.map(([dm, lift], i) => {
      const row: Vtx[] = [];
      for (let j = 0; j <= n; j++) {
        const t0 = -PI + (TAU * j) / n;
        const th = angle(open && j === n / 2 ? 1e-6 : t0, hem + dm);
        const ridge = i > 0 && i < 4 ? (j % 2 ? 0.0009 : -0.0004) : 0;
        const v = onGrid(b, torso, torsoR, hemAt(st, g.template, hem, false, th) + dm, th, lift + ridge, j % 2 ? 1 : 0.8);
        row.push(j === n ? { ...v, p: row[0]!.p } : v);
      }
      return row;
    });
    b.surface(band, radial, Group.Cloth, WHITE, (_, j) => open && (j === n / 2 - 1));
  }

  // Neckline columns: each top vertex, the way up the neck, and the way out.
  const neckline = topRow.map((v, j) => {
    const t = b.tag(v.p);
    const p = b.at(v.p);
    const below = b.at(rows[K - 1]![j]!.p);
    const up = norm(sub(p, below));
    const nz = norm([p[0], 0.45 * Math.hypot(p[0], p[2] - torsoZ(Y0)), p[2] - torsoZ(Y0)]);
    return { v, p, up, out: nz, th: t.th, m: t.m };
  });

  const collarUV = (th: number, down: number): [number, number] => regionUV(torsoR, mAtY(torso, th, necklineY(st, th)) - down, th);

  /** A band standing on the neckline: ribbed crew, or a plain stand. */
  const neckBand = (height: number, thickness: number, rib: number, group = Group.Cloth, colour: Rgb = WHITE) => {
    const under = stack.neck;
    // Outside the collar underneath, and lower, so that its fold shows above.
    const clear = under ? under.out + 0.0025 : 0;
    const highest = under ? under.top - 0.009 : Infinity;
    let out_ = 0, top_ = 0;
    const profile: [number, number, number][] = [
      [-0.003, 0.0004, 1], [0.0025, thickness, 1], [height - 0.003, thickness, 1], [height, thickness * 0.4, 0.9], [height - 0.004, -0.004, 0.45],
    ];
    const n = neckline.length - 1;
    const sub_ = rib && fine >= 1 ? 2 : 1;
    const band = profile.map(([along, out, ao], i) => {
      const row: Vtx[] = [];
      for (let k = 0; k <= n * sub_; k++) {
        const j = Math.floor(k / sub_), f = (k % sub_) / sub_;
        const a = neckline[j]!, c = neckline[Math.min(n, j + 1)]!;
        const p = mix(a.p, c.p, f), up = norm(mix(a.up, c.up, f)), o = norm(mix(a.out, c.out, f));
        const th = a.th + angDiff(c.th, a.th) * f;
        const ridge = rib && i > 0 && i < 4 ? (k % 2 ? rib : -rib * 0.5) : 0;
        let q = addm(addm(p, up, along), o, out + ridge);
        q = pushOut(q, out > 0 ? 0.008 : 0.003);
        const cz = neckAt(q[1]).z, psi = Math.atan2(q[0], q[2] - cz);
        let off = Math.hypot(q[0], q[2] - cz) - neckRadius(q[1], psi);
        if (under) {
          const y = Math.min(q[1], Math.max(p[1] + 0.004, highest) - (height - along) * 0.25);
          // Its own lip stays outside the collar too, or the two cross in a ragged line along the top.
          const least = clear + Math.max(out, -0.0012);
          if (y !== q[1] || off < least) {
            off = Math.max(off, least);
            // And outside the root of the neck, where the body stands further out than the neck's round.
            q = pushOut(neckPoint(y, psi, off), out > 0 ? 0.0095 : 0.0078);
          }
        }
        if (k === 0) { out_ = Math.max(out_, off); top_ = Math.max(top_, q[1]); }
        const [u, v] = collarUV(k === n * sub_ ? PI : th, 0.012 + along * 0.4);
        row.push(b.vtx(q, u, v, th * 0.07, along, segCode("torso"), a.m, th, rib && k % 2 === 0 ? ao * 0.82 : ao));
      }
      if (!open) row[row.length - 1] = { ...row[row.length - 1]!, p: row[0]!.p };
      return row;
    });
    b.surface(band, (p) => [p[0], 0, p[2] - torsoZ(Y0)], group, colour, (_, k) => open && neckline[Math.floor(k / sub_)]!.th < 0 && (neckline[Math.floor(k / sub_) + 1]?.th ?? 1) > 0);
    stack.neck = { out: Math.max(out_, clear + thickness), top: top_ };
  };

  /** Keeps a point on or above this garment's own cloth. */
  const onCloth = (q: V3, lift: number): V3 => {
    const c = segCoords("torso", q);
    const need = torso.get(c.m, c.th) + lift;
    return c.r < need ? segPoint("torso", c.m, c.th, need) : q;
  };

  /** The same, only where this garment has cloth: above its neckline there is nothing to keep clear of. */
  const onWorn = (q: V3, lift: number): V3 => {
    const c = segCoords("torso", q);
    return c.m > mAtY(torso, c.th, necklineY(st, c.th)) ? q : onCloth(q, lift);
  };

  /** A turned-down collar: stand, fold and two leaves that end in points at the front. */
  const turnedCollar = (o: { stand: number; leaf: number; point: number; gap: number; spread: number; lift: number; broad?: boolean }) => {
    // Over an open front the leaves begin at the edges of the V.
    if (open) o = { ...o, gap: Math.max(o.gap, opening(st, hem, mAtY(torso, 0.5, necklineY(st, 0.5)), torso) + 0.015) };
    // Done up to the top button: the stand is closed all round, and the two leaves meet over it.
    // A blouson's collar is never fastened: its leaves stay apart over the zip.
    const closed = !open && g.template !== "blouson" && (ctx.tie || ctx.underKnit);
    const n = even(72 * fine);
    const under = stack.neck;
    // Under something with a collar or neck of its own, the leaf lies close to the neck.
    const tight = ctx.underKnit || ctx.underCollar;
    const inner = under ? under.out + 0.0035 : 0.0045;
    /** A shirt's or polo's collar inside a jacket's. */
    const inJacket = ctx.underCollar && !ctx.underKnit && g.slot === "base";
    const lines: V3[][] = [];
    const angles: number[] = [], ms: number[] = [];
    let backTop = 0, backOut = 0;
    /** Where the collar's point lies on the chest, and where the side of its leaf does. */
    const side = open || o.broad ? 1.6 : 1.35;
    // Under a jacket or coat the points are pressed in towards the neck: spread, they came out through its shoulders.
    if (ctx.underCollar) o = { ...o, point: o.point * 0.75, spread: o.spread * 0.35 };
    const corner = [1, -1].map((dir) => {
      const th = dir * o.gap;
      const p = segPoint("torso", mAtY(torso, th, necklineY(st, th)), th, torso.get(mAtY(torso, th, necklineY(st, th)), th));
      const x = dir * (Math.abs(p[0]) + o.spread * 0.11 + 0.008);
      const y = p[1] - o.point;
      if (ctx.underKnit) {
        // Under a sweater only the tops of the leaves show over its neck: two small points that end inside it.
        const at = (yy: number, psi: number, out: number) => neckPoint(yy, psi, inner + out);
        // The two nearly meet in front: parted further, the stand between them showed as a faceted peak.
        const front = 1.536, psi = dir * Math.asin(0.006 / (neckRadius(front, 0) + inner + 0.003));
        const point = at(front, psi, 0.003), end = at(necklineY(st, dir * side) + 0.012, dir * side, 0.0035);
        return { point, bend: mix(point, end, 0.5), side: end };
      }
      const guess = x / 0.09;
      const m = mAtY(torso, guess, y);
      const at = clamp(x / Math.max(0.05, torso.get(m, guess)), -1.4, 1.4);
      // A point rests on the chest: held a centimetre off, it showed in profile as a tab with air under it.
      const point = segPoint("torso", m, at, torso.get(m, at) + 0.0055 + o.lift * 0.4);
      const ms = mAtY(torso, dir * side, necklineY(st, dir * side));
      const q = segPoint("torso", ms, dir * side, torso.get(ms, dir * side));
      let y1 = q[1] + o.stand * 0.9;
      if (under) y1 = Math.max(q[1] + 0.006, Math.min(y1, under.top - 0.007));
      const end = neckPoint(y1 - o.leaf - 0.004, Math.atan2(q[0], q[2] - neckAt(q[1]).z), inner + (tight ? 0.0045 : 0.01) + o.lift);
      // A broad collar's outer edge leaves the point outwards before it turns up to the shoulder: a straight
      // run from the point to the neck made each leaf a narrow blade ending in a needle.
      // Not under a coat, out through whose shoulders it would come.
      const bend: V3 = o.broad && !ctx.underCollar ? onCloth([point[0] + dir * 0.024, point[1] + 0.034, point[2]], 0.0055)
        : mix(mix(point, end, 0.5), onCloth([point[0] + dir * 0.02, point[1] + 0.022, point[2]], 0.0055), ctx.underCollar ? 0 : 0.7);
      return { point, bend, side: end };
    });
    for (let k = 0; k <= n; k++) {
      const th = angDiff(o.gap + ((TAU - 2 * o.gap) * k) / n, 0);
      const m = mAtY(torso, th, necklineY(st, th));
      const p = segPoint("torso", m, th, torso.get(m, th) + 0.001);
      const psi = Math.atan2(p[0], p[2] - neckAt(p[1]).z);
      const front = smoothstep(1.6, 0.25, Math.abs(th));
      // Zipped shut over it, the points are turned in and only the folded band is left.
      const tucked = ctx.shut && !ctx.underKnit;
      // Over a sweater's neck the front of the stand has to reach higher than the sweater does.
      // A blouson's collar has no stand left in front: its two folds run down to the top of the zip, so that
      // the neck of what is under it shows above them instead of through a slot between them.
      const stand = ctx.underKnit ? lerp(0.03, 0.044, front) : tucked ? o.stand : o.stand * (1 - front * (o.broad ? 0.88 : 0.3));
      let y = p[1] + stand;
      if (under) y = Math.max(p[1] + 0.006, Math.min(y, under.top - 0.007));
      // Where the neckline dips, the neck itself lies inside the chest: the fold stays out on the cloth.
      // At its root the neck spreads into the chest beyond its own round: kept clear of the body itself too.
      const fold = pushOut(onWorn(neckPoint(y, psi, inner), 0.003 + o.lift), 0.0035);
      // Under a jacket the fold is pressed thin: a full round one read as a tube of rubber.
      const fold2 = pushOut(onWorn(neckPoint(y + (tight ? 0.0004 : 0.0015), psi, inner + (tight ? 0.0014 : 0.0038)), 0.0044 + o.lift), 0.005);
      // Under a jacket the leaf reaches down into its collar, level with the points: ended short, the stand
      // and the shirt's own shoulder showed under it as a second and third collar edge.
      const drop = inJacket ? o.leaf + 0.012 : tight ? 0.014 : o.leaf + 0.006;
      let tip = neckPoint(y - drop, psi, inner + (tight ? 0.0035 : 0.009) + o.lift);
      if (Math.abs(th) < side && !tucked) {
        // At the front the leaf is a broad triangle lying on the chest: its edge runs straight to the point.
        const c = corner[th > 0 ? 0 : 1]!;
        const f = clamp((Math.abs(th) - o.gap) / (side - o.gap), 0, 1);
        const edge = mix(mix(c.point, c.bend, f), mix(c.bend, c.side, f), f);
        tip = ctx.underKnit ? edge : onCloth(edge, 0.0045 + o.lift * 0.4);
      }
      // Under a jacket the back of the leaf rests on the cloth as the front does, or the two meet in a step.
      else if (inJacket && !tucked) tip = onCloth(tip, 0.0045 + o.lift * 0.4);
      // Under a sweater the stand rises inside the leaves: from out on the cloth it came through them in blotches.
      // Under a jacket it does so from the side round the back, where it stood outside the leaf as a band of its
      // own; in front it stays on the cloth, or skin shows between the two.
      const sunk = ctx.underKnit ? 1 : inJacket ? smoothstep(1.1, 1.45, Math.abs(th)) : 0;
      const foot = sunk ? mix(p, pushOut(neckPoint(p[1], psi, inner - 0.0025), 0.0025), sunk) : p;
      lines.push([foot, fold, fold2, tip]);
      angles.push(th);
      ms.push(m);
      if (Math.abs(th) > 2.9) {
        backTop = y;
        backOut = inner + (tight ? 0.0035 : 0.009) + o.lift;
      }
    }
    const count = 6;
    const rowsC: Vtx[][] = Array.from({ length: count }, () => []);
    // Under a sweater the little that shows between the two points is the band behind them, in their shade.
    const behind = (th: number, i: number) => (ctx.underKnit && i < 3 ? 1 - 0.3 * smoothstep(0.5, 0.15, Math.abs(th)) : 1);
    const ao = [0.62, 0.86, 1, 1.04, 1.02, 0.9];
    // Cut and shaded corner by corner by the garment over it, a collar showed saw-tooth edges and blotches
    // inside the neck hole and beside the lapels: what lies over it hides it well enough by being in front.
    // A shirt's or polo's only: an overshirt's or a blouson's is bulky enough to come out through a coat,
    // so there just the back is kept.
    const small = g.slot === "base";
    const whole = (th: number) =>
      (small ? (ctx.underCollar || ctx.underKnit) && !ctx.shut : ctx.underCollar && !ctx.underKnit && Math.abs(th) > 1.4) ? KEEP : -1;
    for (let k = 0; k <= n; k++) {
      const [p, fold, fold2, end] = lines[k]! as [V3, V3, V3, V3];
      const th = angles[k]!;
      // The leaf is laid on the cloth all the way, so it never dips into it and comes out in teeth.
      const leaf = [1 / 3, 2 / 3, 1].map((f) => {
        const q = mix(fold2, end, f);
        const bend = norm([Math.sin(th), 0, Math.cos(th)]);
        const out = pushOut(addm(q, bend, (tight ? 0.0008 : 0.0022) * Math.sin(PI * f)), inner);
        // Inside a sweater's neck the leaf stays against the neck; elsewhere it rests on the cloth below.
        return ctx.underKnit && Math.abs(th) < side ? out : onWorn(out, f < 1 ? 0.0052 + o.lift * 0.7 : 0.0038 + o.lift * 0.4);
      });
      [p, fold, fold2, ...leaf].forEach((q, i) => {
        const [u, v] = collarUV(th, 0.012 + i * 0.007);
        rowsC[i]!.push(b.vtx(q, u, v, th * 0.07, i * 0.012, whole(th), ms[k]!, th, ao[i]! * behind(th, i)));
      });
    }
    const outward = (p: V3): V3 => [p[0], 0.06, p[2] - neckAt(p[1]).z];
    b.surface(rowsC, outward);
    if (closed) b.surface(rowsC.slice(0, 3).map((r) => [r[n]!, r[0]!]), outward);
    // A turned edge under the leaf, which gives it thickness and a line of shade.
    const edge = rowsC[count - 1]!.map((v) => {
      const p = b.at(v.p);
      // Never into the cloth below, where the two flickered through each other as a broken dark seam.
      const under = onCloth(addm(p, norm([-p[0], 0, neckAt(p[1]).z - p[2]]), 0.002), 0.0016);
      return b.vtx(addm(under, [0, -1, 0], 0.0018), v.u, v.v, v.s, v.t, small ? whole(0) : -1, 0, 0, 0.62);
    });
    b.surface([rowsC[count - 1]!, edge], () => [0, -1, 0]);
    // The same down the front of each leaf, from the fold to its point: it is what draws the two points.
    for (const [k, dir] of [[0, -1], [n, 1]] as const) {
      const front = rowsC.slice(2).map((r) => r[k]!);
      const turned = front.map((v) => {
        const p = b.at(v.p);
        const into = norm([-p[0], 0, neckAt(p[1]).z - p[2]]);
        const q = addm(addm(p, into, 0.0022), [Math.cos(angles[k]!), 0, -Math.sin(angles[k]!)], dir * 0.0012);
        return b.vtx(q, v.u, v.v, v.s, v.t, whole(angles[k]!), ms[k]!, angles[k]!, 0.6);
      });
      b.surface([front, turned], () => [0, 0, 1]);
    }
    stack.neck = { out: backOut, top: backTop };
  };

  /** A flat piece laid on the torso: rows of (m, angle, lift). */
  const patch = (cells: [number, number, number, number?][][], group = Group.Cloth, colour: Rgb = WHITE) => {
    const vs = cells.map((row) => row.map(([m, th, lift, ao]) => onGrid(b, torso, torsoR, m, th, lift, ao ?? 1)));
    b.surface(vs, radial, group, colour);
  };
  /** x is measured across the chest in metres from the centre line. */
  const th_ = (m: number, x: number) => x / torso.get(m, x / 0.14);
  const rect = (x0: number, x1: number, m0: number, m1: number, lift: number, group = Group.Cloth, colour: Rgb = WHITE, edge = 0.82) => {
    const xs = [x0, x0 + 0.003, lerp(x0, x1, 0.35), lerp(x0, x1, 0.65), x1 - 0.003, x1];
    const ms = [m0, m0 + 0.003, lerp(m0, m1, 0.5), m1 - 0.003, m1];
    patch(ms.map((m, i) => xs.map((x, j) => {
      const rim = i === 0 || j === 0 || j === xs.length - 1 || i === ms.length - 1;
      return [m, th_(m, x), rim ? 0.0004 : lift, rim ? edge : 1] as [number, number, number, number];
    })), group, colour);
  };
  const button = (m: number, th: number, lift: number, radius = 0.0062, colour: Rgb = colours.button) => {
    const p = segPoint("torso", m, th, torso.get(m, th) + lift);
    b.disc(p, outFromAxis(p), radius, 0.0034, 8, Group.Detail, colour);
  };

  const neckFront = mAtY(torso, 0, necklineY(st, 0));

  if (st.placket === "short" || st.placket === "full") {
    // On an open front the placket ends where the front parts.
    const end = st.buttonY ?? neckFront - 0.002;
    const bottom = st.placket === "short" ? neckFront - 0.165 : colBottom[N / 2]! + 0.002;
    const w = st.placket === "short" ? 0.0155 : 0.017;
    const xs: [number, number, number][] = [[-w - 0.001, 0.0002, 0.8], [-w, 0.0024, 1], [-0.006, 0.003, 1], [0.006, 0.003, 1], [w, 0.0024, 1], [w + 0.001, 0.0002, 0.8]];
    const steps = Math.ceil((end - bottom) / 0.02);
    patch(Array.from({ length: steps + 1 }, (_, i) => {
      const m = lerp(bottom, end, i / steps);
      return xs.map(([x, l, ao]) => [m, th_(m, x), l, ao] as [number, number, number, number]);
    }));
    const spacing = st.placket === "short" ? 0.052 : (neckFront - bottom - 0.05) / Math.max(1, st.buttons - 1);
    for (let i = 0; i < st.buttons; i++) {
      const m = neckFront - 0.018 - i * spacing;
      // A tie hides the buttons under it.
      if (m > bottom + 0.008 && m < end + 0.001 && !(ctx.tie && m > 1.07)) button(m, 0, 0.003, 0.0058);
    }
  }

  if (st.placket === "zip") {
    const bottom = ctx.tucked ? hem : colBottom[N / 2]! + 0.004;
    const end = st.buttonY ?? neckFront;
    const steps = Math.ceil((end - bottom) / 0.02);
    const xs: [number, number, number][] = [[-0.011, 0.0002, 0.75], [-0.008, 0.0022, 1], [-0.002, 0.001, 0.7], [0.002, 0.001, 0.7], [0.008, 0.0022, 1], [0.011, 0.0002, 0.75]];
    patch(Array.from({ length: steps + 1 }, (_, i) => {
      const m = lerp(bottom, end, i / steps);
      return xs.map(([x, l, ao]) => [m, th_(m, x), l, ao] as [number, number, number, number]);
    }));
    patch(Array.from({ length: steps + 1 }, (_, i) => {
      const m = lerp(bottom, end, i / steps);
      return [[m, th_(m, -0.0022), 0.0028], [m, th_(m, 0.0022), 0.0028]] as [number, number, number][];
    }), Group.Metal, colours.metal);
    rect(-0.004, 0.004, end - 0.042, end - 0.004, 0.007, Group.Metal, colours.metal);
  }

  if (st.chestPockets) {
    const sides = g.template === "shirt" ? [1] : [1, -1];
    for (const s of sides) {
      const lift = g.template === "overshirt" ? 0.0042 : 0.0024;
      rect(Math.min(s * 0.048, s * 0.135), Math.max(s * 0.048, s * 0.135), 1.245, 1.35, lift);
      if (g.template === "overshirt") {
        rect(Math.min(s * 0.046, s * 0.137), Math.max(s * 0.046, s * 0.137), 1.325, 1.365, lift + 0.0042);
        button(1.337, th_(1.337, s * 0.0915), lift + 0.0044, 0.0055);
      }
    }
  }

  if (st.flapPockets) {
    const y = g.template === "coat" ? 0.99 : 1.0;
    // A flap hangs from a seam: shade along its top and its lower edge standing off the cloth.
    for (const s of [1, -1]) {
      // Stations close enough that no straight stretch of flap sinks into the round of the body: it did
      // between stations 3 cm apart, and the shade under its edge came and went in teeth.
      const x = [0.078, 0.082, 0.094, 0.106, 0.118, 0.13, 0.142, 0.154, 0.166, 0.174, 0.178];
      patch([[y - 0.031, 0.0004, 0.72], [y - 0.022, 0.0012, 0.32], [y - 0.019, 0.0058, 0.95], [y - 0.012, 0.0056, 1.12], [y + 0.006, 0.0036, 1], [y + 0.02, 0.0012, 0.92], [y + 0.024, 0.0004, 0.7]].map(([m, lift, ao], i) =>
        x.map((v, j) => {
          const edge = j === 0 || j === x.length - 1;
          // The shade under the flap dies away at its ends, where the flap lies flat and hides none of it.
          const shade = edge ? (i < 2 ? 0.95 : Math.min(0.85, ao!)) : ao!;
          return [m!, th_(m!, s * v), edge ? 0.0004 : lift!, shade] as [number, number, number, number];
        })));
    }
    if (g.template === "blazer") rect(0.09, 0.158, 1.29, 1.313, 0.003, Group.Cloth, WHITE, 0.78);
  }
  if (st.patchPockets) {
    const low = g.template === "cardigan" ? hem + 0.075 : hem + 0.06;
    for (const s of [1, -1]) rect(Math.min(s * 0.06, s * 0.17), Math.max(s * 0.06, s * 0.17), low, low + 0.14, 0.0045, Group.Cloth, WHITE, 0.72);
  }

  if (open && st.neck !== "lapel" && !st.placket) {
    // Buttons down the front; a cardigan and a mac carry a band along the edge.
    if (st.neck === "cardigan") {
      const sideBand = (dir: number) => {
        const edge: [number, number, number][][] = [];
        for (let i = 0; i <= 30; i++) {
          const m = lerp(hem + 0.004, neckFront, i / 30);
          const a = opening(st, hem, m, torso), r = torso.get(m, dir * a);
          edge.push([
            [m, dir * a, 0.0012, 0.8], [m, dir * (a + 0.003 / r), 0.0036, 1],
            [m, dir * (a + 0.026 / r), 0.0034, 1], [m, dir * (a + 0.028 / r), 0.0003, 0.8],
          ] as unknown as [number, number, number][]);
        }
        patch(edge);
      };
      sideBand(1);
      sideBand(-1);
    }
    const last = st.buttonY!, first = g.template === "waistcoat" ? hem + 0.025 : hem + 0.035;
    const n = st.neck === "turndown" ? 4 : st.buttons;
    for (let i = 0; i < n; i++) {
      const m = lerp(first, last - 0.01, i / (n - 1));
      button(m, opening(st, hem, m, torso) + 0.011 / torso.get(m, 0), st.neck === "cardigan" ? 0.004 : 0.002);
    }
  }

  if (st.neck === "lapel") lapels();

  /**
   * Lapels and collar as one leaf, turned back along the roll line: up the edge of the open front, round
   * behind the neck and down again. Being one surface it has no joint to gape and no tab to stick out;
   * the notch is a cut in its outer edge.
   */
  function lapels() {
    const mb = st.buttonY!;
    const coat = g.template === "coat";
    const notch = coat ? 1.415 : 1.42;
    const w = st.lapel;
    const under = stack.neck;
    // Clear of the collar underneath, so that one clean line of shirt shows above it.
    const off = under ? under.out + 0.0055 : 0.0065;
    const on = (m: number, th: number, lift: number) => segPoint("torso", m, th, torso.get(m, th) + lift);
    const aTop = opening(st, hem, 1.53, torso);
    const mTop = mAtY(torso, aTop, necklineY(st, aTop));
    const aAt = (m: number) => opening(st, hem, m, torso);
    /** Arc round the body from the opening edge, as an angle. */
    const past = (m: number, x: number, dir: number) => {
      const a = aAt(m);
      return dir * (a + x / torso.get(m, dir * a));
    };
    const SHADE = [0.55, 0.94, 1.08, 1.02, 1.08, 0.62, 1];
    const corner = (q: V3, i: number, m: number, th: number, lift: number): Vtx => {
      const [u, v] = lift < 0 ? collarUV(th, 0.012 + i * 0.008) : regionUV(torsoR, m, th);
      return b.vtx(q, u, v, th * 0.07, m, segCode("torso"), m, th, SHADE[i]!);
    };

    const width = (m: number) => table([
      [mb, 0.003], [lerp(mb, notch, 0.2), w * 0.4], [lerp(mb, notch, 0.45), w * 0.72], [lerp(mb, notch, 0.72), w * 0.94],
      [notch - 0.016, w * (st.doubleBreasted ? 1.26 : 1.12)], [notch + 0.008, w * 0.34], [notch + 0.042, w * 0.7], [mTop, w * 0.4],
    ], m);
    // The breakpoints of the outline are stations of their own, or the notch would be rounded away.
    const marks = [notch - 0.016, notch + 0.008, notch + 0.042];
    const heights = [...Array.from({ length: 23 }, (_, i) => lerp(mb, mTop, i / 22)).filter((m) => marks.every((x) => Math.abs(m - x) > 0.006)), ...marks]
      .sort((x, y) => x - y);

    const front = (dir: number) => heights.map((m): Vtx[] => {
      const W = width(m);
      // [arc out from the opening edge, lift off the cloth]. A lapel is the front panel folded back on
      // itself: one thickness of cloth all the way, its outer edge down on the chest. Held any higher it
      // stood off in profile as a strip with daylight behind it.
      const across: [number, number][] = [
        [-0.002, 0.0008], [Math.min(0.004, W * 0.2), LEAF], [W * 0.38, LEAF + 0.0004], [W * 0.72, LEAF], [W, LEAF - 0.0004],
        [W + 0.0003, 0.0009], [W + 0.0006 + Math.min(0.009, W * 0.25), 0.0007],
      ];
      return across.map(([x, lift], i) => {
        const th = past(m, x, dir);
        return corner(on(m, th, lift), i, m, th, lift);
      });
    });
    const left = front(1), right = front(-1);

    // Round the neck, from the top of one lapel to the top of the other.
    const n = 44;
    let backTop = 0;
    const startOut = w * 0.4;
    const round: Vtx[][] = [];
    for (let k = 1; k < n; k++) {
      const t = k === n / 2 ? PI - 1e-6 : angDiff(aTop + ((TAU - 2 * aTop) * k) / n, 0);
      const dir = t < 0 ? -1 : 1;
      const mt = mAtY(torso, t, necklineY(st, t));
      const p = on(mt, t, 0.001);
      const psi = Math.atan2(p[0], p[2] - neckAt(p[1]).z);
      // At the front the leaf still lies on the chest; behind the shoulder it stands up round the neck.
      const ends = smoothstep(aTop, 1.75, Math.abs(t));
      // Low at the sides, where it runs into the shoulder line, and highest at the back of the neck.
      const behind = smoothstep(1.6, 2.9, Math.abs(t));
      const rise = lerp(0.009, 0.026, behind);
      const high = under ? clamp(under.top - 0.012, p[1] + 0.006, p[1] + rise) : p[1] + rise * 0.8;
      const y = lerp(p[1] + 0.006, high, ends);
      if (Math.abs(t) > 2.9) backTop = y;
      const roll = mix(on(mt, t + (dir * 0.004) / torso.get(mt, t), LEAF), neckPoint(y, psi, off + 0.002), ends);
      // The outer edge: down from the neckline until the leaf has its width over shoulder or back. A
      // tailored collar is narrow and lies flat: any wider it reads as a hood folded down the back.
      // Bisected, not stepped: a step's rounding showed as a scalloped edge across the back. The same
      // width all the way round, measured on the cloth: by height or by distance from the neck it swung
      // out to two sailor's corners over the shoulders.
      const fall = lerp(0.031, 0.037, behind);
      const wide = (m: number) => Math.hypot(...sub(on(m, t, 0), p)) >= fall;
      let mo = mt - 0.16, near = mt;
      for (let q = 0; q < 12; q++) {
        const mid = (mo + near) / 2;
        if (wide(mid)) mo = mid;
        else near = mid;
      }
      const e = smoothstep(aTop, 1.9, Math.abs(t));
      const mEdge = lerp(mTop, mo, e), tEdge = lerp(past(mTop, startOut, dir), t, e);
      /** Lifts of the lapel where the collar meets it, pressed down behind the neck. */
      const flat = (front: number, behind: number) => lerp(front, behind, ends);
      const edge = on(mEdge, tEdge, flat(LEAF - 0.0004, 0.0024));
      const at = (f: number, lift: number, bend: number) => {
        const q = mix(roll, edge, f);
        const r: V3 = [Math.sin(t), 0.4, Math.cos(t)];
        return onCloth(pushOut(addm(q, r, bend * ends), off), lift);
      };
      const beyond = (dm: number, dth: number) => on(mEdge - dm, tEdge + dir * dth * (1 - e), 0.0009);
      const pts: V3[] = [
        on(mt - 0.004, t, 0.001), roll, at(0.35, flat(LEAF + 0.0004, 0.0042), 0.0004 * (1 - ends)), at(0.7, flat(LEAF, 0.0032), 0.0003 * (1 - ends)), edge,
        beyond(0.002, 0.004), beyond(flat(0.009, 0.005), 0.02),
      ];
      // A collar is cut as a piece of its own, so all of it takes the cloth from the same strip. The
      // weave is measured along the leaf, or it was drawn out into ribs behind the neck.
      let along = 0;
      const across = pts.map((q, i) => (along += i ? Math.hypot(...sub(q, pts[i - 1]!)) : 0));
      const station = pts.map((q, i) => ({ ...corner(q, i, mt, t, -1), t: mt - across[i]! }));
      // Down inside, between the two collars.
      b.ao[station[0]!.p] = 0.2;
      b.ao[station[1]!.p] = 0.62;
      round.push(station);
      // The back seam: the same places again, with the atlas taken from the other side.
      if (k === n / 2) round.push(pts.map((q, i) => ({ ...corner(q, i, mt, -t, -1), t: station[i]!.t, p: station[i]!.p })));
    }
    // One strip: up the wearer's left lapel, round, and down the right one.
    const strip = [...left, ...round, ...[...right].reverse()];
    b.surface(strip, (q) => [q[0], 0.3, q[2] - neckAt(q[1]).z]);
    stack.neck = { out: off + 0.004, top: backTop };

    // Buttons: two on a jacket, three on a coat, two columns on a double-breasted front.
    const gap = coat ? 0.14 : 0.092;
    const count = coat ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const m = mb - 0.006 - i * gap;
      if (st.doubleBreasted) {
        for (const x of [-0.062, 0.062]) button(m + 0.01, th_(m, x), SEWN, 0.0105);
      } else button(m, opening(st, hem, m, torso) + 0.014 / torso.get(m, 0), SEWN, coat ? 0.0115 : 0.0095);
    }
  }

  if (st.belted) {
    const m0 = 1.1, m1 = 1.14;
    const ring = (m: number, lift: number, ao: number) => Array.from({ length: 73 }, (_, k) => {
      const v = onGrid(b, torso, torsoR, m, -PI + (TAU * k) / 72, lift, ao);
      return v;
    });
    const band = [ring(m0 - 0.004, 0.0004, 0.55), ring(m0, 0.0058, 0.9), ring(m1, 0.0058, 1.05), ring(m1 + 0.004, 0.0004, 0.7)];
    for (const r of band) r[72] = { ...r[72]!, p: r[0]!.p };
    b.surface(band, radial);
    const at = (m: number, x: number, lift: number) => segPoint("torso", m, th_(m, x), torso.get(m, th_(m, x)) + lift);
    // A slim frame lying on the belt, its bar across it, the strap running through.
    const frame: [number, number][] = [[1.099, -0.021], [1.141, -0.021], [1.141, 0.019], [1.099, 0.019], [1.099, -0.021]];
    b.tube(frame.map(([m, x]) => at(m, x, 0.0078)), 0.0047, 6, Group.Detail, colours.button);
    b.tube([at(1.1, -0.004, 0.0088), at(1.12, -0.004, 0.011), at(1.14, -0.004, 0.0088)], 0.0026, 5, Group.Detail, colours.button);
    // The strap's end, pushed through and lying along the belt, and its keeper.
    rect(0.0, 0.092, m0 + 0.004, m1 - 0.004, 0.0076, Group.Cloth, WHITE, 0.62);
    rect(0.058, 0.07, m0 - 0.002, m1 + 0.002, 0.0094, Group.Cloth, WHITE, 0.55);
  }

  switch (st.neck) {
    case "crew": neckBand(ctx.underCollar ? 0.013 : 0.02, 0.0042, 0.0009); break;
    case "waistcoat": neckBand(0.012, 0.0028, 0); break;
    case "stand": neckBand(0.035, 0.004, 0); break;
    case "cardigan": neckBand(0.016, 0.0038, 0.0008); break;
    case "polo": turnedCollar({ stand: 0.024, leaf: 0.034, point: 0.024, gap: ctx.underKnit ? 0.03 : 0.2, spread: 0.24, lift: 0 }); break;
    case "shirt":
      turnedCollar(ctx.tie
        ? { stand: 0.029, leaf: 0.033, point: 0.042, gap: ctx.underKnit ? 0.03 : 0.085, spread: 0.16, lift: 0 }
        : { stand: 0.027, leaf: 0.034, point: 0.031, gap: ctx.underKnit ? 0.03 : 0.22, spread: 0.28, lift: 0 });
      break;
    case "turndown":
      // A blouson's is a soft, broad collar that lies open; an overshirt's and a mac's stand like a shirt's.
      turnedCollar(g.template === "blouson"
        // Under a coat its points stay out to the sides, under the coat's own fronts.
        ? { stand: 0.026, leaf: 0.038, point: 0.036, gap: 0.055, spread: ctx.underCollar ? 0.55 : 0.4, lift: 0, broad: true }
        : { stand: 0.027, leaf: 0.034, point: 0.036, gap: 0.24, spread: 0.3, lift: 0.004 });
      break;
    case "hood":
      neckBand(0.022, 0.0055, 0);
      // Under a jacket or coat the hood lies inside it and is not seen.
      if (!ctx.underCollar) hood();
      break;
  }

  /** A hood lying down the back, with its drawcords at the front. */
  function hood() {
    const n = even(26 * fine), K2 = Math.round(10 * fine);
    const sheet = (inner: boolean) => Array.from({ length: K2 + 1 }, (_, i) => {
      const f = i / K2;
      return Array.from({ length: n + 1 }, (_, j) => {
        const a = (j / n) * 2 - 1; // -1 wearer's left front, 0 back, 1 right front
        const th0 = angDiff(PI - a * (ctx.covered ? 1.35 : 2.3), 0);
        const th1 = angDiff(PI - a * 0.95, 0);
        const m0 = mAtY(torso, th0, necklineY(st, th0)) + 0.004;
        const y1 = 1.355 + 0.1 * a * a;
        const m1 = mAtY(torso, th1, y1);
        const th = th0 + angDiff(th1, th0) * f;
        const m = lerp(m0, m1, f);
        const round = Math.sqrt(Math.max(0, 1 - a * a));
        // Under a coat or a jacket the hood is pressed flat.
        const full = Math.sin(PI * Math.min(1, f * 0.92 + 0.02)) * 0.046 * round * round + 0.008 * round;
        const belly = inner ? 0.004 : full * (ctx.covered ? 0.18 : 1) + 0.005;
        const p = segPoint("torso", m, th, torso.get(m, th) + belly);
        const [u, v] = regionUV(torsoR, m, th);
        return b.vtx(p, u, v, th * 0.12, m, -1, m, th, inner ? 0.6 : 1 - 0.1 * bump(f - 0.95, 0.1));
      });
    });
    const outer = sheet(false), inner = sheet(true);
    b.surface(outer, radial);
    b.surface([outer[K2]!, inner[K2]!], () => [0, -1, -0.3]);
    b.surface([outer.map((r) => r[0]!), inner.map((r) => r[0]!)], radial);
    b.surface([outer.map((r) => r[n]!), inner.map((r) => r[n]!)], radial);
    b.tube(outer[0]!.map((v) => b.at(v.p)), 0.006, 8, Group.Cloth, WHITE, [0.5, 0.1]);
    // Drawcords go under whatever is worn on top.
    for (const s of ctx.covered ? [] : [1, -1]) {
      const path: V3[] = [];
      for (let i = 0; i <= 8; i++) {
        const m = lerp(neckFront - 0.005, 1.335, i / 8), x = s * (0.028 + 0.006 * Math.sin(i * 0.5));
        path.push(segPoint("torso", m, th_(m, x), torso.get(m, th_(m, x)) + 0.009));
      }
      b.tube(path, 0.0032, 6, Group.Detail, colours.trim);
      b.tube([path[8]!, addm(path[8]!, [0, -1, 0], 0.022)], 0.0045, 6, Group.Metal, colours.metal);
    }
  }

  if (g.template === "hooded") rect(-0.12, 0.12, hem + 0.07, hem + 0.21, 0.0055, Group.Cloth, WHITE, 0.6);

  // ---- record the layer
  // What lies on the cloth (lapels, plackets, pockets) counts for the next layer too.
  const relief = torso.clone();
  for (let i = 0; i < relief.rows; i++) {
    const m = relief.m(i);
    for (let j = 0; j < relief.cols; j++) {
      const th = relief.th(j), k = i * relief.cols + j;
      let lift = 0;
      // An open front sets its leaves further round, towards the shoulders, and so does a blouson's broad collar.
      // Not where a tie's knot sits between the leaves: lifted onto them it stood in front of the collar.
      if ((st.neck === "shirt" || st.neck === "polo" || st.neck === "turndown") && m > 1.47 && m < 1.56 && Math.abs(th) < (open || g.template === "blouson" ? 1.9 : 1.3) && !(ctx.tie && Math.abs(th) < 0.2)) lift = 0.009;
      if (st.neck === "lapel" && m > st.buttonY! - 0.03) {
        const past = (Math.abs(th) - opening(st, hem, m, torso)) * relief.data[k]!;
        if (past < st.lapel * 1.2 || m > 1.45) lift = m > 1.45 ? 0.0075 : LEAF + 0.0012;
      }
      if (st.belted && m > 1.085 && m < 1.155) lift = 0.012;
      if (st.placket && Math.abs(th) < 0.2) lift = Math.max(lift, 0.003);
      const x = Math.abs(th) * relief.data[k]!;
      if (x > 0.05 && x < 0.2 && ((st.flapPockets && m > 0.96 && m < 1.04) || (st.patchPockets && m < hem + 0.22) || (st.chestPockets && m > 1.23 && m < 1.38))) lift = Math.max(lift, 0.0062);
      if (st.hood && m > 1.32 && Math.abs(th) > 1.55) lift = Math.max(lift, 0.022);
      relief.data[k] = relief.data[k]! + lift;
    }
  }
  stack.commit(relief, (m, th) => m >= hem - 0.012 && m <= top(th) + 0.012 && Math.abs(th) >= opening(st, hem, m, torso) - 0.02 && !(hasArmhole && inHole(m, Math.abs(th), 0.7)));
  armR.forEach((grid) => stack.commit(grid, (s) => s <= st.sleeve + 0.012));

  // Buttons, cords and collar points go where the cloth they lie on goes.
  b.claim(0, (p) => ({ seg: segCode("torso"), ...segCoords("torso", p) }));

  const covers: Hidden = (seg, m, th) => {
    if (seg === 0) {
      // A jacket stands well off the neck: what lies under its collar is seen down the gap.
      if (m < hem + 0.012 || m > mAtY(torso, th, necklineY(st, th)) - (st.line ? 0.06 : 0.03)) return false;
      // Only where the front truly parts is what lies under it still seen.
      if (openHalf(st, hem, m) > 0 && Math.abs(th) < opening(st, hem, m, torso) + 0.16) return false;
      return !(g.template === "waistcoat" && inHole(m, Math.abs(th), 1.18));
    }
    if (seg === 1 || seg === 2) return hasSleeve && m < st.sleeve - 0.035;
    return false;
  };
  return { builder: b, covers };
}
