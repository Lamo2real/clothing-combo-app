// Derives the cloth folds of web/src/scene/templates/folds.ts from modelled CC0 garments of the MakeHuman
// community (https://www.makehumancommunity.org). The raw models stay outside the repository:
//
//   node scripts/build-folds.mjs <directory holding the unpacked asset packs>
//
// Each garment is measured from the axes of the body it was made for: how far its surface lies out, and,
// where its normal map carries folds, the height that map stands for. Only the middle wavelengths are
// kept (folds, not the garment's cut), on a small grid of height and angle, one byte a cell.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const root = process.argv[2];
if (!root) throw new Error("usage: node scripts/build-folds.mjs <assets directory>");
const out = join(import.meta.dirname, "../web/src/scene/templates/folds.ts");

const MH = "makehuman_system_assets/files/clothes";
const SOURCES = {
  casual: { obj: `${MH}/male_casualsuit01/male_casualsuit01.obj`, normal: `${MH}/male_casualsuit01/male_casualsuit01_normal.png` },
  elegant: { obj: `${MH}/male_elegantsuit01/male_elegantsuit01.obj` },
  suit: { obj: "suits01/files/clothes/toigo_male_suit_3/suit3.obj" },
  double: { obj: "suits01/files/clothes/toigo_male_double-breasted_suit/suit_double_breasted.obj" },
  polo: { obj: "shirts01/files/clothes/namuhekam_male_polo_shirt/Polo_t-shirt.obj" },
  sweater: { obj: "shirts01/files/clothes/toigo_fisherman_sweater/sweater_fisherman.obj" },
  wool: { obj: "pants01/files/clothes/toigo_wool_pants/pants_wool.obj" },
};

// The grid each map is measured on, and stored on.
const COLS = 96, ROWS = 112, KEEP_COLS = 48, KEEP_ROWS = 56;
/** The same as in web/src/scene/body.ts. */
const UPPER_ARM = 0.3336;

/** Name: the segment, how far along it, how strong at most (metres), and what it is made from. */
const MAPS = {
  torsoSoft: { seg: "torso", from: 0.9, to: 1.42, amp: 0.0048, of: { casual: 1, polo: 0.5 } },
  torsoKnit: { seg: "torso", from: 0.9, to: 1.42, amp: 0.0044, of: { sweater: 1 } },
  torsoTailored: { seg: "torso", from: 0.9, to: 1.42, amp: 0.0036, of: { suit: 1, double: 0.6, elegant: 0.6 } },
  armSoft: { seg: "arm", from: 0.04, to: 0.6, amp: 0.0056, of: { casual: 1 } },
  armKnit: { seg: "arm", from: 0.04, to: 0.6, amp: 0.0052, of: { sweater: 1 } },
  armTailored: { seg: "arm", from: 0.04, to: 0.6, amp: 0.0052, of: { suit: 1, double: 0.6, elegant: 0.6 } },
  legSoft: { seg: "leg", from: 0.07, to: 0.86, amp: 0.0048, of: { casual: 1 } },
  legTailored: { seg: "leg", from: 0.07, to: 0.86, amp: 0.005, of: { wool: 1, suit: 0.7, elegant: 0.7, double: 0.4 } },
};

// ------------------------------------------------------------------------------------------ reading

function png(path) {
  const d = readFileSync(path);
  const w = d.readUInt32BE(16), h = d.readUInt32BE(20), depth = d[24], type = d[25], lace = d[28];
  if (depth !== 8 || (type !== 2 && type !== 6) || lace || w > 4096 || h > 4096) throw new Error(`unsupported PNG: ${path}`);
  const parts = [];
  for (let at = 8; at < d.length;) {
    const n = d.readUInt32BE(at);
    if (d.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(d.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const bpp = type === 2 ? 3 : 4, line = w * bpp;
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: (line + 1) * h });
  const px = Buffer.alloc(line * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? px[y * line + x - bpp] : 0, b = y ? px[(y - 1) * line + x] : 0, c = y && x >= bpp ? px[(y - 1) * line + x - bpp] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * line + x] = (raw[y * (line + 1) + 1 + x] + pred) & 255;
    }
  }
  // Averaged down to 512: finer than that is weave, not folds.
  const size = 512, step = w / size;
  const small = new Float32Array(size * size * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (Math.floor(y / step) * size + Math.floor(x / step)) * 3;
    for (let c = 0; c < 3; c++) small[k + c] += ((px[y * line + x * bpp + c] / 255) * 2 - 1) / (step * step);
  }
  return { size, data: small };
}

/** Triangles of an OBJ, in decimetres as MakeHuman models them, y up, front +z, the wearer's left +x. */
function obj(path) {
  const v = [], vt = [], faces = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const s = line.trim().split(/\s+/);
    if (s[0] === "v") v.push(s.slice(1, 4).map(Number));
    else if (s[0] === "vt") vt.push(s.slice(1, 3).map(Number));
    else if (s[0] === "f") faces.push(s.slice(1).map((c) => c.split("/").slice(0, 2).map((x) => Number(x) - 1)));
  }
  // Separate pieces (jacket, trousers, tie) by shared vertices.
  const parent = v.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (const f of faces) for (const [i] of f) parent[find(i)] = find(f[0][0]);
  const low = new Map(), size = new Map();
  v.forEach((p, i) => {
    const r = find(i);
    low.set(r, Math.min(low.get(r) ?? Infinity, p[1]));
    size.set(r, (size.get(r) ?? 0) + 1);
  });
  const tris = [];
  for (const f of faces) {
    const r = find(f[0][0]);
    // Ties, pocket squares and buttons are not cloth folds.
    if (size.get(r) < 1000) continue;
    for (let k = 2; k < f.length; k++) {
      const c = [f[0], f[k - 1], f[k]];
      tris.push({ p: c.map(([i]) => v[i]), uv: c.map(([, t]) => vt[t] ?? [0, 0]), low: low.get(r) });
    }
  }
  return tris;
}

// ----------------------------------------------------------------------------------------- measuring

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => add([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));
const table = (rows, x) => {
  if (x <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    const [x1, y1] = rows[i], [x0, y0] = rows[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return rows[rows.length - 1][1];
};

/** The garments share one body: our height in metres against theirs in decimetres. */
const HEIGHT = [[0.07, -7.55], [0.5, -3.6], [0.855, 0.2], [1.095, 2.4], [1.5, 6.4], [1.6, 7.4]];
/** Down the left arm of that body: arc length in metres against decimetres from the shoulder. */
const ARM = [[0, 0], [UPPER_ARM, 2.1], [0.6, 4.2]];

/** The middle of the cloth near a height: what the rays of a torso or a leg start from. */
function centre(tris, y, x0, x1) {
  let lx = Infinity, hx = -Infinity, lz = Infinity, hz = -Infinity;
  for (const t of tris) for (const p of t.p) {
    if (Math.abs(p[1] - y) > 0.35 || p[0] < x0 || p[0] > x1) continue;
    lx = Math.min(lx, p[0]); hx = Math.max(hx, p[0]); lz = Math.min(lz, p[2]); hz = Math.max(hz, p[2]);
  }
  return hx > lx ? [(lx + hx) / 2, y, (lz + hz) / 2] : null;
}

/**
 * The arm's axis: from where the shoulder is, the middle of the sleeve all the way down it. A straight
 * line first, for the direction, then each cross section's own centre, smoothed.
 */
function armAxis(tris) {
  const pts = tris.flatMap((t) => t.p).filter((p) => p[0] > 2.5 && p[1] > 1.5);
  const mean = pts.reduce((c, p) => add(c, p, 1 / pts.length), [0, 0, 0]);
  let t = [1, -1, 0];
  for (let k = 0; k < 30; k++) t = unit(pts.reduce((s, p) => add(s, sub(p, mean), dot(sub(p, mean), t)), [0, 0, 0]));
  if (t[1] > 0) t = add([0, 0, 0], t, -1);
  const o = add(mean, t, (1.85 - mean[0]) / t[0]);
  const v = unit(sub([0, 0, 1], add([0, 0, 0], t, t[2])));
  const u = unit(cross(v, t));
  const local = tris.flatMap((x) => x.p).filter((p) => p[0] > 2.2 && p[1] > 1).map((p) => {
    const q = sub(p, o);
    return [dot(q, t), dot(q, u), dot(q, v)];
  });
  const at = [];
  for (let d = 0; d <= 4.5; d += 0.15) {
    const near = local.filter((q) => Math.abs(q[0] - d) < 0.25 && Math.hypot(q[1], q[2]) < 1.3);
    const mid = (k) => (Math.min(...near.map((q) => q[k])) + Math.max(...near.map((q) => q[k]))) / 2;
    at.push(near.length > 8 ? [d, mid(1), mid(2)] : null);
  }
  const known = at.filter(Boolean);
  const series = (k) => {
    const rows = known.map((q) => [q[0], q[k]]);
    return (d) => [-0.4, -0.2, 0, 0.2, 0.4].reduce((s, x) => s + table(rows, d + x) / 5, 0);
  };
  const du = series(1), dv = series(2);
  return { t, point: (d) => add(add(add(o, t, d), u, du(d)), v, dv(d)), o };
}

/** Outermost hit of a ray within `reach`, with the triangle and where on it. */
function hit(tris, o, d, reach) {
  let best = null;
  for (const tri of tris) {
    const [a, b, c] = tri.p;
    const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(o, a), u = dot(s, h) / det;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = cross(s, e1), v = dot(d, q) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const r = dot(e2, q) / det;
    if (r > 0.05 && r < reach && (!best || r > best.r)) best = { r, u, v, tri };
  }
  return best;
}

/**
 * Radius, and the slope of the folds its normal map stands for, over the grid of one segment of one garment.
 * Rows run along the segment, columns round it from the back (-PI), as in the scene.
 */
function measure(all, normal, map) {
  const n = ROWS * COLS;
  const radius = new Float64Array(n), slopeM = new Float64Array(n), slopeT = new Float64Array(n), seen = new Uint8Array(n);
  let tris, ray;
  if (map.seg === "arm") {
    const axis = armAxis(all);
    let v = unit(sub([0, 0, 1], add([0, 0, 0], axis.t, axis.t[2])));
    let u = unit(cross(v, axis.t));
    if (u[0] < 0) u = add([0, 0, 0], u, -1);
    tris = all.filter((t) => t.p.every((p) => p[0] > 1.2 && p[1] > 1));
    ray = (m, th) => {
      const d = table(ARM, m);
      const dir = add(add([0, 0, 0], u, Math.sin(th)), v, Math.cos(th));
      // Near the shoulder the body is close: rays stop short of it.
      return { o: axis.point(d), d: dir, reach: 1.15, along: axis.t, at: d };
    };
    const reachAlong = (t) => t.p.map((p) => dot(sub(p, axis.o), axis.t));
    tris = tris.map((t) => ({ ...t, span: [Math.min(...reachAlong(t)) - 1.3, Math.max(...reachAlong(t)) + 1.3] }));
  } else {
    const leg = map.seg === "leg";
    // Trousers only below the hips, where a jacket would otherwise be measured.
    const trousers = all.filter((t) => t.low < -5);
    tris = (leg && trousers.length ? trousers : all).filter((t) => t.p.every((p) => (leg ? p[0] > -0.15 : Math.abs(p[0]) < 2.3)));
    tris = tris.map((t) => ({ ...t, span: [Math.min(...t.p.map((p) => p[1])), Math.max(...t.p.map((p) => p[1]))] }));
    const centres = new Map();
    ray = (m, th) => {
      const y = table(HEIGHT, m);
      if (!centres.has(y)) centres.set(y, leg ? centre(tris, y, 0, 2.6) : centre(tris, y, -1.9, 1.9));
      const c = centres.get(y);
      return c && { o: [leg ? c[0] : 0, y, c[2]], d: [Math.sin(th), 0, Math.cos(th)], reach: leg ? 1.5 : 2.4, along: [0, 1, 0], at: y };
    };
  }
  for (let i = 0; i < ROWS; i++) {
    const m = map.from + ((map.to - map.from) * i) / (ROWS - 1);
    let near = null;
    for (let j = 0; j < COLS; j++) {
      const r = ray(m, -Math.PI + (2 * Math.PI * j) / COLS);
      if (!r) continue;
      near ??= tris.filter((t) => t.span[0] <= r.at && t.span[1] >= r.at);
      const h = hit(near, r.o, r.d, r.reach);
      if (!h) continue;
      const k = i * COLS + j;
      seen[k] = 1;
      radius[k] = h.r / 10;
      if (!normal) continue;
      const [a, b, c] = h.tri.p, [ua, ub, uc] = h.tri.uv;
      const e1 = sub(b, a), e2 = sub(c, a);
      const du1 = ub[0] - ua[0], dv1 = ub[1] - ua[1], du2 = uc[0] - ua[0], dv2 = uc[1] - ua[1];
      const area = du1 * dv2 - du2 * dv1;
      if (Math.abs(area) < 1e-12) continue;
      let face = unit(cross(e1, e2));
      if (dot(face, r.d) < 0) face = add([0, 0, 0], face, -1);
      // The directions in which the map's u and v grow, lying in the face.
      const T = unit(add(add([0, 0, 0], e1, dv2 / area), e2, -dv1 / area));
      const B = unit(add(add([0, 0, 0], e2, du1 / area), e1, -du2 / area));
      const u = ua[0] + h.u * du1 + h.v * du2, v = ua[1] + h.u * dv1 + h.v * dv2;
      const x = Math.min(normal.size - 1, Math.max(0, Math.floor(u * normal.size)));
      const y = Math.min(normal.size - 1, Math.max(0, Math.floor((1 - v) * normal.size)));
      const [nx, ny, nz] = [0, 1, 2].map((q) => normal.data[(y * normal.size + x) * 3 + q]);
      if (nz < 0.3) continue;
      // Uphill of the height the normal stands for.
      const up = add(add([0, 0, 0], T, -nx / nz), B, -ny / nz);
      // Along the segment (down an arm, up a torso or a leg) and round it, both lying in the face.
      const along = unit(add(r.along, face, -dot(r.along, face)));
      const round = map.seg === "arm" ? unit(cross(face, along)) : unit(cross(along, face));
      const flip = dot(round, cross([0, 1, 0], r.d)) < 0 ? -1 : 1;
      slopeM[k] = Math.max(-1.2, Math.min(1.2, dot(up, along)));
      slopeT[k] = Math.max(-1.2, Math.min(1.2, dot(up, round) * flip)) * radius[k];
    }
  }
  // A ray that reaches past its own cloth into the body of the garment (at an armpit, a hem, the other
  // leg) is not a fold.
  for (let i = 0; i < ROWS; i++) {
    const row = [...radius.subarray(i * COLS, (i + 1) * COLS)].filter((_, j) => seen[i * COLS + j]).sort((a, b) => a - b);
    const middle = row[row.length >> 1];
    for (let j = 0; j < COLS; j++) {
      const k = i * COLS + j;
      if (seen[k] && (radius[k] > middle * (map.seg === "torso" ? 1.6 : 1.5) || radius[k] < middle * 0.5)) seen[k] = 0;
    }
  }
  if (map.seg === "torso") {
    // Nothing at or just above the garment's own hem.
    const hem = Math.min(...tris.flatMap((t) => t.p).filter((p) => Math.abs(p[0]) < 1).map((p) => p[1]));
    for (let k = 0; k < n; k++) if (table(HEIGHT, map.from + ((map.to - map.from) * Math.floor(k / COLS)) / (ROWS - 1)) < hem + 0.8) seen[k] = 0;
  }
  return { radius, slopeM, slopeT, seen };
}

/** The height whose slopes these are, on a grid that closes round the segment. */
function integrate({ slopeM, slopeT, seen }, stepM, stepT) {
  const h = new Float64Array(ROWS * COLS);
  for (let pass = 0; pass < 800; pass++) {
    for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
      const k = i * COLS + j;
      if (!seen[k]) continue;
      let sum = 0, count = 0;
      const toward = (q, slope, step) => {
        if (!seen[q]) return;
        sum += h[q] - ((slope[k] + slope[q]) / 2) * step;
        count++;
      };
      if (i + 1 < ROWS) toward(k + COLS, slopeM, stepM);
      if (i > 0) toward(k - COLS, slopeM, -stepM);
      toward(i * COLS + ((j + 1) % COLS), slopeT, stepT);
      toward(i * COLS + ((j + COLS - 1) % COLS), slopeT, -stepT);
      // A slight pull to zero keeps the whole from drifting.
      if (count) h[k] += 1.6 * (sum / (count + 0.01) - h[k]);
    }
  }
  return h;
}

/** A blur of `sigma` metres that only counts cells that were measured. */
function blur(values, seen, sigma, stepM, roundM) {
  let data = Float64Array.from(values, (x, k) => (seen[k] ? x : 0));
  let weight = Float64Array.from(seen);
  for (const [along, sd] of [[true, sigma / stepM], [false, sigma / roundM]]) {
    const r = Math.ceil(sd * 2.5);
    const kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / sd) ** 2));
    const run = (src) => {
      const dst = new Float64Array(src.length);
      for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
        let s = 0;
        for (let a = -r; a <= r; a++) {
          const y = along ? i + a : i, x = along ? j : (j + a + COLS * 4) % COLS;
          if (y >= 0 && y < ROWS) s += src[y * COLS + x] * kernel[a + r];
        }
        dst[i * COLS + j] = s;
      }
      return dst;
    };
    data = run(data);
    weight = run(weight);
  }
  return Float64Array.from(data, (x, k) => (weight[k] > 1e-9 ? x / weight[k] : 0));
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What of a garment's surface is not a fold, and is left to the templates that model it. */
function keep(seg, m, th) {
  const at = Math.abs(th);
  // Collar, lapels, neck opening, ties and pockets on the chest; the sleeve's root beside the armpit.
  if (seg === "torso") {
    // (and, on a jacket's front, the pocket flaps, which the templates have).
    return (1 - smooth(1.04, 1.14, m) * smooth(0.9, 0.5, at)) * (1 - smooth(1.2, 1.3, m) * smooth(0.6, 0.2, Math.abs(at - Math.PI / 2))) * smooth(1.42, 1.36, m);
  }
  // The shoulder seam and the cuff's own edge.
  // Also where the upper arm lies against the chest, on the inner side: the ray would measure that.
  if (seg === "arm") return smooth(0.6, 0.54, m) * smooth(0.1, 0.18, m) * (1 - smooth(0.32, 0.22, m) * smooth(2, 1, Math.abs(th + Math.PI / 2)));
  // The pressed crease, the fly and the hem's own edge.
  return 1 - 0.75 * (smooth(0.4, 0.1, at) + smooth(Math.PI - 0.4, Math.PI - 0.1, at)) - 0.6 * smooth(0.74, 0.82, m) - smooth(0.13, 0.08, m);
}

const loaded = new Map();
const load = (name) => {
  if (!loaded.has(name)) {
    const s = SOURCES[name];
    loaded.set(name, { tris: obj(join(root, s.obj)), normal: s.normal ? png(join(root, s.normal)) : null });
  }
  return loaded.get(name);
};

const packed = {};
for (const [name, map] of Object.entries(MAPS)) {
  const sum = new Float64Array(ROWS * COLS);
  const stepM = (map.to - map.from) / (ROWS - 1);
  for (const [source, share] of Object.entries(map.of)) {
    const { tris, normal } = load(source);
    const found = measure(tris, normal, map);
    const radii = [...found.radius].filter((_, k) => found.seen[k]);
    const roundM = (2 * Math.PI * (radii.reduce((a, b) => a + b, 0) / radii.length)) / COLS;
    const stepT = (2 * Math.PI) / COLS;
    // Folds between about 3 and 12 cm across.
    const band = (x) => {
      const fine = blur(x, found.seen, 0.008, stepM, roundM), broad = blur(x, found.seen, 0.04, stepM, roundM);
      return Float64Array.from(fine, (v, k) => (found.seen[k] ? v - broad[k] : 0));
    };
    let detail = band(found.radius);
    if (normal) {
      const painted = band(integrate(found, stepM, stepT));
      detail = detail.map((v, k) => 0.5 * v + painted[k]);
    }
    // What runs the whole length of a sleeve or a leg at one angle is its cut, a seam or a crease: the
    // templates have their own.
    {
      for (let j = 0; j < COLS; j++) {
        let total = 0, count = 0;
        for (let i = 0; i < ROWS; i++) if (found.seen[i * COLS + j]) (total += detail[i * COLS + j]), count++;
        for (let i = 0; i < ROWS; i++) if (found.seen[i * COLS + j]) detail[i * COLS + j] -= total / count;
      }
    }
    // Each garment weighs the same, however deep it was modelled: scaled by its own spread.
    const spread = Math.sqrt(detail.reduce((a, b) => a + b * b, 0) / radii.length) || 1;
    detail.forEach((v, k) => (sum[k] += (share * v) / spread));
  }
  const shaped = sum.map((v, k) => {
    const i = Math.floor(k / COLS), j = k % COLS;
    return v * Math.max(0, keep(map.seg, map.from + i * stepM, -Math.PI + (2 * Math.PI * j) / COLS));
  });
  // One in fifty cells may reach the limit; the rest of the range is kept for the folds themselves.
  const top = [...shaped].map(Math.abs).sort((a, b) => a - b)[Math.floor(shaped.length * 0.98)];
  const bytes = new Int8Array(KEEP_ROWS * KEEP_COLS);
  for (let i = 0; i < KEEP_ROWS; i++) for (let j = 0; j < KEEP_COLS; j++) {
    let v = 0;
    for (const a of [0, 1]) for (const b of [0, 1]) v += shaped[(2 * i + a) * COLS + 2 * j + b] / 4;
    bytes[i * KEEP_COLS + j] = Math.round(127 * Math.max(-1, Math.min(1, v / top)));
  }
  // The stored cells are centred between the measured ones.
  packed[name] = { from: +(map.from + stepM / 2).toFixed(5), to: +(map.to - stepM / 2).toFixed(5), amp: map.amp, data: Buffer.from(bytes.buffer).toString("base64") };
  console.log(name, "done");
}

const text = readFileSync(out, "utf8");
const mark = "// ---- data, written by scripts/build-folds.mjs ----\n";
const rows = Object.entries(packed).map(([name, m]) => `  ${name}: { from: ${m.from}, to: ${m.to}, amp: ${m.amp}, data: "${m.data}" },`);
writeFileSync(out, `${text.slice(0, text.indexOf(mark) + mark.length)}const MAPS = {\n${rows.join("\n")}\n} as const;\n`);
