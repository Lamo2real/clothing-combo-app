// Cut-out photos to one atlas (mannequin-3d.md 5.7): every texel asks the template's flat pattern where it
// lies, a piecewise-affine warp over the named points takes that place to the photo, the two halves are
// matched in colour and blended at the side seams, and what is left is filled from its neighbours.
// Pure pixel maths: no canvas, so it runs in the worker and in Node.
import type { BakeInput, Landmarks, Pt } from "../shared/scene";
import { flatPattern, type FlatPattern, type Panel } from "../scene/templates/pattern";
import { dominantColourOf, encoded, flattenLight, LINEAR } from "./color";
import { familyOf, orientation } from "./landmarks";
import { alphaMask, bilinear, bounds, erode, fillFrom, mainPieces, raster, shrinkBy, turnMask, type Box, type Mask, type Raster } from "./raster";

export interface RasterSide { photo: Raster; landmarks: Landmarks }
export interface RasterInput extends Pick<BakeInput, "template" | "fit" | "pattern"> {
  sub?: string;
  front: RasterSide;
  back?: RasterSide;
}

interface Prepared {
  /** Flattened, and filled outwards from the garment's eroded edge: any sample reads cloth. */
  photo: Raster;
  /** The garment clear of its edge. */
  core: Mask;
  /** The mask's box, 0 to 1. */
  box: Box;
  landmarks: Landmarks;
}

/** Photo pixels for a point of a panel, 0 to 1. */
type Warp = (x: number, y: number, out: [number, number]) => void;

/** Halves a photo that has far more pixels than the atlas will use, so thin stripes do not alias. */
function sized(side: RasterSide, flat: FlatPattern, panel: Panel): Raster {
  const xs = Object.values(side.landmarks).map((p) => p.x);
  const across = (Math.max(...xs) - Math.min(...xs)) * side.photo.width;
  // Tops and trousers: half a circumference of about 0.56 m takes half the atlas. Small things fill it.
  const texels = panel.triangles.length ? flat.atlasSize * 0.9 * panel.widthM : flat.atlasSize * (flat.template === "watch" ? 0.5 : 1);
  return shrinkBy(side.photo, Math.floor(across / Math.max(1, texels) + 0.25));
}

function prepare(side: RasterSide, flat: FlatPattern, panel: Panel): Prepared {
  const source = sized(side, flat, panel);
  const whole = mainPieces(alphaMask(source));
  const radius = Math.max(1, Math.round(Math.max(source.width, source.height) / 600));
  let core = erode(whole, radius);
  if (!bounds(core)) core = whole;
  const box = bounds(whole);
  if (!box) throw new Error("The photo has no garment in it.");
  const photo: Raster = { data: source.data.slice(), width: source.width, height: source.height };
  flattenLight(photo, core);
  fillFrom(photo, core.data);
  const unit = { x0: box.x0 / source.width, x1: box.x1 / source.width, y0: box.y0 / source.height, y1: box.y1 / source.height };
  return { photo, core, box: unit, landmarks: side.landmarks };
}

/** Which triangle of a panel holds a point, and its weights there; the last one is tried first. */
function locator(panel: Panel) {
  const tris = panel.triangles.map((names) => {
    const [a, b, c] = names.map((n) => panel.landmarks[n]!) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y) || 1e-9;
    return { names, m: [(b.y - c.y) / d, (c.x - b.x) / d, (c.y - a.y) / d, (a.x - c.x) / d] as const, cx: c.x, cy: c.y };
  });
  let last = 0;
  const w = [0, 0, 0];
  const lowest = (i: number, x: number, y: number) => {
    const t = tris[i]!, dx = x - t.cx, dy = y - t.cy;
    w[0] = t.m[0] * dx + t.m[1] * dy;
    w[1] = t.m[2] * dx + t.m[3] * dy;
    w[2] = 1 - w[0] - w[1];
    return Math.min(w[0], w[1], w[2]!);
  };
  return (x: number, y: number): { index: number; w: number[] } => {
    if (lowest(last, x, y) < -1e-6) {
      let best = -Infinity, at = 0;
      for (let i = 0; i < tris.length; i++) {
        const low = lowest(i, x, y);
        if (low > best) { best = low; at = i; }
        if (low >= -1e-6) break;
      }
      last = at;
      lowest(at, x, y);
      // Just outside every triangle: the nearest one, at its edge.
      if (best < -1e-6) {
        for (let k = 0; k < 3; k++) w[k] = Math.max(0, w[k]!);
        const sum = w[0]! + w[1]! + w[2]!;
        for (let k = 0; k < 3; k++) w[k] = w[k]! / sum;
      }
    }
    return { index: last, w };
  };
}

/**
 * The triangles that belong to one region of the atlas: the body (0), the left sleeve (1) or the right (2).
 * A short sleeve's flat pattern lies partly over the body's, so the search must not cross between them.
 */
function partOf(panel: Panel, region: number): Panel {
  if (!panel.landmarks.cuffLeftOuter) return panel;
  const cuff = region === 0 ? "cuff" : region === 1 ? "cuffLeft" : "cuffRight";
  return { ...panel, triangles: panel.triangles.filter((t) => t.some((n) => n.startsWith(cuff)) === region > 0) };
}

/** The same named points, straight-edged: from a place on one panel to the matching place of another. */
function transfer(from: Panel, to: Landmarks): Warp {
  const find = locator(from);
  const corners = from.triangles.map((names) => names.map((n) => to[n]!));
  return (x, y, out) => {
    const { index, w } = find(x, y);
    const c = corners[index]!;
    out[0] = c[0]!.x * w[0]! + c[1]!.x * w[1]! + c[2]!.x * w[2]!;
    out[1] = c[0]!.y * w[0]! + c[1]!.y * w[1]! + c[2]!.y * w[2]!;
  };
}

/** Points the user or the guess did not give are set where the ideal pattern has them, in the garment's box. */
function complete(given: Landmarks, panel: Panel, box: Box): Landmarks {
  return Object.fromEntries(Object.entries(panel.landmarks).map(([name, p]) => {
    const g = given[name];
    return [name, g && Number.isFinite(g.x) && Number.isFinite(g.y) ? g : { x: box.x0 + (box.x1 - box.x0) * p.x, y: box.y0 + (box.y1 - box.y0) * p.y }];
  }));
}

/**
 * In a photo the sleeve's root is the slanting armhole seam, while the rings round a sleeve are square to its
 * length. Moving the two root points along the sleeve's edges until they lie square to it keeps checks level
 * and stripes straight round the arm.
 */
function squareRoot(points: Landmarks, region: number): Landmarks {
  const name = region === 1 ? "Left" : "Right";
  const shoulder = points[`shoulder${name}`], armpit = points[`armpit${name}`];
  const outer = points[`cuff${name}Outer`], inner = points[`cuff${name}Inner`];
  if (!region || !shoulder || !armpit || !outer || !inner) return points;
  const dx = outer.x + inner.x - shoulder.x - armpit.x, dy = outer.y + inner.y - shoulder.y - armpit.y;
  const long = Math.hypot(dx, dy) || 1;
  const along = (p: { x: number; y: number }) => (p.x * dx + p.y * dy) / long;
  const root = (along(shoulder) + along(armpit)) / 2;
  const slid = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const span = along(to) - along(from);
    const t = span > 1e-6 ? Math.min(0.4, Math.max(-0.4, (root - along(from)) / span)) : 0;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  };
  return { ...points, [`shoulder${name}`]: slid(shoulder, outer), [`armpit${name}`]: slid(armpit, inner) };
}

/** t and a with p = bilinear(corners, t, a), for corners [t0 a0, t1 a0, t0 a1, t1 a1]; by Newton's method. */
function insideQuad(q: { x: number; y: number }[], x: number, y: number): [number, number] {
  const [p, r, s, u] = q as [Pt, Pt, Pt, Pt];
  const bx = r.x - p.x, by = r.y - p.y, cx = s.x - p.x, cy = s.y - p.y, dx = u.x - r.x - cx, dy = u.y - r.y - cy;
  let t = 0.5, a = 0.5;
  for (let k = 0; k < 4; k++) {
    const ex = p.x + bx * t + cx * a + dx * t * a - x, ey = p.y + by * t + cy * a + dy * t * a - y;
    const j00 = bx + dx * a, j01 = cx + dx * t, j10 = by + dy * a, j11 = cy + dy * t;
    const det = j00 * j11 - j01 * j10 || 1e-9;
    t -= (ex * j11 - ey * j01) / det;
    a -= (ey * j00 - ex * j10) / det;
    t = Math.min(1.1, Math.max(-0.1, t));
    a = Math.min(1.05, Math.max(-0.05, a));
  }
  return [t, a];
}

/**
 * A sleeve or a leg, warped as the flat pattern lays it out: rows from the inner edge to the outer. Two
 * triangles to a quad would bend every ring of a check where they meet.
 */
function limbWarp(panel: Panel, points: Landmarks, region: number): Warp {
  const side = region === 1 ? "Left" : "Right";
  // Corner names in the order insideQuad wants, from the far end toward the body.
  let spans: string[][];
  if (panel.landmarks[`cuff${side}Outer`]) spans = [["armpit", "cuff:Inner", "shoulder", "cuff:Outer"]];
  else if (panel.landmarks[`knee${side}Outer`]) spans = [["hem:Inner", "knee:Inner", "hem:Outer", "knee:Outer"], ["knee:Inner", "crotch", "knee:Outer", "hip"]];
  else spans = [["hem:Inner", "crotch", "hem:Outer", "hip"]];
  const name = (part: string) => {
    if (part === "crotch") return part;
    const [what, edge = ""] = part.split(":");
    return `${what}${side}${edge}`;
  };
  const quads = spans.map((span) => ({ from: span.map((n) => panel.landmarks[name(n)]!), to: span.map((n) => points[name(n)]!) }));
  const knee = panel.landmarks[`knee${side}Outer`]?.y;
  return (x, y, out) => {
    const { from, to } = quads[knee !== undefined && y < knee ? 1 : 0]!;
    const [t, a] = insideQuad(from, x, y);
    const [p, r, s, u] = to as [Pt, Pt, Pt, Pt];
    out[0] = (p.x + (r.x - p.x) * t) * (1 - a) + (s.x + (u.x - s.x) * t) * a;
    out[1] = (p.y + (r.y - p.y) * t) * (1 - a) + (s.y + (u.y - s.y) * t) * a;
  };
}

/** Photo pixels for a panel's points: the body by triangles, a sleeve or a leg by its quads. */
const warpTo = (panel: Panel, pixels: Landmarks, region: number): Warp =>
  region ? limbWarp(panel, squareRoot(pixels, region), region) : transfer(panel, pixels);

function photoWarp(side: Prepared, panel: Panel, flat: FlatPattern, region = 0): Warp {
  const { width: W, height: H } = side.photo;
  const points = complete(side.landmarks, panel, side.box);
  if (panel.triangles.length) {
    const pixels = Object.fromEntries(Object.entries(points).map(([k, p]) => [k, { x: p.x * W, y: p.y * H }]));
    return warpTo(panel, pixels, region);
  }
  // Shoes and small things: the box of the four points, in the frame where the item stands straight.
  const angle = orientation(side.core, familyOf(flat.template));
  const turn = turnMask({ data: new Uint8Array(W * H), width: W, height: H }, angle);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const straight = (p: { x: number; y: number }) => {
    const dx = p.x * W - W / 2, dy = p.y * H - H / 2;
    return [turn.mask.width / 2 + dx * cos + dy * sin, turn.mask.height / 2 - dx * sin + dy * cos] as const;
  };
  const [left, top, right, bottom] = panel.outline.map((n) => straight(points[n]!));
  return (x, y, out) => {
    const p = turn.toSource(left![0] + (right![0] - left![0]) * x, top![1] + (bottom![1] - top![1]) * y);
    out[0] = p[0];
    out[1] = p[1];
  };
}

// --------------------------------------------------------------------------- a back from the front

interface Span { from: number; size: number; period: number }

/** The repeat of the cloth along one axis of a sampled patch, in samples; 0 if it has none. */
export function repeatOf(rgb: Float32Array, width: number, height: number, axis: 0 | 1): number {
  const length = axis ? height : width;
  const most = Math.floor(length * 0.55);
  const diff = new Float32Array(most + 2);
  const step = Math.max(1, Math.floor((width * height) / 2500));
  for (let p = 1; p <= most + 1; p++) {
    let sum = 0, n = 0;
    for (let i = 0; i < width * height; i += step) {
      const x = i % width, y = (i / width) | 0;
      if ((axis ? y : x) + p >= length) continue;
      const j = i + (axis ? p * width : p);
      sum += Math.abs(rgb[i * 3]! - rgb[j * 3]!) + Math.abs(rgb[i * 3 + 1]! - rgb[j * 3 + 1]!) + Math.abs(rgb[i * 3 + 2]! - rgb[j * 3 + 2]!);
      n++;
    }
    diff[p] = n ? sum / n : Infinity;
  }
  // A repeat is a shift that matches far better than the shifts before it.
  let worst = 0, least = Infinity;
  const dips: number[] = [];
  for (let p = 2; p <= most; p++) {
    worst = Math.max(worst, diff[p - 1]!);
    if (diff[p]! <= diff[p - 1]! && diff[p]! <= diff[p + 1]! && diff[p]! < worst * 0.6 && worst > 9) {
      dips.push(p);
      least = Math.min(least, diff[p]!);
    }
  }
  const p = dips.find((d) => diff[d]! <= least * 1.25 + 3);
  if (p === undefined) return 0;
  // Between samples: the two sides of a dip are straight lines, not a parabola.
  const l = diff[p - 1]!, c = diff[p]!, r = diff[p + 1]!;
  const slope = Math.max(l - c, r - c);
  return p + (slope > 0 ? (l - r) / (2 * slope) : 0);
}

/** Folds a coordinate into the donor span: by whole repeats where the cloth has one, mirrored where not. */
function fold(v: number, s: Span): number {
  if (s.period) {
    const length = Math.max(1, Math.floor(s.size / s.period)) * s.period;
    return s.from + ((((v - s.from) % length) + length) % length);
  }
  const t = (((v - s.from) % (2 * s.size)) + 2 * s.size) % (2 * s.size);
  return s.from + (t > s.size ? 2 * s.size - t : t);
}

/**
 * The patches of the front that a back may be cut from: beside the placket, under the chest, clear of the
 * hem. In the front panel's ideal coordinates.
 */
function donors(front: Panel): { x0: number; y0: number; x1: number; y1: number }[] {
  const at = front.landmarks;
  const bands = [[0.04, 0.46], [0.3, 0.72], [0.5, 0.93]] as const;
  if (at.armpitLeft) {
    const half = Math.abs(at.armpitLeft.x - 0.5);
    const top = at.armpitLeft.y, height = at.hemLeft!.y - top;
    return [-1, 1].flatMap((s) => bands.map(([a, b]) => {
      const x = [0.5 + s * half * 0.14, 0.5 + s * half * 0.8];
      return { x0: Math.min(...x), x1: Math.max(...x), y0: top + height * a, y1: top + height * b };
    }));
  }
  // Trousers: the thighs.
  const low = at.kneeLeftOuter ? "knee" : "hem";
  return ["Left", "Right"].flatMap((name) => {
    const outer = at[`${low}${name}Outer`]!, inner = at[`${low}${name}Inner`]!;
    const centre = (at[`hip${name}`]!.x + at.crotch!.x + outer.x + inner.x) / 4;
    const half = Math.abs(outer.x - inner.x) * 0.3;
    const top = at.crotch!.y, height = outer.y - top;
    return bands.map(([a, b]) => ({ x0: centre - half, x1: centre + half, y0: top + height * a, y1: top + height * b }));
  });
}

/** How unlike each other the parts of a patch are: a logo, a pocket or a flap raises it. */
function oddness(rgb: Float32Array, width: number, height: number): number {
  const N = 5;
  const means: number[][] = [];
  for (let by = 0; by < N; by++) for (let bx = 0; bx < N; bx++) {
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = Math.floor((by * height) / N); y < ((by + 1) * height) / N; y++) {
      for (let x = Math.floor((bx * width) / N); x < ((bx + 1) * width) / N; x++, n++) {
        for (let k = 0; k < 3; k++) sum[k] = sum[k]! + rgb[(y * width + x) * 3 + k]!;
      }
    }
    means.push(sum.map((v) => v / Math.max(1, n)));
  }
  const middle = [0, 1, 2].map((k) => means.map((m) => m[k]!).sort((a, b) => a - b)[means.length >> 1]!);
  const off = means.map((m) => Math.hypot(m[0]! - middle[0]!, m[1]! - middle[1]!, m[2]! - middle[2]!)).sort((a, b) => a - b);
  return off[off.length - 1]! + off[off.length - 3]!;
}

/** The distinct colours of a patch: everything the cloth itself is made of. */
function paletteOf(rgb: Float32Array): number[][] {
  const colours: number[][] = [];
  for (let i = 0; i < rgb.length && colours.length < 96; i += 3 * 7) {
    const c = [rgb[i]!, rgb[i + 1]!, rgb[i + 2]!];
    if (colours.every((p) => Math.hypot(p[0]! - c[0]!, p[1]! - c[1]!, p[2]! - c[2]!) > 14)) colours.push(c);
  }
  return colours;
}

const isCloth = (palette: number[][], r: number, g: number, b: number) => palette.some((p) => (p[0]! - r) ** 2 + (p[1]! - g) ** 2 + (p[2]! - b) ** 2 < 40 * 40);

/**
 * A sleeve or a leg seen from behind is the same side of the front, so a logo or a fly would show twice.
 * Texels in no colour of the cloth are redrawn from above and below in their own column, which keeps
 * stripes that run along the limb. A limb that is largely another colour is meant to be, and is left.
 */
export function withoutMarks(colours: Uint8ClampedArray, width: number, height: number, palette: number[][]): void {
  const odd = new Uint8Array(width * height);
  let n = 0;
  for (let i = 0; i < odd.length; i++) if (!isCloth(palette, colours[i * 3]!, colours[i * 3 + 1]!, colours[i * 3 + 2]!)) { odd[i] = 1; n++; }
  if (!n || n > odd.length * 0.3) return;
  // Take the blurred rim of a mark with it.
  const grow = 4;
  const gone = new Uint8Array(width * height);
  for (let i = 0; i < odd.length; i++) if (odd[i]) {
    const x = i % width, y = (i / width) | 0;
    for (let dy = Math.max(0, y - grow); dy <= Math.min(height - 1, y + grow); dy++) {
      gone.fill(1, dy * width + Math.max(0, x - grow), dy * width + Math.min(width - 1, x + grow) + 1);
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if (!gone[y * width + x]) continue;
      let end = y;
      while (end < height && gone[end * width + x]) end++;
      const above = y > 0 ? (y - 1) * width + x : -1, below = end < height ? end * width + x : -1;
      for (let k = y; k < end; k++) {
        const t = above < 0 ? 1 : below < 0 ? 0 : (k - y + 1) / (end - y + 1);
        const a = above < 0 ? below : above, b = below < 0 ? above : below;
        if (a < 0) continue;
        for (let c = 0; c < 3; c++) colours[(k * width + x) * 3 + c] = colours[a * 3 + c]! * (1 - t) + colours[b * 3 + c]! * t;
      }
      y = end;
    }
  }
}

/** Cloth for the back of the body, tiled from the front's cleanest patch: no placket, pocket or logo comes with it. */
function backCloth(front: Prepared, flat: FlatPattern): { warp: Warp; palette: number[][] } {
  const panel = partOf(flat.panels[0]!, 0);
  const warp = photoWarp(front, panel, flat);
  // Samples per metre of the patch: fine enough to find a repeat of a few millimetres.
  const PPM = 700;
  const at: [number, number] = [0, 0];
  const rgb = [0, 0, 0];
  let best: { patch: Float32Array; width: number; height: number; box: { x0: number; y0: number }; score: number } | undefined;
  for (const d of donors(panel)) {
    const width = Math.max(8, Math.round((d.x1 - d.x0) * panel.widthM * PPM)), height = Math.max(8, Math.round((d.y1 - d.y0) * panel.heightM * PPM));
    const patch = new Float32Array(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      warp(d.x0 + (x + 0.5) / (panel.widthM * PPM), d.y0 + (y + 0.5) / (panel.heightM * PPM), at);
      bilinear(front.photo, at[0], at[1], rgb);
      patch.set(rgb, (y * width + x) * 3);
    }
    const score = oddness(patch, width, height);
    if (!best || score < best.score) best = { patch, width, height, box: d, score };
  }
  const { patch, width, height, box } = best!;
  const spanX: Span = { from: 0, size: width - 1, period: repeatOf(patch, width, height, 0) };
  const spanY: Span = { from: 0, size: height - 1, period: repeatOf(patch, width, height, 1) };
  const across = transfer(partOf(flat.panels[1]!, 0), panel.landmarks);
  const tiled: Warp = (x, y, out) => {
    across(x, y, out);
    const px = fold((out[0] - box.x0) * panel.widthM * PPM, spanX);
    const py = fold((out[1] - box.y0) * panel.heightM * PPM, spanY);
    warp(box.x0 + px / (panel.widthM * PPM), box.y0 + py / (panel.heightM * PPM), out);
  };
  return { warp: tiled, palette: paletteOf(patch) };
}

// ----------------------------------------------------------------------------------------- the atlas

interface Source { photo: Raster; warp: Warp }

/** A region of the atlas with the panel positions of both halves, on a coarse grid of texels. */
interface Grid {
  u0: number; v0: number; u1: number; v1: number;
  nx: number; ny: number;
  /** x and y per node, for the front and the back panel. */
  at: [Float32Array, Float32Array];
}

const STEP = 4;

function gridOf(flat: FlatPattern, r: FlatPattern["regions"][number]): Grid {
  const nx = Math.ceil(((r.u1 - r.u0) * flat.atlasSize) / STEP) + 1, ny = Math.ceil(((r.v1 - r.v0) * flat.atlasSize) / STEP) + 1;
  const at: [Float32Array, Float32Array] = [new Float32Array(nx * ny * 2), new Float32Array(nx * ny * 2)];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // A very wide blend makes every texel answer for both halves.
    for (const s of flat.sample(r.u0 + ((r.u1 - r.u0) * i) / (nx - 1), r.v0 + ((r.v1 - r.v0) * j) / (ny - 1), 180)) {
      const a = at[s.panel === "front" ? 0 : 1];
      a[(j * nx + i) * 2] = s.x;
      a[(j * nx + i) * 2 + 1] = s.y;
    }
  }
  return { ...r, nx, ny, at };
}

function between(g: Grid, half: 0 | 1, u: number, v: number, out: [number, number]) {
  const fx = ((u - g.u0) / (g.u1 - g.u0)) * (g.nx - 1), fy = ((v - g.v0) / (g.v1 - g.v0)) * (g.ny - 1);
  const i = Math.min(g.nx - 2, Math.max(0, fx | 0)), j = Math.min(g.ny - 2, Math.max(0, fy | 0));
  const tx = fx - i, ty = fy - j;
  const a = g.at[half], k = (j * g.nx + i) * 2, row = g.nx * 2;
  for (let c = 0; c < 2; c++) {
    const top = a[k + c]! + (a[k + c + 2]! - a[k + c]!) * tx;
    const bottom = a[k + row + c]! + (a[k + row + c + 2]! - a[k + row + c]!) * tx;
    out[c] = top + (bottom - top) * ty;
  }
}

/**
 * The channel gains that bring the back's cloth to the front's, from a band inside each half by the seam.
 * A low and a high quantile, not a median or a mean: in stripes those move with how many of each colour a
 * band happens to hold, and the two quantiles stay on the ground and on the light colour.
 */
function seamGains(front: number[][], back: number[][], limit: number): number[] {
  return [0, 1, 2].map((k) => {
    const level = (values: number[]) => {
      values.sort((a, b) => a - b);
      return (values[Math.floor(values.length * 0.25)] ?? 0) + (values[Math.floor(values.length * 0.8)] ?? 0);
    };
    return Math.min(limit, Math.max(1 / limit, (level(front[k]!) + 0.004) / (level(back[k]!) + 0.004)));
  });
}

/** Degrees round from the centre front of the band each half is measured in: clear of the held edges. */
const BAND = [60, 82] as const;

/**
 * Refuses what cannot make a garment, in words the user can act on: without this a single pixel, a speck,
 * a photo never cut out or points dragged off the picture all baked "successfully".
 */
function refuse({ photo, landmarks }: RasterSide) {
  if (Math.min(photo.width, photo.height) < 32) throw new Error("The photo is too small to use.");
  const solid = alphaMask(photo).data.reduce((n, v) => n + v, 0) / (photo.width * photo.height);
  if (solid < 0.005) throw new Error("The photo has no garment in it.");
  // A cut-out is cropped with a clear border (api/cut), so one with nothing clear was never cut out.
  if (solid > 0.998) throw new Error("The background of the photo has not been removed.");
  const points = Object.values(landmarks);
  const inside = (v: number) => v >= -0.1 && v <= 1.1;
  if (!points.every((p) => inside(p.x) && inside(p.y))) throw new Error("The points on the photo are not valid. Place them again.");
  const spread = (of: number[]) => Math.max(...of) - Math.min(...of);
  if (points.length > 1 && Math.max(spread(points.map((p) => p.x)), spread(points.map((p) => p.y))) < 0.03) {
    throw new Error("The points on the photo are too close together. Place them again.");
  }
}

export function bakeAtlas(input: RasterInput): { atlas: Raster; hex: string } {
  refuse(input.front);
  if (input.back) refuse(input.back);
  const flat = flatPattern(input.template, input.fit, { sub: input.sub, pattern: input.pattern });
  const N = flat.atlasSize;
  const atlas = raster(N, N);
  const known = new Uint8Array(N * N);
  const front = prepare(input.front, flat, flat.panels[0]!);
  const hex = photoColour(input.front.photo);
  const rgb = [0, 0, 0];
  const at: [number, number] = [0, 0];
  const put = (i: number, r: number, g: number, b: number) => {
    atlas.data[i * 4] = r;
    atlas.data[i * 4 + 1] = g;
    atlas.data[i * 4 + 2] = b;
    known[i] = 1;
  };

  if (!flat.panels[0]!.triangles.length) {
    const warp = photoWarp(front, flat.panels[0]!, flat);
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const [s] = flat.sample((px + 0.5) / N, (py + 0.5) / N);
      if (!s) continue;
      warp(s.x, s.y, at);
      bilinear(front.photo, at[0], at[1], rgb);
      put(py * N + px, rgb[0]!, rgb[1]!, rgb[2]!);
    }
  } else {
    const back = input.back ? prepare(input.back, flat, flat.panels[1]!) : undefined;
    // Without a back photo, sleeves and legs carry no placket: the same side of the front does for the back.
    const frontPoints = complete(front.landmarks, flat.panels[0]!, front.box);
    const mirrored = Object.fromEntries(Object.entries(frontPoints).map(([k, p]) => [k, { x: p.x * front.photo.width, y: p.y * front.photo.height }]));
    const cloth = back ? undefined : backCloth(front, flat);
    // The body is the first region, sleeves or legs follow (tops.ts, bottoms.ts).
    flat.regions.forEach((region, index) => {
      const grid = gridOf(flat, region);
      const rear = partOf(flat.panels[1]!, index);
      const behind: Source = {
        photo: back?.photo ?? front.photo,
        warp: back ? photoWarp(back, rear, flat, index) : index === 0 ? cloth!.warp : warpTo(rear, mirrored, index),
      };
      const ahead: Source = { photo: front.photo, warp: photoWarp(front, partOf(flat.panels[0]!, index), flat, index) };
      const colour = (source: Source, half: 0 | 1, u: number, v: number) => {
        between(grid, half, u, v, at);
        source.warp(at[0], at[1], at);
        bilinear(source.photo, at[0], at[1], rgb);
        return rgb;
      };
      const x0 = Math.ceil(region.u0 * N - 0.5), x1 = Math.floor(region.u1 * N - 0.5);
      const y0 = Math.ceil(region.v0 * N - 0.5), y1 = Math.floor(region.v1 * N - 0.5);
      const rearShare = new Float32Array(N);
      for (let px = x0; px <= x1; px++) {
        for (const s of flat.sample((px + 0.5) / N, (region.v0 + region.v1) / 2)) if (s.panel === "back") rearShare[px] = s.weight;
      }
      // Each seam is matched by itself: the light in a photo differs from one side to the other. A sleeve or a
      // leg cut from the front's own side needs no matching.
      const [atLeft, atRight] = [-1, 1].map((side) => {
        if (!back && index > 0) return [1, 1, 1];
        const seen: [number[][], number[][]] = [[[], [], []], [[], [], []]];
        for (const half of [0, 1] as const) {
          for (let degrees = BAND[0]; degrees <= BAND[1]; degrees += 0.75) {
            // The front half lies this far from the centre front, the back half as far from the centre back.
            const round = side * (half ? 180 - degrees : degrees);
            const u = region.u0 + (region.u1 - region.u0) * (0.5 + round / 360);
            for (let py = y0; py <= y1; py += 3) {
              const c = colour(half ? behind : ahead, half, u, (py + 0.5) / N);
              for (let k = 0; k < 3; k++) seen[half]![k]!.push(LINEAR[Math.round(c[k]!)]!);
            }
          }
        }
        return seamGains(seen[0], seen[1], back ? 1.5 : 1.2);
      }) as [number[], number[]];
      /** Per column of the back half, the gain on its way round from the one seam to the other. */
      const tables: Uint8ClampedArray[][] = [];
      for (let px = x0; px <= x1; px++) {
        if (rearShare[px]! <= 0) continue;
        const turn = ((px + 0.5) / N - region.u0) / (region.u1 - region.u0);
        const round = Math.min(1, Math.max(0, ((turn - 0.75 + 1) % 1) / 0.5));
        const t = turn > 0.5 || turn < 0.25 ? round : turn < 0.5 ? 1 : 0;
        tables[px] = atRight.map((g, k) => {
          const gain = g + (atLeft[k]! - g) * t;
          return Uint8ClampedArray.from({ length: 256 }, (_, i) => encoded(LINEAR[i]! * gain));
        });
      }
      const width = x1 - x0 + 1, height = y1 - y0 + 1;
      // The back half as a layer of its own, so that a mirrored sleeve or leg can be cleaned before the blend.
      const layer = new Uint8ClampedArray(width * height * 3);
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        if (rearShare[px]! <= 0) continue;
        const c = colour(behind, 1, (px + 0.5) / N, (py + 0.5) / N);
        const o = ((py - y0) * width + px - x0) * 3;
        for (let k = 0; k < 3; k++) layer[o + k] = c[k]!;
      }
      if (index > 0 && cloth) {
        // The back of a limb is split by the region's ends: join it up, far end first, and clean it as one.
        const columns: number[] = [];
        for (let x = width >> 1; x < width; x++) if (rearShare[x0 + x]! > 0) columns.push(x);
        for (let x = 0; x < width >> 1; x++) if (rearShare[x0 + x]! > 0) columns.push(x);
        const strip = new Uint8ClampedArray(columns.length * height * 3);
        for (let y = 0; y < height; y++) columns.forEach((x, i) => strip.set(layer.subarray((y * width + x) * 3, (y * width + x) * 3 + 3), (y * columns.length + i) * 3));
        withoutMarks(strip, columns.length, height, cloth.palette);
        for (let y = 0; y < height; y++) columns.forEach((x, i) => layer.set(strip.subarray((y * columns.length + i) * 3, (y * columns.length + i) * 3 + 3), (y * width + x) * 3));
      }
      for (let py = y0; py <= y1; py++) {
        const v = (py + 0.5) / N;
        for (let px = x0; px <= x1; px++) {
          const u = (px + 0.5) / N, w = rearShare[px]!;
          let r = 0, g = 0, b = 0;
          if (w < 1) {
            const c = colour(ahead, 0, u, v);
            r = c[0]! * (1 - w); g = c[1]! * (1 - w); b = c[2]! * (1 - w);
          }
          if (w > 0) {
            const o = ((py - y0) * width + px - x0) * 3;
            const t = tables[px]!;
            r += t[0]![layer[o]!]! * w; g += t[1]![layer[o + 1]!]! * w; b += t[2]![layer[o + 2]!]! * w;
          }
          put(py * N + px, r, g, b);
        }
      }
    });
  }
  fillFrom(atlas, known);
  return { atlas, hex };
}

/** The dominant colour of a cut-out: clear of its edge and of the room's light. */
export function photoColour(photo: Raster): string {
  const whole = mainPieces(alphaMask(photo));
  const inner = erode(whole, Math.max(1, Math.round(Math.max(photo.width, photo.height) / 600)));
  const core = bounds(inner) ? inner : whole;
  const flat: Raster = { data: photo.data.slice(), width: photo.width, height: photo.height };
  flattenLight(flat, core);
  return dominantColourOf(flat, core);
}

/** The cut-out alone, centred on a clear square. */
export function thumbOf(photo: Raster, size = 256): Raster {
  const box = bounds(mainPieces(alphaMask(photo)));
  if (!box) return raster(size, size);
  const side = Math.max(box.x1 - box.x0, box.y1 - box.y0) * 1.08;
  const factor = Math.max(1, Math.floor(side / size));
  const x0 = (box.x0 + box.x1) / 2 - side / 2, y0 = (box.y0 + box.y1) / 2 - side / 2;
  const small = shrinkBy(photo, factor);
  const out = raster(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = (x0 + ((x + 0.5) * side) / size) / factor, sy = (y0 + ((y + 0.5) * side) / size) / factor;
    if (sx < 0 || sy < 0 || sx >= small.width || sy >= small.height) continue;
    // Bilinear with colours weighted by alpha.
    const fx = Math.max(0, sx - 0.5), fy = Math.max(0, sy - 0.5);
    const ix = Math.min(small.width - 1, fx | 0), iy = Math.min(small.height - 1, fy | 0);
    const sum = [0, 0, 0];
    let alpha = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const i = (Math.min(small.height - 1, iy + dy) * small.width + Math.min(small.width - 1, ix + dx)) * 4;
      const weight = (dx ? fx - ix : 1 - fx + ix) * (dy ? fy - iy : 1 - fy + iy);
      const a = small.data[i + 3]! * weight;
      for (let k = 0; k < 3; k++) sum[k] = sum[k]! + small.data[i + k]! * a;
      alpha += a;
    }
    const o = (y * size + x) * 4;
    for (let k = 0; k < 3; k++) out.data[o + k] = alpha ? sum[k]! / alpha : 0;
    out.data[o + 3] = alpha;
  }
  return out;
}
