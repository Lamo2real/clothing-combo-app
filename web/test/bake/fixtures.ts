// Script-drawn flat-lay photos with known points: no real photos in a public repo. The shapes are drawn in
// centimetres with their own proportions, deliberately not those of the 3D templates, then crumpled,
// turned and lit unevenly. Front view: the wearer's left is +x (image right); back view: it is -x.
import type { Raster } from "../../src/bake/raster";
import type { Landmarks, TemplateId } from "../../src/shared/scene";

export type Kind = "tee" | "polo" | "shirt" | "blazer" | "trousers" | "loafer";
export type Rgb = [number, number, number];

export const LOGO: Rgb = [240, 205, 20];
export const BUTTON: Rgb = [250, 250, 245];
/** A mark on the back of the wearer's left shoulder, and one on the left sleeve or leg. */
export const BACK_MARK: Rgb = [20, 200, 90];
export const ARM_MARK: Rgb = [220, 30, 200];

export interface Options {
  side?: "front" | "back";
  cloth?: "plain" | "stripe" | "check";
  colour?: Rgb;
  second?: Rgb;
  /** Degrees, clockwise. */
  turn?: number;
  /** Centimetres of wobble. */
  crumple?: number;
  /** Half the range of the light across the photo: 0.18 is 0.82 to 1.18. */
  light?: number;
  /** Multiplies the whole photo, per channel: a different exposure or white balance. */
  cast?: Rgb;
  /** Long edge of the photo in pixels. */
  size?: number;
  /** Logo, buttons and marks. */
  marks?: boolean;
  /** Sleeve angle from hanging straight, degrees. */
  spread?: number;
  /** Shoes: toe to the left. */
  flip?: boolean;
  /** A soft see-through shadow round the garment, as a rough cut-out leaves. */
  halo?: boolean;
  seed?: number;
}

export const TEMPLATE: Record<Kind, TemplateId> = { tee: "tee", polo: "polo", shirt: "shirt", blazer: "blazer", trousers: "trousers", loafer: "loafer" };
export const SUB: Record<Kind, string> = { tee: "t-shirt", polo: "knit polo", shirt: "oxford shirt", blazer: "sport coat", trousers: "chinos", loafer: "leather loafers" };

type P = [number, number];

const curve = (a: P, c: P, b: P, n = 12): P[] => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
});

interface Shape { outline: P[]; points: Record<string, P> }

interface TopSize { neck: number; dip: number; shoulder: P; armpit: P; hem: P; length: number; cuff: number; spread: number }

const TOPS: Record<"tee" | "polo" | "shirt" | "blazer", TopSize> = {
  tee: { neck: 9, dip: 7, shoulder: [22.5, 4], armpit: [26, 24], hem: [25, 70], length: 22, cuff: 17, spread: 52 },
  polo: { neck: 8.5, dip: 6, shoulder: [21.5, 4], armpit: [25, 25], hem: [23.5, 68], length: 23, cuff: 14, spread: 45 },
  shirt: { neck: 8, dip: 6.5, shoulder: [23, 5], armpit: [28, 27], hem: [26.5, 77], length: 61, cuff: 11.5, spread: 38 },
  blazer: { neck: 9, dip: 3.5, shoulder: [23.5, 3.5], armpit: [27, 27], hem: [26, 76], length: 63, cuff: 13.5, spread: 24 },
};

function topShape(kind: keyof typeof TOPS, side: "front" | "back", spread: number): Shape {
  const s = TOPS[kind];
  const a = (spread * Math.PI) / 180;
  const along: P = [Math.sin(a), Math.cos(a)], inward: P = [-Math.cos(a), Math.sin(a)];
  const cuffOuter: P = [s.shoulder[0] + along[0] * s.length, s.shoulder[1] + along[1] * s.length];
  const cuffInner: P = [cuffOuter[0] + inward[0] * s.cuff, cuffOuter[1] + inward[1] * s.cuff];
  const dip = side === "front" ? s.dip : 1;
  const hemCentre: P = [0, s.hem[1] + 1.5];
  const right: P[] = [
    ...curve([0, dip], [s.neck * 0.8, dip * 0.85], [s.neck, 0]),
    ...curve([s.neck, 0], [(s.neck + s.shoulder[0]) / 2, s.shoulder[1] * 0.35], s.shoulder),
    cuffOuter, cuffInner,
    ...curve(cuffInner, [(cuffInner[0] + s.armpit[0]) / 2 - 0.6, (cuffInner[1] + s.armpit[1]) / 2 + 0.4], s.armpit),
    ...curve(s.armpit, [(s.armpit[0] + s.hem[0]) / 2 - 1, (s.armpit[1] + s.hem[1]) / 2], s.hem),
    ...curve(s.hem, [s.hem[0] / 2, hemCentre[1] + 0.3], hemCentre),
  ];
  const points: Record<string, P> = { collarCentre: [0, dip], hemCentre };
  for (const [name, k] of side === "front" ? ([["Left", 1], ["Right", -1]] as const) : ([["Left", -1], ["Right", 1]] as const)) {
    const at = (p: P): P => [k * p[0], p[1]];
    points[`neck${name}`] = at([s.neck, 0]);
    points[`shoulder${name}`] = at(s.shoulder);
    points[`armpit${name}`] = at(s.armpit);
    points[`hem${name}`] = at(s.hem);
    points[`cuff${name}Outer`] = at(cuffOuter);
    points[`cuff${name}Inner`] = at(cuffInner);
  }
  return { outline: [...right, ...right.map(([x, y]): P => [-x, y]).reverse()], points };
}

function trouserShape(side: "front" | "back"): Shape {
  const waist: P = [21, 0], hip: P = [23.5, 17], crotch: P = [0, 28];
  const kneeOuter: P = [24.5, 62], kneeInner: P = [4, 62], hemOuter: P = [26.5, 104], hemInner: P = [8.5, 104];
  const right: P[] = [
    [0, 0.6], waist, ...curve(waist, [23.5, 8], hip), ...curve(hip, [23.6, 40], kneeOuter),
    hemOuter, hemInner, kneeInner, ...curve(kneeInner, [1.5, 42], crotch),
  ];
  const points: Record<string, P> = { waistCentre: [0, 0.6], crotch };
  for (const [name, k] of side === "front" ? ([["Left", 1], ["Right", -1]] as const) : ([["Left", -1], ["Right", 1]] as const)) {
    const at = (p: P): P => [k * p[0], p[1]];
    points[`waist${name}`] = at(waist);
    points[`hip${name}`] = at(hip);
    points[`knee${name}Outer`] = at(kneeOuter);
    points[`knee${name}Inner`] = at(kneeInner);
    points[`hem${name}Outer`] = at(hemOuter);
    points[`hem${name}Inner`] = at(hemInner);
  }
  return { outline: [...right, ...right.map(([x, y]): P => [-x, y]).reverse()], points };
}

/** Side view, heel at the left. */
function loaferShape(flip: boolean): Shape {
  const outline: P[] = [
    [0.4, 9.6], ...curve([0.4, 9.6], [-0.6, 3], [2, 1]), ...curve([2, 1], [5, 1.6], [8, 3.2]),
    ...curve([8, 3.2], [11, -0.6], [13, 0.6]), ...curve([13, 0.6], [18, 5], [23, 6]), ...curve([23, 6], [29, 7], [28.4, 9.6]),
    [27, 10.5], [1, 10.5],
  ];
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = flip ? -1 : 1;
  const points: Record<string, P> = {
    heel: [k * x0, y0 + (y1 - y0) * 0.6], top: [k * (x0 + (x1 - x0) * 0.36), y0],
    toe: [k * x1, y0 + (y1 - y0) * 0.7], sole: [k * (x0 + x1) / 2, y1],
  };
  return { outline: outline.map(([x, y]) => [k * x, y]), points };
}

export function shapeOf(kind: Kind, o: Options = {}): Shape {
  const side = o.side ?? "front";
  if (kind === "trousers") return trouserShape(side);
  if (kind === "loafer") return loaferShape(o.flip ?? false);
  return topShape(kind, side, o.spread ?? TOPS[kind].spread);
}

const within = (x: number, y: number, x0: number, y0: number, w: number, h: number) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;

/** The cloth at a place on the garment, in centimetres. */
function clothAt(kind: Kind, o: Required<Pick<Options, "cloth" | "colour" | "second" | "side" | "marks">> & Options, x: number, y: number): Rgb {
  const { cloth, colour, second, side, marks } = o;
  if (marks && kind !== "loafer") {
    const top = kind !== "trousers";
    if (side === "front") {
      // An "L" on the wearer's left chest (left thigh): the upright, then the foot toward +x.
      const [lx, ly] = top ? [11, 14] : [11, 38];
      if (within(x, y, lx, ly, 2, 8) || within(x, y, lx, ly + 6, 6, 2)) return LOGO;
      if (top && kind !== "tee") {
        const rows = [16, 26, 36, 46, 56];
        if (Math.abs(x) < 0.8 && rows.some((r) => Math.abs(y - r) < 0.8)) return BUTTON;
        if (Math.abs(x) < 2) return [colour[0] * 0.55, colour[1] * 0.55, colour[2] * 0.55];
      }
      if (!top && Math.abs(x - 2.5) < 0.5 && y < 24) return [colour[0] * 0.5, colour[1] * 0.5, colour[2] * 0.5];
    } else if (within(x, y, -16, top ? 10 : 40, 6, 6)) return BACK_MARK;
    // On the wearer's left sleeve or shin.
    const k = side === "front" ? 1 : -1;
    if (kind === "trousers" ? within(x * k, y, 11, 80, 6, 6) : (() => {
      const s = TOPS[kind as keyof typeof TOPS];
      const a = (s.spread * Math.PI) / 180;
      // Well out along the sleeve: the first few centimetres lie under the shoulder on the mannequin.
      const along = s.length * (s.length < 30 ? 0.75 : 0.6);
      const cx = s.shoulder[0] + Math.sin(a) * along - Math.cos(a) * s.cuff * 0.5;
      const cy = s.shoulder[1] + Math.cos(a) * along + Math.sin(a) * s.cuff * 0.5;
      return Math.hypot(x * k - cx, y - cy) < 2.5;
    })()) return ARM_MARK;
  }
  // A sleeve is cut along its own length: its stripes and checks follow it, not the body.
  if (kind !== "trousers" && kind !== "loafer") {
    const s = TOPS[kind];
    const down = Math.min(1, Math.max(0, (y - s.shoulder[1]) / (s.armpit[1] - s.shoulder[1])));
    const out = Math.abs(x) - (s.shoulder[0] + (s.armpit[0] - s.shoulder[0]) * down);
    if (out > 0) {
      const a = ((o.spread ?? s.spread) * Math.PI) / 180;
      const dx = Math.abs(x) - s.shoulder[0], dy = y - s.shoulder[1];
      [x, y] = [-dx * Math.cos(a) + dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
    }
  }
  if (cloth === "stripe") return ((x % 3) + 3) % 3 < 1.2 ? second : colour;
  if (cloth === "check") {
    const a = ((x % 6) + 6) % 6 < 2, b = ((y % 6) + 6) % 6 < 2;
    const mix = (Number(a) + Number(b)) / 2;
    return [0, 1, 2].map((k) => colour[k]! + (second[k]! - colour[k]!) * mix) as Rgb;
  }
  return colour;
}

export interface Fixture { photo: Raster; truth: Landmarks; kind: Kind; template: TemplateId; sub: string }

export function fixture(kind: Kind, options: Options = {}): Fixture {
  const o = {
    side: "front" as const, cloth: "plain" as const, colour: [44, 66, 110] as Rgb, second: [214, 208, 196] as Rgb,
    turn: 0, crumple: 0.5, light: 0.1, cast: [1, 1, 1] as Rgb, size: 1000, marks: true, halo: false, seed: 1, ...options,
  };
  const { outline, points } = shapeOf(kind, o);
  const s = o.seed;
  const wobble = (x: number, y: number): P => [
    o.crumple * (0.6 * Math.sin(y / 6.5 + s) + 0.4 * Math.sin((x + y) / 4.1 + 2 * s)),
    o.crumple * (0.6 * Math.sin(x / 7.3 + 3 * s) + 0.4 * Math.sin((x - y) / 5.2 + s)),
  ];
  const moved = (p: P): P => {
    const w = wobble(p[0], p[1]);
    return [p[0] + w[0], p[1] + w[1]];
  };

  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const a = (o.turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turned = (p: P): P => [(p[0] - mx) * cos - (p[1] - my) * sin, (p[0] - mx) * sin + (p[1] - my) * cos];
  const edge = outline.map((p) => turned(moved(p)));
  const halfW = Math.max(...edge.map((p) => Math.abs(p[0]))), halfH = Math.max(...edge.map((p) => Math.abs(p[1])));
  const scale = (o.size * 0.92) / (2 * Math.max(halfW, halfH));
  const width = Math.round(halfW * 2 * scale + o.size * 0.08), height = Math.round(halfH * 2 * scale + o.size * 0.08);
  const toPhoto = (p: P): P => {
    const t = turned(moved(p));
    return [width / 2 + t[0] * scale, height / 2 + t[1] * scale];
  };

  const inside = new Uint8Array(width * height);
  const poly = outline.map(toPhoto);
  for (let y = 0; y < height; y++) {
    const cross: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i]!, [x2, y2] = poly[(i + 1) % poly.length]!;
      if (y1 <= y + 0.5 !== y2 <= y + 0.5) cross.push(x1 + ((y + 0.5 - y1) / (y2 - y1)) * (x2 - x1));
    }
    cross.sort((p, q) => p - q);
    for (let i = 0; i + 1 < cross.length; i += 2) inside.fill(1, y * width + Math.max(0, Math.ceil(cross[i]! - 0.5)), y * width + Math.min(width, Math.ceil(cross[i + 1]! - 0.5)));
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const spread = Math.round(o.size / 120);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (!inside[y * width + x]) {
      if (o.halo && y >= spread && x >= spread && inside[(y - spread) * width + x - spread]) data.set([15, 12, 10, 90], i);
      continue;
    }
    const tx = (x + 0.5 - width / 2) / scale, ty = (y + 0.5 - height / 2) / scale;
    const qx = tx * cos + ty * sin + mx, qy = -tx * sin + ty * cos + my;
    let gx = qx, gy = qy;
    for (let k = 0; k < 3; k++) {
      const w = wobble(gx, gy);
      gx = qx - w[0];
      gy = qy - w[1];
    }
    const c = clothAt(kind, o, gx, gy);
    // Light falls off from one corner to the other; folds add a faint ripple.
    const lit = (1 + o.light * ((x / width - 0.5) * 1.4 + (0.5 - y / height) * 0.6)) * (1 + 0.025 * o.crumple * Math.sin((gx * 0.7 + gy) / 3 + s));
    data[i] = c[0] * lit * o.cast[0];
    data[i + 1] = c[1] * lit * o.cast[1];
    data[i + 2] = c[2] * lit * o.cast[2];
    data[i + 3] = 255;
  }
  const truth: Landmarks = {};
  for (const [name, p] of Object.entries(points)) {
    const q = toPhoto(p);
    truth[name] = { x: q[0] / width, y: q[1] / height };
  }
  return { photo: { data, width, height }, truth, kind, template: TEMPLATE[kind], sub: SUB[kind] };
}

/** Where a point of the garment lands in the photo's box-free terms: for the error as a share of the long edge. */
export function errors(found: Landmarks, f: Fixture): Record<string, number> {
  const { width, height } = f.photo;
  const long = Math.max(width, height);
  return Object.fromEntries(Object.entries(f.truth).map(([name, p]) => {
    const q = found[name];
    return [name, q ? Math.hypot((q.x - p.x) * width, (q.y - p.y) * height) / long : 1];
  }));
}
