// Layering without clipping (mannequin-3d.md 5.5 and 5.13), over every sensible pair of layers: along the
// rays of the body grid, what is worn on top must be what lies on top.
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { SEGS, bodyGrid, segCoords, segRay, type Seg } from "../../src/scene/body";
import { buildOutfit, templateFor, type Outfit3D } from "../../src/scene/templates";
import type { SceneGarment, TemplateId } from "../../src/shared/scene";
import type { Fit, Slot } from "../../src/shared/types";

type V = [number, number, number];

const SLOTS: Partial<Record<TemplateId, Slot>> = {
  tee: "base", polo: "base", shirt: "base", knit: "mid", waistcoat: "mid", cardigan: "mid", overshirt: "mid", hooded: "mid",
  blazer: "outer", blouson: "outer", coat: "coat", trousers: "bottom", shorts: "bottom", loafer: "shoes", laceup: "shoes",
  boot: "shoes", sneaker: "shoes", belt: "belt", watch: "watch", tie: "accessory", scarf: "accessory", cap: "accessory", socks: "socks",
};

function piece(sub: string, fit: Fit = "straight"): SceneGarment {
  const template = templateFor(sub)!;
  return { id: sub, slot: SLOTS[template]!, sub, template, fit, texture: "smooth", hex: "#5a6b82" };
}

/** How far along a segment the check samples: clear of necklines, shoulders and the crotch. */
const SAMPLES: Record<Seg, { from: number; to: number; step: number; angles: number }> = {
  torso: { from: 0.62, to: 1.46, step: 0.028, angles: 28 },
  armL: { from: 0.17, to: 0.57, step: 0.036, angles: 12 },
  armR: { from: 0.17, to: 0.57, step: 0.036, angles: 12 },
  legL: { from: 0.09, to: 0.76, step: 0.037, angles: 14 },
  legR: { from: 0.09, to: 0.76, step: 0.037, angles: 14 },
};
const CELL_M = 0.03, CELLS_TH = 32;

const LEGWEAR = new Set<TemplateId>(["trousers", "shorts"]);
const SLEEVED = new Set<TemplateId>(["tee", "polo", "shirt", "knit", "cardigan", "overshirt", "hooded", "blazer", "blouson", "coat"]);

/**
 * Which segment a garment's triangle belongs to, told by its place in the atlas: sleeves and trouser legs
 * have their own regions. Needed at the armpit, where sleeve and body lie against each other.
 */
function atlasSegment(template: TemplateId, u: number, v: number): Seg | null {
  if (SLEEVED.has(template)) return v > 0.652 ? (u > 0.5 ? "armL" : "armR") : "torso";
  if (LEGWEAR.has(template)) return v > 0.24 ? (u > 0.5 ? "legL" : "legR") : "torso";
  return null;
}

/** Triangles of one mesh, filed by the segment they lie on and where on it. */
function file(g: BufferGeometry, template?: TemplateId) {
  const bins = new Map<string, V[][]>();
  const p = g.getAttribute("position"), index = g.index!.array;
  const uv = g.getAttribute("uv");
  const body = bodyGrid().body;
  for (let t = 0; t < index.length; t += 3) {
    const tri = [0, 1, 2].map((k) => {
      const i = index[t + k]!;
      return [p.getX(i), p.getY(i), p.getZ(i)] as V;
    });
    const mid = [0, 1, 2].map((c) => (tri[0]![c]! + tri[1]![c]! + tri[2]![c]!) / 3) as V;
    let seg: Seg = "torso", clear = Infinity;
    const known = template && atlasSegment(template,
      (uv.getX(index[t]!) + uv.getX(index[t + 1]!) + uv.getX(index[t + 2]!)) / 3,
      (uv.getY(index[t]!) + uv.getY(index[t + 1]!) + uv.getY(index[t + 2]!)) / 3);
    for (const s of known ? [] : SEGS) {
      const c = segCoords(s, mid);
      const over = c.r - body[s].get(c.m, c.th);
      if (over < clear && c.m >= body[s].lo && c.m <= body[s].hi) {
        clear = over;
        seg = s;
      }
    }
    if (known) seg = known;
    const coords = tri.map((v) => segCoords(seg, v));
    const ms = coords.map((c) => Math.floor(c.m / CELL_M));
    let js = coords.map((c) => Math.floor(((c.th + Math.PI) / (2 * Math.PI)) * CELLS_TH));
    if (Math.max(...js) - Math.min(...js) > CELLS_TH / 2) js = js.map((j) => (j < CELLS_TH / 2 ? j + CELLS_TH : j));
    for (let i = Math.min(...ms) - 1; i <= Math.max(...ms) + 1; i++) {
      for (let j = Math.min(...js) - 1; j <= Math.max(...js) + 1; j++) {
        const key = `${seg},${i},${((j % CELLS_TH) + CELLS_TH) % CELLS_TH}`;
        let list = bins.get(key);
        if (!list) bins.set(key, (list = []));
        list.push(tri);
      }
    }
  }
  return bins;
}

function distance(o: V, d: V, [a, b, c]: V[]): number | null {
  const e1: V = [b![0] - a![0], b![1] - a![1], b![2] - a![2]], e2: V = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
  const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0];
  const det = e1[0] * px + e1[1] * py + e1[2] * pz;
  if (Math.abs(det) < 1e-12) return null;
  const tx = o[0] - a![0], ty = o[1] - a![1], tz = o[2] - a![2];
  const u = (tx * px + ty * py + tz * pz) / det;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0];
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
  if (v < -1e-6 || u + v > 1 + 1e-6) return null;
  const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
  return t > 0 ? t : null;
}

/** The farthest hit of a segment ray, near the body. */
function reach(bins: ReturnType<typeof file>, seg: Seg, m: number, th: number): number | null {
  const { o, d } = segRay(seg, m, th);
  const skin = bodyGrid().body[seg].get(m, th);
  const key = `${seg},${Math.floor(m / CELL_M)},${Math.floor(((th + Math.PI) / (2 * Math.PI)) * CELLS_TH) % CELLS_TH}`;
  let far: number | null = null;
  for (const tri of bins.get(key) ?? []) {
    const t = distance(o, d, tri);
    if (t !== null && t < skin + 0.13 && t > skin - 0.012 && (far === null || t > far)) far = t;
  }
  return far;
}

function* samples() {
  for (const seg of SEGS) {
    const s = SAMPLES[seg];
    for (let m = s.from; m <= s.to; m += s.step) {
      for (let k = 0; k < s.angles; k++) yield { seg, code: SEGS.indexOf(seg), m, th: -Math.PI + (2 * Math.PI * (k + 0.37)) / s.angles };
    }
  }
}

/** Accessories that lie on a narrow part of the body and hide nothing. */
const SMALL = new Set<TemplateId>(["tie", "scarf", "watch", "cap"]);

/**
 * Share of covered samples where something from underneath comes through: with everything drawn (the
 * radii themselves) and as shipped, with hidden triangles left out (what the eye sees).
 */
function clipping(list: SceneGarment[]) {
  const whole = buildOutfit(list, { cut: false }), shipped = buildOutfit(list);
  const measure = (outfit: Outfit3D, withBody: boolean) => {
    const bins = outfit.garments.map((g) => file(g.geometry, g.template));
    const body = withBody ? file(outfit.mannequin) : null;
    let checked = 0;
    const bad: string[] = [];
    for (const { seg, code, m, th } of samples()) {
      let top = -1;
      outfit.garments.forEach((g, i) => {
        if (!SMALL.has(g.template) && g.covers(code, m, th)) top = i;
      });
      if (top < 0) continue;
      checked++;
      const outer = reach(bins[top]!, seg, m, th);
      // Nothing of the covering garment on this ray means the sample sits in an opening or a fold.
      if (outer === null) continue;
      for (let i = -1; i < top; i++) {
        const part = i < 0 ? body : bins[i]!;
        const inner = part && reach(part, seg, m, th);
        if (inner !== null && inner !== undefined && inner > outer - (withBody ? 0 : 0.0005)) {
          bad.push(`${i < 0 ? "body" : outfit.garments[i]!.id} through ${outfit.garments[top]!.id} at ${seg} ${m.toFixed(2)} ${th.toFixed(2)} by ${((inner - outer) * 1000).toFixed(1)} mm`);
        }
      }
    }
    return { checked, bad };
  };
  return { radii: measure(whole, false), shown: measure(shipped, true) };
}

const BASES = ["t-shirt", "long-sleeve knit polo", "dress shirt"];
const MIDS = ["fine knit sweater", "heavy knit sweater", "cardigan", "waistcoat", "overshirt", "hoodie"];
const OUTERS = ["suit jacket", "blouson"];
const COATS = ["wool overcoat", "trench coat", "mac", "parka"];
const BOTTOM = ["chinos", "leather belt", "derby"];

const combos: [string, Fit, string[]][] = [];
for (const base of BASES) for (const mid of MIDS) combos.push([`${base} + ${mid}`, "straight", [base, mid, ...BOTTOM]]);
for (const base of BASES) for (const outer of OUTERS) combos.push([`${base} + ${outer}`, "straight", [base, outer, ...BOTTOM, "socks"]]);
for (const mid of ["fine knit sweater", "waistcoat", "cardigan"]) combos.push([`shirt + ${mid} + jacket`, "straight", ["dress shirt", "tie", mid, "suit jacket", "suit trousers", "leather belt", "oxford shoes"]]);
for (const coat of COATS) {
  for (const under of [["dress shirt", "suit jacket"], ["long-sleeve knit polo", "heavy knit sweater"], ["t-shirt", "hoodie"]]) {
    combos.push([`${under.join(" + ")} + ${coat}`, "straight", [...under, coat, "jeans", "chelsea boots", "scarf"]]);
  }
}

describe("layering", () => {
  const check = (name: string, list: SceneGarment[]) => {
    const { radii, shown } = clipping(list);
    if (process.env.LAYER_REPORT) console.log(name, "radii", (radii.bad.length / radii.checked).toFixed(4), "shown", (shown.bad.length / shown.checked).toFixed(4), shown.bad.slice(0, 5).join("; "));
    expect(radii.checked, name).toBeGreaterThan(300);
    // A handful of samples land on creases where two facets of neighbouring layers cross.
    expect(radii.bad.length / radii.checked, `${name}\n${radii.bad.slice(0, 8).join("\n")}`).toBeLessThan(0.006);
    expect(shown.bad.length / shown.checked, `${name}\n${shown.bad.slice(0, 8).join("\n")}`).toBeLessThan(0.002);
  };

  it.each(combos)("%s", { timeout: 30_000 }, (name, fit, subs) => {
    check(name, subs.map((s) => piece(s, fit)));
  });

  it.each([["relaxed", "slim"], ["relaxed", "straight"], ["straight", "relaxed"]] as [Fit, Fit][])("%s underneath, %s on top", { timeout: 30_000 }, (under, over) => {
    check(`${under}/${over}`, [
      piece("oxford shirt", under), piece("fine knit sweater", under), piece("jeans", under), piece("leather belt"),
      piece("sport coat", over), piece("wool overcoat", over), piece("derby"),
    ]);
  });

  it.each(["jeans", "joggers", "tailored shorts"])("%s over every kind of shoe", { timeout: 30_000 }, (bottom) => {
    for (const fit of ["slim", "straight", "wide"] as Fit[]) {
      for (const shoe of ["leather loafers", "chelsea boots", "suede chukka", "running shoes"]) {
        check(`${bottom} ${fit} ${shoe}`, [piece("t-shirt"), piece(bottom, fit), piece(shoe), piece("socks")]);
      }
    }
  });
});

describe("covered layers", () => {
  it("draws nothing of a sweater, its buttons included, behind the shut front of a coat", () => {
    const outfit = buildOutfit(["knit polo", "cardigan", "wool overcoat", "chinos"].map((s) => piece(s)));
    for (const part of outfit.garments) {
      if (part.id !== "knit polo" && part.id !== "cardigan") continue;
      const p = part.geometry.getAttribute("position"), index = part.geometry.index!.array;
      // The front of the chest and stomach below the coat's top button, where the coat is closed.
      const seen = Array.from(index).filter((i) => Math.abs(p.getX(i)) < 0.05 && p.getZ(i) > 0.08 && p.getY(i) > 0.94 && p.getY(i) < 1.08);
      expect(seen, part.id).toEqual([]);
    }
  });
});

/** The garment a level ray from `a` radians round the figure meets first, at height y and x to its side. */
function seen(outfit: Outfit3D, a: number, x: number, y: number): string | null {
  const d: V = [-Math.sin(a), 0, -Math.cos(a)];
  const o: V = [Math.sin(a) * 2 + Math.cos(a) * x, y, Math.cos(a) * 2 - Math.sin(a) * x];
  let near = Infinity, id: string | null = null;
  for (const part of outfit.garments) {
    const p = part.geometry.getAttribute("position"), index = part.geometry.index!.array;
    for (let t = 0; t < index.length; t += 3) {
      const tri = [0, 1, 2].map((k) => [p.getX(index[t + k]!), p.getY(index[t + k]!), p.getZ(index[t + k]!)] as V);
      if (tri.every((v) => v[1] < y) || tri.every((v) => v[1] > y)) continue;
      const hit = distance(o, d, tri);
      if (hit !== null && hit < near) {
        near = hit;
        id = part.id;
      }
    }
  }
  return id;
}

describe("collar points under an outer layer", () => {
  it("do not show on the front of a zipped parka", () => {
    const outfit = buildOutfit([piece("t-shirt"), piece("overshirt", "relaxed"), piece("parka", "slim"), piece("chinos")]);
    let checked = 0;
    for (let y = 1.43; y <= 1.5; y += 0.008) {
      for (let x = -0.11; x <= 0.11; x += 0.008) {
        const first = seen(outfit, 0, x, y);
        if (first === null) continue;
        checked++;
        expect(first, `${x.toFixed(3)} ${y.toFixed(3)}`).toBe("parka");
      }
    }
    expect(checked).toBeGreaterThan(150);
  });

  it("do not come out through the shoulders of a trench coat over a blouson", () => {
    const outfit = buildOutfit([piece("long-sleeve knit polo"), piece("hoodie", "wide"), piece("blouson", "relaxed"), piece("trench coat", "oversized")]);
    for (const a of [0, Math.PI / 4, Math.PI / 2]) {
      for (let y = 1.44; y <= 1.5; y += 0.006) {
        for (const side of [1, -1]) {
          for (let x = 0.12; x <= 0.2; x += 0.006) expect(seen(outfit, a, side * x, y)).not.toBe("blouson");
        }
      }
    }
  });
});
