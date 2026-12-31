// The measured folds of cloth (folds.ts): small, gentle, periodic, and worn by the templates without
// drawing a top or a trouser leg tight.
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { foldAt, type FoldMap } from "../../src/scene/templates/folds";
import { legFold, legShape } from "../../src/scene/templates/bottoms";
import { legStyle, topStyle } from "../../src/scene/templates/styles";
import { armFold, armShape, torsoFold, torsoShape } from "../../src/scene/templates/tops";
import type { Fit, Texture } from "../../src/shared/types";

const MAPS: FoldMap[] = ["torsoSoft", "torsoKnit", "torsoTailored", "armSoft", "armKnit", "armTailored", "legSoft", "legTailored"];

/** Every fold of a map, over the whole figure's heights and angles. */
function sample(name: FoldMap): number[] {
  const out: number[] = [];
  for (let m = -0.05; m <= 1.6; m += 0.008) for (let th = -Math.PI; th < Math.PI; th += 0.1) out.push(foldAt(name, m, th));
  return out;
}

describe("fold maps", () => {
  it.each(MAPS)("%s holds folds of a few millimetres, never more than six", (name) => {
    const all = sample(name);
    const most = Math.max(...all.map(Math.abs));
    expect(most).toBeGreaterThan(0.0025);
    expect(most).toBeLessThanOrEqual(0.006);
    // Folds, not a change of cut: in and out about even.
    expect(Math.abs(all.reduce((a, b) => a + b, 0) / all.length)).toBeLessThan(0.0006);
  });

  it.each(MAPS)("%s closes round the back and dies away past the cloth it was measured on", (name) => {
    for (let m = 0.1; m <= 1.4; m += 0.05) expect(foldAt(name, m, -Math.PI)).toBeCloseTo(foldAt(name, m, Math.PI), 9);
    expect(foldAt(name, 2, 1)).toBe(0);
    expect(foldAt(name, -0.5, 1)).toBe(0);
  });

  it("is at most 60 kB compressed, code and data", () => {
    expect(gzipSync(readFileSync(new URL("../../src/scene/templates/folds.ts", import.meta.url))).length).toBeLessThan(60_000);
  });
});

const FITS: Fit[] = ["straight", "relaxed", "wide", "oversized"];
const CLOTHS: Texture[] = ["linen", "denim", "wool"];

describe("folded templates", () => {
  it.each(FITS)("leave a %s trouser leg no more than 8.5 mm inside its smooth cut, folds and flutes together", (fit) => {
    for (const [sub, texture] of CLOTHS.map((t) => [t === "denim" ? "jeans" : "chinos", t] as const)) {
      const st = legStyle({ template: "trousers", sub, fit, texture });
      const smooth = legShape(st, 1), folded = legShape(st, 1, legFold);
      // The designed break over the shoe, below 0.2 m, is its own thing.
      for (let m = 0.2; m <= 0.8; m += 0.01) {
        for (let th = -3; th <= 3; th += 0.1) expect(folded.get(m, th) - smooth.get(m, th), `${sub} ${m} ${th}`).toBeGreaterThan(-0.0085);
      }
    }
  });

  it.each(FITS)("and a %s top no more than 1 cm, body and sleeve", (fit) => {
    for (const texture of CLOTHS) {
      const st = topStyle({ template: "shirt", sub: "oxford shirt", fit, texture });
      for (const [smooth, folded, from, to] of [
        [torsoShape(st, { tucked: false }), torsoShape(st, { tucked: false }, torsoFold), 0.95, 1.4],
        [armShape(st, 1), armShape(st, 1, armFold), 0.15, 0.55],
      ] as const) {
        for (let m = from; m <= to; m += 0.01) {
          for (let th = -3; th <= 3; th += 0.1) expect(folded.get(m, th) - smooth.get(m, th), `${texture} ${m} ${th}`).toBeGreaterThan(-0.01);
        }
      }
    }
  });
});
