// How the upper parts sit, measured on the built mesh: lapels and buttons on the chest, no smeared fold at
// the armpit, a blouson zipped up to its collar, and a shirt collar that hugs the neck.
import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { bodyGrid, neckAt, segRay } from "../../src/scene/body";
import { buildOutfit, templateFor, type Outfit3D } from "../../src/scene/templates";
import type { SceneGarment, TemplateId } from "../../src/shared/scene";
import type { Fit, Slot } from "../../src/shared/types";

type V = [number, number, number];
type Tri = [V, V, V];

const SLOTS: Partial<Record<TemplateId, Slot>> = {
  shirt: "base", polo: "base", tee: "base", knit: "mid", blazer: "outer", blouson: "outer", coat: "coat", trousers: "bottom", tie: "accessory",
};

function piece(sub: string, fit: Fit = "straight"): SceneGarment {
  const template = templateFor(sub)!;
  return { id: sub, slot: SLOTS[template]!, sub, template, fit, texture: "smooth", hex: "#5a6b82" };
}

const dress = (...subs: string[]) => buildOutfit(subs.map((s) => piece(s)));
const garment = (outfit: Outfit3D, id: string) => outfit.garments.find((g) => g.id === id)!.geometry;

function tris(g: BufferGeometry, material?: number): Tri[] {
  const p = g.getAttribute("position"), index = g.index!.array;
  const groups = material === undefined ? [{ start: 0, count: index.length }] : g.groups.filter((q) => q.materialIndex === material);
  const out: Tri[] = [];
  for (const { start, count } of groups) {
    for (let t = start; t < start + count; t += 3) out.push([0, 1, 2].map((k) => {
      const i = index[t + k]!;
      return [p.getX(i), p.getY(i), p.getZ(i)];
    }) as Tri);
  }
  return out;
}

function distance(o: V, d: V, [a, b, c]: Tri): number | null {
  const e1: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0];
  const det = e1[0] * px + e1[1] * py + e1[2] * pz;
  if (Math.abs(det) < 1e-12) return null;
  const tx = o[0] - a[0], ty = o[1] - a[1], tz = o[2] - a[2];
  const u = (tx * px + ty * py + tz * pz) / det;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0];
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
  if (v < -1e-6 || u + v > 1 + 1e-6) return null;
  const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
  return t > 0 ? t : null;
}

const nearest = (o: V, d: V, list: Tri[]) => list.reduce((best, tri) => Math.min(best, distance(o, d, tri) ?? Infinity), Infinity);
const atHeight = (list: Tri[], y: number) => list.filter((t) => !(t[0][1] < y && t[1][1] < y && t[2][1] < y) && !(t[0][1] > y && t[1][1] > y && t[2][1] > y));

/** A ray toward the figure from `yaw` radians round it, `x` to the side of its middle at height `y`. */
const sight = (yaw: number, x: number, y: number): [V, V] => [
  [Math.sin(yaw) * 2 + Math.cos(yaw) * x, y, Math.cos(yaw) * 2 - Math.sin(yaw) * x],
  [-Math.sin(yaw), 0, -Math.cos(yaw)],
];

/** What a ray meets first: a garment's id, "body", or null. */
function first(meshes: [string, Tri[]][], o: V, d: V): string | null {
  let best = Infinity, who: string | null = null;
  for (const [id, list] of meshes) {
    const t = nearest(o, d, list);
    if (t < best) {
      best = t;
      who = id;
    }
  }
  return who;
}

const meshesOf = (outfit: Outfit3D, keep: (t: Tri) => boolean): [string, Tri[]][] =>
  [["body", tris(outfit.mannequin).filter(keep)], ...outfit.garments.map((g): [string, Tri[]] => [g.id, tris(g.geometry).filter(keep)])];

const TAILORED: [string, number][] = [["suit jacket", 1.145], ["sport coat", 1.145], ["wool overcoat", 1.16]];

describe("lapels", () => {
  it.each(TAILORED)("lie on the chest of a %s, one fold of cloth thick", { timeout: 30_000 }, (sub, from) => {
    const jacket = tris(garment(dress("dress shirt", sub, "chinos"), sub), 0).filter((t) => t.every((v) => Math.abs(v[0]) < 0.17 && v[2] > 0));
    let checked = 0, worst = 0, where = "";
    // Out from the body across both fronts: the turned facing inside the edge, the front, the lapel on it.
    for (let m = from; m <= 1.4; m += 0.008) {
      for (let th = -1.1; th <= 1.1; th += 0.04) {
        const { o, d } = segRay("torso", m, th);
        const skin = bodyGrid().body.torso.get(m, th);
        const hits = jacket.map((t) => distance(o, d, t)).filter((t): t is number => t !== null && t < skin + 0.13);
        if (hits.length < 2) continue;
        checked++;
        const stack = Math.max(...hits) - Math.min(...hits);
        if (stack > worst) {
          worst = stack;
          where = `${m.toFixed(3)} ${th.toFixed(2)}`;
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
    // 4.6 mm of facing inside and one fold of at most 5 mm outside it.
    expect(worst, `${sub} ${where}`).toBeLessThan(0.01);
  });

  it.each(TAILORED)("and the buttons of a %s are sewn down on the cloth", { timeout: 30_000 }, (sub) => {
    const g = garment(dress("dress shirt", sub, "chinos"), sub);
    const cloth = tris(g, 0);
    const buttons = tris(g, 1).flat().filter((v) => Math.abs(v[0]) < 0.14 && v[1] < 1.3);
    expect(buttons.length).toBeGreaterThan(30);
    for (const v of buttons) {
      const out = Math.hypot(v[0], v[2]);
      const to: V = [-v[0] / out, 0, -v[2] / out];
      // How far the button's corner stands off the cloth under it, looking in from 2 cm further out.
      // A button is 3.4 mm thick and lies level, so a slope of the cloth adds a little.
      const gap = nearest([v[0] - to[0] * 0.02, v[1], v[2] - to[2] * 0.02], to, atHeight(cloth, v[1])) - 0.02;
      expect(gap, `${sub} ${v.map((x) => x.toFixed(3))}`).toBeLessThan(0.0055);
    }
  });
});

describe("armpit", () => {
  const worn: [string, string[]][] = [
    ["wool overcoat", ["oxford shirt", "fine knit sweater", "wool overcoat", "chinos"]],
    ["blouson", ["oxford shirt", "fine knit sweater", "blouson", "chinos"]],
    ["suit jacket", ["dress shirt", "suit jacket", "chinos"]],
  ];

  it.each(worn)("of a %s runs on without a pocket: the cloth is not smeared under the arm", { timeout: 30_000 }, (sub, subs) => {
    const g = garment(dress(...subs), sub);
    const p = g.getAttribute("position"), uv = g.getAttribute("uv"), fabric = g.getAttribute("uv1"), index = g.index!.array;
    const cloth = g.groups.find((q) => q.materialIndex === 0)!;
    let checked = 0, worst = 0;
    for (let t = cloth.start; t < cloth.start + cloth.count; t += 3) {
      const tri = [index[t]!, index[t + 1]!, index[t + 2]!];
      // Sleeve triangles under the arm: the sleeves lie in the lower part of the atlas.
      if (!tri.every((i) => uv.getY(i) > 0.652 && p.getY(i) > 1.2 && p.getY(i) < 1.34)) continue;
      checked++;
      for (let k = 0; k < 3; k++) {
        const a = tri[k]!, b = tri[(k + 1) % 3]!;
        const real = Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b));
        const woven = Math.hypot(fabric.getX(a) - fabric.getX(b), fabric.getY(a) - fabric.getY(b));
        worst = Math.max(worst, woven - 2.5 * real);
      }
    }
    expect(checked).toBeGreaterThan(20);
    // Metres of weave squeezed into next to nothing showed as a smooth pale patch of another stuff.
    expect(worst, sub).toBeLessThan(0.04);
  });

  it.each(worn)("of a %s shows neither body nor what is under it, from any side", { timeout: 60_000 }, (sub, subs) => {
    const meshes = meshesOf(dress(...subs), (t) => t.some((v) => v[1] > 1.2 && v[1] < 1.42));
    const rows = new Map<number, [string, Tri[]][]>();
    for (let y = 1.25; y <= 1.36; y += 0.012) rows.set(y, meshes.map(([id, list]) => [id, atHeight(list, y)]));
    let checked = 0;
    for (let turn = 0; turn < 12; turn++) {
      const yaw = (turn * Math.PI) / 6;
      for (const [y, row] of rows) {
        for (let x = -0.24; x <= 0.24; x += 0.008) {
          const [o, d] = sight(yaw, x, y);
          const garmentBehind = row.find(([id]) => id === sub)![1];
          const t = nearest(o, d, garmentBehind);
          if (t === Infinity) continue;
          // Through an open front one rightly sees what is worn under it: rays that pass through it.
          const cross = d[2] < -0.1 ? o[0] + (d[0] * (0.12 - o[2])) / d[2] : Infinity;
          const at: V = [o[0] + d[0] * t, y, o[2] + d[2] * t];
          if (Math.abs(cross) < 0.11 || (at[2] > 0.06 && Math.abs(at[0]) < 0.11)) continue;
          checked++;
          expect(first(row, o, d), `yaw ${turn * 30} x ${x.toFixed(3)} y ${y.toFixed(3)}`).toBe(sub);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe("blouson neck", () => {
  it.each(["straight", "relaxed"] as Fit[])("is zipped up to its collar, %s: what is under it shows in a narrow V, not a bib", { timeout: 30_000 }, (fit) => {
    const outfit = buildOutfit([piece("oxford shirt"), piece("fine knit sweater"), piece("blouson", fit), piece("chinos")]);
    const meshes = meshesOf(outfit, (t) => t.some((v) => v[1] > 1.44 && v[1] < 1.52 && v[2] > 0));
    for (let y = 1.465; y <= 1.5; y += 0.005) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      let showing = 0;
      for (let x = -0.08; x <= 0.08; x += 0.002) {
        const [o, d] = sight(0, x, y);
        const who = first(row, o, d);
        if (who !== null && who !== "blouson") showing += 0.002;
      }
      expect(showing, `at ${y.toFixed(3)}`).toBeLessThan(0.035);
    }
  });
});

/** How far the outermost and innermost cloth of a garment stand off the neck, looking out from its axis. */
function offNeck(cloth: Tri[], body: Tri[], y: number, psi: number): { near: number; far: number } | null {
  const o: V = [0, y, neckAt(y).z], d: V = [Math.sin(psi), 0, Math.cos(psi)];
  const skin = nearest(o, d, body);
  const hits = cloth.map((t) => distance(o, d, t)).filter((t): t is number => t !== null && t < skin + 0.06);
  return hits.length ? { near: Math.min(...hits) - skin, far: Math.max(...hits) - skin } : null;
}

describe("shirt collar", () => {
  it.each([["dress shirt", "tie"], ["oxford shirt"], ["knit polo"]])("of a %s hugs the neck, stand and leaf", { timeout: 30_000 }, (...subs) => {
    const outfit = dress(...subs, "chinos");
    const cloth = tris(garment(outfit, subs[0]!), 0), body = tris(outfit.mannequin);
    let checked = 0;
    // The sides and the back, above the shoulders, where the collar stands alone round the neck.
    for (const y of [1.586, 1.592, 1.6]) {
      for (let k = 6; k <= 18; k++) {
        const off = offNeck(atHeight(cloth, y), atHeight(body, y), y, (k * Math.PI) / 12);
        if (!off) continue;
        checked++;
        expect(off.near, `${y} ${k}`).toBeGreaterThan(0.001);
        expect(off.near, `${y} ${k}`).toBeLessThan(0.0115);
        expect(off.far, `${y} ${k}`).toBeLessThan(0.015);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("closes at centre front under a crew neck, with no notch of neck between the leaves", () => {
    const meshes = meshesOf(dress("oxford shirt", "fine knit sweater", "chinos"), (t) => t.some((v) => v[1] > 1.5 && v[2] > 0));
    for (let y = 1.546; y <= 1.558; y += 0.003) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      for (let x = -0.012; x <= 0.012; x += 0.002) expect(first(row, ...sight(0, x, y)), `${x.toFixed(3)} ${y.toFixed(3)}`).not.toBe("body");
    }
  });

  it.each(["suit jacket", "sport coat", "wool overcoat"])("keeps its whole shape under a %s, not cut into teeth", (outer) => {
    const subs = ["dress shirt", "tie", outer, "chinos"].map((s) => piece(s));
    const top = (cut: boolean) => tris(garment(buildOutfit(subs, { cut }), "dress shirt")).filter((t) => t.every((v) => v[1] > 1.5 && Math.abs(v[0]) < 0.09)).length;
    const whole = top(false);
    expect(whole).toBeGreaterThan(300);
    expect(top(true)).toBe(whole);
  });

  it("frames a tie's knot, which shows at the throat", () => {
    const meshes = meshesOf(dress("dress shirt", "tie", "chinos"), (t) => t.some((v) => v[1] > 1.48 && v[2] > 0));
    for (let y = 1.51; y <= 1.53; y += 0.004) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      for (let x = -0.006; x <= 0.006; x += 0.003) expect(first(row, ...sight(0, x, y)), `${x.toFixed(3)} ${y.toFixed(3)}`).toBe("tie");
    }
  });

  it("and the knot stays under a sweater", () => {
    const meshes = meshesOf(dress("dress shirt", "tie", "fine knit sweater", "chinos"), (t) => t.some((v) => v[1] > 1.47 && v[2] > 0));
    for (let y = 1.48; y <= 1.528; y += 0.004) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      for (let x = -0.015; x <= 0.015; x += 0.003) expect(first(row, ...sight(0, x, y)), `${x.toFixed(3)} ${y.toFixed(3)}`).not.toBe("tie");
    }
  });
});

describe("pocket flaps", () => {
  it.each([["suit jacket", 1.0], ["wool overcoat", 0.99]] as const)("of a %s keep their shade in one unbroken line", { timeout: 30_000 }, (sub, y) => {
    const g = garment(dress("dress shirt", sub, "chinos"), sub);
    const colour = g.getAttribute("color"), index = g.index!.array;
    const flap = tris(g);
    const { o } = segRay("torso", y - 0.0225, 0);
    for (const side of [1, -1]) {
      // Just under the flap's lower edge: what is outermost must be the shade, not cloth come through it.
      for (let th = 0.6; th <= 0.84; th += 0.01) {
        const { d } = segRay("torso", y - 0.0225, side * th);
        let far = 0, light = 1;
        flap.forEach((tri, i) => {
          const t = distance(o, d, tri);
          if (t !== null && t > far && t < 0.25) {
            far = t;
            light = (colour.getX(index[i * 3]!) + colour.getX(index[i * 3 + 1]!) + colour.getX(index[i * 3 + 2]!)) / 3;
          }
        });
        expect(light, `${sub} ${(side * th).toFixed(2)}`).toBeLessThan(0.7);
      }
    }
  });
});

/** A turned-down collar's own cloth: its weave is laid from 0 to 6 cm down from the stand, unlike the body's. */
function collarOf(g: BufferGeometry): Tri[] {
  const uv1 = g.getAttribute("uv1"), index = g.index!.array;
  const cloth = g.groups.find((q) => q.materialIndex === 0)!;
  const at: number[] = [];
  for (let t = cloth.start; t < cloth.start + cloth.count; t += 3) {
    if ([0, 1, 2].every((k) => uv1.getY(index[t + k]!) >= 0 && uv1.getY(index[t + k]!) <= 0.061)) at.push((t - cloth.start) / 3);
  }
  const all = tris(g, 0);
  return at.map((i) => all[i]!).filter((t) => t.every((v) => Math.abs(v[0]) < 0.14 && v[1] > 1.4));
}

/** How wide each collar point is, in degrees, seen from in front: the share of a small ring round it that is collar. */
function pointAngles(outfit: Outfit3D, id: string): number[] {
  const near = (t: Tri) => t.some((v) => v[1] > 1.4 && v[2] > 0);
  const collar = collarOf(garment(outfit, id)).filter(near);
  const meshes = meshesOf(outfit, near);
  /** Is the collar what is seen at (x, y) from in front? */
  const shows = (x: number, y: number) => {
    const [o, d] = sight(0, x, y);
    const t = nearest(o, d, collar);
    return t < Infinity && meshes.every(([, list]) => nearest(o, d, list) > t - 1e-4);
  };
  return [1, -1].map((side) => {
    let tip: [number, number] | null = null;
    for (const t of collar) for (const v of t) {
      if (v[0] * side > 0.015 && v[2] > 0.05 && (!tip || v[1] < tip[1])) tip = [v[0], v[1]];
    }
    let hit = 0;
    const rings = [0.006, 0.009, 0.012], n = 90;
    for (const r of rings) {
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        if (shows(tip![0] + r * Math.cos(a), tip![1] + r * Math.sin(a))) hit++;
      }
    }
    return (hit / (rings.length * n)) * 360;
  });
}

describe("collar points", () => {
  it.each(["straight", "relaxed"] as Fit[])("of a %s blouson are broad points, not needles", { timeout: 60_000 }, (fit) => {
    const outfit = buildOutfit([piece("oxford shirt"), piece("fine knit sweater"), piece("blouson", fit), piece("chinos")]);
    for (const angle of pointAngles(outfit, "blouson")) {
      expect(angle).toBeGreaterThan(58);
      expect(angle).toBeLessThan(95);
    }
  });

  it.each(["straight", "relaxed"] as Fit[])("and its %s zip reaches the neck of the knit: no tongue of it hangs between them", { timeout: 30_000 }, (fit) => {
    const outfit = buildOutfit([piece("oxford shirt"), piece("fine knit sweater"), piece("blouson", fit), piece("chinos")]);
    const meshes = meshesOf(outfit, (t) => t.some((v) => v[1] > 1.46 && v[1] < 1.54 && v[2] > 0));
    for (let y = 1.466; y <= 1.523; y += 0.003) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      for (let x = -0.03; x <= 0.03; x += 0.002) expect(first(row, ...sight(0, x, y)), `${x.toFixed(3)} ${y.toFixed(3)}`).toBe("blouson");
    }
  });

  it("of a shirt under a crew neck meet in front: the stand does not gape between them", { timeout: 30_000 }, () => {
    const outfit = dress("oxford shirt", "fine knit sweater", "chinos");
    const g = garment(outfit, "oxford shirt");
    // The stand is the upper three rows of the collar, at most 2.4 cm down the cloth; the leaf lies below.
    const uv1 = g.getAttribute("uv1"), index = g.index!.array;
    const all = tris(g);
    const stand = all.filter((t, i) => t.every((v) => v[1] > 1.5 && Math.abs(v[0]) < 0.05 && v[2] > 0)
      && [0, 1, 2].every((k) => uv1.getY(index[i * 3 + k]!) >= 0 && uv1.getY(index[i * 3 + k]!) <= 0.025));
    const meshes = meshesOf(outfit, (t) => t.some((v) => v[1] > 1.5 && v[2] > 0));
    for (let y = 1.548; y <= 1.556; y += 0.004) {
      const row = meshes.map(([id, list]): [string, Tri[]] => [id, atHeight(list, y)]);
      let gaping = 0;
      for (let x = -0.03; x <= 0.03; x += 0.001) {
        const [o, d] = sight(0, x, y);
        const near = Math.min(...row.map(([, list]) => nearest(o, d, list)));
        if (nearest(o, d, atHeight(stand, y)) <= near + 1e-6) gaping += 0.001;
      }
      expect(gaping, `at ${y.toFixed(3)}`).toBeLessThan(0.009);
    }
  });
});
