// Derives the compact shoe last (web/src/scene/templates/shoe-last.ts) from CC0 reference shoes.
//   node scripts/build-shoes.mjs <assets directory>
// The raw models stay outside the repository; only the few numbers measured from them go in.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
if (!root) throw new Error("usage: node scripts/build-shoes.mjs <assets directory>");

const SYSTEM = "makehuman_system_assets/files/clothes";
const FILES = {
  lace: `${SYSTEM}/shoes03/shoes03.obj`,
  brogue: `${SYSTEM}/shoes01/shoes01.obj`,
  // shoes04 has the same geometry as shoes01, so it would only count it twice.
  boot: "shoes01/files/clothes/toigo_ankle_boots_male/boots_ankle_male.obj",
};

/** The biggest connected part of the left shoe: without the leg and the laces. */
function shoe(file) {
  const v = [], faces = [];
  for (const line of readFileSync(join(root, file), "utf8").split("\n")) {
    const [tag, ...rest] = line.trim().split(/\s+/);
    if (tag === "v") v.push(rest.map(Number));
    if (tag === "f") faces.push(rest.map((s) => parseInt(s, 10) - 1));
  }
  const parent = v.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const f of faces) for (const i of f) parent[find(i)] = find(f[0]);
  const size = new Map();
  for (const f of faces) if (v[f[0]][0] > 0) size.set(find(f[0]), (size.get(find(f[0])) ?? 0) + 1);
  const main = [...size].sort((a, b) => b[1] - a[1])[0][0];
  const own = faces.filter((f) => find(f[0]) === main);
  const points = own.flat().map((i) => v[i]);
  const range = (k) => points.reduce(([lo, hi], p) => [Math.min(lo, p[k]), Math.max(hi, p[k])], [Infinity, -Infinity]);
  return { v, faces: own, z: range(2), y: range(1) };
}

/** Where the faces cross the plane z = at. */
function slice({ v, faces }, at) {
  const out = [];
  for (const f of faces) {
    for (let e = 0; e < f.length; e++) {
      const a = v[f[e]], b = v[f[(e + 1) % f.length]];
      if ((a[2] - at) * (b[2] - at) >= 0) continue;
      const t = (at - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** Stations from heel (0) to toe (1), closer where the outline turns. */
const T = [0.015, 0.05, 0.1, 0.17, 0.25, 0.33, 0.42, 0.5, 0.58, 0.66, 0.74, 0.82, 0.88, 0.93, 0.965, 0.99];

function measure(model) {
  const [z0, z1] = model.z, length = z1 - z0, ground = model.y[0];
  return T.map((t) => {
    const s = slice(model, z0 + t * length);
    const xs = s.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    const low = Math.min(...s.map((p) => p[1])), top = Math.max(...s.map((p) => p[1]));
    const half = (hi - lo) / 2, mid = (hi + lo) / 2;
    // The widest ring is the edge of the sole and welt: its upper side is where the upper begins.
    const feather = Math.max(...s.filter((p) => Math.abs(p[0] - mid) > half * 0.965 && p[1] < low + (top - low) * 0.5).map((p) => p[1]), low);
    // The upper's own width, a little above the welt, and the superellipse that fits its section best.
    const upper = s.filter((p) => p[1] > feather + (top - feather) * 0.12);
    const uw = Math.max(...upper.map((p) => Math.abs(p[0] - mid)));
    let best = { e: Infinity, nx: 2.5, ny: 2.2 };
    for (let nx = 2; nx <= 3.21; nx += 0.1) {
      for (let ny = 1.8; ny <= 2.81; ny += 0.1) {
        let e = 0;
        for (const p of upper) {
          const a = Math.min(1, Math.abs(p[0] - mid) / uw), b = Math.min(1, (p[1] - feather) / (top - feather));
          e += (a ** nx + b ** ny - 1) ** 2;
        }
        if (e < best.e) best = { e, nx, ny };
      }
    }
    return {
      width: uw / length, welt: (half - uw) / length, mid: mid / length,
      sole: (feather - ground) / length, ground: (low - ground) / length, top: (top - ground) / length,
      nx: best.nx, ny: best.ny,
    };
  });
}

const models = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, measure(shoe(f))]));
const mean = (names, key, i) => names.reduce((s, n) => s + models[n][i][key], 0) / names.length;
/** [t, value] pairs, the value scaled so that its largest is `unit` (or left alone). */
const profile = (values, unit) => {
  const k = unit ? unit / Math.max(...values) : 1;
  return values.map((v, i) => [T[i], Math.round(v * k * 1000) / 1000]);
};
/** Three neighbours averaged: the raw models have a low polygon count. */
const soft = (values) => values.map((v, i) => (values[Math.max(0, i - 1)] + 2 * v + values[Math.min(values.length - 1, i + 1)]) / 4);
const series = (names, key) => soft(T.map((_, i) => mean(names, key, i)));

const all = ["lace", "brogue", "boot"], low = ["lace", "brogue"];
const widest = series(all, "width");
// The middle line of the sole, from the line that joins heel and toe: the curve that makes a left shoe.
const mids = series(all, "mid"), bend = mids.map((m, i) => m - (mids[0] + ((mids.at(-1) - mids[0]) * (T[i] - T[0])) / (T.at(-1) - T[0])));
const reach = Math.max(...bend.map(Math.abs)) || 1;
const tables = {
  /** Half-width of the upper in plan, 1 at the ball: the toe shape. */
  PLAN: profile(widest, 1),
  /** The middle line's bend, 1 where it is largest; positive is toward the outer side. */
  BEND: profile(bend.map((b) => b / reach)),
  /** Height of the vamp above the welt, 1 at its highest: from the instep down over the toe. */
  VAMP: profile(series(all, "top").map((t, i) => t - series(all, "sole")[i]), 1),
  /** Height of a low shoe's collar and tongue above the ground, 1 at its highest. */
  TOPLINE: profile(series(low, "top"), 1),
  /** Cross section: |x / w| ^ NX + (y / h) ^ NY = 1. */
  NX: profile(series(all, "nx")),
  NY: profile(series(all, "ny")),
};
// The heel's front face stands where the underside of a lace-up jumps up from the heel to the waist.
const jump = T.findIndex((t, i) => i > 0 && t < 0.45 && models.lace[i].ground > models.lace[i - 1].ground + 0.015);
if (jump < 0) throw new Error("no heel breast found");
const breast = Math.round(((T[jump - 1] + T[jump]) / 2) * 1000) / 1000;
const welt = mean(low, "welt", 9) * 0.29;

const rows = Object.entries(tables).map(([name, t]) => `export const ${name}: readonly (readonly [number, number])[] = [\n  ${t.map((p) => `[${p.join(", ")}]`).join(", ")},\n];`);
const out = `// Written by scripts/build-shoes.mjs; do not edit by hand. A compact shoe last: a few normalised curves
// from heel (0) to toe (1), measured from CC0 reference shoes. No reference geometry is copied.
// Sources, all released as CC0: MakeHuman system assets "shoes01" and "shoes03" (Data Collection AB,
// Joel Palmius, Jonas Hauquier), and "Boots_Ankle_Male" by MRT (MakeHuman asset pack "shoes01").
${rows.join("\n")}
/** Where the heel block ends, and how far the welt stands out on a 29 cm shoe, in metres. */
export const HEEL_BREAST = ${breast};
export const WELT = ${Math.round(Math.min(0.006, Math.max(0.0025, welt)) * 1e4) / 1e4};
`;
writeFileSync(new URL("../web/src/scene/templates/shoe-last.ts", import.meta.url), out);
console.log(out);
