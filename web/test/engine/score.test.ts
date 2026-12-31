import { describe, expect, it } from "vitest";
import { evaluate } from "../../src/engine";
import { hexToOklch, nearestPalette } from "../../src/engine/color";
import { conditions, feature, lookAt, warmthBand } from "../../src/engine/look";
import { compatible, PALETTE } from "../../src/engine/palette";
import * as score from "../../src/engine/score";
import { subDefaults, TAXONOMY } from "../../src/engine/taxonomy";
import type { Garment } from "../../src/shared/types";
import { hexOf } from "./fixtures";
import { garment } from "./wardrobe";

let n = 0;
const piece = (sub: string, colour = "navy", extra: Partial<Garment> = {}) => garment(`s${n++}`, sub, colour, extra);
const look = (pieces: Garment[], tempC = 15, occasion: "everyday" | "work" = "everyday") =>
  lookAt(pieces.map(feature), conditions({ occasion, weather: { tempC, rain: false } }));
const pair = (a: Garment, b: Garment) => score.pairScore(feature(a), feature(b));
const entry = (name: string) => PALETTE.find((p) => p.name === name)!;

describe("colour", () => {
  it("converts to OKLCH as tabled in style.md", () => {
    const rust = hexToOklch(hexOf("rust"));
    expect(rust.L).toBeCloseTo(0.515, 3);
    expect(rust.C).toBeCloseTo(0.109, 3);
    expect(rust.h).toBeCloseTo(43, 0);
    expect(hexToOklch("#000000").L).toBe(0);
    expect(hexToOklch("#FFFFFF").L).toBeCloseTo(1, 4);
  });

  it("finds the nearest palette colour and says how far it is", () => {
    for (const p of PALETTE) expect(nearestPalette(p.hex)).toEqual({ entry: p, distance: 0 });
    expect(nearestPalette("#202B46").entry.name).toBe("navy");
    expect(nearestPalette("#1F4FD8").distance).toBeGreaterThan(0.1);
    expect(PALETTE).toHaveLength(24);
  });

  it("pairs colours either way round, except for black", () => {
    expect(compatible(entry("mid blue"), entry("stone"))).toBe(true);
    expect(compatible(entry("black"), entry("navy"))).toBe(false);
    expect(compatible(entry("navy"), entry("black"))).toBe(false);
    expect(compatible(entry("camel"), entry("black"))).toBe(true);
    expect(compatible(entry("olive"), entry("burgundy"))).toBe(false);
    for (const a of PALETTE) for (const b of PALETTE) expect(compatible(a, b)).toBe(compatible(b, a));
  });
});

describe("taxonomy", () => {
  it("has every subcategory once, with its defaults", () => {
    expect(TAXONOMY).toHaveLength(51);
    expect(new Set(TAXONOMY.map((t) => t.sub)).size).toBe(TAXONOMY.length);
    expect(subDefaults("oxford shoes")).toMatchObject({ slot: "shoes", formality: 5, warmth: 2, fits: [] });
    expect(subDefaults("chinos")?.fits).toContain("wide");
    expect(subDefaults("kilt")).toBeUndefined();
  });
});

describe("scoring components", () => {
  it("weights sum to 100", () => {
    expect(Object.values(score.WEIGHTS).reduce<number>((a, b) => a + b, 0)).toBe(100);
  });

  it("colour harmony follows the pair table", () => {
    const top = (colour: string, extra: Partial<Garment> = {}) => piece("oxford shirt", colour, extra);
    expect(pair(top("navy"), top("navy"))).toBe(0.8);
    expect(pair(top("navy"), top("midnight navy"))).toBe(0.7);
    expect(pair(top("navy"), top("navy", { texture: "linen" }))).toBe(1);
    expect(pair(top("navy", { setId: "s" }), top("navy", { setId: "s" }))).toBe(1);
    expect(pair(top("navy"), top("light blue"))).toBe(1);
    expect(pair(top("olive"), top("burgundy"))).toBe(0);
    expect(pair(top("black"), top("black"))).toBe(1);
    expect(pair(top("black"), top("white"))).toBe(1);
    expect(pair(top("black"), top("navy"))).toBe(0.85);
    expect(pair(top("black"), top("brown"))).toBe(0.5);
    expect(pair(top("navy"), top("brown"))).toBe(1);
    expect(pair(top("camel"), top("olive"))).toBe(0.35);
  });

  it("colour harmony ignores belt, socks and watch and flags clashing large pieces", () => {
    const l = look([piece("sport coat", "black"), piece("chinos", "brown"), piece("derby", "black")]);
    expect(score.harmony(l).largeClash).toBe(true);
    const small = look([piece("knit polo", "white"), piece("chinos"), piece("derby", "brown")]);
    const withSmall = look([...small.items.map((f) => piece(f.sub, f.palette.name)), piece("socks", "burgundy"), piece("leather belt", "black")]);
    expect(score.harmony(withSmall)).toEqual(score.harmony(small));
  });

  it("formality coherence", () => {
    const at = (a: number, b: number, c: number) =>
      score.formalityCoherence(look([piece("knit polo", "navy", { formality: a }), piece("chinos", "navy", { formality: b }), piece("derby", "navy", { formality: c })]));
    expect(at(3, 3, 3)).toBe(1);
    expect(at(3, 3, 2)).toBeCloseTo(0.95);
    expect(at(1, 2, 3)).toBeCloseTo(0.75);
    expect(at(5, 5, 5)).toBe(0.5);
  });

  it("value contrast", () => {
    const at = (top: string, bottom: string, extra: Partial<Garment> = {}) =>
      score.valueContrast(look([piece("oxford shirt", top, extra), piece("chinos", bottom), piece("derby")]));
    expect(at("white", "midnight navy")).toBe(0.7);
    expect(at("light blue", "navy")).toBe(1);
    expect(at("tan", "mid grey")).toBe(0.8);
    expect(at("navy", "navy")).toBe(0.4);
    expect(at("charcoal", "olive")).toBeLessThan(1);
    expect(at("navy", "navy", { texture: "linen" })).toBe(1);
  });

  it("fit and silhouette", () => {
    const at = (top: "straight" | "slim" | "wide", bottom: "straight" | "slim" | "wide" | "skinny") =>
      score.silhouette(look([piece("knit polo", "navy", { fit: top }), piece("chinos", "navy", { fit: bottom }), piece("derby")]));
    expect(at("straight", "wide")).toBe(1);
    expect(at("slim", "straight")).toBeCloseTo(0.84);
    expect(at("straight", "slim")).toBeCloseTo(0.64);
    expect(at("straight", "skinny")).toBeCloseTo(0.4);
  });

  it("pattern mixing", () => {
    type P = [Garment["pattern"], "small" | "medium" | "large"];
    const at = (...patterns: P[]) =>
      score.patternMixing(look(patterns.map(([pattern, scale]) => piece("knit polo", "navy", { pattern, scale }))));
    expect(at()).toBe(1);
    expect(at(["check", "small"])).toBe(1);
    expect(at(["check", "large"])).toBe(0.8);
    expect(at(["stripe", "small"], ["check", "large"])).toBe(0.9);
    expect(at(["check", "small"], ["check", "large"])).toBe(0.7);
    expect(at(["stripe", "small"], ["check", "small"])).toBe(0.4);
    expect(at(["check", "small"], ["check", "small"])).toBe(0);
    expect(at(["check", "small"], ["dot", "medium"], ["stripe", "large"])).toBe(0);
  });

  it("texture and season", () => {
    const linen = () => [piece("linen shirt", "white"), piece("linen trousers", "beige"), piece("derby")];
    expect(score.textureSeason(look(linen(), 25))).toBe(1);
    expect(score.textureSeason(look(linen(), 10))).toBe(0);
    const tweed = [piece("knit polo"), piece("flannel trousers"), piece("derby")];
    expect(score.textureSeason(look(tweed, 23))).toBeCloseTo(0.4);
    expect(score.textureSeason(look([piece("knit polo"), piece("chinos"), piece("derby")], 3))).toBeCloseTo(0.6);
    expect(warmthBand(24)).toEqual([0, 2]);
    expect(warmthBand(-1)).toEqual([9, 13]);
  });

  it("leather matching", () => {
    const at = (shoes: Garment, belt?: Garment, bottom = piece("chinos")) =>
      score.leatherMatching(look([piece("knit polo"), bottom, shoes, ...(belt ? [belt] : [])]));
    expect(at(piece("derby", "brown"), piece("leather belt", "brown"))).toBe(1);
    expect(at(piece("derby", "brown"), piece("leather belt", "dark brown"))).toBe(0.8);
    expect(at(piece("derby", "dark brown"), piece("leather belt", "tan"))).toBe(0.65);
    expect(at(piece("derby", "brown"), piece("suede belt", "brown"))).toBeCloseTo(0.9);
    expect(at(piece("minimal leather sneakers", "white"), piece("leather belt", "black"))).toBe(1);
    expect(at(piece("derby", "black"), undefined, piece("chinos", "brown"))).toBeCloseTo(0.6);
    expect(at(piece("derby", "black"), undefined, piece("chinos", "stone"))).toBe(1);
  });

  it("socks", () => {
    const at = (sock: Garment | undefined, bottom = piece("jeans", "indigo denim")) =>
      score.sockMatching(look([piece("t-shirt"), bottom, piece("derby", "dark brown"), ...(sock ? [sock] : [])]));
    expect(at(undefined)).toBe(1);
    expect(at(piece("socks", "indigo denim"))).toBe(1);
    expect(at(piece("socks", "mid grey"))).toBe(0.6);
    expect(at(piece("socks", "white"))).toBe(0.2);
    expect(at(piece("athletic socks", "white"))).toBe(0.7);
    expect(at(piece("athletic socks", "white"), piece("chinos"))).toBe(0);
  });

  it("colour count", () => {
    const at = (...colours: string[]) => score.colourCount(look(colours.map((c) => piece("knit polo", c))));
    expect(at("navy", "white", "brown")).toBe(1);
    expect(at("navy", "white", "brown", "mid grey")).toBe(0.6);
    expect(at("navy", "white", "brown", "mid grey", "black")).toBe(0.2);
  });

  it("returns the breakdown and caps a weak outfit at 69", () => {
    const pieces = [piece("knit polo", "tobacco"), piece("chinos", "olive"), piece("suede loafers", "black"), piece("socks", "white")];
    const result = evaluate(pieces, { occasion: "everyday", weather: { tempC: 20, rain: false } });
    expect(Object.keys(result.parts).sort()).toEqual(Object.keys(score.WEIGHTS).sort());
    for (const value of Object.values(result.parts)) expect(value >= 0 && value <= 1).toBe(true);
    const weighted = Object.entries(score.WEIGHTS).reduce((sum, [key, w]) => sum + w * result.parts[key]!, 0);
    expect(weighted).toBeGreaterThan(69.5);
    expect(result.score).toBe(69);
  });

  it("fills in the defaults for missing pattern, texture and fit", () => {
    const bare = [piece("knit polo"), piece("chinos", "beige"), piece("derby", "brown")].map((g) => ({
      ...g, pattern: undefined, texture: undefined, fit: undefined,
    })) as unknown as Garment[];
    expect(evaluate(bare, { occasion: "work", weather: { tempC: 21, rain: false } }).parts).toMatchObject({ pattern: 1, silhouette: 1 });
  });
});
