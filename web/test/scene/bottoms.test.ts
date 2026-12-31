// Long trousers as they are seen: one clean line down from the seat, and a hem cut to the shoe.
import { describe, expect, it } from "vitest";
import type { SceneGarment } from "../../src/shared/scene";
import type { Fit } from "../../src/shared/types";
import { buildOutfit, templateFor, type OutfitPart } from "../../src/scene/templates";

const piece = (sub: string, fit: Fit = "straight"): SceneGarment => ({
  id: sub, slot: templateFor(sub) === "trousers" ? "bottom" : "shoes", sub, template: templateFor(sub)!, fit, texture: "smooth", hex: "#2b3a55",
});

/** [x, y, z] of every vertex the cloth draws. */
function cloth(part: OutfitPart): [number, number, number][] {
  const p = part.geometry.getAttribute("position"), index = part.geometry.index!;
  const seen = new Set<number>();
  for (const g of part.geometry.groups.filter((x) => x.materialIndex === 0)) for (let i = 0; i < g.count; i++) seen.add(index.getX(g.start + i));
  return [...seen].map((v) => [p.getX(v), p.getY(v), p.getZ(v)]);
}

const SHOES = ["leather loafers", "derby", "suede chukka", "chelsea boots", "minimal leather sneakers"];

describe.each(["straight", "relaxed", "wide"] as Fit[])("%s trousers", (fit) => {
  it("fall from the seat in one line, never tucking in under it", () => {
    const all = cloth(buildOutfit([piece("chinos", fit)]).garments[0]!);
    const behind = (y: number) => -Math.min(...all.filter((p) => Math.abs(p[1] - y) < 0.02).map((p) => p[2]));
    const seat = behind(0.92);
    for (const y of [0.88, 0.84, 0.8, 0.76]) expect(behind(y), `${y}`).toBeGreaterThan(seat - 0.008);
  });

  it.each(SHOES)("rest on %s in front, clear of them, and leave the heel showing", { timeout: 30_000 }, (sub) => {
    const [a, b] = buildOutfit([piece("chinos", fit), piece(sub)]).garments;
    const [trousers, shoes] = a!.slot === "bottom" ? [a!, b!] : [b!, a!];
    const hem = cloth(trousers).filter((p) => p[0] > 0 && p[1] < 0.15);
    const low = (front: boolean) => Math.min(...hem.filter((p) => (front ? p[2] > 0.02 : p[2] < -0.06)).map((p) => p[1]));
    expect(low(false)).toBeGreaterThan(0.055);
    expect(low(true)).toBeGreaterThan(low(false));
    // No leather comes up through the edge of the cloth.
    const leather = cloth(shoes).filter((p) => p[0] > 0);
    for (const [x, y, z] of hem.filter((p) => p[2] > -0.02)) {
      const under = leather.filter((q) => Math.hypot(q[0] - x, q[2] - z) < 0.006 && q[1] < 0.12);
      for (const q of under) expect(q[1], `${x.toFixed(3)} ${z.toFixed(3)}`).toBeLessThan(y + 0.003);
    }
  });
});
