import { describe, expect, it } from "vitest";
import { conditions, feature, lookAt } from "../../src/engine/look";
import * as rules from "../../src/engine/rules";
import type { Garment, Occasion } from "../../src/shared/types";
import { garment } from "./wardrobe";

let n = 0;
const piece = (sub: string, colour = "navy", extra: Partial<Garment> = {}) => garment(`p${n++}`, sub, colour, extra);
const look = (pieces: Garment[], tempC = 15, rain = false, occasion: Occasion = "everyday") =>
  lookAt(pieces.map(feature), conditions({ occasion, weather: { tempC, rain } }));

const polo = () => piece("knit polo", "cream");
const chinos = () => piece("chinos");
const loafers = (colour = "dark brown") => piece("leather loafers", colour);
const basic = () => [polo(), chinos(), loafers()];

describe("hard rules", () => {
  it("H1 needs a top, a bottom and shoes, one per slot", () => {
    expect(rules.h1Incomplete(look(basic()))).toBe(false);
    expect(rules.h1Incomplete(look([piece("fine knit sweater"), chinos(), loafers()]))).toBe(false);
    expect(rules.h1Incomplete(look([chinos(), loafers()]))).toBe(true);
    expect(rules.h1Incomplete(look([polo(), loafers()]))).toBe(true);
    expect(rules.h1Incomplete(look([polo(), chinos()]))).toBe(true);
    expect(rules.h1Incomplete(look([...basic(), chinos()]))).toBe(true);
    expect(rules.h1Incomplete(look([...basic(), piece("tie"), piece("scarf")]))).toBe(false);
  });

  it("H2 keeps every piece muted", () => {
    expect(rules.h2Loud(look(basic()))).toBe(false);
    expect(rules.h2Loud(look([...basic(), piece("socks", "#1F4FD8")]))).toBe(true);
  });

  it("H3 never puts red with yellow", () => {
    const red = piece("chinos", "#A5352B");
    const yellow = piece("knit polo", "#B8901F");
    expect(rules.h3RedWithYellow(look([yellow, red, loafers()]))).toBe(true);
    expect(rules.h3RedWithYellow(look([yellow, chinos(), loafers()]))).toBe(false);
    expect(rules.h3RedWithYellow(look([polo(), red, loafers()]))).toBe(false);
  });

  it("H4 allows one accent family", () => {
    const olive = piece("overshirt", "olive");
    expect(rules.h4TwoAccents(look([...basic(), olive, piece("socks", "forest green")]))).toBe(false);
    expect(rules.h4TwoAccents(look([...basic(), olive, piece("socks", "burgundy")]))).toBe(true);
  });

  it("H5 keeps formality together", () => {
    expect(rules.h5Formality(look(basic()))).toBe(false);
    expect(rules.h5Formality(look([piece("t-shirt"), chinos(), piece("oxford shoes", "black")]))).toBe(true);
    expect(rules.h5Formality(look([piece("dress shirt"), chinos(), piece("running shoes", "white", { formality: 3 })]))).toBe(true);
    expect(rules.h5Formality(look([polo(), piece("joggers", "navy", { formality: 3 }), loafers(), piece("sport coat")]))).toBe(true);
    expect(rules.h5Formality(look([...basic(), piece("baseball cap"), piece("tie")]))).toBe(true);
  });

  it("H6 keeps a suit together", () => {
    for (const sub of ["suit jacket", "casual suit jacket", "linen suit jacket"]) {
      const jacket = piece(sub, "navy", { setId: "s" });
      expect(rules.h6OrphanJacket(look([...basic(), jacket]))).toBe(true);
      expect(rules.h6OrphanJacket(look([polo(), piece("suit trousers", "navy", { setId: "s" }), loafers(), jacket]))).toBe(false);
      expect(rules.h6OrphanJacket(look([polo(), piece("suit trousers", "navy", { setId: "other" }), loafers(), jacket]))).toBe(true);
    }
    expect(rules.h6OrphanJacket(look([...basic(), piece("suit jacket")]))).toBe(true);
    expect(rules.h6OrphanJacket(look([...basic(), piece("sport coat")]))).toBe(false);
  });

  it("H7 wants a proper shirt and a layer under a tie", () => {
    const shirt = () => piece("oxford shirt", "white");
    expect(rules.h7Tie(look([shirt(), chinos(), loafers(), piece("tie"), piece("sport coat")]))).toBe(false);
    expect(rules.h7Tie(look([shirt(), chinos(), loafers(), piece("knit tie"), piece("cardigan")]))).toBe(false);
    expect(rules.h7Tie(look([shirt(), chinos(), loafers(), piece("tie")]))).toBe(true);
    expect(rules.h7Tie(look([...basic(), piece("tie"), piece("sport coat")]))).toBe(true);
  });

  it("H8 rejects skinny and oversized", () => {
    for (const fit of ["skinny", "oversized"] as const) {
      expect(rules.h8Fit(look([polo(), piece("chinos", "navy", { fit }), loafers()]))).toBe(true);
    }
    expect(rules.h8Fit(look([polo(), piece("chinos", "navy", { fit: "slim" }), loafers()]))).toBe(false);
  });

  it("H9 matches black with black on leather shoes", () => {
    const belt = (colour: string) => piece("leather belt", colour);
    expect(rules.h9BeltAndShoes(look([polo(), chinos(), loafers("black"), belt("brown")]))).toBe(true);
    expect(rules.h9BeltAndShoes(look([polo(), chinos(), loafers("tan"), belt("black")]))).toBe(true);
    expect(rules.h9BeltAndShoes(look([polo(), chinos(), loafers("black"), belt("black")]))).toBe(false);
    expect(rules.h9BeltAndShoes(look([polo(), chinos(), piece("minimal leather sneakers", "black"), belt("brown")]))).toBe(false);
  });

  it("H10 dresses for the temperature", () => {
    expect(rules.h10Weather(look(basic(), 15))).toBe(true); // warmth 1, mild needs at least 2
    expect(rules.h10Weather(look(basic(), 21))).toBe(false);
    expect(rules.h10Weather(look([...basic(), piece("fine knit sweater")], 27))).toBe(false); // 3 = max + 1
    expect(rules.h10Weather(look([...basic(), piece("heavy knit sweater"), piece("sport coat")], 27))).toBe(true);
    const shorts = [polo(), piece("tailored shorts"), loafers()];
    expect(rules.h10Weather(look(shorts, 20))).toBe(false);
    expect(rules.h10Weather(look(shorts, 19))).toBe(true);
    for (const coat of ["wool overcoat", "parka"]) {
      expect(rules.h10Weather(look([...basic(), piece(coat, "navy", { warmth: 2 })], 16))).toBe(true);
      expect(rules.h10Weather(look([...basic(), piece(coat, "navy", { warmth: 2 })], 15))).toBe(false);
    }
  });

  it("H11 keeps suede out of the rain", () => {
    const suede = [polo(), chinos(), piece("suede loafers", "brown")];
    expect(rules.h11SuedeInRain(look(suede, 15, true))).toBe(true);
    expect(rules.h11SuedeInRain(look(suede, 15, false))).toBe(false);
    expect(rules.h11SuedeInRain(look([polo(), chinos(), piece("chelsea boots", "brown", { texture: "suede" })], 15, true))).toBe(true);
    expect(rules.h11SuedeInRain(look(basic(), 15, true))).toBe(false);
  });

  it("H12 limits patterns", () => {
    const patterned = (sub: string, scale: "small" | "large") => piece(sub, "navy", { pattern: "check", scale });
    expect(rules.h12Patterns(look([patterned("knit polo", "small"), patterned("chinos", "large"), loafers()]))).toBe(false);
    expect(rules.h12Patterns(look([patterned("knit polo", "large"), patterned("chinos", "large"), loafers()]))).toBe(true);
    expect(rules.h12Patterns(look([patterned("knit polo", "small"), patterned("chinos", "small"), loafers(), patterned("tie", "small")]))).toBe(true);
  });

  it("H13 stays near the occasion", () => {
    expect(rules.h13Occasion(look(basic(), 21, false, "work"))).toBe(false);
    expect(rules.h13Occasion(look([piece("t-shirt"), piece("jeans"), piece("running shoes")], 21, false, "event"))).toBe(true);
  });

  it("H14 allows five colour families, not counting the watch", () => {
    const five = [polo(), chinos(), loafers(), piece("socks", "mid grey"), piece("leather belt", "black")];
    expect(rules.h14TooManyColours(look([...five, piece("dress watch", "burgundy")]))).toBe(false);
    expect(rules.h14TooManyColours(look([...five, piece("scarf", "burgundy")]))).toBe(true);
  });

  it("names every rule that fires", () => {
    const names = rules.rejections(look([piece("knit polo", "navy", { fit: "skinny" })]));
    expect(names).toContain("H1");
    expect(names).toContain("H8");
    expect(rules.HARD_RULES.map(([id]) => id)).toEqual(Array.from({ length: 19 }, (_, i) => `H${i + 1}`));
  });
});
