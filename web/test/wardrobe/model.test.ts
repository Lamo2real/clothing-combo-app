import { describe, expect, it } from "vitest";
import { demoWardrobe } from "../../src/data/mock/wardrobe";
import { changes } from "../../src/screens/wardrobe/EditForm";
import { columnsFor, visibleRows } from "../../src/screens/wardrobe/Grid";
import { ago, gaps, NO_QUERY, partners, select, suitCandidates, wearStats } from "../../src/screens/wardrobe/model";
import type { Garment } from "../../src/shared/types";

const demo = demoWardrobe(Date.UTC(2026, 0, 1));
const named = (name: string) => demo.find((g) => g.name === name)!;
const names = (list: Garment[]) => list.map((g) => g.name);

describe("finding clothes", () => {
  const wear = wearStats([
    { day: "2026-03-01", pieceIds: [named("Navy knit polo").id, named("Beige chinos").id] },
    { day: "2026-03-05", pieceIds: [named("Navy knit polo").id] },
  ]);

  it("counts wear and remembers the latest day, whatever the order", () => {
    expect(wear.get(named("Navy knit polo").id)).toEqual({ count: 2, last: "2026-03-05" });
    expect(ago("2026-03-05", "2026-03-06")).toBe("yesterday");
    expect(ago("2026-03-05", "2026-04-05")).toBe("4 weeks ago");
  });

  it("searches name, type, colour and fabric, ignoring accents", () => {
    const find = (text: string) => names(select(demo, { ...NO_QUERY, text }, wear));
    expect(find("pique burgundy")).toEqual(["Burgundy piqué polo"]);
    expect(find("navy suit")).toEqual(["Navy suit jacket", "Navy suit trousers"]);
    expect(find("zzz")).toEqual([]);
  });

  it("filters by kind and state", () => {
    const shoes = select(demo, { ...NO_QUERY, category: "shoes" }, wear);
    expect(shoes.length).toBeGreaterThan(3);
    expect(shoes.every((g) => g.slot === "shoes")).toBe(true);
    expect(select(demo, { ...NO_QUERY, flags: ["favourite"] }, wear)).toHaveLength(2);
    expect(names(select(demo, { ...NO_QUERY, flags: ["unworn"], category: "trousers" }, wear))).not.toContain("Beige chinos");
  });

  it("sorts by wear", () => {
    expect(select(demo, { ...NO_QUERY, sort: "most" }, wear)[0]!.name).toBe("Navy knit polo");
    expect(select(demo, { ...NO_QUERY, sort: "recent" }, wear).slice(0, 2).map((g) => g.name)).toEqual(["Navy knit polo", "Beige chinos"]);
    expect(select(demo, { ...NO_QUERY, sort: "least" }, wear).at(-1)!.name).toBe("Navy knit polo");
  });
});

describe("suits", () => {
  it("offers trousers for a jacket, same colour first, and nothing already in a suit", () => {
    const jacket = { ...named("Navy suit jacket"), setId: undefined };
    const trousers = { ...named("Navy suit trousers"), setId: undefined };
    const rest = demo.filter((g) => g.id !== jacket.id && g.id !== trousers.id);
    const offered = suitCandidates(jacket, [...rest, jacket, trousers]);
    expect(offered[0]!.name).toBe("Navy suit trousers");
    expect(names(offered)).not.toContain("Wide indigo jeans");
    expect(names(offered)).not.toContain("Charcoal suit trousers");
    expect(names(partners(named("Navy suit jacket"), demo))).toEqual(["Navy suit trousers"]);
  });

  it("does not make a suit out of a sport coat", () => {
    expect(suitCandidates(named("Brown herringbone sport coat"), demo)).toEqual([]);
  });
});

describe("gaps worth filling", () => {
  it("finds nothing in the full demo wardrobe", () => expect(gaps(demo)).toEqual([]));

  it("names what stops any outfit", () => {
    expect(gaps([]).map((g) => g.id)).toEqual(["tops", "trousers", "shoes"]);
  });

  it("points at a suit jacket with no trousers, suede-only shoes and a missing belt", () => {
    const jacket = named("Navy suit jacket");
    const found = gaps([named("Navy knit polo"), named("Beige chinos"), named("Tobacco suede loafers"), jacket]);
    expect(found.find((g) => g.id === "suit")?.garment).toBe(jacket.id);
    expect(found.map((g) => g.id)).toEqual(["suit", "rain", "brown-belt"]);
  });
});

describe("edits", () => {
  it("sends only what changed", () => {
    const g = named("Navy knit polo");
    expect(changes(g, g)).toEqual({});
    expect(changes(g, { ...g, name: "Best polo", warmth: 2 })).toEqual({ name: "Best polo", warmth: 2 });
  });
});

describe("the virtual grid", () => {
  it("has three columns on phones and five to eight on computers", () => {
    expect([360, 375, 390, 700].map(columnsFor)).toEqual([3, 3, 3, 4]);
    expect([804, 1156, 1220, 1436, 1900].map(columnsFor)).toEqual([5, 6, 6, 7, 8]);
  });

  it("draws only the rows near the screen", () => {
    expect(visibleRows(300, 800, 260, 750)).toEqual([0, 5]);
    expect(visibleRows(-26_000, 800, 260, 750)).toEqual([97, 107]);
    expect(visibleRows(-999_999, 800, 260, 3)).toEqual([2, 3]);
  });
});
