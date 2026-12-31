// OutfitContext.style: what it may change (which passing outfit comes first, the tie at work) and what not.
import { describe, expect, it } from "vitest";
import { createOutfitSession, evaluate } from "../../src/engine";
import { STYLES } from "../../src/engine/style";
import { TIES } from "../../src/engine/taxonomy";
import type { Garment, Occasion, Outfit, OutfitContext, StyleId } from "../../src/shared/types";
import { context, garment, randomWardrobe } from "./wardrobe";

const IDS = Object.keys(STYLES) as StyleId[];

const rich = [
  ["dress shirt", "white"], ["oxford shirt", "light blue"], ["knit polo", "navy"], ["knit polo", "cream"],
  ["fine knit sweater", "mid grey"], ["overshirt", "olive"], ["suit jacket", "navy", "a"], ["suit trousers", "navy", "a"],
  ["sport coat", "brown"], ["unstructured blazer", "navy"], ["casual suit jacket", "stone", "b"],
  ["casual suit trousers", "stone", "b"], ["flannel trousers", "mid grey"], ["chinos", "beige"], ["chinos", "navy"],
  ["jeans", "indigo denim"], ["oxford shoes", "black"], ["derby", "dark brown"], ["suede loafers", "brown"],
  ["suede chukka", "dark brown"], ["minimal leather sneakers", "white"], ["leather belt", "black"],
  ["leather belt", "dark brown"], ["leather belt", "brown"], ["socks", "navy"], ["socks", "charcoal"],
  ["dress watch", "black"], ["sports watch", "navy"], ["knit tie", "navy"],
].map(([sub, colour, set], i) => garment(`r${String(i).padStart(2, "0")}`, sub!, colour!, set ? { setId: set } : {}));

const subs = (o: Outfit, wardrobe: Garment[]) => o.pieceIds.map((id) => wardrobe.find((g) => g.id === id)!.sub);
const days = Array.from({ length: 60 }, (_, i) => `2027-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, "0")}`);
const ctxOf = (occasion: Occasion, style: StyleId | undefined, day = days[0]!) =>
  context({ occasion, style, day, weather: { tempC: 15, rain: false } });

/** The opening outfit of each day. */
const openings = (occasion: Occasion, style: StyleId) =>
  days.map((day) => createOutfitSession(rich, ctxOf(occasion, style, day)).first()!);

function sequence(wardrobe: Garment[], ctx: OutfitContext, count: number): Outfit[] {
  const session = createOutfitSession(wardrobe, ctx);
  const out: Outfit[] = [];
  for (let o = session.first(); o && out.length < count; o = session.next()) out.push(o);
  return out;
}

describe("style", () => {
  it.each(["everyday", "work", "dinner", "travel"] as const)("opens %s differently from a rich wardrobe", (occasion) => {
    const picks = Object.fromEntries(IDS.map((id) => [id, openings(occasion, id)])) as Record<StyleId, Outfit[]>;
    for (const id of IDS) {
      for (const o of picks[id]) {
        const pieces = o.pieceIds.map((p) => rich.find((g) => g.id === p)!);
        const result = evaluate(pieces, ctxOf(occasion, id));
        expect(result.rejected).toEqual([]);
        expect(result.score).toBe(o.score);
        expect(o.score).toBeGreaterThanOrEqual(70);
      }
    }
    const formality = (id: StyleId) => picks[id].reduce((sum, o) => {
      const clothes = o.pieceIds.map((p) => rich.find((g) => g.id === p)!).filter((g) => !["belt", "socks", "watch", "accessory"].includes(g.slot));
      return sum + clothes.reduce((n, g) => n + g.formality, 0) / clothes.length;
    }, 0) / days.length;
    const share = (id: StyleId, wanted: string[]) =>
      picks[id].filter((o) => subs(o, rich).some((s) => wanted.includes(s))).length / days.length;
    const casual = ["jeans", "chinos", "minimal leather sneakers", "overshirt"];
    const soft = ["sport coat", "unstructured blazer", "casual suit jacket"];

    expect(formality("smart-casual")).toBeLessThan(formality("old-money") - 0.15);
    expect(share("smart-casual", casual)).toBeGreaterThan(share("old-money", casual));
    expect(share("relaxed-tailoring", soft)).toBeGreaterThan(share("smart-casual", soft));
    expect(share("smart-casual", ["suit jacket"])).toBeLessThanOrEqual(share("old-money", ["suit jacket"]));
    for (const id of ["smart-casual", "relaxed-tailoring"] as const) {
      const changed = picks[id].filter((o, i) => o.key !== picks["old-money"][i]!.key).length;
      expect(changed).toBeGreaterThan(days.length / 2);
    }
  });

  it("is old-money when not given", () => {
    for (const occasion of ["everyday", "work", "event"] as const) {
      expect(sequence(rich, ctxOf(occasion, undefined), 15)).toEqual(sequence(rich, ctxOf(occasion, "old-money"), 15));
    }
  });

  it("leaves an event to its dress code", () => {
    const usual = sequence(rich, ctxOf("event", "old-money"), 15);
    for (const id of IDS) expect(sequence(rich, ctxOf("event", id), 15)).toEqual(usual);
  });

  it("wears no tie to work outside old-money, unless it is picked", () => {
    const tied = (id: StyleId) => sequence(rich, ctxOf("work", id), 40).filter((o) => subs(o, rich).some((s) => TIES.has(s))).length;
    expect(tied("old-money")).toBeGreaterThan(0);
    expect(tied("smart-casual")).toBe(0);
    expect(tied("relaxed-tailoring")).toBe(0);
    const tie = rich.find((g) => g.sub === "knit tie")!;
    const forced = createOutfitSession(rich, { ...ctxOf("work", "smart-casual"), mustInclude: [tie.id] }).first();
    expect(forced?.pieceIds).toContain(tie.id);
  });

  // The same combinations in another order: nothing is added that a rule or the score refuses, nothing is lost.
  it.each([0, 1, 2, 3])("offers the same clothing in every style, clashing wardrobes included (seed %i)", (seed) => {
    const wardrobe = randomWardrobe(seed, 22);
    const clothing = new Set(wardrobe.filter((g) => !["belt", "socks", "watch", "accessory"].includes(g.slot)).map((g) => g.id));
    for (const occasion of ["everyday", "work", "dinner"] as const) {
      const offered = IDS.map((id) =>
        sequence(wardrobe, ctxOf(occasion, id), 100_000).map((o) => o.pieceIds.filter((p) => clothing.has(p)).join("+")).sort());
      expect(offered[1]).toEqual(offered[0]);
      expect(offered[2]).toEqual(offered[0]);
    }
  });
});
