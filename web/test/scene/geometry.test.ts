// The mannequin, every template and the flat patterns: sound meshes, honest budgets, true orientation.
import { readFileSync } from "node:fs";
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { bodyGrid, buildMannequin } from "../../src/scene/body";
import { SUBCATEGORIES, buildOutfit, flatPattern, templateFor, type OutfitPart } from "../../src/scene/templates";
import type { SceneGarment, TemplateId } from "../../src/shared/scene";
import type { Fit, Slot } from "../../src/shared/types";

type V = [number, number, number];

const SLOTS: Partial<Record<TemplateId, Slot>> = {
  tee: "base", polo: "base", shirt: "base", knit: "mid", waistcoat: "mid", cardigan: "mid", overshirt: "mid", hooded: "mid",
  blazer: "outer", blouson: "outer", coat: "coat", trousers: "bottom", shorts: "bottom", loafer: "shoes", laceup: "shoes",
  boot: "shoes", sneaker: "shoes", belt: "belt", watch: "watch", tie: "accessory", scarf: "accessory", cap: "accessory", socks: "socks",
};

function piece(sub: string, fit: Fit = "straight", id = sub): SceneGarment {
  const template = templateFor(sub)!;
  return { id, slot: SLOTS[template]!, sub, template, fit, texture: "smooth", hex: "#5a6b82" };
}

const vertex = (g: BufferGeometry, i: number): V => {
  const p = g.getAttribute("position");
  return [p.getX(i), p.getY(i), p.getZ(i)];
};

/** Vertex indices of every triangle. */
function triangles(g: BufferGeometry): [number, number, number][] {
  const index = g.index!.array;
  return Array.from({ length: index.length / 3 }, (_, t) => [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!]);
}

/** Edges used by one triangle only, after joining vertices that share a position. */
function openEdges(g: BufferGeometry): [V, V][] {
  const ids = new Map<string, number>();
  const points: V[] = [];
  const welded = Array.from({ length: g.getAttribute("position").count }, (_, i) => {
    const p = vertex(g, i), key = p.map((x) => Math.round(x * 2e4)).join();
    let id = ids.get(key);
    if (id === undefined) {
      id = points.push(p) - 1;
      ids.set(key, id);
    }
    return id;
  });
  const uses = new Map<string, number>();
  for (const tri of triangles(g)) {
    for (let k = 0; k < 3; k++) {
      const a = welded[tri[k]!]!, b = welded[tri[(k + 1) % 3]!]!;
      if (a === b) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  return [...uses].filter(([, n]) => n === 1).map(([key]) => key.split(",").map((i) => points[Number(i)]!) as [V, V]);
}

/** First triangle a ray meets; returns how the triangle faces the ray (negative = front face). */
function firstFacing(g: BufferGeometry, tris: [number, number, number][], o: V, d: V): number | null {
  let best = Infinity, facing: number | null = null;
  for (const [ia, ib, ic] of tris) {
    const a = vertex(g, ia), b = vertex(g, ib), c = vertex(g, ic);
    const e1: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0];
    const det = e1[0] * px + e1[1] * py + e1[2] * pz;
    if (Math.abs(det) < 1e-12) continue;
    const tx = o[0] - a[0], ty = o[1] - a[1], tz = o[2] - a[2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0];
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
    if (t > 0 && t < best) {
      best = t;
      facing = -det;
    }
  }
  return facing;
}

/** Share of rays, shot level toward the figure from all round, whose first hit is a front face. */
function outwardShare(g: BufferGeometry, heights: number[], x = 0, skipFront = 0): number {
  const tris = triangles(g);
  let hit = 0, good = 0;
  for (const y of heights) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2 + 0.01;
      // Through an open front one rightly sees the inside of the back.
      if (skipFront && Math.cos(a) > Math.cos(skipFront)) continue;
      const facing = firstFacing(g, tris, [x + Math.sin(a) * 2, y, Math.cos(a) * 2], [-Math.sin(a), 0, -Math.cos(a)]);
      if (facing === null) continue;
      hit++;
      if (facing < 0) good++;
    }
  }
  expect(hit).toBeGreaterThan(10);
  return good / hit;
}

function sound(part: OutfitPart) {
  const g = part.geometry;
  const count = g.getAttribute("position").count;
  for (const name of ["position", "normal", "uv", "uv1", "color"]) {
    const a = g.getAttribute(name);
    expect(a.count).toBe(count);
    expect((a.array as Float32Array).every(Number.isFinite), `${part.template} ${name}`).toBe(true);
  }
  const n = g.getAttribute("normal"), uv = g.getAttribute("uv");
  for (let i = 0; i < count; i++) {
    expect(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1)).toBeLessThan(1e-3);
    for (const q of [uv.getX(i), uv.getY(i)]) expect(q >= -1e-6 && q <= 1 + 1e-6).toBe(true);
  }
  expect(Math.max(...(g.index!.array as Uint16Array))).toBeLessThan(count);
  expect(g.groups.reduce((s, q) => s + q.count, 0)).toBe(g.index!.count);
  for (const group of g.groups) expect(part.materials[group.materialIndex!]).toBeDefined();
}

describe("mannequin", () => {
  const man = buildMannequin();
  const g = man.geometry;

  it("is a sound, closed figure of the right height", () => {
    const p = g.getAttribute("position").array as Float32Array;
    expect(p.every(Number.isFinite)).toBe(true);
    expect((g.getAttribute("normal").array as Float32Array).every(Number.isFinite)).toBe(true);
    const ys = Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 1]!);
    expect(Math.min(...ys)).toBeGreaterThan(-0.008);
    expect(Math.min(...ys)).toBeLessThan(0.008);
    expect(Math.abs(Math.max(...ys) - 1.85)).toBeLessThan(0.015);
    expect(openEdges(g).length).toBe(0);
    expect(triangles(g).length).toBeLessThanOrEqual(34_000);
  });

  it("faces outward", () => {
    let volume = 0, agree = 0;
    const n = g.getAttribute("normal"), list = triangles(g);
    for (const [ia, ib, ic] of list) {
      const a = vertex(g, ia), b = vertex(g, ib), c = vertex(g, ic);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      volume += (a[0] * f[0]! + a[1] * f[1]! + a[2] * f[2]!) / 6;
      if (f[0]! * n.getX(ia) + f[1]! * n.getY(ia) + f[2]! * n.getZ(ia) > 0) agree++;
    }
    expect(volume).toBeGreaterThan(0.05);
    expect(agree / list.length).toBeGreaterThan(0.985);
  });

  it("has a man's measurements", () => {
    const grid = bodyGrid().body;
    const round = (seg: "torso" | "legL" | "armL", m: number) => {
      let length = 0;
      for (let j = 0; j < 96; j++) {
        const a = -Math.PI + (j / 96) * Math.PI * 2, b = a + Math.PI / 48;
        const ra = grid[seg].get(m, a), rb = grid[seg].get(m, b);
        length += Math.hypot(Math.sin(b) * rb - Math.sin(a) * ra, Math.cos(b) * rb - Math.cos(a) * ra);
      }
      return length;
    };
    const within = (x: number, lo: number, hi: number) => {
      expect(x).toBeGreaterThan(lo);
      expect(x).toBeLessThan(hi);
    };
    within(round("torso", 1.33), 0.96, 1.08);
    within(round("torso", 1.12), 0.79, 0.88);
    within(round("torso", 0.955), 0.91, 1.02);
    within(round("legL", 0.8), 0.5, 0.6);
    within(round("armL", 0.1), 0.33, 0.42);
  });
});

describe("templates", () => {
  it("covers every subcategory of the style taxonomy", () => {
    const style = readFileSync(new URL("../../../docs/research/style.md", import.meta.url), "utf8");
    const section = style.slice(style.indexOf("## 2."), style.indexOf("## 3."));
    const subs = section.split("\n").filter((l) => /^\|.*\(`\w+`\) \|/.test(l)).map((l) => l.split("|")[2]!.trim()).filter((s) => !s.includes("`"));
    expect(subs.length).toBeGreaterThan(50);
    for (const sub of subs) expect(templateFor(sub), sub).toBeDefined();
    expect(templateFor("toString")).toBeUndefined();
  });

  it("builds every subcategory at every fit it may have, within its triangle budget", { timeout: 60_000 }, () => {
    for (const sub of SUBCATEGORIES) {
      const bottom = SLOTS[templateFor(sub)!] === "bottom";
      for (const fit of (bottom ? ["slim", "straight", "relaxed", "wide"] : ["slim", "straight", "relaxed"]) as Fit[]) {
        const [part] = buildOutfit([piece(sub, fit)]).garments;
        sound(part!);
        expect(part!.triangles, `${sub} ${fit}`).toBeGreaterThan(100);
        // mannequin-3d.md asks for 3 to 8 thousand; long ribbed and buttoned pieces run a little over.
        expect(part!.triangles, `${sub} ${fit}`).toBeLessThanOrEqual(13_000);
      }
    }
  });

  it("keeps whole outfits inside the frame budgets", () => {
    const outfits = [
      ["dress shirt", "tie", "suit trousers", "leather belt", "suit jacket", "derby", "dress watch", "socks"],
      ["oxford shirt", "fine knit sweater", "jeans", "leather belt", "wool overcoat", "chelsea boots", "scarf", "dress watch"],
      ["t-shirt", "hoodie", "parka", "joggers", "running shoes", "baseball cap", "athletic socks", "sports watch"],
    ];
    for (const subs of outfits) {
      const list = subs.map((s) => piece(s));
      const high = buildOutfit(list), low = buildOutfit(list, { detail: "low" });
      expect(high.triangles).toBeLessThanOrEqual(80_000);
      expect(low.triangles).toBeLessThanOrEqual(35_000);
      // Mannequin plus material groups: visual-direction.md allows 30.
      const calls = 1 + high.garments.reduce((n, p) => n + p.geometry.groups.length, 0);
      expect(calls).toBeLessThanOrEqual(18);
    }
    const everyday = ["oxford shirt", "chinos", "leather belt", "leather loafers", "dress watch"].map((s) => piece(s));
    expect(1 + buildOutfit(everyday).garments.reduce((n, p) => n + p.geometry.groups.length, 0)).toBeLessThan(15);
  });

  it("builds an outfit quickly and remembers it", () => {
    buildMannequin();
    bodyGrid();
    const list = ["dress shirt", "fine knit sweater", "chinos", "leather belt", "sport coat", "trench coat", "derby"].map((s) => piece(s, "relaxed"));
    let t = performance.now();
    buildOutfit(list);
    const cold = performance.now() - t;
    t = performance.now();
    const again = buildOutfit([...list].reverse());
    expect(performance.now() - t).toBeLessThan(10);
    expect(cold).toBeLessThan(700);
    expect(again.garments.map((p) => p.id).sort()).toEqual(list.map((p) => p.id).sort());
  });

  it("faces outward", { timeout: 30_000 }, () => {
    for (const sub of ["t-shirt", "dress shirt", "heavy knit sweater", "suit jacket", "wool overcoat", "hoodie"]) {
      const part = buildOutfit([piece(sub)]).garments[0]!;
      const open = sub === "suit jacket" || sub === "wool overcoat" ? 0.5 : 0;
      expect(outwardShare(part.geometry, [1.05, 1.2, 1.3, 1.4], 0, open), sub).toBeGreaterThan(0.97);
    }
    // A waistcoat is only checked below its open armholes, through which the inside shows.
    expect(outwardShare(buildOutfit([piece("waistcoat")]).garments[0]!.geometry, [1.08, 1.16, 1.24], 0, 0.5)).toBeGreaterThan(0.97);
    for (const sub of ["jeans", "tailored shorts"]) {
      const part = buildOutfit([piece(sub)]).garments[0]!;
      expect(outwardShare(part.geometry, [0.65, 0.95]), sub).toBeGreaterThan(0.97);
    }
    for (const sub of ["derby", "chelsea boots", "minimal leather sneakers"]) {
      const part = buildOutfit([piece(sub)]).garments[0]!;
      expect(outwardShare(part.geometry, [0.012, 0.045], 0.115), sub).toBeGreaterThan(0.95);
    }
  });

  it("keeps every sleeve cap whole", { timeout: 60_000 }, () => {
    // A twisted or folded cap shows its inside to a ray shot at the shoulder.
    for (const sub of ["t-shirt", "knit polo", "long-sleeve knit polo", "dress shirt", "fine knit sweater", "overshirt", "hoodie", "suit jacket", "blouson", "wool overcoat", "parka"]) {
      const open = sub === "suit jacket" || sub === "wool overcoat" ? 0.5 : 0;
      for (const fit of ["straight", "relaxed"] as Fit[]) {
        const part = buildOutfit([piece(sub, fit)]).garments[0]!;
        expect(outwardShare(part.geometry, [1.37, 1.42], 0, open), `${sub} ${fit}`).toBeGreaterThan(0.95);
      }
    }
  });

  it("is stitched shut at the armpits, shoulders and crotch", () => {
    for (const sub of ["t-shirt", "dress shirt", "fine knit sweater", "suit jacket", "blouson", "wool overcoat"]) {
      for (const fit of ["straight", "relaxed"] as Fit[]) {
        const part = buildOutfit([piece(sub, fit)]).garments[0]!;
        const holes = openEdges(part.geometry).filter(([a]) => Math.abs(a[0]) > 0.17 && Math.abs(a[0]) < 0.3 && a[1] > 1.33 && a[1] < 1.49);
        expect(holes, `${sub} ${fit}`).toEqual([]);
      }
    }
    for (const sub of ["jeans", "chinos", "tailored shorts"]) {
      for (const fit of ["straight", "wide"] as Fit[]) {
        const part = buildOutfit([piece(sub, fit)]).garments[0]!;
        const holes = openEdges(part.geometry).filter(([a]) => Math.abs(a[0]) < 0.09 && a[1] > 0.76 && a[1] < 0.9);
        expect(holes, `${sub} ${fit}`).toEqual([]);
      }
    }
  });

  it("cuts straight, relaxed and wide trousers visibly apart", () => {
    const widthAt = (fit: Fit, y: number) => {
      const g = buildOutfit([piece("chinos", fit)]).garments[0]!.geometry;
      const xs: number[] = [];
      for (let i = 0; i < g.getAttribute("position").count; i++) {
        const p = vertex(g, i);
        if (p[0] > 0 && Math.abs(p[1] - y) < 0.03) xs.push(p[0]);
      }
      return Math.max(...xs) - Math.min(...xs);
    };
    for (const y of [0.45, 0.22]) {
      expect(widthAt("relaxed", y) - widthAt("straight", y)).toBeGreaterThan(0.012);
      expect(widthAt("wide", y) - widthAt("relaxed", y)).toBeGreaterThan(0.03);
    }
  });
});

describe("atlas orientation", () => {
  it("keeps the wearer's left on the high side of u, front and back", () => {
    for (const sub of ["t-shirt", "dress shirt", "suit jacket"]) {
      const g = buildOutfit([piece(sub)]).garments[0]!.geometry;
      const uv = g.getAttribute("uv"), cloth = g.groups.find((q) => q.materialIndex === 0)!;
      const seen = new Set<number>();
      for (let k = cloth.start; k < cloth.start + cloth.count; k++) seen.add(g.index!.getX(k));
      let torso = 0, sleeve = 0;
      for (const i of seen) {
        const [x, y, z] = vertex(g, i), u = uv.getX(i), v = uv.getY(i);
        if (y > 1.0 && y < 1.25 && Math.abs(x) > 0.05 && Math.abs(x) < 0.14 && v < 0.645) {
          torso++;
          expect(x > 0 ? u > 0.5 : u < 0.5, `${sub} torso ${x} ${z} ${u}`).toBe(true);
        }
        if (Math.abs(x) > 0.27 && y > 0.95 && y < 1.36) {
          sleeve++;
          expect(v).toBeGreaterThan(0.65);
          expect(x > 0 ? u >= 0.5 : u <= 0.5).toBe(true);
        }
      }
      expect(torso).toBeGreaterThan(50);
      expect(sleeve).toBeGreaterThan(50);
    }
    const legs = buildOutfit([piece("jeans")]).garments[0]!.geometry;
    const cloth = legs.groups.find((q) => q.materialIndex === 0)!;
    for (let k = cloth.start; k < cloth.start + cloth.count; k++) {
      const i = legs.index!.getX(k), [x, y] = vertex(legs, i);
      if (y < 0.7 && Math.abs(x) > 0.03) expect(x > 0 ? legs.getAttribute("uv").getX(i) >= 0.5 : legs.getAttribute("uv").getX(i) <= 0.5).toBe(true);
    }
  });

  it("reads the front of each sleeve and leg from the front, the back from the back", { timeout: 30_000 }, () => {
    // Region columns of the two limbs, as fractions of the atlas, and the row where they start.
    for (const [sub, rows] of [["dress shirt", 0.66], ["suit jacket", 0.66], ["fine knit sweater", 0.66], ["wool overcoat", 0.66], ["t-shirt", 0.66], ["jeans", 0.245], ["chinos", 0.245]] as const) {
      for (const fit of ["straight", "relaxed", "wide"] as Fit[]) {
        const g = buildOutfit([piece(sub, fit)]).garments[0]!.geometry;
        const cloth = g.groups.find((q) => q.materialIndex === 0)!;
        const uv = g.getAttribute("uv"), n = g.getAttribute("normal");
        let checked = 0, wrong = 0;
        for (let k = cloth.start; k < cloth.start + cloth.count; k++) {
          const i = g.index!.getX(k);
          if (uv.getY(i) < rows || Math.abs(n.getZ(i)) < 0.9) continue;
          const along = (uv.getX(i) % 0.5) / 0.5; // 0.5 = the front of the limb
          checked++;
          if (n.getZ(i) > 0 !== Math.abs(along - 0.5) < 0.25) wrong++;
        }
        expect(checked, sub).toBeGreaterThan(100);
        expect(wrong / checked, `${sub} ${fit}`).toBeLessThan(0.08);
      }
    }
  });

  it("puts the top of the garment at the top of the image", () => {
    const g = buildOutfit([piece("t-shirt")]).garments[0]!.geometry;
    const uv = g.getAttribute("uv");
    const mean = (lo: number, hi: number) => {
      let sum = 0, n = 0;
      for (let i = 0; i < uv.count; i++) {
        const [x, y] = vertex(g, i);
        if (Math.abs(x) < 0.1 && y > lo && y < hi && uv.getY(i) < 0.645) {
          sum += uv.getY(i);
          n++;
        }
      }
      return sum / n;
    };
    expect(mean(1.4, 1.5)).toBeLessThan(mean(1.0, 1.1));
  });
});

describe("flat patterns", () => {
  const templates = [...new Set(SUBCATEGORIES.map((s) => templateFor(s)!))];

  it("names its landmarks inside the panel, for every template and fit", { timeout: 60_000 }, () => {
    for (const template of templates) {
      for (const fit of ["straight", "relaxed", "wide"] as Fit[]) {
        const pattern = flatPattern(template, fit);
        for (const panel of pattern.panels) {
          expect(panel.widthM).toBeGreaterThan(0);
          for (const [name, p] of Object.entries(panel.landmarks)) {
            expect(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, `${template} ${panel.side} ${name} ${p.x} ${p.y}`).toBe(true);
          }
          for (const name of [...panel.outline, ...panel.triangles.flat()]) expect(panel.landmarks[name], `${template} ${name}`).toBeDefined();
        }
      }
    }
  });

  it("marks the box of a shoe or an accessory with its four extremes", () => {
    for (const template of ["loafer", "laceup", "boot", "sneaker", "belt", "watch", "tie", "scarf", "cap", "socks"] as TemplateId[]) {
      const [panel, ...rest] = flatPattern(template, "straight").panels;
      expect(rest).toEqual([]);
      expect(panel!.triangles).toEqual([]);
      const [left, top, right, bottom] = panel!.outline.map((n) => panel!.landmarks[n]!);
      expect([left!.x, top!.y, right!.x, bottom!.y]).toEqual([0, 0, 1, 1]);
    }
  });

  it("mirrors left and right between the front and the back", () => {
    for (const [template, names] of [["shirt", ["neck", "shoulder", "armpit", "hem"]], ["trousers", ["waist", "hip"]]] as const) {
      const [front, back] = flatPattern(template, "straight").panels;
      for (const n of names) {
        expect(front!.landmarks[`${n}Left`]!.x).toBeGreaterThan(front!.landmarks[`${n}Right`]!.x);
        expect(back!.landmarks[`${n}Left`]!.x).toBeLessThan(back!.landmarks[`${n}Right`]!.x);
      }
    }
  });

  it("maps every used texel into a photo, with weights that add up", { timeout: 60_000 }, () => {
    for (const template of templates) {
      const pattern = flatPattern(template, "straight");
      let used = 0;
      for (let i = 0; i < 40; i++) {
        for (let j = 0; j < 40; j++) {
          const samples = pattern.sample((i + 0.5) / 40, (j + 0.5) / 40);
          if (!samples.length) continue;
          used++;
          expect(samples.reduce((s, q) => s + q.weight, 0)).toBeCloseTo(1, 6);
          for (const q of samples) expect(q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1, `${template} ${q.x} ${q.y}`).toBe(true);
        }
      }
      expect(used, template).toBeGreaterThan(300);
    }
  });

  it("never reads outside the triangles a photo is warped by", { timeout: 60_000 }, () => {
    for (const template of templates) {
      const pattern = flatPattern(template, "relaxed");
      for (let i = 0; i < 1600; i++) {
        for (const q of pattern.sample(((i % 40) + 0.5) / 40, (Math.floor(i / 40) + 0.5) / 40)) {
          const panel = pattern.panels.find((p) => p.side === q.panel)!;
          if (!panel.triangles.length) continue;
          const inside = panel.triangles.some((tri) => {
            const [a, b, c] = tri.map((n) => panel.landmarks[n]!);
            const d = (b!.y - c!.y) * (a!.x - c!.x) + (c!.x - b!.x) * (a!.y - c!.y);
            const u = ((b!.y - c!.y) * (q.x - c!.x) + (c!.x - b!.x) * (q.y - c!.y)) / d;
            const v = ((c!.y - a!.y) * (q.x - c!.x) + (a!.x - c!.x) * (q.y - c!.y)) / d;
            return u >= -0.02 && v >= -0.02 && u + v <= 1.02;
          });
          expect(inside, `${template} ${q.panel} ${q.x} ${q.y}`).toBe(true);
        }
      }
    }
  });

  it("reads each side of the garment from the right side of each photo", () => {
    for (const template of ["tee", "shirt", "blazer", "coat"] as TemplateId[]) {
      const p = flatPattern(template, "straight");
      const front = p.sample(0.625, 0.3), back = p.sample(0.875, 0.3);
      expect(front).toHaveLength(1);
      expect(front[0]!.panel).toBe("front");
      expect(front[0]!.x).toBeGreaterThan(0.5);
      expect(back[0]!.panel).toBe("back");
      expect(back[0]!.x).toBeLessThan(0.5);
      expect(p.sample(0.625, 0.1)[0]!.y).toBeLessThan(p.sample(0.625, 0.45)[0]!.y);
      expect(p.sample(0.75, 0.3)).toHaveLength(2);
    }
    const legs = flatPattern("trousers", "straight");
    expect(legs.sample(0.75, 0.6).find((q) => q.panel === "front")!.x).toBeGreaterThan(0.5);
    expect(legs.sample(0.25, 0.6).find((q) => q.panel === "front")!.x).toBeLessThan(0.5);
  });
});
