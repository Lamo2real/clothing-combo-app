#!/usr/bin/env node
// Builds web/src/scene/body-mesh.bin, the display mannequin, from a human base mesh.
//
//   node scripts/build-mannequin.mjs <path to male_generic.obj>
//
// Source: "male_generic" proxy mesh of the MakeHuman system assets (makehumancommunity.org), CC0 1.0,
// basemesh hm08, (C) 2020 Data Collection AB, Joel Palmius, Jonas Hauquier. The raw file stays outside
// the repository. It has no genital or helper geometry, no hair and no eyeballs.
//
// Steps: close the eyes and the mouth, lay the brow, lids and lips of the face flat, pose the limbs on the
// joints of web/src/scene/body.ts with smooth skinning, fit everything clothes cover inside the body grid,
// subdivide and smooth the head, draw a shop mannequin's closed eyes and lips on even patches, reduce the
// triangles and pack the result.
// The same input gives the same bytes. Run again whenever the body grid changes.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const HIGH_TRIANGLES = 13_900;
const LOW_TRIANGLES = 7_000;
/** Positions are whole numbers of a quarter of a millimetre. */
const UNITS = 4000;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const input = process.argv[2];
if (!input) {
  console.error("usage: node scripts/build-mannequin.mjs <male_generic.obj> [output.bin]");
  process.exit(1);
}
const output = process.argv[3] ?? join(root, "web/src/scene/body-mesh.bin");

// The grid the clothes are cut from, read from the source that draws them.
const require = createRequire(join(root, "web/package.json"));
const { runnerImport } = await import(pathToFileURL(require.resolve("vite")).href);
const { module: body } = await runnerImport(join(root, "web/src/scene/body.ts"), { configFile: false, root: join(root, "web"), logLevel: "error" });
const { ARM, ARM_LENGTH, ARM_UPPER, bodyGrid, bodyParts, neckAt, segCoords, segPoint } = body;

// ------------------------------------------------------------------------------------------- vectors

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => mul(a, 1 / (len(a) || 1));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Turns v by `angle` round the unit axis k. */
const rotate = (v, k, angle) => {
  const c = Math.cos(angle), s = Math.sin(angle);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
};

// --------------------------------------------------------------------------------------------- input

let V = [], F = [];
for (const line of readFileSync(input, "utf8").split("\n")) {
  const p = line.trim().split(/\s+/);
  if (p[0] === "v") V.push([Number(p[1]), Number(p[2]), Number(p[3])]);
  else if (p[0] === "f") {
    const f = p.slice(1).map((a) => parseInt(a, 10) - 1);
    for (let i = 1; i + 1 < f.length; i++) F.push([f[0], f[i], f[i + 1]]);
  }
}
if (V.length < 1000 || F.length < 2000 || V.some((v) => !v.every(Number.isFinite))) throw new Error("not the expected mesh");

// ----------------------------------------------------------------------------- closed eyes and mouth
// Source units are decimetres with the origin at the hips.

/** Boundary loops of the triangle list, each in the order the missing faces would run it. */
function holes(faces) {
  const edges = new Set();
  for (const f of faces) for (let k = 0; k < 3; k++) edges.add(`${f[k]},${f[(k + 1) % 3]}`);
  const next = new Map();
  for (const e of edges) {
    const [a, b] = e.split(",").map(Number);
    if (edges.has(`${b},${a}`)) continue;
    if (next.has(b)) throw new Error("a hole touches itself");
    next.set(b, a);
  }
  const loops = [];
  while (next.size) {
    const loop = [];
    let at = next.keys().next().value;
    while (next.has(at)) {
      loop.push(at);
      const to = next.get(at);
      next.delete(at);
      at = to;
    }
    loops.push(loop);
  }
  return loops;
}

/** Fills a hole with rings that shrink towards `target(point)`; returns the new inner vertices. */
function fill(loop, rings, target) {
  const made = [];
  let outer = loop;
  const goal = loop.map((i) => target(V[i]));
  for (let k = 1; k <= rings; k++) {
    const t = k / rings;
    const inner = loop.map((i, j) => {
      made.push(V.length);
      V.push(mix(V[i], goal[j], t));
      return V.length - 1;
    });
    for (let j = 0; j < loop.length; j++) {
      const n = (j + 1) % loop.length;
      F.push([outer[j], outer[n], inner[n]], [outer[j], inner[n], inner[j]]);
    }
    outer = inner;
  }
  const centre = outer.reduce((s, i) => add(s, V[i]), [0, 0, 0]);
  V.push(mul(centre, 1 / outer.length));
  made.push(V.length - 1);
  for (let j = 0; j < outer.length; j++) F.push([outer[j], outer[(j + 1) % outer.length], V.length - 1]);
  return made;
}

function neighbours() {
  const list = V.map(() => new Set());
  for (const f of F) for (let k = 0; k < 3; k++) {
    list[f[k]].add(f[(k + 1) % 3]);
    list[f[(k + 1) % 3]].add(f[k]);
  }
  return list.map((s) => [...s]);
}

/** Averages the named vertices with their neighbours, in the given coordinates. */
function relax(ids, passes, axes = [0, 1, 2], strength = 0.6) {
  const near = neighbours();
  for (let p = 0; p < passes; p++) {
    const next = ids.map((i) => mul(near[i].reduce((s, j) => add(s, V[j]), [0, 0, 0]), 1 / near[i].length));
    ids.forEach((i, k) => {
      const v = V[i].slice();
      for (const a of axes) v[a] = lerp(v[a], next[k][a], strength);
      V[i] = v;
    });
  }
}

// Eyes: the lids and the socket behind them make way for one closed lid, a low dome with a fine seam.
const EYE = { x: 0.32, y: 8.198, rx: 0.232, ry: 0.162 };
for (const side of [1, -1]) {
  const inside = (p) => p[2] > 0.9 && ((p[0] - side * EYE.x) / EYE.rx) ** 2 + ((p[1] - EYE.y) / EYE.ry) ** 2 < 1;
  F = F.filter((f) => !inside(mul(add(add(V[f[0]], V[f[1]]), V[f[2]]), 1 / 3)));
}
{
  const eyes = holes(F);
  if (eyes.length !== 2) throw new Error(`expected two eye openings, found ${eyes.length}`);
  for (const loop of eyes) {
    const cx = loop.reduce((s, i) => s + V[i][0], 0) / loop.length;
    const front = loop.reduce((s, i) => s + V[i][2], 0) / loop.length;
    const made = fill(loop, 5, (p) => [cx + (p[0] - cx) * 0.2, EYE.y + (p[1] - EYE.y) * 0.2, front]);
    // The depth runs smoothly from rim to rim, as a soap film would.
    relax(made, 500, [2], 1);
  }
}

// Mouth: what cannot be seen from outside goes, and the lips close over it.
{
  const head = F.filter((f) => f.every((i) => V[i][1] > 6.6));
  const directions = Array.from({ length: 96 }, (_, k) => {
    const y = 1 - (2 * k + 1) / 96, r = Math.sqrt(1 - y * y), a = k * 2.399963229728653;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const tris = head.map((f) => [V[f[0]], sub(V[f[1]], V[f[0]]), sub(V[f[2]], V[f[0]])]);
  const hit = (o, d) => tris.some(([a, e1, e2]) => {
    const p = cross(d, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-10) return false;
    const t = sub(o, a), u = dot(t, p) / det;
    if (u < 0 || u > 1) return false;
    const q = cross(t, e1), v = dot(d, q) / det;
    return v >= 0 && u + v <= 1 && dot(e2, q) / det > 1e-4;
  });
  const hidden = new Set();
  const used = new Set(F.flat());
  for (const i of used) {
    const [x, y, z] = V[i];
    if (Math.abs(x) > 0.6 || y < 7.05 || y > 8.0 || z > 1.62) continue;
    let open = 0;
    for (const d of directions) if (!hit(V[i], d) && ++open > 2) break;
    // Deep behind the lips counts too: some of it is in sight through the gap between them.
    if (open <= 2 || (Math.abs(x) < 0.42 && y > 7.1 && y < 7.95 && z > 0.3 && z < 1.42)) hidden.add(i);
  }
  // Only the mouth: what hangs together with its deepest point, not the insides of the nose.
  const near = neighbours();
  const deepest = [...hidden].filter((i) => V[i][1] < 7.62 && V[i][2] > 0.35).reduce((a, b) => (V[a][2] < V[b][2] ? a : b));
  const cavity = new Set([deepest]), queue = [deepest];
  while (queue.length) for (const j of near[queue.pop()]) if (hidden.has(j) && !cavity.has(j)) {
    cavity.add(j);
    queue.push(j);
  }
  // What the lips show of it gives their ring; everything behind that ring is the mouth.
  const openings = holes(F.filter((f) => !f.every((i) => cavity.has(i))));
  const lipRing = openings.find((l) => l.every((i) => V[i][2] > 1.3));
  if (!lipRing) throw new Error("no ring found inside the lips");
  const ring = new Set(lipRing), mouth = new Set([deepest]), todo = [deepest];
  while (todo.length) for (const j of near[todo.pop()]) if (!ring.has(j) && !mouth.has(j)) {
    mouth.add(j);
    todo.push(j);
  }
  if (mouth.size > 1500) throw new Error("the ring inside the lips does not close");
  F = F.filter((f) => !(f.some((i) => mouth.has(i)) && f.every((i) => mouth.has(i) || ring.has(i))));
  const left = holes(F);
  if (left.length !== 1) throw new Error(`expected one mouth opening, found ${left.length}`);
  const loop = left[0];
  const SEAM = 7.505;
  for (const i of loop) V[i] = [V[i][0], lerp(V[i][1], SEAM, 0.85), V[i][2]];
  const depth = loop.reduce((s, i) => s + V[i][2], 0) / loop.length;
  fill(loop, 2, (p) => [p[0] * 0.9, SEAM, Math.min(p[2], depth)]);
}

// A shop mannequin's face: nose, cheek, jaw and profile stay as they are; the scowling brow, the puffy
// lids and the hard mouth are first laid down flat, and drawn again further on. The front of the face is
// read as a map of depths, blurred, and laid back where those features were.
{
  const CELL = 0.01, LEFT = -0.8, BOTTOM = 6.8, W = 161, H = 221;
  const map = new Float64Array(W * H).fill(NaN);
  for (const f of F) {
    const [a, b, c] = f.map((i) => V[i]);
    if (Math.max(a[2], b[2], c[2]) < 0.6) continue;
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 1e-12) continue;
    const span = (k, from, n) => [Math.max(0, Math.ceil((Math.min(a[k], b[k], c[k]) - from) / CELL)), Math.min(n - 1, Math.floor((Math.max(a[k], b[k], c[k]) - from) / CELL))];
    const [x0, x1] = span(0, LEFT, W), [y0, y1] = span(1, BOTTOM, H);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const x = LEFT + i * CELL, y = BOTTOM + j * CELL;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const z = u * a[2] + v * b[2] + (1 - u - v) * c[2];
      if (!(map[j * W + i] >= z)) map[j * W + i] = z;
    }
  }
  /** 1 inside the ellipse round a feature (and its mirror image), fading to 0 past its edge. */
  const over = (x, y, cx, cy, rx, ry) => 1 - smooth(0.7, 1.25, Math.hypot((Math.abs(x) - cx) / rx, (y - cy) / ry));
  const eyes = (x, y) => over(x, y, 0.36, 8.19, 0.25, 0.19);
  // Right across, so that no frown is left between the eyes.
  const brow = (x, y) => over(x, y, 0, 8.43, 0.76, 0.17);
  const mouth = (x, y) => over(x, y, 0, 7.5, 0.44, 0.18);
  const spread = (x, y) => Math.max(0.03, 0.12 * eyes(x, y), 0.085 * mouth(x, y), 0.08 * brow(x, y));
  const depth = (x, y) => {
    const sigma = spread(x, y), r = Math.ceil((2.5 * sigma) / CELL);
    const ci = Math.round((x - LEFT) / CELL), cj = Math.round((y - BOTTOM) / CELL);
    let sum = 0, total = 0;
    for (let j = Math.max(0, cj - r); j <= Math.min(H - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(W - 1, ci + r); i++) {
      const z = map[j * W + i];
      if (!(z > 0.5)) continue;
      const w = Math.exp(-(((LEFT + i * CELL - x) ** 2 + (BOTTOM + j * CELL - y) ** 2) / (2 * sigma * sigma)));
      sum += w * z;
      total += w;
    }
    return sum / total;
  };
  const used = [...new Set(F.flat())];
  const face = used.filter((i) => Math.abs(V[i][0]) < 0.72 && V[i][1] > 7.05 && V[i][1] < 8.75 && V[i][2] > 0.85);
  const redrawn = (i) => Math.max(eyes(V[i][0], V[i][1]), brow(V[i][0], V[i][1]), mouth(V[i][0], V[i][1]));
  // Spread the points of eyes and lips evenly first: the lids and lips are folded over one another.
  relax(face.filter((i) => Math.max(eyes(V[i][0], V[i][1]), mouth(V[i][0], V[i][1])) > 0.3), 600, [0, 1], 0.9);
  for (const i of face) {
    const [x, y, z] = V[i];
    const keep = redrawn(i);
    if (keep > 0) V[i] = [x, y, lerp(z, depth(x, y), keep)];
  }
  relax(face.filter((i) => redrawn(i) > 0), 4, [0, 1, 2], 0.5);
}

// Drop the vertices nothing uses any more.
{
  const map = new Map(), kept = [];
  F = F.map((f) => f.map((i) => {
    if (!map.has(i)) {
      map.set(i, kept.length);
      kept.push(V[i]);
    }
    return map.get(i);
  }));
  V = kept;
}
if (holes(F).length) throw new Error("the figure is not closed");

// -------------------------------------------------------------------------------------- metres

const ground = Math.min(...V.map((v) => v[1])), crown = Math.max(...V.map((v) => v[1]));
const SCALE = 1.85 / (crown - ground);
const Z_SHIFT = -0.04;
const src = (x, y, z) => [x * SCALE, (y - ground) * SCALE, z * SCALE + Z_SHIFT];
V = V.map((v) => src(...v));

// ------------------------------------------------------------------------------------- skinning

const near = neighbours();
/** Spreads a weight over the surface, so that a joint bends over a soft band. */
function diffuse(w, passes, locked = () => false) {
  for (let p = 0; p < passes; p++) {
    const next = w.slice();
    for (let i = 0; i < w.length; i++) if (!locked(i)) next[i] = (w[i] + near[i].reduce((s, j) => s + w[j], 0) / near[i].length) / 2;
    w = next;
  }
  return w;
}

const joint = {
  shoulder: src(1.5, 5.8, -0.2),
  elbow: src(3.42, 4.0, 0.2),
  wrist: src(4.85, 2.66, 2.03),
  hip: src(0.95, 0.9, 0.2),
  knee: src(1.5, -3.1, 0.28),
  ankle: src(2.0, -7.4, 0.02),
};
const target = {
  shoulder: ARM.shoulder,
  elbow: ARM.elbow,
  wrist: ARM.wrist,
  hip: [0.092, 0.95, -0.008],
  knee: [0.1, 0.5, -0.006],
  ankle: [0.108, 0.085, -0.026],
};
const mirror = (p, side) => [p[0] * side, p[1], p[2]];

/** Distance from p to the piece of line a..b, and how far along it (in metres, unclamped) p lies. */
function along(p, a, b) {
  const d = norm(sub(b, a)), t = dot(sub(p, a), d);
  return { t, r: len(sub(p, add(a, mul(d, clamp(t, 0, len(sub(b, a))))))) };
}

const sides = V.map((p) => (p[0] >= 0 ? 1 : -1));
const armRaw = V.map((p, i) => {
  const side = sides[i];
  const S = mirror(joint.shoulder, side), E = mirror(joint.elbow, side), W = mirror(joint.wrist, side);
  const tip = add(W, mul(norm(sub(W, E)), 0.22));
  const up = along(p, S, E), fore = along(p, E, W), hand = along(p, W, tip);
  if (fore.r < 0.065 && fore.t > 0 || hand.r < 0.13 && hand.t > 0) return 1;
  return up.r < 0.078 ? smooth(-0.035, 0.085, up.t) : 0;
});
const armW = diffuse(armRaw, 24, (i) => {
  const side = sides[i];
  return armRaw[i] === 1 && along(V[i], mirror(joint.elbow, side), mirror(joint.wrist, side)).t > 0;
});

const crotch = src(0, 0.35, 0)[1];
const legRaw = V.map((p, i) => (armW[i] > 0.01 ? 0 : 1 - smooth(crotch - 0.03, joint.hip[1] + 0.03, p[1])));
const legW = diffuse(legRaw, 14, (i) => V[i][1] < crotch - 0.12);
/** How much of a leg vertex follows the left leg: only the middle is shared. */
const leftness = V.map((p) => smooth(-0.022, 0.022, p[0]));

/** Turns the shortest way from one direction to another. */
function turn(from, to) {
  const a = norm(from), b = norm(to), axis = cross(a, b), s = len(axis);
  if (s < 1e-9) return { axis: [0, 1, 0], angle: 0 };
  return { axis: mul(axis, 1 / s), angle: Math.atan2(s, dot(a, b)) };
}

/** A bone: a..b onto A..B, stretched along its length only. */
function bone(a, b, A, B, girth = 1) {
  const d = norm(sub(b, a)), stretch = len(sub(B, A)) / len(sub(b, a));
  const { axis, angle } = turn(sub(b, a), sub(B, A));
  return (p) => {
    const q = sub(p, a), t = dot(q, d);
    const flat = mul(sub(q, mul(d, t)), girth);
    return add(A, rotate(add(flat, mul(d, t * stretch)), axis, angle));
  };
}

// The torso, neck and head: heights move to the figure's landmarks, the width narrows a little below them.
const heights = [[0, 0], [0.9, 0.868], [1.12, 1.115], [1.458, 1.455], [1.548, 1.556], [1.612, 1.622], [1.85, 1.85]];
function atHeight(y) {
  let i = 0;
  while (i < heights.length - 2 && y > heights[i + 1][0]) i++;
  const [a, A] = heights[i], [b, B] = heights[i + 1];
  return A + ((y - a) / (b - a)) * (B - A);
}
function trunk(p) {
  const y = p[1];
  const width = 1 - 0.06 * smooth(1.55, 1.44, y);
  const headBack = -0.012 * smooth(1.57, 1.66, y);
  // The neck reads long on a display figure: the face comes down a little, the crown stays put.
  const up = atHeight(y);
  const drop = 0.011 * smooth(1.545, 1.625, up) * clamp((1.85 - up) / 0.2, 0, 1);
  return [p[0] * width, up - drop, p[2] + headBack];
}

/** The hand's own frame: down the fingers, towards the thumb, and out of the palm. */
function handFrames(side) {
  const W = mirror(joint.wrist, side), E = mirror(joint.elbow, side);
  const ids = V.map((_, i) => i).filter((i) => sides[i] === side && armRaw[i] === 1 && dot(sub(V[i], W), norm(sub(W, E))) > 0);
  const centre = mul(ids.reduce((s, i) => add(s, V[i]), [0, 0, 0]), 1 / ids.length);
  const f = norm(sub(centre, W));
  const off = (p) => sub(sub(p, W), mul(f, dot(sub(p, W), f)));
  const thumb = ids.reduce((a, b) => {
    // The thumb sticks out nearer the wrist than any finger tip.
    const score = (i) => (dot(sub(V[i], W), f) < 0.12 ? len(off(V[i])) : 0);
    return score(a) > score(b) ? a : b;
  });
  // The palm lies flat across the direction in which the hand, without its thumb, is thinnest.
  const flat = ids.filter((i) => dot(sub(V[i], W), f) > 0.02 && dot(off(V[i]), norm(off(V[thumb]))) < 0.022).map((i) => off(V[i]));
  const u = norm(off(V[thumb])), v = cross(f, u);
  let uu = 0, uv = 0, vv = 0;
  const mu = flat.reduce((s, p) => s + dot(p, u), 0) / flat.length, mv = flat.reduce((s, p) => s + dot(p, v), 0) / flat.length;
  for (const p of flat) {
    const a = dot(p, u) - mu, b = dot(p, v) - mv;
    uu += a * a;
    uv += a * b;
    vv += b * b;
  }
  const lean = 0.5 * Math.atan2(2 * uv, uu - vv);
  const w = norm(add(mul(u, Math.cos(lean)), mul(v, Math.sin(lean))));
  const n = mul(cross(f, w), side);
  if (process.env.MANNEQUIN_DEBUG) console.log("hand", side, flat.length, lean.toFixed(2));
  const F_ = norm([side * 0.09, -1, 0.1]);
  const forward = [0, 0, 1];
  const W_ = norm(sub(forward, mul(F_, dot(forward, F_))));
  const N_ = mul(cross(F_, W_), side);
  return { from: { f, w, n }, to: { f: F_, w: W_, n: N_ } };
}

/**
 * The four fingers, each found as the piece that hangs apart beyond the knuckles: for every one of its
 * points, where its knuckle is, how far it strays sideways for each metre of length, and how much it should.
 */
function fingers(side, W, from) {
  const KNUCKLE = 0.095;
  const local = (i) => {
    const q = sub(V[i], W);
    return [dot(q, from.f), dot(q, from.w), dot(q, from.n)];
  };
  const ids = V.map((_, i) => i).filter((i) => sides[i] === side && armRaw[i] === 1);
  let found = [];
  for (let knuckle = 0.07; knuckle < 0.175; knuckle += 0.002) {
    const left = new Set(ids.filter((i) => local(i)[0] > knuckle)), pieces = [];
    while (left.size) {
      const piece = [left.values().next().value];
      left.delete(piece[0]);
      for (let k = 0; k < piece.length; k++) for (const j of near[piece[k]]) if (left.delete(j)) piece.push(j);
      if (piece.length > 15) pieces.push(piece);
    }
    // The thumb reaches far to its side.
    const straight = pieces.filter((piece) => Math.max(...piece.map((i) => local(i)[0])) > 0.135);
    if (straight.length === 4) {
      found = straight;
      break;
    }
  }
  if (found.length !== 4) throw new Error("the four fingers were not found");
  const mean = (list) => list.reduce((s, p) => add(s, p), [0, 0, 0]).map((x) => x / list.length);
  const shapes = found.map((piece) => {
    const points = piece.map(local), least = Math.min(...points.map((p) => p[0])), most = Math.max(...points.map((p) => p[0]));
    return { piece, base: mean(points.filter((p) => p[0] < least + 0.012)), tip: mean(points.filter((p) => p[0] > most - 0.01)) };
  });
  const middle = shapes.reduce((s, f) => s + f.base[1], 0) / 4;
  // Fingers hang together well below the knuckles: each takes what is nearest to it up to there.
  const owner = new Map(), queue = [];
  shapes.forEach((shape, k) => shape.piece.forEach((i) => (owner.set(i, k), queue.push(i))));
  for (let k = 0; k < queue.length; k++) for (const j of near[queue[k]]) if (!owner.has(j) && armRaw[j] === 1 && local(j)[0] > KNUCKLE) {
    owner.set(j, owner.get(queue[k]));
    queue.push(j);
  }
  /** How far sideways each point moves to bring its finger in beside the others. */
  let shift = new Map();
  for (const [i, k] of owner) {
    const { base, tip } = shapes[k], length = tip[0] - base[0];
    const stray = (tip[1] - base[1]) / length, want = (0.3 * (middle - base[1])) / (tip[0] - KNUCKLE);
    shift.set(i, (stray - want) * Math.max(0, local(i)[0] - KNUCKLE));
  }
  for (let pass = 0; pass < 3; pass++) {
    shift = new Map([...shift].map(([i, x]) => [i, (x + near[i].reduce((s, j) => s + (shift.get(j) ?? 0), 0) / near[i].length) / 2]));
  }
  return new Map([...owner].map(([i, k]) => [i, { ...shapes[k], shift: shift.get(i) }]));
}

const arm = {};
for (const side of [1, -1]) {
  const S = mirror(joint.shoulder, side), E = mirror(joint.elbow, side), W = mirror(joint.wrist, side);
  const S_ = mirror(target.shoulder, side), E_ = mirror(target.elbow, side), W_ = mirror(target.wrist, side);
  const { from, to } = handFrames(side);
  // The forearm turns about its own length, gradually, until the palm faces the thigh.
  const swing = turn(sub(W, E), sub(W_, E_));
  const axis = norm(sub(W_, E_));
  const flat = (v) => norm(sub(v, mul(axis, dot(v, axis))));
  const have = flat(rotate(from.w, swing.axis, swing.angle)), want = flat(to.w);
  const twist = Math.atan2(dot(cross(have, want), axis), dot(have, want));
  const upper = bone(S, E, S_, E_, 1), fore = bone(E, W, E_, W_, 1);
  const forearm = (p) => {
    const q = fore(p), rel = sub(q, E_), t = dot(rel, axis);
    return add(E_, add(rotate(sub(rel, mul(axis, t)), axis, twist * smooth(0.02, len(sub(W_, E_)), t)), mul(axis, t)));
  };
  const digits = fingers(side, W, from);
  const hand = (p, i) => {
    const q = sub(p, W);
    let d = dot(q, from.f), a = dot(q, from.w), b = dot(q, from.n);
    // A resting hand: the fingers close up a little and curl towards the palm.
    const digit = digits.get(i);
    const thumb = digit ? 0 : smooth(0.022, 0.05, a) * smooth(0.18, 0.15, d);
    const beyond = Math.max(0, d - 0.075) * (1 - thumb);
    if (digit) {
      const { base, tip, shift } = digit;
      const t = clamp((d - base[0]) / (tip[0] - base[0]), 0, 1);
      // A display finger is rounder than a living one: no knuckles that pinch, no sharp tip.
      const full = 1 + 0.12 * smooth(0, 0.4, t);
      a = lerp(base[1], tip[1], t) + (a - lerp(base[1], tip[1], t)) * full;
      b = lerp(base[2], tip[2], t) + (b - lerp(base[2], tip[2], t)) * full;
      a -= shift;
    }
    a -= thumb * (0.012 + 0.45 * Math.max(0, a - 0.035));
    const bend = 3.4 * beyond;
    if (bend > 1e-6) {
      const radius = beyond / bend;
      d = d - beyond + Math.sin(bend) * (radius - b);
      b = radius - Math.cos(bend) * (radius - b);
    }
    // A display hand is a touch slighter than a living one.
    return add(W_, mul(add(add(mul(to.f, d), mul(to.w, a)), mul(to.n, b)), 1 - 0.07 * smooth(0, 0.07, d)));
  };
  arm[side] = (p, i) => {
    const u = dot(sub(p, E), norm(sub(E, S))) / 2 + dot(sub(p, E), norm(sub(W, E))) / 2;
    const h = smooth(-0.028, 0.022, dot(sub(p, W), norm(sub(W, E))));
    const elbow = smooth(-0.055, 0.055, u);
    let q = elbow < 1 ? upper(p) : null;
    if (elbow > 0) {
      let r = h < 1 ? forearm(p) : null;
      if (h > 0) r = r ? mix(r, hand(p, i), h) : hand(p, i);
      q = q ? mix(q, r, elbow) : r;
    }
    return q;
  };
}

const leg = {};
for (const side of [1, -1]) {
  const [H, K, A] = [joint.hip, joint.knee, joint.ankle].map((p) => mirror(p, side));
  const [H_, K_, A_] = [target.hip, target.knee, target.ankle].map((p) => mirror(p, side));
  const thigh = bone(H, K, H_, K_), shin = bone(K, A, K_, A_);
  const yaw = side * 0.05;
  const foot = (p) => {
    const q = sub(p, A), up = lerp(p[1], p[1] - A[1] + A_[1], smooth(0.02, A[1], p[1]));
    const turned = rotate(q, [0, 1, 0], yaw);
    return [A_[0] + turned[0] * 0.9, up, A_[2] + turned[2] * 0.92];
  };
  leg[side] = (p) => {
    const k = smooth(-0.06, 0.06, K[1] - p[1]), f = smooth(A[1] + 0.055, A[1] - 0.01, p[1]);
    if (f >= 1) return foot(p);
    const q = k <= 0 ? thigh(p) : k >= 1 ? shin(p) : mix(thigh(p), shin(p), k);
    return f > 0 ? mix(q, foot(p), f) : q;
  };
}

V = V.map((p, i) => {
  let q = trunk(p);
  const a = armW[i], l = legW[i];
  if (a > 0) q = mix(q, arm[sides[i]](p, i), a);
  if (l > 0) {
    const L = leftness[i];
    const moved = L >= 1 ? leg[1](p) : L <= 0 ? leg[-1](p) : mix(leg[-1](p), leg[1](p), L);
    q = mix(q, moved, l);
  }
  return q;
});

// -------------------------------------------------------------------------------- a form, not a body

const all = V.map((_, i) => i);
const isHandRegion = (i) => armW[i] > 0.5;
const torsoIds = all.filter((i) => armW[i] < 0.5 && V[i][1] > 0.8 && V[i][1] < 1.45);
relax(torsoIds, 30);
// The skin's small folds and knuckles become a satin moulding; the face keeps its planes.
relax(all.filter((i) => !(V[i][1] > 1.6 && V[i][2] > 0.02)), 2, [0, 1, 2], 0.45);
relax(all.filter((i) => V[i][1] > 1.6 && V[i][2] > 0.02), 1, [0, 1, 2], 0.3);

// Nor any sharp finger or thumb tip.
relax(all.filter((i) => isHandRegion(i) && V[i][1] < 0.82), 3, [0, 1, 2], 0.35);

// A display foot: the toes and the ankle's sinews are barely drawn.
relax(all.filter((i) => !isHandRegion(i) && V[i][1] < 0.16), 3);
relax(all.filter((i) => !isHandRegion(i) && V[i][1] < 0.06 && V[i][2] > 0.075), 6);

// ------------------------------------------------------------------------------------ inside the grid

const grid = bodyGrid().body;
const parts = bodyParts();
const isArm = V.map((_, i) => armW[i] > 0.5);
const armS = V.map((p, i) => (isArm[i] ? segCoords(sides[i] > 0 ? "armL" : "armR", p).m : 0));
const isHand = V.map((_, i) => isArm[i] && armS[i] > ARM_LENGTH - 0.004);

/** Brings the radius about a segment's axis into [R - under, R - over], by the share k. */
function fit(p, seg, under, over, k) {
  if (k <= 0) return p;
  const c = segCoords(seg, p), R = grid[seg].get(c.m, c.th);
  if (R <= 0) return p;
  return segPoint(seg, c.m, c.th, lerp(c.r, clamp(c.r, R - under, R - over), k));
}

/**
 * The neck: a shirt's collar is cut close round it. Above the collar it eases out into the head; in front,
 * where the jaw begins, sooner.
 */
function neck(p) {
  const y = p[1];
  if (y < 1.5 || y > 1.69) return p;
  const n = neckAt(y), x = p[0], z = p[2] - n.z, r = Math.hypot(x, z);
  if (r < 1e-6) return p;
  const jaw = clamp(z / r, 0, 1) ** 2;
  const k = smooth(1.5, 1.555, y) * (1 - smooth(lerp(1.6, 1.59, jaw), lerp(1.69, 1.615, jaw), y));
  if (k <= 0) return p;
  // Where the built neck's surface really is: a little outside its cross section, at the trapezius.
  let R = 1 / Math.hypot(x / r / n.a, z / r / (z > 0 ? n.bf : n.bb));
  if (y < 1.6) {
    let lo = R * 0.5, hi = R + 0.012;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (parts.torso.d((x / r) * mid, y, n.z + (z / r) * mid) > 0) hi = mid;
      else lo = mid;
    }
    R = lo;
  }
  const q = lerp(r, clamp(r, R - 0.0022, R - 0.001), k) / r;
  return [x * q, y, n.z + z * q];
}

V = V.map((p, i) => {
  const side = sides[i] > 0 ? "L" : "R";
  const y = p[1];
  if (isArm[i]) {
    const s = armS[i];
    const k = smooth(0.0, 0.11, s) * (1 - smooth(ARM_LENGTH - 0.012, ARM_LENGTH + 0.01, s));
    return fit(p, `arm${side}`, s < ARM_UPPER ? 0.004 : 0.0035, 0.0009, k);
  }
  if (y < 0.86) return fit(p, `leg${side}`, 0.004, 0.0012, smooth(0.088, 0.14, y) * (1 - smooth(0.77, 0.86, y)));
  if (y < 1.5) return fit(p, "torso", 0.007, 0.0016, smooth(0.95, 1.0, y) * (1 - smooth(1.42, 1.5, y)));
  return neck(p);
});
// The joins between the fitted parts run out smoothly.
relax(all.filter((i) => !isArm[i] && V[i][1] > 0.76 && V[i][1] < 1.06), 25);
relax(all.filter((i) => armW[i] > 0.05 && armW[i] < 0.95 && V[i][1] > 1.3), 12);
relax(all.filter((i) => !isArm[i] && V[i][1] > 1.53 && V[i][1] < 1.67 && V[i][2] < 0.02), 10);
V = V.map((p, i) => (isArm[i] ? p : neck(p)));
// And the smoothing may not have carried anything out past the grid.
V = V.map((p, i) => {
  const side = sides[i] > 0 ? "L" : "R";
  if (isArm[i]) return armS[i] > 0.1 && armS[i] < ARM_LENGTH - 0.012 ? fit(p, `arm${side}`, 1, 0.0009, 1) : p;
  if (p[1] > 0.14 && p[1] < 0.77) return fit(p, `leg${side}`, 1, 0.0009, 1);
  return p[1] > 1.0 && p[1] < 1.43 ? fit(p, "torso", 1, 0.0009, 1) : p;
});

/** Moves a point under the surface of a shape, at least `by` deep. */
function under(p, shape, by) {
  let q = p;
  for (let i = 0; i < 4; i++) {
    const d = shape.d(q[0], q[1], q[2]);
    if (d <= -by + 1e-4) break;
    const e = 0.001;
    const g = norm([
      shape.d(q[0] + e, q[1], q[2]) - shape.d(q[0] - e, q[1], q[2]),
      shape.d(q[0], q[1] + e, q[2]) - shape.d(q[0], q[1] - e, q[2]),
      shape.d(q[0], q[1], q[2] + e) - shape.d(q[0], q[1], q[2] - e),
    ]);
    q = sub(q, mul(g, d + by));
  }
  return q;
}

// Nothing that clothes cover may stand outside the body they were cut round.
const sunk = V.map((p, i) => {
  if (isHand[i] || p[1] > 1.54) return p;
  if (p[1] < 0.09 && !isArm[i]) return under(p, sides[i] > 0 ? parts.footL : parts.footR, 0.001);
  return under(p, parts.all, 0.0008);
});
V = sunk;
// A cap is a shell round the crown: ears and skull stay inside it.
V = V.map((p) => {
  if (p[1] < 1.736) return p;
  const C = [0, 1.752, -0.004], R = [0.083, 0.1065, 0.105];
  const d = Math.hypot((p[0] - C[0]) / R[0], (p[1] - C[1]) / R[1], (p[2] - C[2]) / R[2]);
  if (d <= 1) return p;
  const k = smooth(1.736, 1.755, p[1]);
  return mix(p, add(C, mul(sub(p, C), 1 / d)), k);
});
{
  const low = Math.min(...V.map((p) => p[1])), high = Math.max(...V.map((p) => p[1]));
  V = V.map((p) => [p[0], p[1] < 0.03 ? p[1] - low * (1 - p[1] / 0.03) : p[1] > 1.8 ? p[1] + (1.85 - high) * smooth(1.8, high, p[1]) : p[1], p[2]]);
}

// ------------------------------------------------------------------------------------- a smooth head

/** Splits each edge of the triangles that lie wholly in the region; their neighbours are split to match. */
function subdivide(inside) {
  const middle = new Map();
  const key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const f of F) if (f.every(inside)) for (let k = 0; k < 3; k++) {
    const a = f[k], b = f[(k + 1) % 3];
    if (!middle.has(key(a, b))) {
      middle.set(key(a, b), V.length);
      V.push(mix(V[a], V[b], 0.5));
    }
  }
  const out = [];
  for (const f of F) {
    const m = [0, 1, 2].map((k) => middle.get(key(f[k], f[(k + 1) % 3])));
    const split = m.filter((x) => x !== undefined).length;
    if (!split) {
      out.push(f);
      continue;
    }
    // Turned so that a split edge comes first, and with two the unsplit one comes last.
    const turnBy = split === 2 ? (m.findIndex((x) => x === undefined) + 1) % 3 : m.findIndex((x) => x !== undefined);
    const [a, b, c] = [0, 1, 2].map((k) => f[(k + turnBy) % 3]);
    const [ab, bc, ca] = [0, 1, 2].map((k) => m[(k + turnBy) % 3]);
    if (split === 1) out.push([a, ab, c], [ab, b, c]);
    else if (split === 2) out.push([a, ab, c], [ab, bc, c], [ab, b, bc]);
    else out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
  }
  F = out;
}

/** Taubin smoothing: out with the facets, without the shrinking. */
function taubin(ids, passes) {
  const beside = neighbours();
  for (let p = 0; p < passes * 2; p++) {
    const k = p % 2 ? -0.53 : 0.5;
    const next = ids.map((i) => {
      const mean = mul(beside[i].reduce((s, j) => add(s, V[j]), [0, 0, 0]), 1 / beside[i].length);
      return add(V[i], mul(sub(mean, V[i]), k));
    });
    ids.forEach((i, n) => (V[i] = next[n]));
  }
}

{
  const before = V.length;
  subdivide((i) => !isArm[i] && V[i][1] > 1.585);
  for (let i = before; i < V.length; i++) {
    sides[i] = V[i][0] >= 0 ? 1 : -1;
    isArm[i] = isHand[i] = false;
    armS[i] = armW[i] = 0;
  }
  const head = V.map((_, i) => i).filter((i) => !isArm[i] && V[i][1] > 1.6);
  taubin(head, 12);
  // The ears keep their shape and lose their folds.
  relax(head.filter((i) => Math.abs(V[i][0]) > 0.072 && V[i][1] > 1.66 && V[i][1] < 1.76 && V[i][2] < 0.03), 14, [0, 1, 2], 0.45);
}

// ---------------------------------------------------------------------------------- the drawn face

/** Where a point of the source's face has come to, in metres. */
const placed = (x, y) => trunk(src(x, y, 1.4));
const EYE_AT = placed(EYE.x, EYE.y), BROW_AT = placed(0.37, 8.42)[1], MOUTH_AT = placed(0, 7.505)[1];
/** The front of the face, where features are drawn. */
const onFace = (i) => !isArm[i] && V[i][1] > 1.64 && V[i][1] < 1.79 && V[i][2] > 0.06 && Math.abs(V[i][0]) < 0.068;
/** The points of the eye and lip patches: they are placed for the lines drawn on them, and stay. */
const patched = new Set();
/** Those inside a patch, off its seam. */
const within = new Set();

/** How far the front of the surface is at x, y. */
function frontAt(x, y) {
  let best = -Infinity;
  for (const f of F) {
    const a = V[f[0]], b = V[f[1]], c = V[f[2]];
    const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(det) < 1e-14) continue;
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
    const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) best = Math.max(best, u * a[2] + v * b[2] + (1 - u - v) * c[2]);
  }
  if (!Number.isFinite(best)) throw new Error("no surface under a patch");
  return best;
}

/**
 * Puts an even grid where the figure's own points are a tangle: rows that follow the lines to be drawn
 * (`bend` lifts a row as it goes out), stretched like a skin between the surface round it.
 */
function patch(cx, cy, columns, rows, bend) {
  const at = (c, r) => [cx + columns[c], cy + rows[r] + bend(columns[c], rows[r])];
  const W = columns.length, H = rows.length;
  const z = rows.map((_, r) => columns.map((_, c) => (r && c && r < H - 1 && c < W - 1 ? 0 : frontAt(...at(c, r)))));
  for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) z[r][c] = lerp(z[r][0], z[r][W - 1], c / (W - 1));
  for (let pass = 0; pass < 600; pass++) {
    for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) z[r][c] = (z[r][c - 1] + z[r][c + 1] + z[r - 1][c] + z[r + 1][c]) / 4;
  }
  // The figure's own triangles make way, a little further out than the grid reaches.
  const halfX = Math.max(...columns) + 0.0015, low = cy + Math.min(...rows) - 0.0015, high = cy + Math.max(...rows) + 0.0015;
  const inside = (i) => V[i][2] > 0.06 && Math.abs(V[i][0] - cx) < halfX && V[i][1] + 0 > low && V[i][1] < high;
  F = F.filter((f) => !f.some(inside));
  const loops = holes(F);
  if (loops.length !== 1) throw new Error(`a patch left ${loops.length} openings`);
  const grid = rows.map((_, r) => columns.map((_, c) => {
    const i = V.push([...at(c, r), z[r][c]]) - 1;
    sides[i] = V[i][0] >= 0 ? 1 : -1;
    isArm[i] = isHand[i] = false;
    armS[i] = armW[i] = 0;
    patched.add(i);
    if (r && c && r < H - 1 && c < W - 1) within.add(i);
    return i;
  }));
  for (let r = 0; r + 1 < H; r++) for (let c = 0; c + 1 < W; c++) {
    const a = grid[r][c], b = grid[r][c + 1], d = grid[r + 1][c + 1], e = grid[r + 1][c];
    // The diagonals mirror one another left and right.
    if ((columns[c] + columns[c + 1]) / 2 + cx >= 0) F.push([a, b, d], [a, d, e]);
    else F.push([a, b, e], [b, d, e]);
  }
  // Join the grid's edge to the opening, going round both together.
  const edge = [...grid[0].slice(0, -1), ...grid.slice(0, -1).map((row) => row[W - 1]), ...grid[H - 1].slice(1).reverse(), ...grid.slice(1).reverse().map((row) => row[0])];
  const angle = (i) => Math.atan2((V[i][1] - cy) / (high - low), (V[i][0] - cx) / (2 * halfX));
  /** A loop from its first point past -180 degrees, with the angles running on upwards. */
  const round = (loop) => {
    const start = loop.reduce((best, i, k) => (angle(i) < angle(loop[best]) ? k : best), 0);
    const ids = [...loop.slice(start), ...loop.slice(0, start)];
    let last = -Math.PI;
    const turns = ids.map((i) => {
      let t = angle(i);
      while (t < last - Math.PI) t += 2 * Math.PI;
      return (last = t);
    });
    return { ids: [...ids, ids[0]], turns: [...turns, turns[0] + 2 * Math.PI] };
  };
  const out = round(loops[0]), inn = round(edge);
  let i = 0, j = 0;
  while (i < loops[0].length || j < edge.length) {
    if (j === edge.length || (i < loops[0].length && out.turns[i + 1] <= inn.turns[j + 1])) F.push([out.ids[i], out.ids[i + 1], inn.ids[j]]), i++;
    else F.push([out.ids[i], inn.ids[j + 1], inn.ids[j]]), j++;
  }
}

// The inner corners of the eyes are a tight knot in the source: eased before the grid is laid against it.
relax(V.map((_, i) => i).filter((i) => onFace(i) && Math.hypot((Math.abs(V[i][0]) - 0.012) / 0.011, (V[i][1] - EYE_AT[1] - 0.003) / 0.019) < 1), 60, [0, 1, 2], 0.6);
// Cheeks, the sides of the nose and the chin keep their planes and lose their dents.
taubin(V.map((_, i) => i).filter((i) => onFace(i) && !(Math.abs(V[i][0]) < 0.011 && V[i][1] > 1.69 && V[i][1] < 1.712)), 10);
// Under the nose the nostrils are only a soft hollow.
relax(V.map((_, i) => i).filter((i) => !isArm[i] && V[i][2] > 0.075 && Math.abs(V[i][0]) < 0.018 && V[i][1] > MOUTH_AT + 0.017 && V[i][1] < MOUTH_AT + 0.031), 8, [0, 1, 2], 0.5);
const steps = (half, n) => Array.from({ length: n }, (_, i) => (half * (2 * i - n + 1)) / (n - 1));
const HALF = 0.026;
/** How much of each row's bend a height takes: all of it on a line, none at the patch's edge. */
const between = (v, stops) => {
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
  const [a, A] = stops[i], [b, B] = stops[i + 1];
  return lerp(A, B, clamp((v - a) / (b - a), 0, 1));
};
for (const side of [1, -1]) {
  const eyeRows = [-0.0145, -0.011, -0.008, -0.0062, -0.0048, -0.0036, -0.0022, -0.0004, 0.0018, 0.0038, 0.0052, 0.0064, 0.0078, 0.0096, 0.012, 0.0145];
  patch(side * EYE_AT[0], EYE_AT[1], steps(0.0215, 19), eyeRows, (dx, v) => {
    const shut = 0.002 * (dx / 0.016) ** 2, crease = -0.0032 * (dx / 0.018) ** 2;
    return between(v, [[-0.0145, 0], [-0.0048, shut], [-0.0022, shut], [0.0064, crease], [0.0145, 0]]);
  });
}
const lipRows = [-0.0175, -0.014, -0.011, -0.0085, -0.0062, -0.0042, -0.0024, -0.0011, 0, 0.0011, 0.0024, 0.0042, 0.0062, 0.0085, 0.0112];
patch(0, MOUTH_AT, steps(0.033, 25), lipRows, (x, v) => between(v, [[-0.0175, 0], [0, 0.001 * (x / HALF) ** 2], [0.0112, 0]]));
{
  // The ground round eyes and brow is made even before anything is drawn on it.
  const all3 = V.map((_, i) => i);
  relax(all3.filter((i) => !patched.has(i) && onFace(i) && Math.hypot((Math.abs(V[i][0]) - EYE_AT[0]) / 0.031, (V[i][1] - EYE_AT[1] - 0.006) / 0.028) < 1), 40, [2], 1);
  relax(all3.filter((i) => !patched.has(i) && onFace(i) && Math.abs(V[i][0]) < 0.012 && V[i][1] > EYE_AT[1] - 0.004 && V[i][1] < BROW_AT + 0.016), 30, [0, 1, 2], 0.6);
  /** A soft ridge or furrow across: 1 on the line, with the half-width `w`. */
  const line = (d, w) => Math.exp(-((d / w) ** 2));
  /** 1 in the middle of a span of half-length `w`, easing to 0 at both ends. */
  const span = (d, w) => Math.max(0, 1 - (d / w) ** 2);
  for (let i = 0; i < V.length; i++) {
    if (!onFace(i)) continue;
    const [x, y, z] = V[i];
    // Brow: one level ridge, the same height from the nose to the temple.
    let out = 0.0017 * line(y - BROW_AT, 0.0065) * smooth(0.004, 0.02, Math.abs(x)) * (1 - smooth(0.042, 0.062, Math.abs(x)));
    // Eyes: a shallow socket, in it one closed lid as a gentle dome, one soft crease over the lid and a
    // quiet fold where the lids meet, lowest in the middle.
    const dx = Math.abs(x) - EYE_AT[0], dy = y - EYE_AT[1];
    out -= 0.0026 * span(Math.hypot(dx / 0.022, (dy - 0.001) / 0.016), 1) ** 1.5;
    out += 0.0052 * span(Math.hypot(dx / 0.0175, dy / 0.0115), 1);
    out -= 0.0016 * line(dy - (0.0064 - 0.0032 * (dx / 0.018) ** 2), 0.0018) * span(dx, 0.0185);
    const shut = dy - (-0.0042 + 0.002 * (dx / 0.016) ** 2);
    out += (0.0011 * line(shut - 0.0018, 0.0018) - 0.0008 * line(shut + 0.0006, 0.0015)) * span(dx, 0.0165);
    // Lips: two soft forms and a shallow parting between them, its corners a touch up.
    const my = y - (MOUTH_AT + 0.001 * (x / HALF) ** 2);
    const wide = span(x, HALF * 1.1);
    const bow = 0.0006 * line(Math.abs(x) - 0.006, 0.005);
    out += 0.0022 * line(my - 0.0046 - bow, 0.0033) * wide;
    out += 0.0024 * line(my + 0.0055, 0.0041) * span(x, HALF * 0.95);
    out -= 0.0015 * line(my, 0.0016) * span(x, HALF * 1.12);
    out -= 0.0008 * line(Math.hypot(Math.abs(x) - HALF, my), 0.0032);
    out -= 0.0005 * line(my + 0.0125, 0.0045) * span(x, 0.022);
    V[i] = [x, y, z + out];
  }
}
if (process.env.MANNEQUIN_DEBUG) console.log("face at", EYE_AT, BROW_AT, MOUTH_AT);

// ------------------------------------------------------------------------------- segments and normals

const SEG = { torso: 0, armL: 1, armR: 2, legL: 3, legR: 4, foot: 5, none: -1 };
const seg = V.map((p, i) => {
  if (isHand[i]) return SEG.none;
  if (isArm[i] && segCoords(sides[i] > 0 ? "armL" : "armR", p).m > 0.03) return sides[i] > 0 ? SEG.armL : SEG.armR;
  if (p[1] > 1.625 || (p[1] > 1.6 && p[2] > 0.035)) return SEG.none;
  if (p[1] < 0.075) return SEG.foot;
  if (p[1] < 0.9 && !isArm[i]) return sides[i] > 0 ? SEG.legL : SEG.legR;
  return SEG.torso;
});

// ----------------------------------------------------------------------------------------- reduction

/**
 * Quadric error edge collapse onto one of the edge's own ends, so that both detail levels share one set
 * of vertices. The face, ears and hands keep the most; what clothes always cover keeps the least.
 */
function reduce(faces, budgets) {
  const tri = faces.map((f) => f.slice());
  const alive = tri.map(() => true);
  const around = V.map(() => new Set());
  tri.forEach((f, t) => f.forEach((i) => around[i].add(t)));
  const worth = V.map((p, i) => {
    // A drawn patch keeps every point.
    if (patched.has(i)) return 1000;
    if (p[1] > 1.6) return 8;
    if (isHand[i]) return 3;
    if (p[1] > 1.53) return 2;
    if (seg[i] === SEG.armL || seg[i] === SEG.armR) return armS[i] > ARM_UPPER - 0.05 ? 1.4 : 0.5;
    if (p[1] < 0.075) return p[2] > 0.07 ? 2.2 : 0.8;
    // Shorts leave knee and calf bare.
    if (p[1] < 0.62) return 1.5;
    return 0.35;
  });
  const faceNormal = (f) => cross(sub(V[f[1]], V[f[0]]), sub(V[f[2]], V[f[0]]));
  const quadric = V.map(() => new Float64Array(10));
  for (const f of tri) {
    const n = faceNormal(f), area = len(n);
    if (area < 1e-12) continue;
    const [a, b, c] = mul(n, 1 / area), d = -dot([a, b, c], V[f[0]]);
    const q = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
    for (const i of f) for (let k = 0; k < 10; k++) quadric[i][k] += q[k] * area;
  }
  const error = (from, to) => {
    const [x, y, z] = V[to], a = quadric[from], b = quadric[to];
    const q = (k) => a[k] + b[k];
    const e = q(0) * x * x + 2 * q(1) * x * y + 2 * q(2) * x * z + 2 * q(3) * x + q(4) * y * y + 2 * q(5) * y * z + 2 * q(6) * y + q(7) * z * z + 2 * q(8) * z + q(9);
    const length = len(sub(V[from], V[to]));
    // A little length keeps flat areas from turning into long slivers.
    // The head is seen against the sky and up close: there the triangles are kept even.
    const even = V[from][1] > 1.6 && V[to][1] > 1.6 ? 4e-6 : 2e-8;
    return (Math.max(0, e) + even * length * length) * Math.max(worth[from], worth[to]) ** 2;
  };
  const heap = [];
  const push = (item) => {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= item[0]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = item;
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const version = V.map(() => 0);
  const ring = (i) => {
    const s = new Set();
    for (const t of around[i]) for (const j of tri[t]) if (j !== i) s.add(j);
    return s;
  };
  const offer = (a) => {
    for (const b of ring(a)) {
      push([error(a, b), a, b, version[a], version[b]]);
      push([error(b, a), b, a, version[b], version[a]]);
    }
  };
  for (let i = 0; i < V.length; i++) for (const j of ring(i)) push([error(i, j), i, j, 0, 0]);
  let count = tri.length;
  const results = [], into = V.map((_, i) => i);
  for (const budget of budgets) {
    while (count > budget && heap.length) {
      const [, from, to, vf, vt] = pop();
      if (version[from] !== vf || version[to] !== vt) continue;
      const shared = [...around[from]].filter((t) => around[to].has(t));
      if (shared.length !== 2) continue;
      // Keeps the surface a surface: the ends may only share the two tips of their faces.
      const a = ring(from), b = ring(to);
      if ([...a].filter((j) => b.has(j)).length !== 2) continue;
      const flips = [...around[from]].some((t) => {
        if (around[to].has(t)) return false;
        const before = faceNormal(tri[t]), after = faceNormal(tri[t].map((j) => (j === from ? to : j)));
        return dot(before, after) <= 0.25 * len(before) * len(after);
      });
      if (flips) continue;
      for (const t of shared) {
        alive[t] = false;
        for (const j of tri[t]) around[j].delete(t);
      }
      for (const t of around[from]) {
        tri[t] = tri[t].map((j) => (j === from ? to : j));
        around[to].add(t);
      }
      around[from].clear();
      into[from] = to;
      for (let k = 0; k < 10; k++) quadric[to][k] += quadric[from][k];
      version[from]++;
      version[to]++;
      count -= 2;
      offer(to);
    }
    const onto = into.map((_, i) => {
      let j = i;
      while (into[j] !== j) j = into[j];
      return j;
    });
    results.push({ faces: tri.filter((_, t) => alive[t]).map((f) => f.slice()), onto });
  }
  return results;
}

const [{ faces: high }, { onto }] = reduce(F, [HIGH_TRIANGLES, LOW_TRIANGLES]);
const normal = V.map(() => [0, 0, 0]);
for (const [a, b, c] of F) {
  const n = cross(sub(V[b], V[a]), sub(V[c], V[a]));
  for (const i of [a, b, c]) normal[i] = add(normal[i], n);
}
let normals = normal.map(norm);
/** Averages the named normals with their neighbours'. */
function soften(faces, ids, passes) {
  const every = F;
  F = faces;
  const beside = neighbours();
  F = every;
  for (let pass = 0; pass < passes; pass++) {
    const next = normals.slice();
    for (const i of ids) next[i] = norm(beside[i].reduce((s, j) => add(s, normals[j]), mul(normals[i], 2)));
    normals = next;
  }
}
// The head shades as calm planes, whatever the small facets under them.
soften(F, V.map((_, i) => i).filter((i) => !isArm[i] && V[i][1] > 1.6), 3);
// The drawn eyes and lips are the exception: its light is read off the triangles that are kept, so that a line
// stays where it was drawn.
{
  const own = V.map(() => [0, 0, 0]);
  for (const [a, b, c] of high) {
    const n = cross(sub(V[b], V[a]), sub(V[c], V[a]));
    for (const i of [a, b, c]) own[i] = add(own[i], n);
  }
  const drawn = V.map((_, i) => i).filter((i) => within.has(i) && len(own[i]) > 0);
  for (const i of drawn) normals[i] = norm(own[i]);
  soften(high, drawn, 1);
}

/** The coarser level is the finer one with each vertex moved onto the one it collapsed into. */
const coarsen = (faces) => faces.map((f) => f.map((i) => onto[i])).filter(([a, b, c]) => a !== b && b !== c && c !== a);

// ------------------------------------------------------------------------------------------- packing
// gzip of: "MQB1", vertex, high and low triangle counts (u32, little-endian), then:
// positions, one axis after another, as zigzag deltas of 1/4000 m;
// normals, octahedral int8, all u then all v; segment codes, int8;
// for the coarser level, the vertex each one moves onto (zigzag, relative); the finer level's indices as
// (next unused vertex - index). Sixteen-bit runs are split into byte planes. The low count is a check.

/** Triangles in an order that walks the surface, so that neighbouring numbers are neighbouring points. */
function walk(faces) {
  const beside = new Map();
  faces.forEach((f, t) => {
    for (let k = 0; k < 3; k++) beside.set(`${f[k]},${f[(k + 1) % 3]}`, t);
  });
  const done = new Uint8Array(faces.length), out = [];
  for (let first = 0; first < faces.length; first++) {
    const queue = [first];
    for (let head = 0; head < queue.length; head++) {
      const t = queue[head];
      if (done[t]) continue;
      done[t] = 1;
      const f = faces[t];
      out.push(f);
      for (let k = 0; k < 3; k++) {
        const other = beside.get(`${f[(k + 1) % 3]},${f[k]}`);
        if (other !== undefined && !done[other]) queue.push(other);
      }
    }
  }
  return out;
}

const order = new Map();
const faces = walk(high), low = coarsen(faces);
for (const f of faces) for (const i of f) if (!order.has(i)) order.set(i, order.size);
const ids = [...order.keys()];
if (ids.some((i) => !order.has(onto[i]))) throw new Error("the levels do not share vertices");
if (ids.length > 65535) throw new Error("too many vertices");
const n = ids.length;
const bytes = Buffer.alloc(16 + n * 11 + high.length * 6);
bytes.write("MQB1", 0, "latin1");
[n, high.length, low.length].forEach((x, i) => bytes.writeUInt32LE(x, 4 + i * 4));
let at = 16;
/** Sixteen-bit numbers as all their low bytes and then all their high bytes: it packs far better. */
function planes(values) {
  for (const x of values) bytes[at++] = x & 255;
  for (const x of values) bytes[at++] = (x >> 8) & 255;
}
/** Small differences of either sign become small numbers. */
const zigzag = (d) => ((d << 1) ^ (d >> 31)) & 0xffff;
for (let axis = 0; axis < 3; axis++) {
  let last = 0;
  planes(ids.map((i) => {
    const q = Math.round(V[i][axis] * UNITS), d = q - last;
    last = q;
    return zigzag(d);
  }));
}
const octahedral = ids.map((i) => {
  const [x, y, z] = normals[i], l = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let u = x / l, v = y / l;
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
  return [Math.round(u * 127), Math.round(v * 127)];
});
for (const k of [0, 1]) for (const o of octahedral) bytes.writeInt8(o[k], at++);
for (const i of ids) bytes.writeInt8(seg[i], at++);
planes(ids.map((i, k) => zigzag(order.get(onto[i]) - k)));
{
  let next = 0;
  planes(faces.flat().map((i) => {
    const k = order.get(i), code = next - k;
    if (k === next) next++;
    return code & 0xffff;
  }));
}
const packed = gzipSync(bytes, { level: 9 });
// The operating system byte of the gzip header: the same file from any machine.
packed[9] = 255;
writeFileSync(output, packed);
console.log(JSON.stringify({ head: high.filter((f) => f.every((i) => V[i][1] > 1.6)).length, vertices: n, high: high.length, low: low.length, raw: bytes.length, gzip: packed.length }));
if (process.env.MANNEQUIN_DEBUG) writeFileSync(process.env.MANNEQUIN_DEBUG, JSON.stringify({ V, F, high, low: coarsen(high) }));
