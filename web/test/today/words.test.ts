import { describe, expect, it } from "vitest";
import { factOf, metaOf, outfitName } from "../../src/screens/today/words";
import type { Garment, Slot } from "../../src/shared/types";

const piece = (slot: Slot, sub: string, hex: string, more: Partial<Garment> = {}) =>
  ({ id: sub, name: "My own name", slot, sub, hex, fit: "straight", ...more }) as Garment;

describe("an outfit's name", () => {
  it("is the colour and kind of the outermost top and the trousers", () => {
    expect(outfitName([piece("base", "t-shirt", "#F7F5F0"), piece("mid", "heavy knit sweater", "#EDE6D3"), piece("bottom", "jeans", "#46688F")]))
      .toBe("Cream knit, blue jeans");
  });
  it("says suit when the jacket and trousers are one", () => {
    expect(outfitName([piece("outer", "suit jacket", "#1F2A44", { setId: "a" }), piece("bottom", "suit trousers", "#1F2A44", { setId: "a" })]))
      .toBe("Navy suit");
  });
});

describe("a garment's line", () => {
  it("is kind, colour and fit, with no fit where it means nothing", () => {
    expect(metaOf(piece("base", "t-shirt", "#F7F5F0"))).toBe("T-shirt, white, straight");
    expect(metaOf(piece("shoes", "derby", "#402C20"))).toBe("Derby, dark brown");
  });
});

describe("the reason line", () => {
  it.each([
    ["Navy and stone, the whole outfit is ready for the rain.", "Ready for the rain"],
    ["Navy and stone, the brown leather loafers are right for the rain.", "Leather for the rain"],
    ["Navy and stone, everything is cool to wear on a warm day.", "Cool for a warm day"],
    ["Navy and stone, the layers are right for a cold day.", "Layered for the cold"],
    ["Navy and stone, the belt and loafers are both brown.", "Brown belt and loafers"],
  ])("keeps what can be checked: %s", (reason, fact) => expect(factOf(reason)).toBe(fact));

  it.each([
    "Navy and stone, the outfit is right for an everyday look.",
    "Navy and stone, the brown loafers finish the outfit.",
    "Navy and stone, the brown loafers sit easily with the other colours.",
    "",
  ])("says nothing otherwise: %s", (reason) => expect(factOf(reason)).toBe(""));
});
