// Property tests over seeded random wardrobes, plus the behaviour of one session.
import { describe, expect, it } from "vitest";
import { createOutfitSession, evaluate, type OutfitSession } from "../../src/engine";
import { BROWNS } from "../../src/engine/palette";
import { nearestPalette } from "../../src/engine/color";
import { SET_JACKETS, SNEAKERS } from "../../src/engine/taxonomy";
import type { Garment, Occasion, Outfit, OutfitContext } from "../../src/shared/types";
import { context, garment, randomWardrobe } from "./wardrobe";

const OCCASIONS: Occasion[] = ["everyday", "work", "dinner", "event", "travel"];
const WEATHER = [
  { tempC: -5, rain: false }, { tempC: 3, rain: true }, { tempC: 10, rain: false }, { tempC: 16, rain: true },
  { tempC: 21, rain: false }, { tempC: 28, rain: false },
];
const MAIN = new Set(["base", "mid", "outer", "coat", "bottom", "shoes"]);

function take(session: OutfitSession, count: number): Outfit[] {
  const out: Outfit[] = [];
  for (let o = session.first(); o && out.length < count; o = session.next()) out.push(o);
  return out;
}
const mains = (o: Outfit, wardrobe: Garment[]) => o.pieceIds.filter((id) => MAIN.has(wardrobe.find((g) => g.id === id)!.slot));
const swapped = (a: string[], b: string[]) => Math.max(a.length, b.length) - a.filter((id) => b.includes(id)).length;
const keys = (wardrobe: Garment[], ctx: OutfitContext, count = 12) => take(createOutfitSession(wardrobe, ctx), count).map((o) => o.key);

function checkOutfit(outfit: Outfit, wardrobe: Garment[], ctx: OutfitContext) {
  const pieces = outfit.pieceIds.map((id) => wardrobe.find((g) => g.id === id)!);
  const result = evaluate(pieces, ctx);
  expect(result.rejected).toEqual([]);
  expect(result.score).toBe(outfit.score);
  expect(outfit.score).toBeGreaterThanOrEqual(70);
  expect(outfit.key).toBe([...outfit.pieceIds].sort().join("+"));
  expect(outfit.reason).toMatch(/^[A-Z][^!.]+\.$/);
  for (const p of pieces) {
    expect(p.status).toBe("ready");
    expect(p.unavailable).toBe(false);
  }
  for (const jacket of pieces.filter((p) => SET_JACKETS.has(p.sub))) {
    expect(pieces.some((p) => p.slot === "bottom" && p.setId === jacket.setId)).toBe(true);
  }
  const shoes = pieces.find((p) => p.slot === "shoes")!;
  const belt = pieces.find((p) => p.slot === "belt");
  if (belt && !SNEAKERS.has(shoes.sub) && !ctx.mustInclude?.includes(belt.id)) {
    const a = nearestPalette(shoes.hex, shoes.sub).entry.name;
    const b = nearestPalette(belt.hex, belt.sub).entry.name;
    expect(a === b || (BROWNS.has(a) && BROWNS.has(b))).toBe(true);
  }
}

describe("every outfit, for random wardrobes", () => {
  const cases = Array.from({ length: 30 }, (_, i) => ({
    seed: i, size: [12, 30, 80, 250, 600][i % 5]!, occasion: OCCASIONS[i % 5]!, weather: WEATHER[i % 6]!,
  }));

  it.each(cases)("seed $seed, $size pieces, $occasion, $weather.tempC degrees", ({ seed, size, occasion, weather }) => {
    const wardrobe = randomWardrobe(seed, size);
    const ctx = context({ occasion, weather });
    const session = createOutfitSession(wardrobe, ctx);
    const outfits = take(session, 20);
    for (const outfit of outfits) checkOutfit(outfit, wardrobe, ctx);
    expect(new Set(outfits.map((o) => o.key)).size).toBe(outfits.length);
    if (outfits.length) expect(session.gap()).toBeNull();
    else expect(session.gap()?.message).toMatch(/\.$/);
  });

  it("gets outfits for nearly every case above", () => {
    const found = cases.filter((c) => createOutfitSession(randomWardrobe(c.seed, c.size), context(c)).first()).length;
    expect(found).toBeGreaterThanOrEqual(24);
  });

  it("honours mustInclude, or explains", () => {
    let satisfied = 0;
    for (let seed = 0; seed < 8; seed++) {
      const wardrobe = randomWardrobe(seed, 60);
      for (const chosen of wardrobe.filter((_, i) => i % 7 === 0)) {
        const ctx = context({ mustInclude: [chosen.id], occasion: OCCASIONS[seed % 5]! });
        const session = createOutfitSession(wardrobe, ctx);
        const outfits = take(session, 5);
        for (const outfit of outfits) {
          expect(outfit.pieceIds).toContain(chosen.id);
          checkOutfit(outfit, wardrobe, ctx);
        }
        if (outfits.length) satisfied++;
        else expect(session.gap()?.message).toBeTruthy();
      }
    }
    expect(satisfied).toBeGreaterThan(20);
  });

  it("honours two forced pieces and refuses two for one slot", () => {
    const wardrobe = [
      garment("a", "knit polo", "cream"), garment("b", "knit polo", "navy"), garment("c", "chinos", "navy"),
      garment("d", "derby", "dark brown"), garment("e", "leather belt", "dark brown"), garment("f", "leather belt", "brown"),
      garment("g", "dress watch", "black"),
    ];
    const ctx = (mustInclude: string[]) => context({ mustInclude, weather: { tempC: 21, rain: false } });
    expect(createOutfitSession(wardrobe, ctx(["b", "f", "g"])).first()?.pieceIds).toEqual(["b", "c", "d", "f", "g"]);
    expect(createOutfitSession(wardrobe, ctx(["a", "b"])).first()).toBeNull();
    expect(createOutfitSession(wardrobe, ctx(["e", "f"])).first()).toBeNull();
    expect(createOutfitSession(wardrobe, ctx(["nope"])).first()).toBeNull();
  });
});

describe("determinism", () => {
  it.each([30, 90, 500])("repeats exactly for %i pieces, whatever the order", (size) => {
    const wardrobe = randomWardrobe(3, size);
    const ctx = context({ occasion: "work" });
    const sequence = keys(wardrobe, ctx, 25);
    expect(sequence.length).toBeGreaterThan(3);
    expect(keys(wardrobe, ctx, 25)).toEqual(sequence);
    expect(keys([...wardrobe].reverse(), ctx, 25)).toEqual(sequence);
    const peeked = createOutfitSession(wardrobe, ctx);
    peeked.peek(7);
    expect(take(peeked, 25).map((o) => o.key)).toEqual(sequence);
  });

  it("starts elsewhere on another day", () => {
    const wardrobe = randomWardrobe(3, 120);
    const firsts = new Set(Array.from({ length: 10 }, (_, i) => keys(wardrobe, context({ day: `2027-01-${10 + i}` }), 1)[0]));
    expect(firsts.size).toBeGreaterThan(3);
  });
});

describe("moving through a session", () => {
  const wardrobe = randomWardrobe(11, 120);
  const make = () => createOutfitSession(wardrobe, context());

  it("changes at least two main pieces each time when the wardrobe allows", () => {
    for (let seed = 0; seed < 6; seed++) {
      const clothes = randomWardrobe(seed, [60, 120, 400][seed % 3]!);
      const outfits = take(createOutfitSession(clothes, context({ occasion: OCCASIONS[seed % 5]! })), 30);
      expect(outfits.length).toBeGreaterThan(10);
      outfits.slice(1).forEach((o, i) => expect(swapped(mains(o, clothes), mains(outfits[i]!, clothes))).toBeGreaterThanOrEqual(2));
    }
  });

  it("replays the same outfits after going back", () => {
    const session = make();
    expect(session.current()).toBeNull();
    expect(session.back()).toBeNull();
    const seen = take(session, 6);
    const at = session.current()!;
    const back = [session.back(), session.back(), session.back()];
    const index = seen.length; // take() moved one past the last one it kept
    expect(at).not.toBe(seen.at(-1));
    expect(back.map((o) => o!.key)).toEqual(seen.slice(index - 3, index).reverse().map((o) => o.key));
    expect([session.next(), session.next(), session.next()].map((o) => o!.key)).toEqual([...seen.slice(index - 2).map((o) => o.key), at.key]);
    expect(session.first()).toBe(seen[0]);
    expect(session.back()).toBeNull();
    expect(session.current()).toBe(seen[0]);
  });

  it("treats next before first as first", () => {
    expect(make().next()).toEqual(make().first());
  });

  it("peeks without moving", () => {
    const session = make();
    const early = session.peek(2);
    expect(session.current()).toBeNull();
    expect(session.first()).toBe(early[0]);
    const coming = session.peek(3);
    expect(session.current()).toBe(early[0]);
    expect(coming[0]).toBe(early[1]);
    expect([session.next(), session.next(), session.next()]).toEqual(coming);
    expect(session.peek(0)).toEqual([]);
  });
});

/** Every clothing combination of a small wardrobe that passes, found the slow way. */
function bruteForce(wardrobe: Garment[], ctx: OutfitContext): Set<string> {
  let stacks: Garment[][] = [[]];
  for (const slot of ["base", "mid", "outer", "coat", "bottom", "shoes"]) {
    const options = wardrobe.filter((g) => g.slot === slot && g.status === "ready" && !g.unavailable);
    stacks = stacks.flatMap((s) => [s, ...options.map((g) => [...s, g])]);
  }
  return new Set(
    stacks
      .filter((s) => {
        const result = evaluate(s, ctx);
        return !result.rejected.length && result.score >= 70;
      })
      .map((s) => s.map((g) => g.id).sort().join("+")),
  );
}

describe("running out", () => {
  it.each([0, 1, 2, 3, 4, 5])("shows every passing combination once, then stops (seed %i)", (seed) => {
    const wardrobe = randomWardrobe(seed, 22);
    const ctx = context({ occasion: OCCASIONS[seed % 3]! });
    const session = createOutfitSession(wardrobe, ctx);
    const outfits = take(session, 100_000);
    const shown = outfits.map((o) => mains(o, wardrobe).sort().join("+"));
    expect(new Set(shown).size).toBe(shown.length);
    expect(new Set(shown)).toEqual(bruteForce(wardrobe, ctx));
    const last = session.current();
    expect(session.next()).toBeNull();
    expect(session.current()).toBe(last);
    expect(session.peek(3)).toEqual([]);
  });

  it("does not pad one good outfit with bad ones", () => {
    const wardrobe = [garment("a", "knit polo", "cream"), garment("b", "chinos", "navy"), garment("c", "derby", "dark brown")];
    const session = createOutfitSession(wardrobe, context({ weather: { tempC: 21, rain: false } }));
    expect(session.first()?.pieceIds).toEqual(["a", "b", "c"]);
    expect(session.next()).toBeNull();
    expect(session.current()?.pieceIds).toEqual(["a", "b", "c"]);
  });
});

describe("taste and history", () => {
  const wardrobe = randomWardrobe(5, 80);
  const ctx = context();
  const days = Array.from({ length: 30 }, (_, i) => `2027-03-${String(i + 1).padStart(2, "0")}`);

  it("never shows a disliked outfit, whatever watch or belt it had", () => {
    const disliked = keys(wardrobe, ctx, 8);
    const after = take(createOutfitSession(wardrobe, context({ disliked })), 60);
    for (const outfit of after) {
      expect(disliked).not.toContain(outfit.key);
      for (const key of disliked) {
        const clothes = key.split("+").filter((id) => MAIN.has(wardrobe.find((g) => g.id === id)!.slot));
        expect(mains(outfit, wardrobe).sort()).not.toEqual(clothes.sort());
      }
    }
  });

  it("does not open with what was just worn", () => {
    for (const day of days) {
      const today = context({ day });
      const pick = createOutfitSession(wardrobe, today).first()!;
      const worn = context({ day, history: [{ day: "2027-02-28", pieceIds: pick.pieceIds }] });
      const age = Number(day.slice(-2));
      const second = createOutfitSession(wardrobe, worn).first()!;
      if (age < 8) expect(second.key).not.toBe(pick.key);
      // After two weeks the history no longer counts.
      if (age > 14) expect(second.key).toBe(pick.key);
    }
  });

  it("lets the other trousers go first after one pair was worn, fading with time", () => {
    const small = [
      garment("a", "knit polo", "cream"), garment("b", "chinos", "navy"), garment("c", "chinos", "brown"),
      garment("d", "derby", "dark brown"),
    ];
    // Count the days that open on trousers "b", having worn them `ago` days before (none when undefined).
    const march = days.slice(16); // the 17th to the 30th, so that every `ago` stays inside March
    const opens = (ago?: number) =>
      march.filter((day) => {
        const before = `2027-03-${String(Number(day.slice(-2)) - (ago ?? 0)).padStart(2, "0")}`;
        const history = ago === undefined ? [] : [{ day: before, pieceIds: ["b"] }];
        return keys(small, context({ day, history, weather: { tempC: 21, rain: false } }), 1)[0] === "a+b+d";
      }).length;
    expect(opens()).toBeGreaterThan(3);
    expect(opens(1)).toBeLessThan(opens());
    expect(opens(1)).toBeLessThanOrEqual(opens(10));
    expect(opens(15)).toBe(opens());
  });

  it("gives liked outfits and favourite pieces a boost", () => {
    const small = [
      garment("a", "knit polo", "cream"), garment("b", "chinos", "navy"), garment("d", "derby", "dark brown"),
      garment("e", "derby", "dark brown"),
    ];
    const opens = (clothes: Garment[], liked: string[]) =>
      days.filter((day) => keys(clothes, context({ day, liked, weather: { tempC: 21, rain: false } }), 1)[0] === "a+b+e").length;
    const plain = opens(small, []);
    expect(opens(small, ["a+b+e"])).toBeGreaterThan(plain + 5);
    expect(opens(small.map((g) => ({ ...g, favourite: g.id === "e" })), [])).toBeGreaterThan(plain);
  });

  it("opens with a high score", () => {
    for (const day of days.slice(0, 10)) {
      expect(createOutfitSession(wardrobe, context({ day })).first()!.score).toBeGreaterThanOrEqual(85);
    }
  });
});

describe("optional pieces", () => {
  const closet = [
    garment("shirt", "oxford shirt", "white"), garment("knit", "fine knit sweater", "mid grey"),
    garment("jacket", "sport coat", "navy"), garment("coat", "wool overcoat", "camel"),
    garment("trousers", "flannel trousers", "charcoal"), garment("chinos", "chinos", "beige"),
    garment("shoes", "derby", "dark brown"), garment("belt", "leather belt", "dark brown"),
    garment("black-belt", "leather belt", "black"), garment("socks", "socks", "navy"),
    garment("watch", "dress watch", "charcoal"), garment("tie", "knit tie", "navy"), garment("scarf", "scarf", "navy"),
  ];
  const first = (occasion: Occasion, tempC: number) =>
    createOutfitSession(closet, context({ occasion, weather: { tempC, rain: false } })).first()!.pieceIds;

  it("wraps up when it is cold and leaves the coat off when it is warm", () => {
    expect(first("work", 2)).toEqual(expect.arrayContaining(["coat", "belt", "socks", "watch"]));
    expect(first("work", 2)).not.toContain("black-belt");
    expect(first("work", 19)).not.toContain("coat");
  });

  it("brings a jacket to work and a tie to an event", () => {
    expect(first("work", 14)).toContain("jacket");
    expect(first("event", 14)).toEqual(expect.arrayContaining(["jacket", "tie"]));
    expect(first("everyday", 21)).not.toContain("tie");
  });

  it("brings the trousers with a suit jacket", () => {
    const suit = [
      garment("shirt", "dress shirt", "white"), garment("jacket", "suit jacket", "navy", { setId: "s" }),
      garment("trousers", "suit trousers", "navy", { setId: "s" }), garment("jeans", "jeans", "indigo denim"),
      garment("shoes", "oxford shoes", "black"),
    ];
    const outfits = take(createOutfitSession(suit, context({ occasion: "event", weather: { tempC: 14, rain: false } })), 9);
    expect(outfits[0]?.pieceIds).toEqual(["jacket", "shirt", "shoes", "trousers"]);
    for (const o of outfits) expect(o.pieceIds.includes("jacket") && o.pieceIds.includes("jeans")).toBe(false);
    expect(outfits[0]?.reason).toMatch(/^A navy suit, /);
  });

  it("writes reasons that match the outfit", () => {
    const clothes = [garment("a", "knit polo", "navy"), garment("b", "chinos", "stone"), garment("c", "leather loafers", "brown")];
    const reason = (tempC: number, rain: boolean) =>
      createOutfitSession(clothes, context({ weather: { tempC, rain } })).first()?.reason;
    expect(reason(23, false)).toBe("Navy and stone, the brown loafers finish the outfit.");
    expect(reason(20, true)).toMatch(/^Navy and stone, the .*brown.*loafers .*\.$/);
  });
});

describe("gap", () => {
  const top = () => garment("t", "knit polo", "cream");
  const trousers = () => garment("b", "chinos", "navy");
  const shoes = () => garment("s", "derby", "dark brown");
  const gapOf = (wardrobe: Garment[], extra: Partial<OutfitContext> = {}) =>
    createOutfitSession(wardrobe, context({ weather: { tempC: 21, rain: false }, ...extra })).gap();

  it("asks for what is missing", () => {
    expect(gapOf([top(), trousers()])).toEqual({ missing: ["shoes"], message: "Add a pair of shoes to get your first outfit." });
    expect(gapOf([])).toEqual({
      missing: ["base", "bottom", "shoes"],
      message: "Add a top, a pair of trousers and a pair of shoes to get your first outfit.",
    });
    expect(gapOf([top(), trousers(), shoes()])).toBeNull();
  });

  it("says when the pieces are there but not ready", () => {
    expect(gapOf([top(), trousers(), { ...shoes(), unavailable: true }])?.message).toBe("Your shoes are in the wash or not ready yet.");
  });

  it.each<[string, Garment[], Partial<OutfitContext>, RegExp]>([
    ["suede in rain", [top(), trousers(), garment("s", "suede loafers", "brown")], { weather: { tempC: 15, rain: true } }, /suede/],
    ["shorts in the cold", [top(), garment("b", "tailored shorts", "navy"), shoes()], { weather: { tempC: 8, rain: false } }, /long trousers/],
    ["only loud tops", [garment("t", "knit polo", "#1F4FD8"), trousers(), shoes()], {}, /quiet colour/],
    ["only skinny trousers", [top(), garment("b", "chinos", "navy", { fit: "skinny" }), shoes()], {}, /straight or relaxed/],
    ["too little for the cold", [top(), trousers(), shoes()], { weather: { tempC: -5, rain: false } }, /warm layer/],
    ["too warm for the heat", [garment("t", "heavy knit sweater", "navy", { warmth: 5 }), trousers(), shoes()], { weather: { tempC: 30, rain: false } }, /lighter top/],
    ["sportswear for an event", [garment("t", "t-shirt", "white"), garment("b", "joggers", "navy"), garment("s", "running shoes", "white")], { occasion: "event" }, /dress shirt.*tailored trousers.*leather shoes/],
    ["mild clothes in the cold", [top(), trousers(), shoes(), garment("c", "wool overcoat", "navy")], { weather: { tempC: 3, rain: false } }, /cold/],
    ["two accents", [garment("t", "knit polo", "burgundy"), garment("b", "chinos", "forest green"), shoes()], {}, /navy or stone/],
  ])("explains %s", (_, wardrobe, extra, message) => {
    const gap = gapOf(wardrobe, extra);
    expect(gap?.message).toMatch(message);
    expect(gap?.message).not.toContain("!");
    expect(gap?.missing.length).toBeGreaterThan(0);
  });

  it("explains a dislike, a forced piece and an unavailable one", () => {
    const all = [top(), trousers(), shoes()];
    expect(gapOf(all, { disliked: ["b+s+t"] })?.message).toMatch(/passed on every outfit/);
    expect(gapOf([...all, garment("x", "chinos", "#1F4FD8")], { mustInclude: ["x"] })?.message).toMatch(/in the wash|picked/);
    expect(gapOf([...all, garment("j", "suit jacket", "navy", { setId: "z" })], { mustInclude: ["j"] })?.message).toMatch(/piece you picked/);
    expect(gapOf(all, { mustInclude: ["gone"] })?.message).toMatch(/in the wash or still processing/);
  });
});
