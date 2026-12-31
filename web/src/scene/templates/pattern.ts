// The flat pattern of each template and the map from atlas texels to it (mannequin-3d.md 5.6 and 5.7).
// A pattern panel is the ideal flat-lay photo of the garment: the baker finds the same named landmarks in
// the real photo and warps between the two.
import { segPoint, type RadiusGrid, type Seg } from "../body";
import type { Landmarks, Pt, TemplateId } from "../../shared/scene";
import type { Fit, Pattern } from "../../shared/types";
import { PI, angDiff, clamp, dist, lerp, smoothstep, table } from "./math";
import { regionAt, type Region } from "./layers";
import { legStyle, shoeKind, topStyle, type LegStyle, type TopStyle } from "./styles";
import { armShape, mAtY, necklineY, torsoShape, topRegions } from "./tops";
import { hemY, legRegions, legShape, pelvisShape, waistY } from "./bottoms";
import { lastOf, shoeRegions, upperAt } from "./shoes";
import { sockTop, tieSpan } from "./accessories";

export type PanelSide = "front" | "back";

export interface Panel {
  side: PanelSide;
  /** Size of the panel's bounding box in metres: photo x and y are fractions of it. */
  widthM: number;
  heightM: number;
  /** Named points, 0 to 1 from the top left. "Left" is the wearer's left: image right on the front. */
  landmarks: Landmarks;
  /** The panel's edge, as landmark names in order. */
  outline: string[];
  /**
   * Landmark triples that tile the panel, for a piecewise-affine warp from the photo. Empty for shoes and
   * accessories: there a sample's x runs from outline[0] to outline[2] of the photo's points and its y from
   * outline[1] to outline[3] (a bounding box, which also handles a shoe photographed toe to the left).
   */
  triangles: [string, string, string][];
}

export interface Sample {
  panel: PanelSide;
  /** Position in the panel's ideal photo, 0 to 1 from the top left. */
  x: number;
  y: number;
  weight: number;
}

export interface FlatPattern {
  template: TemplateId;
  fit: Fit;
  atlasSize: number;
  /** The parts of the atlas in use, as fractions from the top left. */
  regions: { u0: number; v0: number; u1: number; v1: number }[];
  panels: Panel[];
  /**
   * Where atlas texel (u, v), measured 0 to 1 from the top left, comes from: one sample, or two with
   * weights across a side seam. Empty for texels the garment does not use. Fill those by dilation.
   * `blendDegrees` overrides the half-width of the seam blend.
   */
  sample(u: number, v: number, blendDegrees?: number): Sample[];
}

export interface PatternOptions { sub?: string; pattern?: "plain" | "patterned" }

const DEFAULT_SUB: Record<TemplateId, string> = {
  tee: "t-shirt", polo: "knit polo", shirt: "oxford shirt", knit: "fine knit sweater", waistcoat: "waistcoat",
  blazer: "sport coat", cardigan: "cardigan", overshirt: "overshirt", blouson: "blouson", coat: "wool overcoat",
  hooded: "hoodie", trousers: "chinos", shorts: "tailored shorts", loafer: "leather loafers", laceup: "derby",
  boot: "chelsea boots", sneaker: "minimal leather sneakers", belt: "leather belt", watch: "dress watch",
  tie: "tie", scarf: "scarf", cap: "baseball cap", socks: "socks",
};

export function atlasSizeOf(template: TemplateId): number {
  if (template === "belt" || template === "watch") return 256;
  if (["loafer", "laceup", "boot", "sneaker", "tie", "scarf", "cap", "socks"].includes(template)) return 512;
  return 1024;
}

type P = [number, number];
type Raw = Record<string, P>;

/** Arc length from the front centre round a segment, tabulated over (m, angle). */
function arcTable(grid: RadiusGrid, m0: number, m1: number) {
  const M = 80, T = 48; // T steps per half turn
  const data = new Float64Array((M + 1) * (2 * T + 1));
  for (let i = 0; i <= M; i++) {
    const m = lerp(m0, m1, i / M);
    const point = (th: number) => segPoint(grid.seg, m, th, grid.get(m, th));
    for (const dir of [1, -1]) {
      let prev = point(0), sum = 0;
      for (let k = 1; k <= T; k++) {
        const next = point((dir * PI * k) / T);
        sum += dist(prev, next);
        prev = next;
        data[i * (2 * T + 1) + T + dir * k] = dir * sum;
      }
    }
  }
  return (m: number, th: number) => {
    const fi = clamp((m - m0) / (m1 - m0), 0, 1) * M, ft = clamp((th / PI) * T + T, 0, 2 * T);
    const i = Math.min(M - 1, Math.floor(fi)), k = Math.min(2 * T - 1, Math.floor(ft));
    const at = (a: number, c: number) => data[a * (2 * T + 1) + c]!;
    return lerp(lerp(at(i, k), at(i, k + 1), ft - k), lerp(at(i + 1, k), at(i + 1, k + 1), ft - k), fi - i);
  };
}
type Arc = ReturnType<typeof arcTable>;

/** Signed arc from the back centre. */
const fromBack = (arc: Arc, m: number, th: number) => {
  const s = th < 0 ? -1 : 1;
  return -s * (Math.abs(arc(m, s * PI)) - Math.abs(arc(m, th)));
};

/** A panel's points in metres (x to the image right, y up), turned into photo fractions. */
function panel(side: PanelSide, points: Raw, extent: P[], outline: string[], triangles: [string, string, string][]) {
  const all = [...Object.values(points), ...extent];
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const unit = (p: P): Pt => ({ x: (p[0] - minX) / (maxX - minX), y: (maxY - p[1]) / (maxY - minY) });
  const info: Panel = {
    side, widthM: maxX - minX, heightM: maxY - minY, outline, triangles,
    landmarks: Object.fromEntries(Object.entries(points).map(([k, v]) => [k, unit(v)])),
  };
  return { info, unit };
}

/** Where a texel's (segment, m, angle) lies on a panel, in metres. */
type Place = (side: PanelSide, seg: Seg, m: number, th: number) => P;

/** How close to a segment's side edge, or to its ends, a texel may read: beyond lies the background. */
const EDGE = 0.93;

/** The nearest point of the panel's triangles, stepped a little inward: every sample can be warped. */
function within(panel: Panel, p: Pt): Pt {
  let best = p, far = Infinity;
  for (const tri of panel.triangles) {
    const [a, b, c] = tri.map((n) => panel.landmarks[n]!) as [Pt, Pt, Pt];
    const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b.y - c.y) * (p.x - c.x) + (c.x - b.x) * (p.y - c.y)) / d;
    const v = ((c.y - a.y) * (p.x - c.x) + (a.x - c.x) * (p.y - c.y)) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) return p;
    for (const [s, e] of [[a, b], [b, c], [c, a]] as const) {
      const ex = e.x - s.x, ey = e.y - s.y;
      const t = clamp(((p.x - s.x) * ex + (p.y - s.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
      const x = s.x + ex * t, y = s.y + ey * t, gap = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (gap < far) {
        far = gap;
        best = { x: lerp(x, (a.x + b.x + c.x) / 3, 0.03), y: lerp(y, (a.y + b.y + c.y) / 3, 0.03) };
      }
    }
  }
  return best;
}

function wrapped(template: TemplateId, fit: Fit, regions: readonly Region[], place: Place, raws: { points: Raw; outline: string[]; triangles: [string, string, string][] }[], delta: number): FlatPattern {
  const sides: PanelSide[] = ["front", "back"];
  const panels = sides.map((side, i) => {
    const extent: P[] = [];
    for (const r of regions) for (let a = 0; a <= 24; a++) for (let c = 0; c <= 24; c++) {
      const th = side === "front" ? lerp(-PI / 2, PI / 2, c / 24) : angDiff(lerp(PI / 2, (3 * PI) / 2, c / 24), 0);
      extent.push(place(side, r.seg, lerp(r.top, r.bottom, a / 24), th));
    }
    return panel(side, raws[i]!.points, extent, raws[i]!.outline, raws[i]!.triangles);
  });
  return {
    template, fit, atlasSize: atlasSizeOf(template),
    regions: regions.map(({ u0, v0, u1, v1 }) => ({ u0, v0, u1, v1 })),
    panels: panels.map((p) => p.info),
    sample(u, v, blendDegrees = delta) {
      const hit = regionAt(regions, u, v);
      if (!hit) return [];
      const { region, th } = hit;
      // Stay clear of the ends of a sleeve or a leg, where the flat photo has its own edges.
      const lo = Math.min(region.top, region.bottom), hi = Math.max(region.top, region.bottom);
      const m = region.seg === "torso" ? hit.m : clamp(hit.m, lo + 0.075, hi - 0.03);
      const d = (blendDegrees * PI) / 180;
      const back = smoothstep(PI / 2 - d, PI / 2 + d, Math.abs(th));
      const out: Sample[] = [];
      sides.forEach((side, i) => {
        const weight = i ? back : 1 - back;
        if (weight <= 0) return;
        // Past the side seam each half holds its edge.
        const half = (PI / 2) * EDGE;
        const t = i === 0 ? clamp(th, -half, half) : (th < 0 ? -1 : 1) * Math.max(Math.abs(th), PI - half);
        const p = within(panels[i]!.info, panels[i]!.unit(place(side, region.seg, m, t)));
        out.push({ panel: side, x: clamp(p.x, 0.015, 0.985), y: clamp(p.y, 0.015, 0.985), weight });
      });
      return out;
    },
  };
}

// ------------------------------------------------------------------------------------------- tops

/** How far a sleeve lies out from the body in the flat photo, long and short. */
const SPREAD = (35 * PI) / 180;
/** A short one lies further out: at the long sleeve's angle its underside crossed into the body. */
const SHORT_SPREAD = (55 * PI) / 180;

function topPattern(template: TemplateId, fit: Fit, st: TopStyle, delta: number): FlatPattern {
  const regions = topRegions(st);
  const torso = torsoShape(st, { tucked: false }, false);
  const arc = arcTable(torso, st.hem - 0.07, 1.6);
  const height = (m: number, th: number) => segPoint("torso", m, th, torso.get(m, th))[1];
  // Where the shoulder seam and the armpit lie in a photo. The seam of a flat garment sits well up on
  // the shoulder, higher than where the mannequin's made-up sleeve takes over.
  const hole = template === "waistcoat" ? { lo: 1.288, hi: 1.488 } : { lo: 1.316, hi: st.line ? 1.48 : 1.462 };
  const arms = st.sleeve ? [armShape(st, 1, false), armShape(st, -1, false)] : [];
  const armArc = arms.map((g) => arcTable(g, -0.04, st.sleeve + 0.012));
  const spread = st.sleeve < 0.4 ? SHORT_SPREAD : SPREAD;

  /** Shoulder point of a sleeve on a panel, and its direction and outward normal. */
  const sleeveFrame = (side: PanelSide, arm: number) => {
    const left = arm === 0;
    const imageRight = (side === "front") === left;
    const k = imageRight ? 1 : -1;
    const th = (left ? 1 : -1) * PI / 2;
    const x = side === "front" ? arc(hole.hi, th) : fromBack(arc, hole.hi, th);
    const shoulder: P = [x, height(hole.hi, th)];
    const d: P = [k * Math.sin(spread), -Math.cos(spread)];
    const out: P = [k * Math.cos(spread), Math.sin(spread)];
    const half = Math.abs(armArc[arm]!(0.08, PI / 2));
    const origin: P = [shoulder[0] - out[0] * half, shoulder[1] - out[1] * half];
    return { origin, d, out };
  };
  const onSleeve = (side: PanelSide, arm: number, s: number, offset: number): P => {
    const f = sleeveFrame(side, arm);
    return [f.origin[0] + f.d[0] * s + f.out[0] * offset, f.origin[1] + f.d[1] * s + f.out[1] * offset];
  };

  const raw = (side: PanelSide) => {
    const back = side === "back" ? PI : 0;
    const neckM = (th: number) => mAtY(torso, th, necklineY(st, th));
    const tp = (m: number, th: number): P => [side === "front" ? arc(m, th) : fromBack(arc, m, th), height(m, th)];
    const hemAt = (th: number) => tp(st.hem, th);
    const half = PI / 2;
    const points: Raw = {
      collarCentre: tp(neckM(back), side === "front" ? 0 : PI),
      neckLeft: tp(neckM(half), half), neckRight: tp(neckM(half), -half),
      shoulderLeft: tp(hole.hi, half), shoulderRight: tp(hole.hi, -half),
      armpitLeft: tp(hole.lo, half), armpitRight: tp(hole.lo, -half),
      hemLeft: hemAt(half), hemRight: hemAt(-half),
      hemCentre: tp(st.hem, side === "front" ? 0 : PI),
    };
    if (st.sleeve) {
      [["Left", 0], ["Right", 1]].forEach(([name, arm]) => {
        const i = arm as number;
        const w = Math.abs(armArc[i]!(st.sleeve, PI / 2));
        points[`cuff${name}Outer`] = onSleeve(side, i, st.sleeve, w);
        points[`cuff${name}Inner`] = onSleeve(side, i, st.sleeve, -w);
      });
    }
    // l is the edge that appears on the image's left.
    const [l, r] = side === "front" ? ["Right", "Left"] : ["Left", "Right"];
    const sleeve = (s: string) => (st.sleeve ? [`cuff${s}Outer`, `cuff${s}Inner`] : []);
    const outline = [
      `neck${l}`, `shoulder${l}`, ...sleeve(l), `armpit${l}`, `hem${l}`, "hemCentre", `hem${r}`, `armpit${r}`,
      ...sleeve(r).reverse(), `shoulder${r}`, `neck${r}`, "collarCentre",
    ];
    const triangles: [string, string, string][] = [];
    for (const s of [l, r]) {
      triangles.push(
        [`neck${s}`, `shoulder${s}`, `armpit${s}`], [`neck${s}`, `armpit${s}`, "collarCentre"],
        ["collarCentre", `armpit${s}`, "hemCentre"], [`armpit${s}`, `hem${s}`, "hemCentre"],
      );
      if (st.sleeve) triangles.push([`shoulder${s}`, `cuff${s}Outer`, `cuff${s}Inner`], [`shoulder${s}`, `cuff${s}Inner`, `armpit${s}`]);
    }
    return { points, outline, triangles };
  };
  const raws = [raw("front"), raw("back")];

  // The flat garment has straight edges from landmark to landmark; cloth between them keeps its share
  // of the width. So every texel lands inside the triangles the photo is warped by.
  const place: Place = (side, seg, m, th) => {
    const points = raws[side === "front" ? 0 : 1]!.points;
    if (seg === "torso") {
      const flat = (q: number) => (side === "front" ? arc(m, q) : fromBack(arc, m, q));
      const share = flat(th) / (Math.abs(flat(PI / 2)) || 1);
      const rows = [points.hemLeft!, points.armpitLeft!, points.shoulderLeft!, points.neckLeft!];
      const half = table(rows.map((p) => [p[1], Math.abs(p[0])] as const), height(m, th));
      const x = share * half;
      const neck = points.neckLeft!, shoulder = points.shoulderLeft!;
      const ax = Math.abs(x), nx = Math.abs(neck[0]);
      const top = ax < nx
        ? lerp(points.collarCentre![1], neck[1], ax / nx)
        : lerp(neck[1], shoulder[1], clamp((ax - nx) / (Math.abs(shoulder[0]) - nx || 1), 0, 1));
      return [x, clamp(height(m, th), points.hemLeft![1], top)];
    }
    const arm = seg === "armL" ? 0 : 1;
    const name = arm === 0 ? "Left" : "Right";
    const armTable = armArc[arm]!;
    const flat = (q: number) => (side === "front" ? (arm === 0 ? 1 : -1) * armTable(m, q) : (arm === 0 ? -1 : 1) * fromBack(armTable, m, q));
    // 0 along the underarm edge, 1 along the outer edge.
    const outer = side === "front" ? (arm === 0 ? PI / 2 : -PI / 2) : arm === 0 ? PI / 2 : -PI / 2;
    const across = clamp(0.5 + 0.5 * (flat(th) / (Math.abs(flat(outer)) || 1)), 0, 1);
    const along = clamp(m / st.sleeve, 0, 1);
    const at = (a: P, c: P, t: number): P => [lerp(a[0], c[0], t), lerp(a[1], c[1], t)];
    return at(
      at(points[`armpit${name}`]!, points[`cuff${name}Inner`]!, along),
      at(points[`shoulder${name}`]!, points[`cuff${name}Outer`]!, along),
      across,
    );
  };
  return wrapped(template, fit, regions, place, raws, delta);
}

// ------------------------------------------------------------------------------------------- legs

function legPattern(template: TemplateId, fit: Fit, st: LegStyle, delta: number): FlatPattern {
  const regions = legRegions(st);
  const split = 0.868;
  const pelvis = pelvisShape(st, false);
  const pArc = arcTable(pelvis, 0.79, 1.12);
  const legs = [legShape(st, 1, false), legShape(st, -1, false)];
  const low = Math.min(st.hemBack, st.hemFront) - 0.02;
  const lArc = legs.map((g) => arcTable(g, low, 0.9));
  const quarter = (m: number) => Math.abs(lArc[0]!(m, PI / 2));
  /** Distance of a leg's centre line from the middle, with the legs slightly apart. */
  const centre = (m: number) => Math.max(quarter(split), quarter(Math.min(m, split))) + 0.09 * Math.max(0, split - m);

  const shorts = template === "shorts";
  /** The untailored position of a point: what the landmarks are read from. */
  const flatPoint = (side: PanelSide, seg: Seg, m: number, th: number): P => {
    if (seg === "torso") return [side === "front" ? pArc(m, th) : fromBack(pArc, m, th), m];
    const leg = seg === "legL" ? 0 : 1;
    const sign = leg === 0 ? 1 : -1;
    if (side === "front") return [sign * centre(m) + lArc[leg]!(m, th), m];
    return [-sign * centre(m) + fromBack(lArc[leg]!, m, th), m];
  };

  const raw = (side: PanelSide) => {
    const half = PI / 2;
    const middle = side === "front" ? 0 : PI;
    const points: Raw = {
      waistLeft: flatPoint(side, "torso", waistY(half), half),
      waistRight: flatPoint(side, "torso", waistY(half), -half),
      waistCentre: flatPoint(side, "torso", waistY(middle), middle),
      hipLeft: flatPoint(side, "torso", 0.955, half),
      hipRight: flatPoint(side, "torso", 0.955, -half),
      crotch: [0, split - 0.02],
    };
    for (const [name, leg, sign] of [["Left", "legL", 1], ["Right", "legR", -1]] as const) {
      // Outer and inner edges as seen on this panel.
      const outer = sign * half, inner = -sign * half;
      if (!shorts) {
        points[`knee${name}Outer`] = flatPoint(side, leg, 0.5, outer);
        points[`knee${name}Inner`] = flatPoint(side, leg, 0.5, inner);
      }
      const hem = hemY(st, half);
      points[`hem${name}Outer`] = flatPoint(side, leg, hem, outer);
      points[`hem${name}Inner`] = flatPoint(side, leg, hem, inner);
    }
    const [l, r] = side === "front" ? ["Right", "Left"] : ["Left", "Right"];
    const knee = (s: string, e: string) => (shorts ? [] : [`knee${s}${e}`]);
    const outline = [
      `waist${l}`, "waistCentre", `waist${r}`, `hip${r}`, ...knee(r, "Outer"), `hem${r}Outer`, `hem${r}Inner`,
      ...knee(r, "Inner"), "crotch", ...knee(l, "Inner"), `hem${l}Inner`, `hem${l}Outer`, ...knee(l, "Outer"), `hip${l}`,
    ];
    const triangles: [string, string, string][] = [];
    for (const s of [l, r]) {
      triangles.push([`waist${s}`, `hip${s}`, "waistCentre"], ["waistCentre", `hip${s}`, "crotch"]);
      const top = shorts ? "" : `knee${s}`;
      if (top) {
        triangles.push([`hip${s}`, `${top}Outer`, "crotch"], ["crotch", `${top}Outer`, `${top}Inner`],
          [`${top}Outer`, `hem${s}Outer`, `${top}Inner`], [`${top}Inner`, `hem${s}Outer`, `hem${s}Inner`]);
      } else triangles.push([`hip${s}`, `hem${s}Outer`, "crotch"], ["crotch", `hem${s}Outer`, `hem${s}Inner`]);
    }
    return { points, outline, triangles };
  };
  const raws = [raw("front"), raw("back")];

  const place: Place = (side, seg, m, th) => {
    const points = raws[side === "front" ? 0 : 1]!.points;
    const at = (a: P, c: P, t: number): P => [lerp(a[0], c[0], t), lerp(a[1], c[1], t)];
    if (seg === "torso") {
      const flat = (q: number) => (side === "front" ? pArc(m, q) : fromBack(pArc, m, q));
      const share = flat(th) / (Math.abs(flat(PI / 2)) || 1);
      const hip = points.hipLeft!, waist = points.waistLeft!;
      const low = points[shorts ? "hemLeftOuter" : "kneeLeftOuter"]!;
      const half = table([[low[1], Math.abs(low[0])], [hip[1], Math.abs(hip[0])], [waist[1], Math.abs(waist[0])]], m);
      const x = share * half;
      const top = lerp(points.waistCentre![1], waist[1], clamp(Math.abs(x) / Math.abs(waist[0]), 0, 1));
      return [x, Math.min(m, top)];
    }
    const name = seg === "legL" ? "Left" : "Right";
    const leg = seg === "legL" ? 0 : 1;
    const sign = leg === 0 ? 1 : -1;
    const flat = (q: number) => (side === "front" ? lArc[leg]!(m, q) : fromBack(lArc[leg]!, m, q));
    // 0 along the inseam, 1 along the outer seam.
    const across = clamp(0.5 + 0.5 * (flat(th) / (flat((sign * PI) / 2) || 1)), 0, 1);
    const hipPoint = points[`hip${name}`]!, crotch = points.crotch!;
    const hem = [points[`hem${name}Inner`]!, points[`hem${name}Outer`]!] as const;
    const knee = shorts ? hem : ([points[`knee${name}Inner`]!, points[`knee${name}Outer`]!] as const);
    const upper = m >= knee[0][1];
    const [from, to] = upper ? [knee, [crotch, hipPoint] as const] : [hem, knee];
    const t = clamp((m - from[0][1]) / (to[0][1] - from[0][1] || 1), 0, 1);
    return at(at(from[0], to[0], t), at(from[1], to[1], t), across);
  };
  return wrapped(template, fit, regions, place, raws, delta);
}

// ------------------------------------------------------------------------------- shoes and small things

/**
 * One front panel that is simply the photo's bounding box. `points` are its four extremes in the order
 * left, top, right, bottom (for a shoe: heel, top, toe, sole), so the box and its main axis follow from them.
 */
function boxed(
  template: TemplateId, fit: Fit, regions: { u0: number; v0: number; u1: number; v1: number }[],
  points: [string, number, number][], size: [number, number], map: (u: number, v: number) => [number, number] | null,
): FlatPattern {
  const info: Panel = {
    side: "front", widthM: size[0], heightM: size[1], outline: points.map((p) => p[0]), triangles: [],
    landmarks: Object.fromEntries(points.map(([k, x, y]) => [k, { x, y }])),
  };
  return {
    template, fit, atlasSize: atlasSizeOf(template), regions, panels: [info],
    sample(u, v) {
      const p = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? map(u, v) : null;
      return p ? [{ panel: "front", x: clamp(p[0], 0.015, 0.985), y: clamp(p[1], 0.015, 0.985), weight: 1 }] : [];
    },
  };
}

function box(template: TemplateId, fit: Fit, names: readonly [string, string, string, string], size: [number, number], map: (u: number, v: number) => [number, number] | null, regions = [{ u0: 0, v0: 0, u1: 1, v1: 1 }]) {
  return boxed(template, fit, regions, [[names[0], 0, 0.5], [names[1], 0.5, 0], [names[2], 1, 0.5], [names[3], 0.5, 1]], size, map);
}

const SIDES = ["left", "top", "right", "bottom"] as const;

/**
 * The flat pattern of a template at a fit. `sub` picks the variant where a template covers several
 * (a trench coat and an overcoat, a long-sleeve polo); `pattern` narrows the seam blend for stripes
 * and checks so that they do not ghost.
 */
export function flatPattern(template: TemplateId, fit: Fit, options: PatternOptions = {}): FlatPattern {
  const sub = options.sub ?? DEFAULT_SUB[template];
  const delta = options.pattern === "patterned" ? 1.5 : 6;
  const g = { template, sub, fit, texture: "smooth" as const };
  switch (template) {
    case "trousers":
    case "shorts":
      return legPattern(template, fit, legStyle(g), delta);
    case "loafer":
    case "laceup":
    case "boot":
    case "sneaker": {
      const last = lastOf(shoeKind(sub));
      const top = 0.104;
      return boxed(template, fit, shoeRegions.map(({ u0, v0, u1, v1 }) => ({ u0, v0, u1, v1 })),
        [["heel", 0, 0.6], ["top", 0.36, 0], ["toe", 1, 0.7], ["sole", 0.5, 1]], [0.29, top],
        (u, v) => [u, 1 - upperAt(last, u, v * PI)[1] / top]);
    }
    case "belt":
      return box(template, fit, ["buckle", "top", "tail", "bottom"], [1, 0.032], (u, v) => (v <= 0.5 ? [u, v * 2] : null), [{ u0: 0, v0: 0, u1: 1, v1: 0.5 }]);
    case "watch":
      return box(template, fit, ["dialLeft", "dialTop", "dialRight", "dialBottom"], [0.042, 0.042],
        // The dial fills one corner; the strap takes its colour from just below the dial.
        (u, v) => (u <= 0.5 && v <= 0.5 ? [u * 2, v * 2] : v >= 0.6 ? [0.5 + (v - 0.8) * 0.5, 0.96] : null),
        [{ u0: 0, v0: 0, u1: 0.5, v1: 0.5 }, { u0: 0, v0: 0.6, u1: 1, v1: 1 }]);
    case "tie":
      return box(template, fit, ["left", "knot", "right", "tip"], [0.09, tieSpan.top - tieSpan.bottom], (u, v) => [u, v]);
    case "scarf":
      return box(template, fit, SIDES, [0.18, 0.7], (u, v) => [u, v]);
    case "cap":
      return box(template, fit, SIDES, [0.19, 0.12], (u, v) => [u, v]);
    case "socks":
      return box(template, fit, SIDES, [0.1, sockTop(sub)], (u, v) => [(u * 2) % 1, v]);
    default:
      return topPattern(template, fit, topStyle(g), delta);
  }
}

export const patternOf = (p: Pattern): "plain" | "patterned" => (p === "solid" ? "plain" : "patterned");
