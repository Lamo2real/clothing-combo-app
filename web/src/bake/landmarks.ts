// First guess of a garment's points from its cut-out's alpha mask (mannequin-3d.md 5.6). The photo is turned
// upright, the named corners are found on the outline, and the confidence says how much the shape looked
// like the template. The names come from the template's flat pattern.
import type { LandmarkGuess, Landmarks, TemplateId } from "../shared/scene";
import { flatPattern, type FlatPattern, type PanelSide } from "../scene/templates/pattern";
import { alphaMask, bounds, count, fillHoles, mainPieces, turnMask, type Box, type Mask, type Raster } from "./raster";

type P = [number, number];
type Family = "top" | "legs" | "shoe" | "belt" | "watch" | "cap" | "long";

const WORK = 640;
const MAX_TURN = (22 * Math.PI) / 180;

export function familyOf(template: TemplateId): Family {
  switch (template) {
    case "trousers": case "shorts": return "legs";
    case "loafer": case "laceup": case "boot": case "sneaker": return "shoe";
    case "belt": return "belt";
    case "watch": return "watch";
    case "cap": return "cap";
    case "tie": case "scarf": case "socks": return "long";
    default: return "top";
  }
}

/** Nearest-pixel shrink, so the long edge is at most `edge`. */
function reduced(mask: Mask, edge: number): Mask {
  const k = Math.max(mask.width, mask.height) / edge;
  if (k <= 1) return mask;
  const width = Math.max(1, Math.round(mask.width / k)), height = Math.max(1, Math.round(mask.height / k));
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.min(mask.height - 1, ((y + 0.5) * k) | 0) * mask.width;
    for (let x = 0; x < width; x++) data[y * width + x] = mask.data[row + Math.min(mask.width - 1, ((x + 0.5) * k) | 0)]!;
  }
  return { data, width, height };
}

/** The upright axis that mirrors the mask onto itself best, and how well (intersection over union). */
function mirrorAxis(mask: Mask): { x: number; score: number } {
  const { data, width: w } = mask;
  const xs: number[] = [], rows: number[] = [];
  let sum = 0;
  for (let i = 0; i < data.length; i++) if (data[i]) {
    xs.push(i % w);
    rows.push(i - (i % w));
    sum += i % w;
  }
  if (!xs.length) return { x: w / 2, score: 0 };
  const box = bounds(mask)!;
  const spread = Math.max(2, Math.round((box.x1 - box.x0) * 0.07));
  let best = { x: sum / xs.length, score: 0 };
  // Twice the axis, so that it may fall between two columns.
  const mid = Math.round((2 * sum) / xs.length);
  for (let twice = mid - 2 * spread; twice <= mid + 2 * spread; twice++) {
    let both = 0;
    for (let i = 0; i < xs.length; i++) {
      const m = twice - xs[i]!;
      if (m >= 0 && m < w && data[rows[i]! + m]) both++;
    }
    const score = both / (2 * xs.length - both);
    if (score > best.score) best = { x: (twice + 1) / 2, score };
  }
  return best;
}

/** How many pixels of a mask lie along its very bottom: a sole, when a shoe stands straight. */
function alongBottom(mask: Mask): number {
  const box = bounds(mask);
  if (!box) return 0;
  let n = 0;
  for (let y = Math.max(box.y0, box.y1 - 4); y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) n += mask.data[y * mask.width + x]!;
  return n;
}

/** Whether a shoe's flattest edge is its top: it was photographed upside down. */
function upsideDown(mask: Mask): boolean {
  const small = reduced(mask, 180);
  const data = new Uint8Array(small.data.length);
  for (let y = 0; y < small.height; y++) data.set(small.data.subarray(y * small.width, (y + 1) * small.width), (small.height - 1 - y) * small.width);
  const flattest = (m: Mask) => alongBottom(turnMask(m, orientation(m, "shoe")).mask);
  return flattest({ ...small, data }) > flattest(small) * 1.2;
}

/** The angle, in radians and clockwise, by which the garment is turned in the photo. */
export function orientation(mask: Mask, family: Family): number {
  const small = reduced(mask, 180);
  if (family === "belt" || family === "long") {
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < small.data.length; i++) if (small.data[i]) { n++; sx += i % small.width; sy += (i / small.width) | 0; }
    let xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < small.data.length; i++) if (small.data[i]) {
      const dx = (i % small.width) - sx / n, dy = ((i / small.width) | 0) - sy / n;
      xx += dx * dx; yy += dy * dy; xy += dx * dy;
    }
    let a = 0.5 * Math.atan2(2 * xy, xx - yy);
    if (family === "long") a -= (Math.sign(a) || 1) * (Math.PI / 2);
    return Math.abs(a) <= MAX_TURN ? a : 0;
  }
  const score = (angle: number) => {
    const turned = turnMask(small, angle).mask;
    if (family !== "shoe") return mirrorAxis(turned).score - Math.abs(angle) * 0.004;
    // A shoe stands on a flat sole: turned right, the most lies along the bottom.
    return alongBottom(turned) - Math.abs(angle) * 4;
  };
  let best = 0, high = -Infinity;
  const search = (from: number, to: number, step: number) => {
    for (let a = from; a <= to + 1e-9; a += step) {
      const s = score(a);
      if (s > high) { high = s; best = a; }
    }
  };
  search(-MAX_TURN, MAX_TURN, MAX_TURN / 11);
  search(best - MAX_TURN / 14, best + MAX_TURN / 14, MAX_TURN / 56);
  return best;
}

/** The outline of the piece that holds the first pixel, as pixels in order (Moore neighbours). */
function contour(mask: Mask): P[] {
  const { data, width: w, height: h } = mask;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] === 1;
  const first = data.indexOf(1);
  if (first < 0) return [];
  const start: P = [first % w, (first / w) | 0];
  const around: P[] = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
  const out: P[] = [start];
  let [x, y] = start, from = 0;
  for (let guard = 0; guard < 8 * data.length; guard++) {
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (from + k) % 8;
      const nx = x + around[d]![0], ny = y + around[d]![1];
      if (!at(nx, ny)) continue;
      // Look again from the last background neighbour seen.
      const b = (d + 7) % 8;
      const bx = x + around[b]![0] - nx, by = y + around[b]![1] - ny;
      from = around.findIndex((a) => a[0] === bx && a[1] === by);
      x = nx; y = ny; moved = true;
      break;
    }
    if (!moved || (x === start[0] && y === start[1])) break;
    out.push([x, y]);
  }
  return out;
}

/** `n` points evenly along a path. */
function resample(path: P[], n: number): P[] {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  const total = at[at.length - 1]!;
  const out: P[] = [];
  for (let k = 0, i = 0; k < n; k++) {
    const s = (total * k) / (n - 1);
    while (i < path.length - 2 && at[i + 1]! < s) i++;
    const t = (s - at[i]!) / (at[i + 1]! - at[i]! || 1);
    out.push([path[i]![0] + (path[i + 1]![0] - path[i]![0]) * t, path[i]![1] + (path[i + 1]![1] - path[i]![1]) * t]);
  }
  return out;
}

/**
 * The `segments` straight lines that follow a path most closely, both ends kept: the places where they meet are
 * the garment's corners. Returns those places and the root mean square distance left over.
 */
function fitPolyline(path: P[], segments: number): { vertices: P[]; error: number } {
  const n = path.length;
  const cost = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const [ax, ay] = path[i]!, [bx, by] = path[j]!;
    const ex = bx - ax, ey = by - ay, len = ex * ex + ey * ey || 1;
    let sum = 0;
    const step = Math.max(1, Math.floor((j - i) / 24));
    for (let k = i + 1; k < j; k += step) {
      const px = path[k]![0] - ax, py = path[k]![1] - ay;
      const t = Math.min(1, Math.max(0, (px * ex + py * ey) / len));
      sum += (px - ex * t) ** 2 + (py - ey * t) ** 2;
    }
    cost[i * n + j] = sum * step;
  }
  let best = new Float64Array(n).fill(Infinity);
  for (let j = 1; j < n; j++) best[j] = cost[j]!;
  const back: Int32Array[] = [];
  for (let k = 1; k < segments; k++) {
    const next = new Float64Array(n).fill(Infinity), from = new Int32Array(n);
    for (let j = k + 1; j < n; j++) for (let i = k; i < j; i++) {
      const c = best[i]! + cost[i * n + j]!;
      if (c < next[j]!) { next[j] = c; from[j] = i; }
    }
    best = next;
    back.push(from);
  }
  const indices = [n - 1];
  for (let k = back.length - 1; k >= 0; k--) indices.unshift(back[k]![indices[0]!]!);
  indices.unshift(0);
  return { vertices: indices.map((i) => path[i]!), error: Math.sqrt(best[n - 1]! / n) };
}

/** 1 at `good` or better, 0 at `bad` or worse. */
const ramp = (v: number, bad: number, good: number) => Math.min(1, Math.max(0, (v - bad) / (good - bad)));

interface Upright {
  mask: Mask;
  box: Box;
  axis: number;
  symmetry: number;
  /** First and one past the last row of the mask in a column; -1 where there is none. */
  top(x: number): number;
  bottom(x: number): number;
  /** Outermost mask pixels of row y on side s of the axis: [nearest the axis, farthest]. */
  side(y: number, s: number): [number, number] | null;
}

function upright(mask: Mask): Upright {
  const { data, width: w, height: h } = mask;
  const axis = mirrorAxis(mask);
  const col = (x: number) => Math.min(w - 1, Math.max(0, Math.round(x - 0.5)));
  const row = (y: number) => Math.min(h - 1, Math.max(0, Math.floor(y)));
  return {
    mask, box: bounds(mask)!, axis: axis.x, symmetry: axis.score,
    top(x) {
      const c = col(x);
      for (let y = 0; y < h; y++) if (data[y * w + c]) return y;
      return -1;
    },
    bottom(x) {
      const c = col(x);
      for (let y = h - 1; y >= 0; y--) if (data[y * w + c]) return y + 1;
      return -1;
    },
    side(y, s) {
      const r = row(y) * w;
      let near = -1, far = -1;
      for (let x = col(axis.x); x >= 0 && x < w; x += s) if (data[r + x]) {
        if (near < 0) near = x;
        far = x;
      }
      return near < 0 ? null : [near + (s > 0 ? 0 : 1), far + (s > 0 ? 1 : 0)];
    },
  };
}

interface Found { points: Record<string, P>; confidence: number }

/** The wearer's side that shows on the image's side s (-1 left, +1 right). */
const named = (view: PanelSide, s: number) => ((s > 0) === (view === "front") ? "Left" : "Right");

/** How sharply a path turns at `b`, degrees: positive for a corner that points out, on image side s. */
function turn(a: P, b: P, c: P, s: number): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
  return (s * Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180) / Math.PI;
}

interface Side {
  neck: P;
  dips: boolean;
  shoulder: P;
  armpit: P;
  hem: P;
  cuff?: [outer: P, inner: P];
  /** Root mean square distance of the outline from the fitted lines, as a share of the height. */
  error: number;
  sound: boolean;
}

function findTop(u: Upright, ideal: FlatPattern["panels"][number], view: PanelSide, template: TemplateId): Found {
  const { box, axis: c } = u;
  const H = box.y1 - box.y0;
  const outline = contour(u.mask);
  const sleeved = "cuffLeftOuter" in ideal.landmarks;
  const collar: P = [c, u.top(c)], hemCentre: P = [c, u.bottom(c)];
  if (collar[1] < 0 || outline.length < 40) return { points: {}, confidence: 0 };
  const nearest = (p: P) => outline.reduce((best, q, i) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(outline[best]![0] - p[0], outline[best]![1] - p[1]) ? i : best), 0);
  const a = nearest(collar), b = nearest(hemCentre);
  const walk = (dir: number) => {
    const out: P[] = [];
    for (let i = a; ; i = (i + dir + outline.length) % outline.length) {
      out.push(outline[i]!);
      if (i === b) return out;
    }
  };
  const paths = [walk(1), walk(-1)];
  const mean = (p: P[]) => p.reduce((s, q) => s + q[0], 0) / p.length;
  if (mean(paths[0]!) > mean(paths[1]!)) paths.reverse();

  // From the ideal pattern: how far in from the armpit the shoulder and the neck sit.
  const inward = (name: string) => Math.abs(ideal.landmarks[`${name}Left`]!.x - 0.5) / Math.abs(ideal.landmarks.armpitLeft!.x - 0.5);
  const shoulderAt = inward("shoulder"), neckAt = inward("neck");
  // A long-sleeved polo is drawn by the same template, so its sleeve may be either length.
  const [shortest, longest] = template === "polo" ? [0.15, 1.2] : template === "tee" ? [0.12, 0.55] : [0.45, 1.2];

  const sides: Side[] = [];
  for (const s of [-1, 1]) {
    let path = paths[s < 0 ? 0 : 1]!;
    const half = s < 0 ? c - box.x0 : box.x1 - c;
    // A neck corner is the high point beside the collar, when the collar dips between two of them.
    let neck: P = [c, collar[1]];
    for (let d = half * 0.06; d <= half * 0.5; d++) {
      const y = u.top(c + s * d);
      if (y >= 0 && y < neck[1]) neck = [c + s * d, y];
    }
    const dips = neck[1] < collar[1] - H * 0.015;
    const begin = path.findIndex((p) => (dips ? Math.hypot(p[0] - neck[0], p[1] - neck[1]) < 2.5 : Math.abs(p[0] - c) > half * 0.1));
    path = path.slice(Math.max(0, begin));
    if (path.length < 20) return { points: {}, confidence: 0 };
    const even = resample(path, 200);
    const onTop = (x: number): P => {
      const y = u.top(x);
      return [x, y < 0 ? collar[1] : y];
    };

    // The shoulder is so slight a corner that a line fit may spend it elsewhere, and a wavy side may want a
    // corner of its own: try each number of lines and keep the reading that is shaped like a garment.
    let best: Side | undefined;
    const named = sleeved ? 3 : 1;
    for (let lines = named + 2; lines <= named + 4; lines++) {
      const { vertices: v, error } = fitPolyline(even, lines);
      // Where the run "cuff, cuff, armpit, hem" starts among the corners.
      for (let i = 1; i + named < lines; i++) {
        const armpit = v[i + named - 1]!, hem = v[i + named]!;
        const reach = Math.abs(armpit[0] - c);
        const at = dips ? neck : onTop(c + s * reach * neckAt);
        const length = hem[1] - at[1];
        const depth = (armpit[1] - at[1]) / length;
        let sound = length > H * 0.45 && turn(v[i + named - 1 - 1]!, armpit, hem, s) < -12 * (sleeved ? 1 : 0) + (sleeved ? 0 : 90) &&
          turn(armpit, hem, v[i + named + 1]!, s) > 35 && depth > 0.15 && depth < 0.6 && hem[1] > box.y0 + H * 0.6 &&
          reach > H * 0.15 && Math.abs(hem[0] - c) > reach * 0.55 && Math.abs(hem[0] - c) < reach * 1.45;
        const side: Side = { neck: at, dips, shoulder: onTop(c + s * reach * shoulderAt), armpit, hem, error: error / H, sound };
        if (sleeved) {
          const outer = v[i]!, inner = v[i + 1]!;
          side.cuff = [outer, inner];
          const arm = Math.hypot(outer[0] - side.shoulder[0], outer[1] - side.shoulder[1]) / length;
          const width = Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) / reach;
          sound &&= turn(v[i - 1]!, outer, inner, s) > 35 && turn(outer, inner, armpit, s) > 35 && Math.abs(outer[0] - c) > reach * 1.04 &&
            inner[1] > outer[1] - H * 0.02 && arm > shortest && arm < longest && width > 0.18 && width < 1.1;
          side.sound = sound;
        }
        // Sound readings first; then the closest fit, with a small price for every extra line.
        const price = (x: Side, n: number) => (x.sound ? 0 : 1) + x.error + n * 0.0006;
        if (!best || price(side, lines) < price(best, 0)) best = { ...side, error: side.error + lines * 0.0006 };
      }
    }
    sides.push(best!);
  }

  const points: Record<string, P> = { collarCentre: collar, hemCentre };
  let error = 0, sound = true;
  sides.forEach((side, k) => {
    const name = named(view, k ? 1 : -1);
    points[`neck${name}`] = side.neck;
    points[`shoulder${name}`] = side.shoulder;
    points[`armpit${name}`] = side.armpit;
    points[`hem${name}`] = side.hem;
    if (side.cuff) [points[`cuff${name}Outer`], points[`cuff${name}Inner`]] = side.cuff;
    error = Math.max(error, side.error);
    sound &&= side.sound;
  });

  let skew = 0, pairs = 0;
  for (const key of Object.keys(points)) {
    if (!key.includes("Left")) continue;
    const l = points[key]!, r = points[key.replace("Left", "Right")]!;
    skew += Math.hypot(l[0] - c + (r[0] - c), l[1] - r[1]) / H;
    pairs++;
  }
  const confidence = ramp(u.symmetry, 0.55, 0.82) * ramp(error, 0.024, 0.012) * ramp(skew / pairs, 0.13, 0.055) * (sound ? 1 : 0.4);
  return { points, confidence };
}

function findLegs(u: Upright, ideal: FlatPattern["panels"][number], view: PanelSide): Found {
  const { box, axis: c } = u;
  const H = box.y1 - box.y0, W = box.x1 - box.x0;
  const { data, width: w } = u.mask;
  const shorts = !("kneeLeftOuter" in ideal.landmarks);
  const rowAt = (name: string) => box.y0 + H * ideal.landmarks[name]!.y;

  // The fork: the first row under the waist where the middle is open.
  let fork = -1;
  for (let y = Math.round(box.y0 + H * 0.1); y < box.y0 + H * 0.75 && fork < 0; y++) {
    for (let d = -Math.round(W * 0.03); d <= W * 0.03; d++) {
      const x = Math.round(c - 0.5) + d;
      if (!data[y * w + x] && !data[(y + 3) * w + x]) { fork = y; break; }
    }
  }
  let sound = fork > 0;
  if (fork < 0) fork = rowAt("crotch");

  const points: Record<string, P> = {
    crotch: [c, fork],
    waistCentre: [c, Math.max(box.y0, u.top(c))],
  };
  for (const s of [-1, 1]) {
    const name = named(view, s);
    const extreme = (y: number, which: 0 | 1) => {
      const run = u.side(y, s);
      if (!run) sound = false;
      return run ? run[which] : c + s * W * 0.3;
    };
    // Each side of the waistband has its own top: a crumpled or tilted one sits lower than the other.
    let high = box.y1;
    for (let d = 1; s * d + c >= box.x0 && s * d + c <= box.x1; d++) {
      const y = u.top(c + s * d);
      if (y >= 0) high = Math.min(high, y);
    }
    let waist = c;
    for (let k = 1; k <= 4; k++) {
      const x = extreme(high + H * 0.008 * k, 1);
      if (s * (x - waist) > 0) waist = x;
    }
    points[`waist${name}`] = [waist, Math.max(box.y0, u.top(waist - s * 2))];
    points[`hip${name}`] = [extreme(rowAt("hipLeft"), 1), rowAt("hipLeft")];
    // Each leg ends at its own lowest row.
    let low = box.y0;
    for (let d = 1; s * d + c >= box.x0 && s * d + c <= box.x1; d++) low = Math.max(low, u.bottom(c + s * d));
    const legRow = low - H * 0.025;
    for (const [edge, which] of [["Outer", 1], ["Inner", 0]] as const) {
      const x = extreme(legRow, which);
      const inset = x + (which ? -s : s) * 3;
      points[`hem${name}${edge}`] = [x, Math.max(legRow, u.bottom(inset))];
      if (!shorts) points[`knee${name}${edge}`] = [extreme(rowAt("kneeLeftOuter"), which), rowAt("kneeLeftOuter")];
    }
    const hem = points[`hem${name}Inner`]!;
    sound &&= Math.abs(hem[0] - c) > W * 0.01 && hem[1] > box.y0 + H * 0.85;
    if (!shorts) sound &&= Math.abs(points[`knee${name}Inner`]![0] - c) > W * 0.008;
  }
  sound &&= fork > box.y0 + H * 0.14 && fork < box.y0 + H * (shorts ? 0.72 : 0.48);
  const l = points.hemLeftOuter!, r = points.hemRightOuter!;
  const skew = Math.hypot(l[0] - c + (r[0] - c), l[1] - r[1]) / H;
  const tall = shorts ? 1 : ramp(H / W, 1, 1.25);
  return { points, confidence: ramp(u.symmetry, 0.5, 0.82) * ramp(skew, 0.14, 0.05) * tall * (sound ? 1 : 0.35) };
}

/** Shoes and small things: the four extremes of the upright mask, in the panel's order. */
function findBoxed(u: Upright, ideal: FlatPattern["panels"][number], family: Family): Found {
  const { mask, box } = u;
  const W = box.x1 - box.x0, H = box.y1 - box.y0;
  const [first, second, third, fourth] = ideal.outline as [string, string, string, string];
  let { x0, x1, y0, y1 } = box;
  /** Height of the mask in the columns between two shares of its width. */
  const tall = (from: number, to: number) => {
    let sum = 0, n = 0;
    for (let x = box.x0 + W * from; x < box.x0 + W * to; x++, n++) sum += Math.max(0, u.bottom(x) - u.top(x));
    return sum / Math.max(1, n);
  };
  /** Width of the mask in a row. */
  const wide = (y: number) => {
    let n = 0;
    for (let x = box.x0; x < box.x1; x++) n += mask.data[y * mask.width + x]!;
    return n;
  };
  let confidence = 0.8;
  let flipX = false, flipY = false;
  if (family === "shoe") {
    // The heel counter is the taller end; a toe to the left swaps the ends.
    const left = tall(0.02, 0.2), right = tall(0.8, 0.98);
    flipX = right > left;
    confidence = ramp(Math.abs(left - right) / Math.max(left, right), 0.03, 0.2) * 0.3 + 0.55;
    confidence *= ramp(W / H, 1.2, 1.7);
  } else if (family === "belt") {
    flipX = tall(0.9, 1) > tall(0, 0.1) * 1.1;
    confidence *= ramp(W / H, 3, 6);
  } else if (family === "watch") {
    let max = 0;
    for (let y = box.y0; y < box.y1; y++) max = Math.max(max, wide(y));
    let from = -1, to = -1;
    for (let y = box.y0; y < box.y1; y++) if (wide(y) > max * 0.8) { if (from < 0) from = y; to = y + 1; }
    // The dial is the widest part; the strap runs above and below it.
    const mid = (from + to) / 2;
    const cols: number[] = [];
    for (let x = box.x0; x < box.x1; x++) if (mask.data[Math.floor(mid) * mask.width + x]) cols.push(x);
    x0 = cols[0] ?? x0;
    x1 = (cols[cols.length - 1] ?? x1 - 1) + 1;
    y0 = Math.round(mid - (x1 - x0) / 2);
    y1 = Math.round(mid + (x1 - x0) / 2);
    confidence = 0.75;
  } else if (family === "long") {
    // A tie's wide end is its tip and belongs at the bottom.
    let upper = 0, lower = 0;
    for (let k = 0; k < H * 0.2; k++) { upper += wide(box.y0 + k); lower += wide(box.y1 - 1 - k); }
    flipY = ideal.outline[1] === "knot" && upper > lower * 1.1;
    confidence *= ramp(H / W, 1, 1.6);
  }
  const at = (p: { x: number; y: number }): P => [x0 + (x1 - x0) * (flipX ? 1 - p.x : p.x), y0 + (y1 - y0) * (flipY ? 1 - p.y : p.y)];
  const points = Object.fromEntries([first, second, third, fourth].map((n) => [n, at(ideal.landmarks[n]!)]));
  return { points, confidence };
}

const patterns = new Map<TemplateId, FlatPattern>();

export function guessFromRaster(template: TemplateId, side: PanelSide, photo: Raster): LandmarkGuess {
  let flat = patterns.get(template);
  if (!flat) patterns.set(template, (flat = flatPattern(template, "straight")));
  const ideal = flat.panels.find((p) => p.side === side) ?? flat.panels[0]!;
  const family = familyOf(template);
  const fallback: LandmarkGuess = { landmarks: structuredClone(ideal.landmarks), confidence: 0 };

  const cut = reduced(alphaMask(photo), WORK);
  const piece = fillHoles(mainPieces(cut));
  const share = count(piece) / piece.data.length;
  if (share < 0.01) return fallback;
  const angle = orientation(piece, family);
  const turned = turnMask(piece, angle);
  const u = upright(turned.mask);
  const found = family === "top" ? findTop(u, ideal, side, template) : family === "legs" ? findLegs(u, ideal, side) : findBoxed(u, ideal, family);

  const landmarks: Landmarks = {};
  let whole = true;
  for (const name of Object.keys(ideal.landmarks)) {
    const p = found.points[name];
    if (!p) { whole = false; continue; }
    const [x, y] = turned.toSource(p[0], p[1]);
    landmarks[name] = { x: Math.min(1, Math.max(0, x / piece.width)), y: Math.min(1, Math.max(0, y / piece.height)) };
  }
  if (!whole) return fallback;

  // A photo that was not cut out, or a garment running off the edge, is not to be trusted.
  let edge = 0;
  for (let x = 0; x < piece.width; x++) edge += piece.data[x]! + piece.data[(piece.height - 1) * piece.width + x]!;
  for (let y = 0; y < piece.height; y++) edge += piece.data[y * piece.width]! + piece.data[y * piece.width + piece.width - 1]!;
  const inFrame = ramp(edge / (2 * (piece.width + piece.height)), 0.12, 0.02) * ramp(share, 0.95, 0.85);
  const flipped = family === "shoe" && upsideDown(piece) ? 0.4 : 1;
  const confidence = Math.round(found.confidence * inFrame * flipped * 100) / 100;
  if (confidence >= 0.3) return { landmarks, confidence };
  // Nothing here reads as this garment: the ideal points in the cut-out's box are a better start for the editor.
  const box = bounds(piece)!;
  const start = Object.fromEntries(Object.entries(ideal.landmarks).map(([name, p]) => [name, {
    x: (box.x0 + (box.x1 - box.x0) * p.x) / piece.width, y: (box.y0 + (box.y1 - box.y0) * p.y) / piece.height,
  }]));
  return { landmarks: start, confidence };
}
