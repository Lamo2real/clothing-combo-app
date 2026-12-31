// The shoes: what the baker relies on (the photo's box), what trousers rely on, and what makes them read as shoes.
import { describe, expect, it } from "vitest";
import type { SceneGarment } from "../../src/shared/scene";
import { buildOutfit, flatPattern, templateFor, type OutfitPart } from "../../src/scene/templates";
import * as curves from "../../src/scene/templates/shoe-last";
import { HEEL_Z, TOE_Z, lastOf, upperAt } from "../../src/scene/templates/shoes";
import { shoeKind, type ShoeKind } from "../../src/scene/templates/styles";

const SUBS = ["leather loafers", "suede loafers", "derby", "oxford shoes", "chelsea boots", "suede chukka", "minimal leather sneakers", "running shoes"];
const KINDS = SUBS.map(shoeKind).filter((k, i, all) => all.indexOf(k) === i);
const LEATHER: ShoeKind[] = ["loafer", "derby", "oxford", "chelsea", "chukka"];
const T = Array.from({ length: 101 }, (_, i) => i / 100);

const piece = (sub: string): SceneGarment => ({
  id: sub, slot: "shoes", sub, template: templateFor(sub)!, fit: "straight", texture: "leather", hex: "#4a2f20",
});
const shoes = (sub: string, detail: "high" | "low" = "high"): OutfitPart => buildOutfit([piece(sub)], { detail }).garments[0]!;

/** [x, y, z] of every vertex a material group draws. */
function drawn(part: OutfitPart, material: number): [number, number, number][] {
  const p = part.geometry.getAttribute("position"), index = part.geometry.index!;
  return part.geometry.groups.filter((g) => g.materialIndex === material).flatMap((g) =>
    Array.from({ length: g.count }, (_, i) => {
      const v = index.getX(g.start + i);
      return [p.getX(v), p.getY(v), p.getZ(v)] as [number, number, number];
    }));
}

describe("the shoe last", () => {
  it("is a handful of numbers, heel to toe", () => {
    for (const curve of [curves.PLAN, curves.BEND, curves.VAMP, curves.TOPLINE, curves.NX, curves.NY]) {
      expect(curve.length).toBeLessThanOrEqual(24);
      for (const [i, [t, v]] of curve.entries()) {
        expect(t).toBeGreaterThan(i ? curve[i - 1]![0] : 0);
        expect(t).toBeLessThan(1);
        expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it.each(KINDS)("%s stays slim, inside the photo's box, with a toe narrower than the ball", (kind) => {
    const last = lastOf(kind);
    for (const t of T) {
      expect(last.w(t)).toBeGreaterThan(0);
      expect(last.w(t)).toBeLessThanOrEqual(0.0505);
      // The flat pattern reads a photo up to 0.104 m: nothing of a low shoe may stand above it.
      expect(last.h(t)).toBeLessThan(0.104);
      expect(last.h(t)).toBeGreaterThan(last.sole(t));
      expect(last.ground(t)).toBeGreaterThanOrEqual(0);
      expect(last.ground(t)).toBeLessThanOrEqual(last.sole(t) + 1e-9);
    }
    expect(last.w(0.93)).toBeLessThan(last.w(0.66) * 0.75);
    // Room for the mannequin's ankle inside the mouth.
    expect(last.w(0.2)).toBeGreaterThan(last.opening.rx);
  });

  it.each(LEATHER)("%s has a heel of its own, a lifted waist and a ball on the floor", (kind) => {
    const last = lastOf(kind);
    expect(last.heel).toBeGreaterThan(0.2);
    expect(last.heel).toBeLessThan(0.35);
    expect(last.welt).toBeGreaterThan(0.002);
    expect(last.ground(0.1)).toBeGreaterThan(0.012);
    expect(last.ground(0.38)).toBeGreaterThan(0.005);
    expect(last.ground(0.65)).toBeLessThan(0.001);
  });

  it("gives sneakers a flat cup sole and no heel block", () => {
    for (const kind of ["sneaker", "runner"] as const) {
      expect(lastOf(kind).heel).toBe(0);
      expect(lastOf(kind).ground(0.4)).toBeLessThan(0.001);
    }
  });

  it("keeps the atlas layout: outer side, top, inner side, heel to toe", () => {
    for (const kind of KINDS) {
      const last = lastOf(kind);
      for (const t of [0.1, 0.5, 0.9]) {
        const [outer, top, inner] = [0, Math.PI / 2, Math.PI].map((psi) => upperAt(last, t, psi));
        expect(outer![0]).toBeGreaterThan(top![0]);
        expect(inner![0]).toBeLessThan(top![0]);
        expect(outer![1]).toBeCloseTo(last.sole(t));
        expect(top![1]).toBeCloseTo(last.h(t));
        expect(top![2]).toBeCloseTo(HEEL_Z + (TOE_Z - HEEL_Z) * t);
      }
    }
  });

  it("maps a side photo by height onto the new shape", () => {
    for (const sub of SUBS) {
      const flat = flatPattern(templateFor(sub)!, "straight", { sub });
      const [s] = flat.sample(0.5, 0.5);
      const y = upperAt(lastOf(shoeKind(sub)), 0.5, Math.PI / 2)[1];
      expect(s!.x).toBeCloseTo(0.5);
      expect(s!.y).toBeCloseTo(1 - y / 0.104);
    }
  });
});

describe("the shoes as built", () => {
  it.each(SUBS)("%s stand on the floor and keep to their triangle budget", (sub) => {
    const high = shoes(sub), low = shoes(sub, "low");
    // Before the new last: 6,420 to 7,460 a pair on high, 3,820 to 4,916 on low.
    expect(high.triangles).toBeLessThanOrEqual(8_200);
    expect(low.triangles).toBeLessThanOrEqual(5_600);
    const all = [0, 1, 2].flatMap((m) => drawn(high, m));
    expect(all.every((p) => p.every(Number.isFinite))).toBe(true);
    expect(Math.min(...all.map((p) => p[1]))).toBeGreaterThan(-0.001);
  });

  it("have eyelets where they lace, and none on loafers or chelseas", () => {
    for (const sub of ["derby", "oxford shoes", "minimal leather sneakers", "running shoes", "suede chukka"]) {
      expect(drawn(shoes(sub), 2).length, sub).toBeGreaterThan(0);
    }
    for (const sub of ["leather loafers", "suede loafers", "chelsea boots"]) expect(drawn(shoes(sub), 2), sub).toEqual([]);
  });

  it("bring the ankle up to the same height as before", () => {
    for (const sub of SUBS) {
      const detail = drawn(shoes(sub), 1);
      expect(Math.max(...detail.map((p) => p[1])), sub).toBeGreaterThan(0.164);
    }
  });
});
