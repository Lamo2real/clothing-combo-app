// One regression test per reported fault, plus the rules added for the gaps in style.md 4.2.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOutfitSession, evaluate, type OutfitSession } from "../../src/engine";
import { hexToOklch, nearestPalette } from "../../src/engine/color";
import { conditions, feature, lookAt } from "../../src/engine/look";
import { reasonFor } from "../../src/engine/reason";
import { HARD_RULES } from "../../src/engine/rules";
import { scoreLook, spoiled } from "../../src/engine/score";
import type { Garment, Occasion, Outfit, OutfitContext } from "../../src/shared/types";
import { context, garment, random, randomWardrobe } from "./wardrobe";

let n = 0;
const piece = (sub: string, colour = "navy", extra: Partial<Garment> = {}) => garment(`r${n++}`, sub, colour, extra);
const at = (occasion: Occasion, tempC: number, rain = false) => ({ occasion, weather: { tempC, rain } });
const rejected = (pieces: Garment[], occasion: Occasion = "everyday", tempC = 15) =>
  evaluate(pieces, at(occasion, tempC)).rejected;

function take(session: OutfitSession, count: number): Outfit[] {
  const out: Outfit[] = [];
  for (let o = session.first(); o && out.length < count; o = session.next()) out.push(o);
  return out;
}
const outfits = (wardrobe: Garment[], extra: Partial<OutfitContext>, count = 1) =>
  take(createOutfitSession(wardrobe, context(extra)), count);
const idsOf = (pieces: Garment[]) => pieces.map((g) => g.id).sort();
/** The outfit offered when these clothes must all be worn and the rest is optional. */
const dressed = (clothes: Garment[], rest: Garment[], extra: Partial<OutfitContext>) =>
  outfits([...clothes, ...rest], { mustInclude: clothes.map((g) => g.id), ...extra })[0]!;

describe("exact arithmetic", () => {
  it("does not cap a formality of exactly one half", () => {
    const summer = [
      piece("pique polo", "white"), piece("unstructured blazer"), piece("chinos", "mid grey"),
      piece("leather loafers", "dark brown"),
    ];
    const winter = [
      piece("knit polo"), piece("fine knit sweater"), piece("unstructured blazer"), piece("wool overcoat"),
      piece("chinos"), piece("oxford shoes"),
    ];
    expect(evaluate(summer, at("event", 15))).toMatchObject({ rejected: [], score: 89, parts: { formality: 0.5 } });
    const cold = evaluate(winter, at("everyday", 3));
    expect(cold.parts.formality).toBe(0.5);
    expect(cold.score).toBeGreaterThan(69);
  });

  it("does not reject an outfit exactly 1.5 from the occasion", () => {
    const pieces = [
      piece("dress shirt"), piece("waistcoat"), piece("unstructured blazer"), piece("wool overcoat"),
      piece("chinos"), piece("oxford shoes"),
    ];
    expect(rejected(pieces, "travel", 10)).toEqual([]);
    const three = [piece("wool overcoat", "navy", { formality: 5 }), piece("sport coat", "navy", { formality: 4 }), piece("cardigan")];
    expect(lookAt(three.map(feature), conditions(at("everyday", 10))).formality).toBe(4);
  });

  it("rounds an exact half up", () => {
    const shorts = [
      piece("flannel shirt", "dark brown", { texture: "heavy wool" }),
      piece("hoodie", "#6a5c35", { pattern: "check", scale: "medium" }),
      piece("tailored shorts", "tan", { pattern: "check", scale: "large" }),
      piece("chelsea boots", "forest green", { texture: "suede" }), piece("athletic socks", "brown", { formality: 4 }),
    ];
    expect(evaluate(shorts, at("everyday", 3)).score).toBe(89);
    const dinner = [
      piece("fine knit sweater", "light grey"), piece("unstructured blazer"), piece("wool overcoat", "stone"),
      piece("jeans", "mid grey"), piece("suede chukka", "dark brown"),
    ];
    expect(evaluate(dinner, at("dinner", 15)).score).toBe(92);
  });
});

describe("order does not matter", () => {
  it("finds the shirt under a tie among two base tops", () => {
    const shirt = piece("dress shirt", "#e496df");
    const polo = piece("long-sleeve knit polo");
    const rest = [piece("sport coat"), piece("jeans"), piece("suede chukka", "brown"), piece("tie")];
    expect(rejected([shirt, polo, ...rest], "travel", 12)).not.toContain("H7");
    expect(rejected([polo, shirt, ...rest], "travel", 12)).not.toContain("H7");
  });

  it("starts on the same outfit however the liked list is ordered", () => {
    const wardrobe = randomWardrobe(5, 80);
    const liked = outfits(wardrobe, {}, 5).map((o) => o.key);
    for (let d = 1; d <= 28; d++) {
      const day = `2027-02-${String(d).padStart(2, "0")}`;
      const first = (list: string[]) => outfits(wardrobe, { day, liked: list })[0]!.key;
      expect(first([...liked].reverse())).toBe(first(liked));
    }
  });
});

describe("large wardrobes", () => {
  const march = Array.from({ length: 30 }, (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`);

  it.each([
    [1000, "everyday"], [400, "event"],
  ] as const)("wears a forced suit jacket among %i pieces (%s)", (size, occasion) => {
    const wardrobe = randomWardrobe(2, size);
    for (const day of ["2026-12-31", ...march]) {
      expect(outfits(wardrobe, { day, occasion, mustInclude: ["g0090"] })[0]?.pieceIds).toContain("g0090");
    }
  });

  it.each([50, 200, 600])("finds the one workable pair of shoes among %i pairs of running shoes", (running) => {
    const trousers = ["navy", "stone", "charcoal", "cream", "mid grey", "white", "beige", "brown"];
    const wardrobe = [
      ...Array.from({ length: 150 }, (_, i) => garment(`s${i}`, "dress shirt", "white")),
      ...Array.from({ length: 150 }, (_, i) => garment(`t${i}`, "chinos", trousers[i % 8]!)),
      ...Array.from({ length: running }, (_, i) => garment(`r${i}`, "running shoes", "white")),
      garment("derby", "derby", "dark brown"),
    ];
    const seen = outfits(wardrobe, at("everyday", 21), 100);
    expect(seen).toHaveLength(100);
    for (const o of seen) expect(o.pieceIds).toContain("derby");
  });
});

describe("accessories", () => {
  const closet = [
    garment("a", "oxford shirt", "white"), garment("b", "fine knit sweater", "navy"), garment("c", "chinos", "navy"),
    garment("d", "derby", "dark brown"), garment("t1", "tie", "navy"), garment("t2", "knit tie", "burgundy"),
    garment("sc", "scarf", "navy"), garment("sc2", "scarf", "stone"),
  ];
  const forced = (mustInclude: string[]) => outfits(closet, { ...at("work", 15), mustInclude })[0];

  it("refuses two ties or two scarves but allows one of each", () => {
    expect(forced(["t1", "t2"])).toBeUndefined();
    expect(forced(["sc", "sc2"])).toBeUndefined();
    expect(forced(["t1", "sc"])?.pieceIds).toEqual(expect.arrayContaining(["t1", "sc"]));
  });
});

describe("finishing an outfit", () => {
  it("wears the belt even when it costs points", () => {
    const clothes = [
      piece("wool overcoat", "camel"), piece("unstructured blazer"), piece("fine knit sweater", "beige"),
      piece("dress shirt", "white"), piece("chinos"), piece("suede chukka", "brown"),
    ];
    const belt = piece("leather belt", "dark brown");
    const outfit = dressed(clothes, [belt, piece("socks")], at("everyday", -3));
    expect(outfit.pieceIds).toContain(belt.id);
    expect(outfit.score).toBe(92);
  });

  it("matches socks to the trousers before the shoes", () => {
    const clothes = [piece("oxford shirt", "white"), piece("chinos", "tobacco"), piece("minimal leather sneakers", "white")];
    const tobacco = piece("socks", "tobacco");
    const outfit = dressed(clothes, [piece("socks", "white"), tobacco], at("dinner", 20));
    expect(outfit.pieceIds).toContain(tobacco.id);
  });

  it("tries another pair when the first would cost points", () => {
    const clothes = [
      piece("oxford shirt", "white"), piece("cardigan", "brown"), piece("blouson"), piece("parka", "olive"),
      piece("jeans", "indigo denim"), piece("minimal leather sneakers", "white"),
    ];
    const outfit = dressed(clothes, [piece("socks", "white"), piece("socks")], at("everyday", -3));
    expect(outfit.pieceIds.filter((id) => !clothes.some((g) => g.id === id))).toHaveLength(1);
  });
});

describe("reasons", () => {
  const reasons = (pieces: Garment[], tempC: number, rain = false) => {
    const look = lookAt(pieces.map(feature), conditions(at("everyday", tempC, rain)));
    const { parts } = scoreLook(look);
    return Array.from({ length: 60 }, (_, pick) => reasonFor(look, parts, "everyday", pick));
  };

  it("says 'an' before a vowel", () => {
    const suit = [
      piece("knit polo", "cream"), piece("casual suit jacket", "olive", { setId: "o" }),
      piece("casual suit trousers", "olive", { setId: "o" }), piece("suede loafers", "dark brown"),
    ];
    for (const reason of reasons(suit, 15)) expect(reason).toMatch(/^An olive casual suit, /);
  });

  it("only calls a light outfit light", () => {
    const layered = [piece("oxford shirt", "white"), piece("fine knit sweater"), piece("chinos"), piece("leather loafers", "dark brown")];
    for (const reason of reasons(layered, 22)) expect(reason).not.toContain("cool to wear");
    const boots = [piece("knit polo"), piece("chinos"), piece("chelsea boots", "dark brown")];
    for (const reason of reasons(boots, 22)) expect(reason).not.toContain("cool to wear");
    const light = [piece("knit polo"), piece("chinos", "stone"), piece("leather loafers", "brown")];
    expect(reasons(light, 23)).toContain("Navy and stone, everything is cool to wear on a warm day.");
  });

  it("names the rain coat once and never calls shoes suede-free", () => {
    const suit = [
      piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "n" }),
      piece("suit trousers", "navy", { setId: "n" }), piece("derby", "dark brown"), piece("mac", "stone"),
    ];
    const wet = reasons(suit, 3, true);
    for (const reason of wet) expect(reason.match(/\bmac\b/g)).toHaveLength(1);
    expect(wet).toContain("Stone mac over a navy suit, the whole outfit is ready for the rain.");
    const bare = [piece("knit polo"), piece("chinos", "stone"), piece("leather loafers", "brown")];
    const dry = reasons(bare, 20, true);
    for (const reason of dry) expect(reason).not.toContain("suede-free");
    expect(dry).toContain("Navy and stone, the brown leather loafers are right for the rain.");
  });

  it.each([at("dinner", -3), at("everyday", 25), at("dinner", 3, true)])(
    "does not end every outfit the same way ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const tails = outfits(randomWardrobe(11, 300), ctx, 25).map((o) => o.reason.split(", ").at(-1));
      expect(tails).toHaveLength(25);
      expect(new Set(tails).size).toBeGreaterThanOrEqual(3);
    },
  );
});

describe("rules beyond the style.md table", () => {
  const jacket = () => piece("suit jacket", "navy", { setId: "n" });
  const trousers = () => piece("suit trousers", "navy", { setId: "n" });
  const sneakers = () => piece("minimal leather sneakers", "white");
  const shirt = () => piece("oxford shirt", "white");

  it("H15 keeps suit trousers with their jacket", () => {
    const shoes = () => piece("leather loafers", "dark brown");
    expect(rejected([shirt(), trousers(), shoes(), piece("unstructured blazer")], "work")).toContain("H15");
    expect(rejected([shirt(), trousers(), shoes()], "work", 20)).toContain("H15");
    expect(rejected([shirt(), trousers(), shoes(), jacket()], "work")).toEqual([]);
    const odd = piece("suit trousers");
    expect(rejected([shirt(), odd, shoes(), piece("sport coat")], "work")).toContain("H15");
    expect(rejected([shirt(), odd, shoes(), piece("sport coat", "brown")], "work")).not.toContain("H15");
  });

  it("H16 keeps sneakers away from a tie and a formal suit", () => {
    const suit = () => [shirt(), jacket(), trousers(), sneakers()];
    expect(rejected(suit(), "work")).toEqual([]);
    expect(rejected(suit(), "event", 20)).toContain("H16");
    expect(rejected([...suit(), piece("knit tie", "burgundy")], "work")).toContain("H16");
    expect(rejected([...suit(), piece("wool overcoat", "camel")], "work", 3)).toContain("H16");
    expect(rejected([shirt(), piece("sport coat"), piece("chinos"), sneakers(), piece("tie")], "work")).toContain("H16");
  });

  it("H17 matches shoes to shorts and joggers", () => {
    const worn = (bottom: string, shoes: string) => rejected([piece("knit polo"), piece(bottom), piece(shoes, "dark brown")], "everyday", 25);
    for (const shoes of ["derby", "chelsea boots"]) expect(worn("tailored shorts", shoes)).toContain("H17");
    for (const shoes of ["leather loafers", "suede chukka", "minimal leather sneakers"]) {
      expect(worn("tailored shorts", shoes)).not.toContain("H17");
    }
    expect(worn("joggers", "leather loafers")).toContain("H17");
    expect(worn("joggers", "running shoes")).not.toContain("H17");
  });

  it("H18 wants a shirt under a waistcoat and a jacket over it", () => {
    const rest = () => [piece("waistcoat", "mid grey"), piece("chinos"), piece("derby", "dark brown")];
    expect(rejected([shirt(), ...rest(), piece("sport coat")])).not.toContain("H18");
    expect(rejected([shirt(), ...rest()])).toContain("H18");
    expect(rejected([shirt(), ...rest(), piece("blouson")])).toContain("H18");
    expect(rejected([piece("knit polo"), ...rest(), piece("sport coat")])).toContain("H18");
  });

  it("leaves chelsea boots off in heat and says so", () => {
    const clothes = [piece("knit polo"), piece("chinos", "stone"), piece("chelsea boots", "brown")];
    expect(rejected(clothes, "everyday", 22)).toEqual(["H10"]);
    expect(rejected(clothes, "everyday", 21)).toEqual([]);
    expect(createOutfitSession(clothes, context(at("everyday", 24))).gap()?.message).toMatch(/boots are too warm/);
  });

  it("explains suit trousers without their jacket", () => {
    const wardrobe = [shirt(), trousers(), { ...jacket(), unavailable: true }, piece("derby", "dark brown")];
    expect(createOutfitSession(wardrobe, context(at("work", 20))).gap()?.message).toMatch(/only worn with their jacket/);
  });

  it("brings a jacket to every event while one works, and still dresses someone who has none", () => {
    const base = [
      garment("a", "dress shirt", "white"), garment("c", "chinos", "mid grey"), garment("d", "oxford shoes", "black"),
    ];
    const withJacket = outfits([...base, garment("j", "sport coat", "navy")], at("event", 14), 20);
    expect(withJacket.length).toBeGreaterThan(0);
    for (const o of withJacket) expect(o.pieceIds).toContain("j");
    expect(outfits(base, at("event", 20))[0]?.pieceIds).toEqual(idsOf(base));
    const wrongHeat = garment("j", "sport coat", "navy", { warmth: 5 });
    expect(outfits([...base, wrongHeat], at("event", 25))[0]?.pieceIds).toEqual(idsOf(base));
  });
});

describe("gap advice", () => {
  const gapOf = (wardrobe: Garment[], extra: Partial<OutfitContext> = {}) =>
    createOutfitSession(wardrobe, context(extra)).gap();
  const layer = { missing: ["mid", "coat"], message: expect.stringMatching(/warm layer/) as string };

  it.each([
    ["a waistcoat with no jacket", () => piece("waistcoat", "mid grey")],
    ["a suit jacket with no trousers", () => piece("suit jacket", "navy", { setId: "s" })],
  ])("does not count %s as warmth", (_, extra) => {
    const owned = [piece("knit polo"), piece("chinos", "stone"), piece("derby", "dark brown"), extra()];
    expect(gapOf(owned)).toEqual(layer);
  });

  it.each(["everyday", "work"] as const)("asks for a layer, not for the trousers and shoes already owned (%s)", (occasion) => {
    const owned = [piece("oxford shirt", "white"), piece("hoodie", "mid grey"), piece("chinos"), piece("derby", "dark brown")];
    expect(gapOf(owned, { occasion })).toEqual(layer);
    expect(outfits([...owned, piece("fine knit sweater")], { occasion })).toHaveLength(1);
  });

  it("only suggests what would give an outfit", () => {
    const owned = [piece("knit polo", "burgundy"), piece("chinos", "forest green"), piece("derby", "dark brown")];
    const ctx = at("everyday", 21);
    expect(gapOf(owned, ctx)?.message).toMatch(/top in navy or stone/);
    expect(outfits([...owned, piece("knit polo")], ctx)).toHaveLength(1);
  });
});

describe("H18 with two jackets", () => {
  it("lists the same rules in either order", () => {
    const rest = [piece("oxford shirt", "white"), piece("waistcoat"), piece("chinos"), piece("derby", "dark brown")];
    const coat = piece("sport coat");
    const blouson = piece("blouson");
    expect(rejected([...rest, coat, blouson], "work", 10)).toEqual(["H1"]);
    expect(rejected([...rest, blouson, coat], "work", 10)).toEqual(["H1"]);
  });
});

describe("a forced sporty piece", () => {
  it.each([
    [861, 60, false, "travel", 3, "g0023"],
    [18, 400, true, "event", -5, "g0341"],
  ] as const)("is dressed from wardrobe %i of %i pieces", (seed, size, messy, occasion, tempC, id) => {
    const ctx = { ...at(occasion, tempC), mustInclude: [id] };
    expect(outfits(randomWardrobe(seed, size, messy), ctx)[0]?.pieceIds).toContain(id);
  });
});

describe("socks", () => {
  const clothes = () => [
    piece("oxford shirt", "white"), piece("fine knit sweater", "stone"), piece("chinos"), piece("derby", "dark brown"),
  ];

  // style.md "Choosing accessories": from 12 degrees a low shoe goes without rather than take an unlisted pair,
  // unless it is an oxford or a derby.
  it("are worn with boots and laced shoes even when the only pair is none of the listed ones", () => {
    const grey = piece("socks", "mid grey");
    const owned = [piece("leather belt", "dark brown"), grey];
    const boots = [...clothes().slice(0, 3), piece("chelsea boots", "dark brown")];
    expect(dressed(boots, owned, at("work", 13)).pieceIds).toContain(grey.id);
    expect(dressed(clothes(), owned, at("work", 13)).pieceIds).toContain(grey.id);
    const loafers = [...clothes().slice(0, 3), piece("leather loafers", "dark brown")];
    expect(dressed(loafers, owned, at("work", 13)).pieceIds).not.toContain(grey.id);
  });

  it("are left off rather than white with navy trousers and brown shoes", () => {
    const white = piece("socks", "white");
    expect(dressed(clothes(), [white], at("work", 13)).pieceIds).not.toContain(white.id);
  });

  it.each([
    ["tobacco", "casual suit trousers", "white", "mid grey"],
    ["olive", "chinos", "cream", "charcoal"],
    ["tobacco", "casual suit trousers", "white", "navy"],
  ])("go with %s %s before %s sneakers", (colour, trousers, shoes, sock) => {
    const worn = [
      piece("oxford shirt", "light blue"), piece("fine knit sweater"), piece(trousers, colour),
      piece("minimal leather sneakers", shoes), piece("mac", "stone"),
    ];
    const toned = piece("socks", sock);
    const pale = piece("socks", "white");
    const outfit = dressed(worn, [pale, toned], at("travel", 9, true));
    expect(outfit.pieceIds).toContain(toned.id);
    expect(outfit.pieceIds).not.toContain(pale.id);
  });
});

describe("preferences, given up only when nothing else works", () => {
  const days = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
  /** The pieces of each of today's first picks over four weeks. */
  const firsts = (wardrobe: Garment[], extra: Partial<OutfitContext>) =>
    days.map((day) => {
      const ids = outfits(wardrobe, { day, ...extra })[0]!.pieceIds;
      return wardrobe.filter((g) => ids.includes(g.id));
    });
  const has = (worn: Garment[], test: (g: Garment) => boolean) => worn.some(test);
  const inSlot = (slot: Garment["slot"]) => (g: Garment) => g.slot === slot;
  const closet = () => [
    piece("oxford shirt", "white"), piece("knit polo", "cream"), piece("fine knit sweater", "beige"),
    piece("suit jacket", "navy", { setId: "n" }), piece("suit trousers", "navy", { setId: "n" }),
    piece("chinos", "stone"), piece("jeans", "indigo denim"), piece("derby", "dark brown"),
    piece("suede loafers", "dark brown"),
  ];

  it.each([
    at("event", 15), at("event", 20), at("work", 15), at("work", 27), at("everyday", 27), at("dinner", 15),
  ])("puts a shirt under knitwear ($occasion, $weather.tempC degrees)", (ctx) => {
    for (const worn of firsts(closet(), ctx)) {
      const suit = has(worn, (g) => g.sub === "suit jacket");
      if ((suit || ctx.occasion !== "dinner") && has(worn, inSlot("mid"))) expect(has(worn, inSlot("base"))).toBe(true);
    }
  });

  it("still offers knitwear without a shirt, last or when there is nothing else", () => {
    const wardrobe = closet();
    const all = outfits(wardrobe, at("work", 15), 1000);
    const bare = all.map((o) => {
      const worn = wardrobe.filter((g) => o.pieceIds.includes(g.id));
      return has(worn, inSlot("mid")) && !has(worn, inSlot("base"));
    });
    expect(bare.some(Boolean)).toBe(true);
    expect(bare.slice(bare.indexOf(true)).every(Boolean)).toBe(true);
    const only = [piece("fine knit sweater", "beige"), piece("chinos"), piece("derby", "dark brown")];
    expect(outfits(only, at("work", 15))).toHaveLength(1);
  });

  const knits = () => [
    piece("oxford shirt", "white"), piece("linen shirt", "light blue"), piece("heavy knit sweater", "cream"),
    piece("fine knit sweater", "mid grey"), piece("blouson", "tobacco"), piece("chinos", "stone"),
    piece("linen trousers", "cream"), piece("leather loafers", "brown"),
  ];

  it("leaves heavy knits off from 20 degrees", () => {
    for (const worn of firsts(knits(), at("travel", 23))) {
      expect(has(worn, (g) => g.sub === "heavy knit sweater")).toBe(false);
    }
  });

  it("layers nothing over the shirt in real heat, unless the wardrobe has no other way", () => {
    for (const worn of firsts(knits(), at("everyday", 28))) {
      expect(has(worn, (g) => g.slot === "mid" || g.sub === "blouson")).toBe(false);
    }
    const heavy = piece("heavy knit sweater", "cream", { warmth: 2 });
    const forced = [piece("linen shirt", "white"), heavy, piece("chinos"), piece("leather loafers", "brown")];
    expect(outfits(forced, { ...at("everyday", 25), mustInclude: [heavy.id] })[0]?.pieceIds).toEqual(idsOf(forced));
  });

  it("wears a dress or oxford shirt and smooth shoes with a business suit at an event", () => {
    const wardrobe = [
      piece("flannel shirt", "brown"), piece("dress shirt", "white"), piece("suit jacket", "charcoal", { setId: "c" }),
      piece("suit trousers", "charcoal", { setId: "c" }), piece("suede chukka", "tan"), piece("derby", "dark brown"),
    ];
    for (const worn of firsts(wardrobe, at("event", 14))) {
      expect(worn.map((g) => g.sub)).toEqual(expect.arrayContaining(["dress shirt", "derby"]));
    }
  });

  it("wears boots or derbies below freezing", () => {
    const wardrobe = [
      piece("oxford shirt", "white"), piece("heavy knit sweater"), piece("wool overcoat", "mid grey"),
      piece("chinos", "light grey"), piece("leather loafers", "dark brown"), piece("suede loafers", "black"),
      piece("minimal leather sneakers", "white"), piece("derby", "dark brown"), piece("chelsea boots", "dark brown"),
    ];
    for (const worn of firsts(wardrobe, at("everyday", -4))) {
      expect(has(worn, (g) => g.sub === "derby" || g.sub === "chelsea boots")).toBe(true);
    }
  });

  it("keeps linen away from a flannel shirt", () => {
    const wardrobe = [
      piece("flannel shirt", "brown"), piece("oxford shirt", "white"), piece("fine knit sweater"),
      piece("linen trousers", "beige"), piece("chinos", "stone"), piece("leather loafers", "brown"),
    ];
    for (const worn of firsts(wardrobe, at("everyday", 15))) {
      expect(has(worn, (g) => g.sub === "flannel shirt") && has(worn, (g) => g.sub === "linen trousers")).toBe(false);
    }
  });
});

describe("reason openings", () => {
  const reasonsOf = (pieces: Garment[], tempC: number, rain = false) => {
    const look = lookAt(pieces.map(feature), conditions(at("everyday", tempC, rain)));
    const { parts } = scoreLook(look);
    return Array.from({ length: 60 }, (_, pick) => reasonFor(look, parts, "everyday", pick));
  };

  it("says one colour on another only when nothing between them differs", () => {
    const mixed = [
      piece("oxford shirt", "white"), piece("fine knit sweater", "beige"), piece("unstructured blazer"),
      piece("chinos"), piece("derby", "dark brown"),
    ];
    for (const reason of reasonsOf(mixed, 10)) expect(reason).toMatch(/^Navy unstructured blazer and chinos, /);
    const tonal = [piece("knit polo"), piece("chinos"), piece("derby", "dark brown")];
    for (const reason of reasonsOf(tonal, 20)) expect(reason).toMatch(/^Navy on navy, /);
  });

  it("does not praise sneakers as shoes for the rain", () => {
    const worn = [piece("knit polo", "camel"), piece("jeans", "indigo denim"), piece("minimal leather sneakers", "white")];
    for (const reason of reasonsOf(worn, 15, true)) expect(reason).not.toContain("for the rain");
  });
});

describe("gap advice on a day the owned clothes do not suit", () => {
  const gapOf = (wardrobe: Garment[], extra: Partial<OutfitContext>) =>
    createOutfitSession(wardrobe, context(extra)).gap();
  /** Following the advice must give an outfit, so the same thing is never asked for twice. */
  const follows = (wardrobe: Garment[], added: Garment[], extra: Partial<OutfitContext>) =>
    expect(gapOf([...wardrobe, ...added], extra)).toBeNull();

  it("asks for trousers, not for leather shoes that are already owned, on a cold wet work day", () => {
    const owned = [
      piece("linen trousers", "light grey"), piece("oxford shoes"), piece("long-sleeve knit polo", "stone"),
      piece("unstructured blazer", "light grey"),
    ];
    const ctx = at("work", 9, true);
    expect(gapOf(owned, ctx)).toEqual({
      missing: ["bottom"], message: "Nothing you own suits this cold yet. Add plain trousers in navy or stone, such as chinos.",
    });
    for (const colour of ["navy", "stone"]) follows(owned, [piece("chinos", colour)], ctx);
    const obeyed = [...owned, piece("mac"), piece("derby", "dark brown")];
    expect(gapOf(obeyed, ctx)?.message).not.toMatch(/mac|leather/);
  });

  it("names the shoes on a hot day", () => {
    const owned = [
      piece("fine knit sweater", "midnight navy"), piece("trench coat", "beige"), piece("dress shirt", "light blue"),
      piece("casual suit trousers", "brown"), piece("long-sleeve knit polo", "light blue"), piece("oxford shirt", "tan"),
      piece("chinos", "tan"), piece("oxford shoes", "tan"),
    ];
    const ctx = at("everyday", 27);
    expect(gapOf(owned, ctx)).toEqual({
      missing: ["shoes"],
      message: "Nothing you own suits this heat yet. Add dark brown derbies or dark brown leather loafers.",
    });
    follows(owned, [piece("leather loafers", "dark brown")], ctx);
    follows(owned, [piece("derby", "dark brown")], ctx);
  });

  it("does not ask for a knit from someone who has one", () => {
    const owned = [
      piece("heavy knit sweater", "charcoal"), piece("chelsea boots", "black"), piece("linen suit jacket", "light grey"),
      piece("linen trousers", "light grey"),
    ];
    const ctx = at("everyday", 9);
    expect(gapOf(owned, ctx)?.message).toBe("Nothing you own suits this cold yet. Add a navy knit polo and navy chinos.");
    follows(owned, [piece("knit polo"), piece("chinos")], ctx);
  });

  it("names every layer a freezing day needs at once", () => {
    const owned = [piece("knit polo"), piece("chinos", "stone"), piece("derby", "dark brown")];
    const ctx = at("everyday", -5);
    expect(gapOf(owned, ctx)?.message).toMatch(/^Add a warm layer: a navy heavy knit sweater and a navy wool overcoat\./);
    follows(owned, [piece("heavy knit sweater"), piece("wool overcoat")], ctx);
  });
});

describe("gap after every outfit was passed on", () => {
  it.each([
    [6, true, "work", 19, undefined], [26, true, "work", 13, undefined], [7, true, "dinner", 21, "g0006t"],
  ] as const)("says so, not something else (wardrobe %i)", (seed, messy, occasion, tempC, forced) => {
    const wardrobe = randomWardrobe(seed, 30, messy);
    const extra: Partial<OutfitContext> = { ...at(occasion, tempC), mustInclude: forced ? [forced] : [] };
    const disliked = outfits(wardrobe, extra, 1000).map((o) => o.key);
    expect(disliked.length).toBeGreaterThan(0);
    const gap = createOutfitSession(wardrobe, context({ ...extra, disliked })).gap();
    expect(gap?.message).toMatch(/^You have passed on every outfit/);
  });
});

const fourWeeks = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
/** The pieces of each of today's first picks over four weeks. */
const firstPicks = (wardrobe: Garment[], extra: Partial<OutfitContext>) =>
  fourWeeks.map((day) => {
    const ids = outfits(wardrobe, { day, ...extra })[0]!.pieceIds;
    return wardrobe.filter((g) => ids.includes(g.id));
  });
const wears = (worn: Garment[], ...subs: string[]) => worn.some((g) => subs.includes(g.sub));

describe("coats on a warm day", () => {
  const closet = () => [
    piece("long-sleeve knit polo", "charcoal"), piece("oxford shirt", "white"), piece("chinos", "stone"),
    piece("linen trousers", "tan"), piece("mac"), piece("trench coat", "midnight navy"), piece("leather loafers", "brown"),
  ];

  it.each([at("travel", 23), at("dinner", 23), at("everyday", 20), at("everyday", 18)])(
    "stay at home while it is dry ($occasion, $weather.tempC degrees)",
    (ctx) => {
      for (const worn of firstPicks(closet(), ctx)) expect(wears(worn, "mac", "trench coat")).toBe(false);
    },
  );

  it("still come out in the rain, or when picked", () => {
    const wet = firstPicks(closet(), at("travel", 20, true));
    expect(wet.some((worn) => wears(worn, "mac", "trench coat"))).toBe(true);
    const wardrobe = closet();
    const mac = wardrobe.find((g) => g.sub === "mac")!;
    expect(outfits(wardrobe, { ...at("travel", 23), mustInclude: [mac.id] })[0]?.pieceIds).toContain(mac.id);
  });
});

describe("socks with lace-ups and boots", () => {
  it.each([
    ["chelsea boots", "light grey", "work", 18], ["oxford shoes", "tan", "event", 23], ["derby", "dark brown", "everyday", 20],
    ["chelsea boots", "dark brown", "travel", 21], ["derby", "black", "everyday", 28], ["suede chukka", "tan", "travel", 23],
  ] as const)("come with %s in %s (%s, %i degrees)", (shoes, colour, occasion, tempC) => {
    const worn = [piece("oxford shirt", "white"), piece("chinos", "light blue"), piece(shoes, colour)];
    if (occasion === "work" || occasion === "event") worn.push(piece("sport coat", "charcoal"));
    // Brown socks never go with black shoes.
    const socks = piece("socks", colour === "black" ? "black" : "dark brown");
    expect(dressed(worn, [socks], at(occasion, tempC)).pieceIds).toContain(socks.id);
  });

  it("may be left off with loafers in the warmth", () => {
    const worn = [piece("knit polo"), piece("chinos", "stone"), piece("leather loafers", "brown")];
    const socks = piece("socks");
    expect(dressed(worn, [socks], at("everyday", 23)).pieceIds).not.toContain(socks.id);
  });

  // The trousers' colour comes first (style.md "Choosing accessories"), white trousers included.
  it("take the colour of white trousers before another pair", () => {
    const worn = [piece("oxford shirt", "light blue"), piece("chinos", "white"), piece("derby", "tobacco")];
    const white = piece("socks", "white");
    const navy = piece("socks");
    expect(dressed(worn, [white, navy], at("work", 19)).pieceIds).toContain(white.id);
    expect(dressed(worn, [white], at("work", 19)).pieceIds).toContain(white.id);
  });
});

describe("layering and footwear preferences", () => {
  it.each([at("everyday", -5, true), at("everyday", 3), at("work", 9)])(
    "keeps a heavy knit from under a tailored jacket ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("flannel shirt", "brown"), piece("oxford shirt", "light blue"), piece("heavy knit sweater", "charcoal"),
        piece("fine knit sweater", "mid grey"), piece("sport coat", "dark brown"), piece("wool overcoat", "camel"),
        piece("chinos", "cream"), piece("chinos"), piece("derby", "dark brown"), piece("chelsea boots", "dark brown"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) {
        expect(wears(worn, "heavy knit sweater") && wears(worn, "sport coat")).toBe(false);
      }
    },
  );

  it.each([at("travel", -5), at("everyday", 3)])(
    "keeps a coat from over a blouson ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("pique polo", "forest green"), piece("flannel shirt", "brown"), piece("heavy knit sweater", "charcoal"),
        piece("fine knit sweater", "mid grey"), piece("blouson"), piece("sport coat", "dark brown"), piece("parka", "olive"),
        piece("wool overcoat"), piece("jeans", "indigo denim"), piece("suede chukka", "brown"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) {
        expect(wears(worn, "blouson") && wears(worn, "parka", "wool overcoat")).toBe(false);
      }
    },
  );

  it("keeps running shoes to joggers and shorts until nothing else is left", () => {
    const wardrobe = [
      piece("knit polo"), piece("fine knit sweater", "mid grey"), piece("chinos", "stone"), piece("joggers", "charcoal"),
      piece("running shoes", "light grey"), piece("suede chukka", "brown"),
    ];
    const all = outfits(wardrobe, at("everyday", 15), 100)
      .map((o) => wardrobe.filter((g) => o.pieceIds.includes(g.id)));
    const odd = all.map((worn) => wears(worn, "running shoes") && wears(worn, "chinos"));
    expect(odd.some(Boolean)).toBe(true);
    expect(odd.slice(odd.indexOf(true)).every(Boolean)).toBe(true);
    for (const worn of firstPicks(wardrobe, at("everyday", 15))) {
      expect(wears(worn, "running shoes") && wears(worn, "chinos")).toBe(false);
    }
  });

  it.each([at("work", -5, true), at("work", 3, true), at("work", 3), at("everyday", 15, true)])(
    "wears darker trousers than white in frost and rain ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("oxford shirt", "navy"), piece("fine knit sweater", "light blue"), piece("cardigan", "brown"),
        piece("sport coat", "light blue"), piece("wool overcoat"), piece("mac", "stone"), piece("chinos", "white"),
        piece("chinos", "mid grey"), piece("derby", "tobacco"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) {
        expect(worn.find((g) => g.slot === "bottom")!.name).toBe("mid grey chinos");
      }
    },
  );
});

describe("a preference that cannot be met", () => {
  const coatOverBlouson = (worn: Garment[]) => wears(worn, "blouson") && wears(worn, "wool overcoat", "trench coat", "mac", "parka");
  const closet = () => [
    piece("flannel shirt", "light blue"), piece("fine knit sweater", "camel"), piece("heavy knit sweater", "charcoal"),
    piece("blouson", "tan"), piece("wool overcoat"), piece("chinos"),
  ];

  it("is the only one given up: loafers below freezing do not bring a coat over a blouson", () => {
    const wardrobe = [...closet(), piece("leather loafers", "dark brown")];
    for (const worn of firstPicks(wardrobe, at("everyday", -5))) expect(coatOverBlouson(worn)).toBe(false);
  });

  it("stays the only one given up when a liked outfit is the sole other choice", () => {
    const wardrobe = [...closet(), piece("leather loafers", "dark brown")];
    const liked = [outfits(wardrobe, at("everyday", -5))[0]!.key];
    const second = outfits(wardrobe, { ...at("everyday", -5), liked }, 2)[1]!;
    expect(coatOverBlouson(wardrobe.filter((g) => second.pieceIds.includes(g.id)))).toBe(false);
  });

  it.each([at("everyday", 20), at("dinner", 23), at("travel", 23)])(
    "keeps a dry warm day without a coat when only running shoes are owned ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("linen shirt", "light grey"), piece("knit polo"), piece("linen trousers", "mid grey"),
        piece("chinos", "stone"), piece("trench coat", "tan"), piece("running shoes", "light grey"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) expect(wears(worn, "trench coat")).toBe(false);
    },
  );

  it.each([
    ["leather loafers", -5], ["leather loafers", 3], ["leather loafers", 20],
    ["minimal leather sneakers", -5], ["minimal leather sneakers", 3], ["minimal leather sneakers", 20],
    ["running shoes", 3], ["running shoes", 9], ["running shoes", 20],
  ] as const)(
    "holds the other layering preferences in a large wardrobe with only %s at %d degrees",
    (shoes, tempC) => {
      const wardrobe = randomWardrobe(1, 95, false).filter((g) => g.slot !== "shoes" || g.sub === shoes);
      if (!wardrobe.some((g) => g.slot === "shoes")) wardrobe.push(piece(shoes, "dark brown"));
      for (const worn of firstPicks(wardrobe, at("everyday", tempC))) {
        expect(coatOverBlouson(worn)).toBe(false);
        expect(wears(worn, "heavy knit sweater") && wears(worn, "sport coat")).toBe(false);
        if (tempC >= 18) expect(worn.some((g) => g.slot === "coat")).toBe(false);
      }
    },
  );
});

describe("jackets in real heat", () => {
  const closet = () => [
    piece("linen shirt", "white"), piece("unstructured blazer", "cream"), piece("sport coat", "beige"),
    piece("chinos", "charcoal"), piece("tailored shorts", "mid grey"), piece("leather loafers", "brown"),
  ];

  it.each([at("everyday", 28), at("travel", 24)])("stay at home ($occasion, $weather.tempC degrees)", (ctx) => {
    for (const worn of firstPicks(closet(), ctx)) expect(worn.some((g) => g.slot === "outer")).toBe(false);
  });

  it("still come to work", () => {
    expect(firstPicks(closet(), at("work", 24)).some((worn) => worn.some((g) => g.slot === "outer"))).toBe(true);
  });
});

describe("an overshirt", () => {
  it.each([at("travel", -5), at("everyday", 3)])(
    "is not worn under a tailored jacket ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("flannel shirt", "brown"), piece("long-sleeve knit polo", "cream"), piece("overshirt", "tobacco"),
        piece("fine knit sweater", "mid grey"), piece("unstructured blazer", "tobacco"), piece("wool overcoat"),
        piece("jeans", "indigo denim"), piece("suede chukka", "brown"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) {
        expect(wears(worn, "overshirt") && wears(worn, "unstructured blazer")).toBe(false);
      }
    },
  );
});

describe("socks with shorts", () => {
  it.each([
    ["leather loafers", 23], ["suede loafers", 20], ["minimal leather sneakers", 23],
  ] as const)("are left off at dinner with %s at %i degrees", (shoes, tempC) => {
    const worn = [piece("long-sleeve knit polo"), piece("tailored shorts", "stone"), piece(shoes, "dark brown")];
    const socks = piece("socks", "dark brown");
    expect(dressed(worn, [socks], at("dinner", tempC)).pieceIds).not.toContain(socks.id);
  });

  it("still come with chukkas", () => {
    const worn = [piece("long-sleeve knit polo"), piece("tailored shorts", "stone"), piece("suede chukka", "dark brown")];
    const socks = piece("socks", "dark brown");
    expect(dressed(worn, [socks], at("dinner", 23)).pieceIds).toContain(socks.id);
  });
});

describe("flannel shirts", () => {
  it.each([at("everyday", 18), at("everyday", 20), at("dinner", 23)])(
    "are kept for cool weather ($occasion, $weather.tempC degrees)",
    (ctx) => {
      const wardrobe = [
        piece("flannel shirt", "brown"), piece("flannel shirt", "cream"), piece("oxford shirt", "white"),
        piece("sport coat", "dark brown"), piece("tailored shorts", "stone"), piece("chinos"),
        piece("suede loafers", "brown"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) expect(wears(worn, "flannel shirt")).toBe(false);
    },
  );

  it("stay off shorts when the shirt is picked", () => {
    const shirt = piece("flannel shirt", "brown");
    const wardrobe = [shirt, piece("tailored shorts", "stone"), piece("chinos"), piece("suede loafers", "brown")];
    for (const worn of firstPicks(wardrobe, { ...at("everyday", 21), mustInclude: [shirt.id] })) {
      expect(wears(worn, "tailored shorts")).toBe(false);
    }
  });
});

describe("shoes with a business suit", () => {
  it.each([at("work", 9, true), at("work", 20), at("dinner", 3, true)])(
    "are not sneakers while leather ones are owned ($occasion, $weather.tempC degrees, rain $weather.rain)",
    (ctx) => {
      const wardrobe = [
        piece("oxford shirt", "white"), piece("fine knit sweater"), piece("suit jacket", "navy", { setId: "n" }),
        piece("suit trousers", "navy", { setId: "n" }), piece("mac", "stone"),
        piece("minimal leather sneakers", "white"), piece("derby", "dark brown"),
      ];
      for (const worn of firstPicks(wardrobe, ctx)) {
        expect(wears(worn, "suit jacket") && wears(worn, "minimal leather sneakers")).toBe(false);
      }
    },
  );
});

describe("yesterday's outfit in a large wardrobe", () => {
  it.each<[number, number, Partial<OutfitContext>, string | null]>([
    [910_476, 100, at("event", -3), null],
    [985_861, 200, { ...at("event", 17), style: "smart-casual" }, "g0106"],
  ])("does not open today again while another is valid (seed %i)", (seed, size, extra, picked) => {
    const wardrobe = randomWardrobe(seed, size, false);
    // Without a named piece, the second piece of the unforced pick is the one worn "today".
    const forced = picked ?? outfits(wardrobe, extra)[0]!.pieceIds[1]!;
    const ctx = { ...extra, mustInclude: [forced] };
    const worn = outfits(wardrobe, ctx)[0]!;
    const today = outfits(wardrobe, { ...ctx, history: [{ day: "2026-12-30", pieceIds: worn.pieceIds }] })[0]!;
    expect(today.key).not.toBe(worn.key);
  });
});

describe("shorts at work and at an event", () => {
  const closet = () => [
    piece("long-sleeve knit polo", "brown"), piece("knit polo"), piece("oxford shirt", "white"), piece("chinos"),
    piece("chinos", "stone"), piece("flannel trousers", "mid grey"), piece("tailored shorts"), piece("sport coat"),
    piece("leather loafers", "dark brown"), piece("derby", "dark brown"),
  ];
  const shorts = (wardrobe: Garment[], o: Outfit) =>
    wardrobe.some((g) => g.sub === "tailored shorts" && o.pieceIds.includes(g.id));

  it.each([at("work", 27), at("event", 27)])("are never suggested ($occasion)", (ctx) => {
    for (const style of ["old-money", "smart-casual", "relaxed-tailoring"] as const) {
      const wardrobe = closet();
      const all = outfits(wardrobe, { ...ctx, style }, 500);
      expect(all.length).toBeGreaterThan(3);
      expect(all.some((o) => shorts(wardrobe, o))).toBe(false);
    }
    expect(rejected([piece("oxford shirt", "white"), piece("tailored shorts"), piece("leather loafers", "brown")],
      ctx.occasion, 27)).toContain("H19");
  });

  it("are still offered for everyday", () => {
    const wardrobe = closet();
    expect(outfits(wardrobe, at("everyday", 27), 500).some((o) => shorts(wardrobe, o))).toBe(true);
  });

  it("explains when they are all there is, or are picked", () => {
    const owned = [piece("oxford shirt", "white"), piece("tailored shorts"), piece("leather loafers", "brown")];
    const gapOf = (wardrobe: Garment[], extra: Partial<OutfitContext>) =>
      createOutfitSession(wardrobe, context(extra)).gap();
    expect(gapOf(owned, at("work", 27))).toEqual({
      missing: ["bottom"], message: "Shorts are not worn for work. Add a pair of long trousers.",
    });
    const both = [...owned, piece("chinos")];
    expect(gapOf(both, { ...at("work", 27), mustInclude: [owned[1]!.id] })?.message)
      .toBe("Shorts are not worn for work. Pick long trousers instead.");
  });
});

describe("shoe colours under tailoring", () => {
  const pairs = [["oxford shoes", "black"], ["derby", "dark brown"], ["derby", "light grey"], ["chelsea boots", "indigo denim"]] as const;
  const closet = (jacket: "suit jacket" | "sport coat", colour: string) => [
    piece("dress shirt", "white"), piece(jacket, colour, { setId: "n" }),
    piece(jacket === "suit jacket" ? "suit trousers" : "chinos", colour, { setId: "n" }),
    piece("tie", "burgundy"), piece("socks"),
    ...pairs.flatMap(([sub, c]) => [piece(sub, c), piece("leather belt", c)]),
  ];
  const odd = (wardrobe: Garment[], o: Outfit) =>
    wardrobe.some((g) => o.pieceIds.includes(g.id) && g.slot === "shoes" && /^(light grey|indigo)/.test(g.name));

  it.each([
    ["suit jacket", "navy", at("event", 15)], ["suit jacket", "brown", at("work", 15)],
    ["suit jacket", "navy", at("everyday", 12)], ["sport coat", "navy", at("work", 15)],
  ] as const)("keeps grey and indigo leather for last (%s, %s)", (jacket, colour, ctx) => {
    const wardrobe = closet(jacket, colour);
    for (const day of ["2026-12-31", "2027-01-06"]) {
      const all = outfits(wardrobe, { day, ...ctx }, 100).map((o) => odd(wardrobe, o));
      expect(all[0]).toBe(false);
      if (all.includes(true)) expect(all.slice(all.indexOf(true)).every(Boolean)).toBe(true);
    }
  });

  it("still dresses someone who has only the grey pair", () => {
    const wardrobe = closet("suit jacket", "navy").filter((g) => g.slot !== "shoes" || g.name === "light grey derby");
    expect(outfits(wardrobe, at("event", 15))).toHaveLength(1);
  });
});

describe("jeans at an event", () => {
  const closet = () => [
    piece("dress shirt", "stone"), piece("waistcoat", "mid blue"), piece("unstructured blazer", "brown", { formality: 4 }),
    piece("jeans"), piece("flannel trousers", "mid grey"), piece("derby", "tobacco"), piece("knit tie", "indigo denim"),
  ];
  const jeansAndWaistcoat = (wardrobe: Garment[], o: Outfit) => {
    const worn = wardrobe.filter((g) => o.pieceIds.includes(g.id));
    return { jeans: wears(worn, "jeans"), waistcoat: wears(worn, "waistcoat") };
  };

  it("come only after the trousers are used up", () => {
    const wardrobe = closet();
    for (let d = 1; d <= 14; d++) {
      const ctx = { ...at("event", 9, true), day: `2027-02-${String(d).padStart(2, "0")}` };
      const all = outfits(wardrobe, ctx, 100).map((o) => jeansAndWaistcoat(wardrobe, o).jeans);
      expect(all[0]).toBe(false);
      if (all.includes(true)) expect(all.slice(all.indexOf(true)).every(Boolean)).toBe(true);
    }
  });

  it("take no waistcoat when they are picked", () => {
    const wardrobe = closet();
    const jeans = wardrobe.find((g) => g.sub === "jeans")!;
    const first = outfits(wardrobe, { ...at("event", 15), mustInclude: [jeans.id] })[0]!;
    expect(jeansAndWaistcoat(wardrobe, first)).toEqual({ jeans: true, waistcoat: false });
  });
});

describe("the hard rules in style.md", () => {
  it("lists every rule that the engine enforces", () => {
    const doc = readFileSync(new URL("../../../docs/research/style.md", import.meta.url), "utf8");
    const table = doc.split("### 4.2 Hard rules")[1]!.split("### 4.3")[0]!;
    const listed = [...table.matchAll(/^\| (H\d+) \|/gm)].map((m) => m[1]);
    expect(listed.sort()).toEqual(HARD_RULES.map(([id]) => id).sort());
  });
});

/** Some outfit must show the fault, and none that is free of it may come after one that has it. */
function expectLast(wardrobe: Garment[], extra: Partial<OutfitContext>, fault: (worn: Garment[]) => boolean) {
  const all = outfits(wardrobe, extra, 1000).map((o) => fault(wardrobe.filter((g) => o.pieceIds.includes(g.id))));
  expect(all[0]).toBe(false);
  expect(all).toContain(true);
  expect(all.slice(all.indexOf(true)).every(Boolean)).toBe(true);
}

describe("an odd jacket in the colour of the trousers", () => {
  it.each([
    ["sport coat", "brown", "corduroy trousers", "brown"], ["sport coat", "mid grey", "flannel trousers", "mid grey"],
    ["sport coat", "navy", "linen trousers", "navy"], ["unstructured blazer", "navy", "chinos", "midnight navy"],
    ["unstructured blazer", "beige", "chinos", "stone"],
  ])("comes last (%s %s, %s %s)", (jacket, colour, trousers, low) => {
    const wardrobe = [
      piece("oxford shirt", "white"), piece(jacket, colour), piece(trousers, low), piece("chinos", "charcoal"),
      piece("suede loafers", "dark brown"),
    ];
    expectLast(wardrobe, at("dinner", 19),
      (worn) => wears(worn, jacket) && worn.some((g) => g.name === `${low} ${trousers}`));
  });

  it("gives a picked jacket other trousers, and leaves a suit alone", () => {
    const coat = piece("sport coat");
    const wardrobe = [piece("oxford shirt", "white"), coat, piece("chinos"), piece("chinos", "stone"), piece("derby", "dark brown")];
    for (const worn of firstPicks(wardrobe, { ...at("work", 15), mustInclude: [coat.id] })) {
      expect(worn.find((g) => g.slot === "bottom")!.name).toBe("stone chinos");
    }
    const suit = [
      piece("oxford shirt", "white"), piece("sport coat", "navy", { setId: "s" }), piece("chinos", "navy", { setId: "s" }),
      piece("derby", "dark brown"),
    ];
    expect(outfits(suit, at("work", 15))[0]!.pieceIds).toHaveLength(4);
  });
});

describe("a jacket with shorts", () => {
  it.each(["old-money", "smart-casual", "relaxed-tailoring"] as const)("comes last at dinner (%s)", (style) => {
    const wardrobe = [
      piece("linen shirt", "white"), piece("sport coat"), piece("unstructured blazer", "mid grey"),
      piece("tailored shorts", "stone"), piece("leather loafers", "brown"),
    ];
    expectLast(wardrobe, { ...at("dinner", 28), style }, (worn) => worn.some((g) => g.slot === "outer"));
  });
});

describe("a heavy knit with linen", () => {
  it.each([
    ["linen trousers", "beige", "oxford shirt"], ["chinos", "stone", "linen shirt"],
  ])("comes last (%s, %s)", (trousers, colour, shirt) => {
    const wardrobe = [
      piece(shirt, "light blue"), piece("heavy knit sweater"), piece("fine knit sweater", "mid grey"),
      piece(trousers, colour), piece("leather loafers", "brown"),
    ];
    expectLast(wardrobe, at("everyday", 17),
      (worn) => wears(worn, "heavy knit sweater") && (wears(worn, "linen trousers") || wears(worn, "linen shirt")));
  });
});

describe("joggers and running shoes under a smart coat", () => {
  it.each(["mac", "trench coat"])("come last (%s)", (coat) => {
    const wardrobe = [
      piece("knit polo"), piece("fine knit sweater", "camel"), piece(coat), piece("joggers", "charcoal"),
      piece("chinos", "stone"), piece("running shoes", "light grey"), piece("suede chukka", "brown"),
    ];
    expectLast(wardrobe, at("travel", 9),
      (worn) => wears(worn, coat) && (wears(worn, "joggers") || wears(worn, "running shoes")));
  });
});

describe("a wardrobe with many coats", () => {
  const colours = ["navy", "stone", "charcoal", "camel", "mid grey", "brown", "beige", "olive"];
  const wardrobe = () => [
    ...colours.flatMap((c) => [piece("mac", c), piece("trench coat", c)]),
    ...["white", "light blue", "cream", "navy"].map((c) => piece("oxford shirt", c)),
    ...["navy", "mid grey", "beige"].map((c) => piece("fine knit sweater", c)),
    ...["navy", "stone", "charcoal", "brown", "mid grey"].map((c) => piece("chinos", c)),
    piece("derby", "dark brown"), piece("suede loafers", "dark brown"),
  ];

  it.each([at("dinner", 9), at("work", 9, true), at("travel", 9)])(
    "does not keep showing the same one ($occasion, rain $weather.rain)",
    (ctx) => {
      const clothes = wardrobe();
      const coats = new Set(clothes.filter((g) => g.slot === "coat").map((g) => g.id));
      for (const day of fourWeeks) {
        const shown = outfits(clothes, { ...ctx, day }, 15).map((o) => o.pieceIds.find((id) => coats.has(id)));
        shown.forEach((coat, i) => {
          if (coat) expect(shown.slice(Math.max(0, i - 3), i)).not.toContain(coat);
        });
      }
    },
  );
});

describe("the tie that goes with a shirt", () => {
  const suit = (shirt = "white") => [
    piece("dress shirt", shirt), piece("suit jacket", "navy", { setId: "tie" }),
    piece("suit trousers", "navy", { setId: "tie" }), piece("oxford shoes", "black"),
  ];
  const days = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
  const worn = (clothes: Garment[], ties: Garment[], occasion: Occasion) =>
    days.map((day) => {
      const o = dressed(clothes, ties, { ...at(occasion, 15), day });
      return ties.find((t) => o.pieceIds.includes(t.id))?.name;
    });

  it.each(["work", "event"] as const)("is dark and muted, never white, cream or pale (%s)", (occasion) => {
    const ties = ["white", "cream", "stone", "light grey", "navy", "burgundy"].map((c) => piece("tie", c));
    for (const name of worn(suit(), ties, occasion)) expect(["navy tie", "burgundy tie"]).toContain(name);
  });

  it("is left off rather than white, at work and at an event", () => {
    for (const colour of ["white", "cream"]) {
      for (const occasion of ["work", "event"] as const) {
        expect(new Set(worn(suit(), [piece("tie", colour)], occasion))).toEqual(new Set([undefined]));
      }
    }
  });

  it("is left off at work when it is no darker than the shirt", () => {
    expect(new Set(worn(suit("light blue"), [piece("tie", "stone")], "work"))).toEqual(new Set([undefined]));
  });
});

describe("socks follow the trousers", () => {
  const worn = (trousers: string, shoes: string, shoeColour: string) => [
    piece("oxford shirt", "white"), piece("fine knit sweater", "mid grey"), piece("chinos", trousers), piece(shoes, shoeColour),
  ];
  const socksOn = (clothes: Garment[], socks: Garment[], occasion: Occasion = "work", tempC = 13) => {
    const o = dressed(clothes, socks, at(occasion, tempC));
    return socks.find((s) => o.pieceIds.includes(s.id))?.name;
  };

  it.each(["stone", "beige", "light grey"])("keeps %s socks from between dark trousers and black shoes", (colour) => {
    for (const trousers of ["black", "charcoal", "navy"]) {
      for (const shoes of ["oxford shoes", "leather loafers"]) {
        // Laced shoes take any pair that passes the rules rather than go without.
        const expected = shoes === "oxford shoes" ? `${colour} socks` : undefined;
        expect(socksOn(worn(trousers, shoes, "black"), [piece("socks", colour)])).toBe(expected);
      }
    }
  });

  it("takes the colour of the trousers, then a dark neutral", () => {
    const clothes = worn("charcoal", "derby", "black");
    const [same, dark, other] = [piece("socks", "charcoal"), piece("socks", "navy"), piece("socks", "brown")];
    expect(socksOn(clothes, [other, dark, same])).toBe("charcoal socks");
    expect(socksOn(clothes, [other, dark])).toBe("navy socks");
  });

  it.each(["leather loafers", "minimal leather sneakers"])("goes without in %s rather than in an accent", (shoes) => {
    expect(socksOn(worn("navy", shoes, "dark brown"), [piece("socks", "rust")], "dinner")).toBeUndefined();
    expect(socksOn(worn("navy", "chelsea boots", "dark brown"), [piece("socks", "rust")], "dinner")).toBe("rust socks");
  });

  it.each(["derby", "oxford shoes"])("takes an accent in %s rather than go without", (shoes) => {
    expect(socksOn(worn("navy", shoes, "dark brown"), [piece("socks", "rust")], "dinner")).toBe("rust socks");
  });

  it.each(["rust", "burgundy", "forest green", "olive"])("never puts %s socks with a navy suit while navy is owned", (colour) => {
    const socks = [piece("socks", colour), piece("socks", "navy"), piece("socks", "charcoal")];
    for (const shoes of ["oxford shoes", "leather loafers"]) {
      const clothes = [
        piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
        piece("suit trousers", "navy", { setId: "s" }), piece(shoes, "dark brown"),
      ];
      for (const occasion of ["work", "dinner"] as const) expect(socksOn(clothes, socks, occasion)).toBe("navy socks");
      expect(socksOn(clothes, [socks[0]!, socks[2]!])).toBe("charcoal socks");
    }
  });
});

describe("an event with suits to hand", () => {
  it("opens on a suit, shirt and tie, not a knit polo with chinos", () => {
    const wardrobe = [
      piece("knit polo"), piece("chinos"), piece("sport coat", "brown"), piece("dress shirt", "white"),
      piece("suit jacket", "navy", { setId: "s" }), piece("suit trousers", "navy", { setId: "s" }),
      piece("tie", "burgundy"), piece("derby", "dark brown"), piece("dress shirt", "light blue"),
      piece("suit jacket", "charcoal", { setId: "c" }), piece("suit trousers", "charcoal", { setId: "c" }),
    ];
    const subsOf = (o: Outfit) => wardrobe.filter((g) => o.pieceIds.includes(g.id)).map((g) => g.sub);
    for (let d = 1; d <= 14; d++) {
      const all = outfits(wardrobe, { ...at("event", 15), day: `2027-02-${String(d).padStart(2, "0")}` }, 50).map(subsOf);
      expect(all[0]).toEqual(expect.arrayContaining(["suit jacket", "dress shirt", "tie"]));
      const casual = all.map((s) => s.includes("knit polo") || s.includes("chinos"));
      if (casual.includes(true)) expect(casual.slice(casual.indexOf(true)).every(Boolean)).toBe(true);
    }
  });
});

describe("every reason is a whole sentence", () => {
  const colours = /white|cream|stone|grey|charcoal|black|navy|blue|indigo|beige|tan|camel|tobacco|brown|olive|sage|green|burgundy|rust|pink/i;
  const contexts = (["everyday", "work", "dinner", "event", "travel"] as const).flatMap((occasion) =>
    [-3, 9, 23].flatMap((tempC) => [false, true].map((rain) => at(occasion, tempC, rain))));

  it("has a subject and a verb and names a colour, the weather or the occasion", () => {
    const wardrobe = randomWardrobe(11, 300);
    for (const ctx of contexts) {
      for (const { reason } of outfits(wardrobe, ctx, 8)) {
        const why = reason.slice(reason.indexOf(", ") + 2);
        expect(why, reason).toMatch(/^(the|everything) .*\b(is|are|stands|mix|sit|finish)\b.*\.$/);
        expect(why, reason).toMatch(new RegExp(`${colours.source}|rain|warm day|cold day|work|dinner|event|everyday|travelling`, "i"));
      }
    }
  });
});

describe("sneakers at an event", () => {
  const closet = () => [
    piece("dress shirt", "mid blue"), piece("waistcoat", "stone"), piece("sport coat", "charcoal"),
    piece("flannel trousers", "light blue"), piece("wool overcoat", "mid blue"), piece("socks", "midnight navy"),
    piece("minimal leather sneakers", "dark brown"), piece("minimal leather sneakers", "beige"),
    piece("oxford shoes", "stone"), piece("leather loafers", "beige"), piece("leather belt", "stone"),
    piece("leather belt", "beige"), piece("leather belt", "light blue"),
  ];

  it.each([9, 16])("come only after the oxfords and loafers are used up (%i degrees)", (tempC) => {
    const wardrobe = closet();
    for (let d = 1; d <= 14; d++) {
      const all = outfits(wardrobe, { ...at("event", tempC), day: `2027-02-${String(d).padStart(2, "0")}` }, 100)
        .map((o) => wears(wardrobe.filter((g) => o.pieceIds.includes(g.id)), "minimal leather sneakers"));
      expect(all[0]).toBe(false);
      if (all.includes(true)) expect(all.slice(all.indexOf(true)).every(Boolean)).toBe(true);
    }
  });

  it("do not come before the oxfords below freezing", () => {
    const wardrobe = closet();
    for (let d = 1; d <= 14; d++) {
      const first = outfits(wardrobe, { ...at("event", -2), day: `2027-02-${String(d).padStart(2, "0")}` })[0]!;
      expect(wears(wardrobe.filter((g) => first.pieceIds.includes(g.id)), "oxford shoes")).toBe(true);
    }
  });

  it("are still offered when there is nothing else, or when picked", () => {
    const only = closet().filter((g) => g.slot !== "shoes" || g.sub === "minimal leather sneakers");
    expect(outfits(only, at("event", 9))).toHaveLength(1);
    const wardrobe = closet();
    const picked = wardrobe.find((g) => g.sub === "minimal leather sneakers")!;
    expect(outfits(wardrobe, { ...at("event", 9), mustInclude: [picked.id] })[0]?.pieceIds).toContain(picked.id);
  });
});

describe("bare ankles in the cold", () => {
  const worn = (shoes: string) => [
    piece("dress shirt", "white"), piece("fine knit sweater"), piece("sport coat", "camel"),
    piece("flannel trousers", "light grey"), piece("wool overcoat"), piece(shoes, "charcoal"),
  ];

  it.each([
    ["minimal leather sneakers", "midnight navy", "event", -2], ["minimal leather sneakers", "brown", "event", 9],
    ["leather loafers", "rust", "work", 9], ["suede loafers", "midnight navy", "everyday", -2],
    ["leather loafers", "white", "work", -2], ["chelsea boots", "tan", "work", 9],
  ] as const)("are covered in %s by %s socks (%s, %i degrees)", (shoes, colour, occasion, tempC) => {
    const socks = piece("socks", colour);
    expect(dressed(worn(shoes), [socks], at(occasion, tempC)).pieceIds).toContain(socks.id);
  });

  it("take the better pair first, however cold", () => {
    const white = piece("socks", "white");
    const grey = piece("socks", "light grey");
    expect(dressed(worn("leather loafers"), [white, grey], at("work", -2)).pieceIds).toContain(grey.id);
  });
});

describe("the remark about the occasion", () => {
  it("does not call an outfit dressed", () => {
    const pieces = [piece("oxford shirt", "white"), piece("chinos"), piece("derby", "dark brown")];
    const look = lookAt(pieces.map(feature), conditions(at("work", 15)));
    const all = Array.from({ length: 60 }, (_, pick) => reasonFor(look, scoreLook(look).parts, "work", pick));
    expect(all.join(" ")).not.toContain("dressed");
    expect(all.some((reason) => reason.endsWith("the outfit is right for work."))).toBe(true);
  });
});

describe("next() in a small wardrobe that is running out", () => {
  // Each call once rescanned every candidate after every step of the walk: 100 to 400 ms.
  it("stays quick", () => {
    const session = createOutfitSession(
      randomWardrobe(4107, 40, false),
      context({ ...at("everyday", 3, true), style: "relaxed-tailoring" }),
    );
    session.first();
    const times = Array.from({ length: 20 }, () => {
      const start = performance.now();
      session.next();
      return performance.now() - start;
    });
    expect(Math.max(...times)).toBeLessThan(80);
  });
});

const februaryDays = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);

describe("white socks and dark trousers", () => {
  it.each(["navy", "charcoal", "mid grey", "indigo denim"])("are never put together, even in the cold (%s)", (colour) => {
    for (const [shoes, shoeColour] of [["derby", "dark brown"], ["chelsea boots", "black"], ["suede loafers", "navy"],
      ["minimal leather sneakers", "navy"]] as const) {
      const worn = [
        piece("oxford shirt", "white"), piece("fine knit sweater", "stone"), piece("wool overcoat"),
        piece("chinos", colour), piece(shoes, shoeColour),
      ];
      for (const sock of ["white", "cream"]) {
        const socks = piece("socks", sock);
        for (const tempC of [3, 9]) {
          expect(dressed(worn, [socks], at("everyday", tempC)).pieceIds, `${shoes}, ${tempC}`).not.toContain(socks.id);
        }
      }
    }
  });

  it("are still worn with white sneakers", () => {
    const worn = [
      piece("oxford shirt", "white"), piece("fine knit sweater", "stone"), piece("chinos"), piece("minimal leather sneakers", "white"),
    ];
    const socks = piece("socks", "white");
    worn.push(piece("wool overcoat"));
    expect(dressed(worn, [socks], at("everyday", 9)).pieceIds).toContain(socks.id);
  });
});

describe("indigo that is not denim", () => {
  const reasons = (pieces: Garment[]) => {
    const look = lookAt(pieces.map(feature), conditions(at("event", 15)));
    const { parts } = scoreLook(look);
    return Array.from({ length: 60 }, (_, pick) => reasonFor(look, parts, "event", pick));
  };

  it("is not called denim on a suit, a coat or leather shoes", () => {
    const suit = [
      piece("dress shirt", "white"), piece("suit jacket", "indigo denim", { setId: "i" }),
      piece("suit trousers", "indigo denim", { setId: "i" }), piece("leather loafers", "indigo denim"),
      piece("leather belt", "indigo denim"), piece("wool overcoat", "indigo denim"),
    ];
    for (const worn of [suit, suit.slice(0, 5)]) {
      for (const reason of reasons(worn)) {
        expect(reason).not.toContain("denim");
        expect(reason).toMatch(/^(An indigo suit|Indigo wool overcoat over an indigo suit), /);
      }
    }
  });

  it("is still called denim on jeans", () => {
    const worn = [piece("knit polo", "cream"), piece("jeans", "indigo denim"), piece("suede loafers", "dark brown")];
    for (const reason of reasons(worn)) expect(reason).toMatch(/^Cream and indigo denim, /);
    const tonal = [piece("knit polo", "indigo denim"), piece("jeans", "indigo denim"), piece("derby", "dark brown")];
    for (const reason of reasons(tonal)) expect(reason).toMatch(/^Indigo on indigo denim, /);
  });
});

describe("a tie at an event when none is clearly darker than the shirt", () => {
  const suit = (shirt: string) => [
    piece("dress shirt", shirt), piece("suit jacket", "mid grey", { setId: "g" }),
    piece("suit trousers", "mid grey", { setId: "g" }), piece("oxford shoes", "black"),
  ];
  const worn = (shirt: string, ties: Garment[], clothes = suit(shirt)) => {
    return new Set(februaryDays.map((day) => {
      const o = dressed(clothes, ties, { ...at("event", 15), day });
      return ties.find((t) => o.pieceIds.includes(t.id))?.name;
    }));
  };

  it.each([["black", "mid blue"], ["midnight navy", "light blue"], ["black", "white"]])(
    "goes without on a %s shirt rather than take a %s tie",
    (shirt, tie) => expect(worn(shirt, [piece("tie", tie)])).toEqual(new Set([undefined])),
  );

  it("goes without one that is no darker than the shirt", () => {
    expect(worn("black", [piece("tie", "navy")])).toEqual(new Set([undefined]));
  });

  it("takes the darkest, whatever the clothes", () => {
    const ties = [piece("tie", "#bdbfc2"), piece("knit tie", "light grey")];
    // Equals take turns by the clothes worn, so the shirt's id is varied.
    for (let i = 0; i < 6; i++) {
      const [shirt, ...rest] = suit("light blue");
      expect(worn("light blue", ties, [{ ...shirt!, id: `shirt${i}` }, ...rest])).toEqual(new Set(["light grey knit tie"]));
    }
  });
});

describe("a white belt with sneakers", () => {
  const worn = () => [piece("knit polo"), piece("linen trousers", "tan"), piece("minimal leather sneakers", "indigo denim")];
  const beltOn = (belts: Garment[]) => {
    const o = dressed(worn(), belts, at("everyday", 21));
    return belts.find((b) => o.pieceIds.includes(b.id))?.name;
  };

  it("waits while another belt is owned", () => {
    const white = piece("leather belt", "white");
    expect(beltOn([white, piece("suede belt", "brown")])).toBe("brown suede belt");
    expect(beltOn([white, piece("leather belt", "dark brown")])).toBe("dark brown leather belt");
    expect(beltOn([white])).toBe("white leather belt");
  });
});

describe("a picked piece that the sampled search misses", () => {
  it("is still dressed: null means there is no outfit", () => {
    const wardrobe = randomWardrobe(42, 1000);
    const ctx = context({ occasion: "work", weather: { tempC: 9, rain: false }, mustInclude: ["g0279"] });
    const session = createOutfitSession(wardrobe, ctx);
    expect(session.first()?.pieceIds).toContain("g0279");
    expect(session.next()?.pieceIds).toContain("g0279");
  });
});

describe("a reason", () => {
  it("never names the top or the trousers again after the opening", () => {
    const wardrobe = randomWardrobe(11, 300);
    for (const occasion of ["everyday", "work", "event"] as const) {
      for (const [tempC, rain] of [[-3, true], [9, false], [23, false]] as const) {
        for (const { reason } of outfits(wardrobe, at(occasion, tempC, rain), 8)) {
          const why = reason.slice(reason.indexOf(", ") + 2);
          expect(why, reason).not.toMatch(/\b(trousers|chinos|jeans|shorts|joggers|shirt|polo|sweater|jacket|blazer|coat|mac|parka|suit)\b/);
        }
      }
    }
  });
});

describe("a muted colour the palette does not have", () => {
  const family = (hex: string) => nearestPalette(hex).entry.family;

  it.each(["#a05a8c", "#85629b", "#9b7bb0", "#23806f", "#2e7d74", "#4a8c4a"])("is read as an accent (%s)", (hex) => {
    expect(nearestPalette(hex).entry.role).toBe("accent");
    expect(nearestPalette(hex).distance).toBeGreaterThan(0.09);
  });

  it("is never read as a white, a grey or black, while real greys still are", () => {
    const levels = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, "0"));
    const coloured = levels.flatMap((r) => levels.flatMap((g) => levels.map((b) => `#${r}${g}${b}`)))
      .filter((hex) => hexToOklch(hex).C >= 0.06);
    expect(coloured.filter((hex) => ["white", "grey", "black"].includes(family(hex)) ||
      nearestPalette(hex).entry.name === "stone")).toEqual([]);
    expect(["#808080", "#6e747c", "#84807a"].map(family)).toEqual(["grey", "grey", "grey"]);
  });

  it.each([["#a05a8c", "#7a8a3a"], ["#85629b", "#23806f"]])("is not offered in a clash (%s on %s)", (top, bottom) => {
    const clothes = [piece("knit polo", top), piece("chinos", bottom), piece("suede loafers", "brown")];
    expect(evaluate(clothes, at("everyday", 20)).score).toBeLessThan(70);
    expect(outfits(clothes, at("everyday", 20))).toEqual([]);
  });
});

describe("a tie with a picked scarf", () => {
  it.each(["event", "work"] as const)("is still put on (%s)", (occasion) => {
    const scarf = piece("scarf", "camel");
    const tie = piece("knit tie");
    const wardrobe = [
      piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
      piece("suit trousers", "navy", { setId: "s" }), piece("wool overcoat", "charcoal"),
      piece("oxford shoes", "black"), piece("leather belt", "black"), tie, scarf,
    ];
    const [first] = outfits(wardrobe, { ...at(occasion, 8), mustInclude: [scarf.id] });
    expect(first?.pieceIds).toEqual(expect.arrayContaining([scarf.id, tie.id]));
  });
});

describe("the tie at an event", () => {
  it("is worn although it costs more than a point", () => {
    const tie = piece("tie", "burgundy");
    const clothes = [
      piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
      piece("suit trousers", "navy", { setId: "s" }), piece("oxford shoes", "dark brown"),
      piece("leather belt", "dark brown"), piece("socks", "charcoal"),
    ];
    const ctx = at("event", 15);
    expect(evaluate(clothes, ctx).score - evaluate([...clothes, tie], ctx).score).toBeGreaterThan(1);
    expect(outfits([...clothes, tie], ctx)[0]?.pieceIds).toContain(tie.id);
  });
});

describe("a waistcoat and a business suit", () => {
  const waistcoat = piece("waistcoat", "charcoal");
  const navy = [piece("suit jacket", "navy", { setId: "n" }), piece("suit trousers", "navy", { setId: "n" })];
  const rest = [piece("dress shirt", "white"), piece("derby", "dark brown"), piece("leather belt", "dark brown")];

  it("in another colour are not put together first", () => {
    for (const day of februaryDays.slice(0, 14)) {
      const all = outfits([waistcoat, ...navy, ...rest], { ...at("event", 18), day }, 10);
      expect(all.map((o) => o.pieceIds.includes(waistcoat.id)), day).toEqual([false, true]);
    }
  });

  it("in its own colour is the one a picked waistcoat goes with", () => {
    const charcoal = [piece("suit jacket", "charcoal", { setId: "c" }), piece("suit trousers", "charcoal", { setId: "c" })];
    for (const day of februaryDays.slice(0, 14)) {
      const [first] = outfits([waistcoat, ...navy, ...charcoal, ...rest], { ...at("event", 18), day, mustInclude: [waistcoat.id] });
      expect(first?.pieceIds, day).toContain(charcoal[0]!.id);
    }
  });
});

describe("oxfords and derbies at an event", () => {
  it("open the row before boots and loafers, which still follow", () => {
    const oxfords = piece("oxford shoes", "black");
    const others = [piece("chelsea boots", "dark brown"), piece("leather loafers", "dark brown")];
    const wardrobe = [
      piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
      piece("suit trousers", "navy", { setId: "s" }), piece("leather belt", "dark brown"), piece("leather belt", "black"),
      oxfords, ...others,
    ];
    for (const day of februaryDays) {
      const all = outfits(wardrobe, { ...at("event", 18), day }, 10);
      expect(all[0]?.pieceIds, day).toContain(oxfords.id);
      for (const shoes of others) expect(all.some((o) => o.pieceIds.includes(shoes.id)), day).toBe(true);
    }
  });
});

describe("an event tie and accent socks", () => {
  const suit = (shoes: string, colour: string) => [
    piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
    piece("suit trousers", "navy", { setId: "s" }), piece(shoes, colour),
  ];
  const tie = piece("tie", "burgundy");

  it.each([
    ["forest green", "oxford shoes", "black"], ["olive", "derby", "black"], ["sage", "oxford shoes", "black"],
    ["rust", "oxford shoes", "dark brown"],
  ])("leaves %s socks off %s rather than the tie", (colour, shoes, shoeColour) => {
    const clothes = suit(shoes, shoeColour);
    const socks = piece("socks", colour);
    const outfit = dressed(clothes, [tie, socks], at("event", 15));
    expect(outfit.pieceIds).toContain(tie.id);
    expect(outfit.pieceIds).not.toContain(socks.id);
  });

  it("changes to a pair that goes with the tie when one is owned", () => {
    // Burgundy is the closer to navy, so it goes on first and the olive tie cannot join it.
    const [burgundy, olive, knit] = [piece("socks", "burgundy"), piece("socks", "olive"), piece("tie", "olive")];
    const outfit = dressed(suit("oxford shoes", "black"), [knit, burgundy, olive], at("event", 15));
    expect(outfit.pieceIds).toEqual(expect.arrayContaining([knit.id, olive.id]));
  });

  it("keeps the socks at work, where the tie is optional, and picked socks at an event", () => {
    const socks = piece("socks", "forest green");
    expect(dressed(suit("oxford shoes", "black"), [tie, socks], at("work", 15)).pieceIds).toContain(socks.id);
    const picked = dressed([...suit("oxford shoes", "black"), socks], [tie], at("event", 15));
    expect(picked.pieceIds).toContain(socks.id);
    expect(picked.pieceIds).not.toContain(tie.id);
  });
});

describe("a neutral grey or a pale denim", () => {
  it.each(["#8c8c8c", "#909090", "#999999", "#a4a4a4", "#8a8d91", "#8aa5c8", "#7f9bbd", "#829ab5"])(
    "is read as a grey or a blue (%s)",
    (hex) => expect(["grey", "blue"]).toContain(nearestPalette(hex).entry.family),
  );

  it("still leaves a greyish green its name", () => {
    expect(["#929c85", "#9ba38f", "#8f9779"].map((hex) => nearestPalette(hex).entry.name)).toEqual(["sage", "sage", "sage"]);
  });

  it.each(["#909090", "#8aa5c8"])("goes with a dusty pink top (%s)", (hex) => {
    const clothes = [piece("knit polo", "dusty pink"), piece("chinos", hex), piece("suede loafers", "brown")];
    expect(evaluate(clothes, at("everyday", 20)).rejected).toEqual([]);
    expect(outfits(clothes, at("everyday", 20))).toHaveLength(1);
  });
});

describe("a picked waistcoat in another colour than the suit", () => {
  it.each([["jeans", "indigo denim"], ["chinos", "beige"]])("opens an event on the suit, not on a sport coat with %s", (sub, colour) => {
    const waistcoat = piece("waistcoat", "charcoal");
    const jacket = piece("suit jacket", "navy", { setId: "s" });
    const wardrobe = [
      waistcoat, jacket, piece("suit trousers", "navy", { setId: "s" }), piece("sport coat", "brown"),
      piece(sub, colour),
      piece("dress shirt", "white"), piece("oxford shoes", "black"), piece("derby", "dark brown"),
      piece("leather belt", "black"), piece("leather belt", "dark brown"), piece("socks", "navy"), piece("tie", "burgundy"),
    ];
    for (const day of februaryDays.slice(0, 14)) {
      const [first] = outfits(wardrobe, { ...at("event", 15), day, mustInclude: [waistcoat.id] });
      expect(first?.pieceIds, day).toContain(jacket.id);
    }
  });
});

describe("a watch in an accent colour", () => {
  const clothes = () => [
    piece("dress shirt", "white"), piece("suit jacket", "navy", { setId: "s" }),
    piece("suit trousers", "navy", { setId: "s" }), piece("oxford shoes", "black"), piece("leather belt", "black"),
  ];
  const accents = ["#9a5030", "#27422f", "#5b5b3c", "#b76e79", "#929c85"];

  it.each(accents)("leaves the tie on and gives way to a silver one (%s)", (hex) => {
    const tie = piece("tie", "burgundy");
    const silver = piece("dress watch", "#b9bbbe");
    for (const day of februaryDays.slice(0, 7)) {
      const [first] = outfits([...clothes(), tie, piece("dress watch", hex), silver], { ...at("event", 15), day });
      expect(first?.pieceIds, day).toEqual(expect.arrayContaining([tie.id, silver.id]));
    }
  });

  it.each(accents)("is left off rather than the tie when it is the only one (%s)", (hex) => {
    const tie = piece("tie", "navy");
    const watch = piece("dress watch", hex);
    const [first] = outfits([...clothes(), piece("tie", "burgundy"), watch], at("event", 15));
    expect(first?.pieceIds).not.toContain(watch.id);
    const [matching] = outfits([...clothes(), tie, watch], at("event", 15));
    expect(matching?.pieceIds).toEqual(expect.arrayContaining([tie.id, watch.id]));
  });
});

describe("a taupe or an olive", () => {
  const under = (top: string, hex: string) => [piece("knit polo", top), piece("chinos", hex), piece("suede loafers", "brown")];

  it.each(["#bfa893", "#b8a18d", "#c2ac98", "#c8ad97", "#d4a36c"])("is no dusty pink when it is a taupe (%s)", (hex) => {
    expect(nearestPalette(hex).entry.family).toBe("earth");
  });

  it.each(["forest green", "olive"])("goes with a green top when it is a taupe (%s)", (top) => {
    expect(outfits(under(top, "#bfa893"), at("everyday", 20))).toHaveLength(1);
  });

  it.each(["#7c7a55", "#808060", "#77734f"])("is a green, and no second accent beside it, when it is an olive (%s)", (hex) => {
    expect(nearestPalette(hex).entry.family).toBe("green");
    expect(evaluate(under("burgundy", hex), at("everyday", 20)).rejected).toContain("H4");
  });
});

// The walk over everything that is left took most of a minute on wardrobes like these, and held up the worker.
describe("a picked piece that leaves no outfit over 69", () => {
  const rest = randomWardrobe(11, 300, false).filter((g) => !["shoes", "belt", "bottom", "socks"].includes(g.slot) && !g.setId);
  const trousers = [piece("chinos", "stone"), piece("chinos", "beige"), piece("jeans", "light blue")];
  const brown = [piece("derby", "dark brown"), piece("leather loafers", "brown")];
  const black = [piece("derby", "black"), piece("oxford shoes", "black")];

  it.each([
    ["a beige belt with brown shoes", piece("leather belt", "beige"), brown],
    ["a navy belt with black shoes", piece("leather belt", "navy"), black],
    ["black socks with brown shoes and light trousers", piece("socks", "black"), brown],
  ])("is answered at once: %s", (_, picked, shoes) => {
    const wardrobe = [...rest, ...trousers, ...shoes, picked];
    const start = performance.now();
    expect(createOutfitSession(wardrobe, context({ mustInclude: [picked.id] })).first()).toBeNull();
    expect(performance.now() - start).toBeLessThan(500);
  }, 60_000);

  const caps: [string, Garment[]][] = [
    ["leather", [piece("leather belt", "beige"), piece("derby", "dark brown")]],
    ["socks", [piece("socks", "black"), piece("derby", "brown"), piece("chinos", "stone")]],
    ["patterns", [piece("oxford shirt", "white", { pattern: "stripe" }), piece("chinos", "stone", { pattern: "stripe" })]],
    ["contrast under a coat", [piece("trench coat", "tan"), piece("chinos", "tan")]],
    ["two large pieces that clash", [piece("knit polo", "black"), piece("chinos", "brown")]],
  ];
  const look = (pieces: Garment[]) => lookAt(pieces.map(feature), conditions(at("everyday", 15)));

  it.each(caps)("is told from the pieces alone: %s", (_, pieces) => {
    expect(spoiled(look(pieces))).toBe(true);
  });

  it("is never one that more pieces could have lifted to 70", () => {
    const next = random(5);
    const bySlot = new Map<string, Garment[]>();
    for (const g of randomWardrobe(3, 400, false)) {
      // Patterns are rare in these wardrobes, so more are added.
      const patterned = next() < 0.3 ? { ...g, pattern: "stripe" as const, scale: "medium" as const } : g;
      bySlot.set(g.slot, [...(bySlot.get(g.slot) ?? []), patterned]);
    }
    let spoilt = 0;
    for (let i = 0; i < 4000; i++) {
      const outfit = [...bySlot.values()]
        .filter(() => next() < 0.8).map((list) => list[Math.floor(next() * list.length)]!);
      // Any part of the outfit, as the search has it before the rest is chosen.
      const part = outfit.filter(() => next() < 0.5);
      if (!spoiled(look(part))) continue;
      spoilt++;
      expect(scoreLook(look(outfit)).score, idsOf(part).join()).toBeLessThan(70);
    }
    expect(spoilt).toBeGreaterThan(100);
  });
});

// What the pieces alone cannot tell: running shoes rule out tailoring, and without it a work outfit for the cold is
// either too light or too casual. The walk has to give up by itself.
describe("a walk over a large wardrobe", () => {
  it("is bounded when it finds nothing", () => {
    const shoes = piece("running shoes", "brown");
    const wardrobe = [...randomWardrobe(1430, 600, false), shoes];
    const ctx = context({ occasion: "work", weather: { tempC: -3, rain: false }, mustInclude: [shoes.id] });
    const start = performance.now();
    expect(createOutfitSession(wardrobe, ctx).first()).toBeNull();
    expect(performance.now() - start).toBeLessThan(2000);
  }, 60_000);

  it("still dresses a picked piece that the sampled search misses", () => {
    const wardrobe = randomWardrobe(4312, 200, false);
    const ctx = context({ occasion: "work", weather: { tempC: 21, rain: true }, mustInclude: ["g0100"] });
    expect(createOutfitSession(wardrobe, ctx).first()?.pieceIds).toContain("g0100");
  });
});

describe("a wine red photographed bright or in warm light", () => {
  it.each(["#81363f", "#7b2f2e", "#753939", "#804040", "#842924"])("is not read as brown (%s)", (hex) => {
    expect(["wine", "rust"]).toContain(nearestPalette(hex).entry.family);
  });

  it.each(["#6b3a2e", "#7a3b2e", "#834333", "#4a2c2a"])("leaves a reddish brown its name (%s)", (hex) => {
    expect(nearestPalette(hex).entry.family).toBe("earth");
  });

  it.each(["#81363f", "#7b2f2e"])("is not offered beside olive (%s)", (hex) => {
    const clothes = [piece("knit polo", hex), piece("chinos", "olive"), piece("suede loafers", "brown")];
    expect(evaluate(clothes, at("everyday", 20)).rejected).toContain("H4");
  });
});

describe("pale and light blues", () => {
  const names = (hexes: string[]) => [...new Set(hexes.map((h) => nearestPalette(h).entry.name))];
  it("reads a pale blue shirt and light denim as light blue, never as cream, stone or grey", () => {
    expect(names(["#cfe0f0", "#d6e4f2", "#c5d8ec", "#bdd3ea", "#8fabc8"])).toEqual(["light blue"]);
  });
  it("reads a cool white as white, a warm one as white or cream, and a plain light grey as light grey", () => {
    expect(names(["#ffffff", "#e6eef7", "#d9e2ea", "#dbe7f3"])).toEqual(["white"]);
    expect(names(["#ede6d3", "#efe4cc"])).toEqual(["cream"]);
    expect(names(["#c9cbcd", "#c4c4c4"])).toEqual(["light grey"]);
    expect(names(["#cbc3b3", "#c9bfae"])).toEqual(["stone"]);
  });
});

describe("a pale pink", () => {
  it.each(["#e3c4c4", "#dbc4cc", "#e7c6c6"])("is a pink, not a stone or a cream (%s)", (hex) => {
    expect(nearestPalette(hex).entry.name).toBe("dusty pink");
    const clothes = [piece("knit polo", hex), piece("chinos", "olive"), piece("suede loafers", "brown")];
    expect(evaluate(clothes, at("everyday", 20)).rejected).toContain("H4");
  });

  it("leaves a peach stone and a barely pink cream their names", () => {
    expect(["#dcc4bc", "#e8d5d5"].map((h) => nearestPalette(h).entry.name)).toEqual(["stone", "cream"]);
  });
});

describe("a khaki in a cool photo", () => {
  it.each(["#a29a79", "#9f9a7b", "#9d9775"])("stays an earth colour and goes with a light blue shirt (%s)", (hex) => {
    expect(nearestPalette(hex).entry.family).toBe("earth");
    const clothes = [piece("oxford shirt", "light blue"), piece("chinos", hex), piece("suede loafers", "brown")];
    expect(outfits(clothes, at("everyday", 20))).toHaveLength(1);
  });
});

describe("a dark muted wine red", () => {
  it.each(["#4a282c", "#452a2c", "#4b3036"])("is burgundy, not brown or charcoal (%s)", (hex) => {
    expect(nearestPalette(hex).entry.name).toBe("burgundy");
  });

  it("leaves a near black with a red tint black", () => {
    expect(nearestPalette("#1c0f10").entry.name).toBe("black");
  });
});

describe("a colour whose hue the palette has only much darker or lighter", () => {
  const read = (hex: string) => nearestPalette(hex).entry.name;

  it("is never read as an entry far from it in lightness", () => {
    const levels = Array.from({ length: 16 }, (_, i) => (i * 17).toString(16).padStart(2, "0"));
    const far = levels.flatMap((r) => levels.flatMap((g) => levels.map((b) => `#${r}${g}${b}`)))
      .filter((hex) => Math.abs(hexToOklch(hex).L - hexToOklch(nearestPalette(hex).entry.hex).L) > 0.31);
    expect(far).toEqual([]);
  });

  it("reads lilac as light grey, petrol, teal and aqua at their own lightness, and butter yellow as beige", () => {
    expect(["#c3b3d6", "#cbc3e3", "#b7a8c9"].map(read)).toEqual(["light grey", "light grey", "light grey"]);
    expect(["#1f5059", "#2f6f7a", "#98d8c8"].map(read)).toEqual(["charcoal", "forest green", "sage"]);
    expect(read("#f7e7a1")).toBe("beige");
  });

  it("does not call a lilac shirt with navy chinos navy", () => {
    const clothes = [piece("dress shirt", "#c3b3d6"), piece("chinos", "navy"), piece("suede loafers", "brown")];
    const [first] = outfits(clothes, at("everyday", 20));
    expect(first?.reason).toMatch(/light grey/i);
    expect(first?.reason).not.toMatch(/midnight|navy and navy/i);
  });
});

describe("cognac leather", () => {
  const cognac = ["#8a4b28", "#954f2a", "#9a5b34", "#a0522d", "#8e5431", "#96552f", "#a45a32", "#8b4513"];

  it.each(cognac)("on shoes or a belt is a brown, not the accent rust (%s)", (hex) => {
    expect(feature(piece("derby", hex)).palette.family).toBe("earth");
    expect(feature(piece("leather belt", hex)).palette.family).toBe("earth");
    const clothes = [piece("oxford shirt", "light blue"), piece("chinos", "navy"), piece("derby", hex)];
    expect(outfits(clothes, at("everyday", 21))).toHaveLength(1);
  });

  it("is still rust on cloth and running shoes, and a red leather stays red", () => {
    expect(["chinos", "running shoes"].map((sub) => feature(piece(sub, "#a0522d")).palette.name)).toEqual(["rust", "rust"]);
    expect(["wine", "rust"]).toContain(feature(piece("derby", "#81363f")).palette.family);
  });
});

describe("a shirt or denim under a mild colour cast", () => {
  // A pale blue and light denim in warm light, then pale pinks in cool and in warm light.
  it.each([["#aabcce", "blue"], ["#93a6b8", "blue"], ["#e3c4d3", "pink"], ["#eec9c2", "pink"]])("keeps its colour (%s)", (hex, family) => {
    expect(nearestPalette(hex).entry.family).toBe(family);
  });

  it("does not colour a grey in cool light or a peach stone", () => {
    expect(["#b3bbc5", "#717880", "#bec4cb"].map((hex) => nearestPalette(hex).entry.family)).toEqual(["grey", "grey", "grey"]);
    expect(nearestPalette("#dcc4bc").entry.name).toBe("stone");
  });
});
