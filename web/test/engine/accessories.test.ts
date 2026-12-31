// style.md 4.3 "Choosing accessories", over every palette colour of trousers and shoes and every pair of owned pieces.
import { describe, expect, it } from "vitest";
import { BARE, choose, judge, mayGoBare } from "../../src/engine/accessories";
import { createOutfitSession } from "../../src/engine";
import { feature, type Feature } from "../../src/engine/look";
import { BROWNS, PALETTE } from "../../src/engine/palette";
import { TAXONOMY } from "../../src/engine/taxonomy";
import { context, garment } from "./wardrobe";

const COLOURS = PALETTE.map((p) => p.name);
const of = (sub: string) => COLOURS.map((c) => feature(garment(`${sub} ${c}`, sub, c)));
const trousers = of("chinos");
const SHOES = ["derby", "leather loafers", "chelsea boots", "minimal leather sneakers"].flatMap(of);
const socks = of("socks");
const belts = [...of("leather belt"), ...of("suede belt")];

/** Every set of one or two of the pieces; a chooser that orders each pair right orders any set right. */
const sets = (list: readonly Feature[]) => list.flatMap((a, i) => list.slice(i).map((b) => (a === b ? [a] : [a, b])));
const SOCK_SETS = sets(socks);
const BELT_SETS = sets(belts);

const brown = (f: Feature) => BROWNS.has(f.palette.name);
const name = (f: Feature) => f.palette.name;

/** The paragraph, written out again and apart from the tables: 1 to 3 for a listed pair, 9 for never. */
function listed(sock: Feature, bottom: Feature, shoe: Feature): number {
  const light = bottom.L >= 0.65;
  if (brown(sock) && name(shoe) === "black") return 9;
  if (["black", "charcoal"].includes(name(sock)) && brown(shoe) && light) return 9;
  if (sock.palette.family === "white" && !light && shoe.palette.family !== "white") return 9;
  if (sock.palette.family === bottom.palette.family && sock.L - bottom.L <= 0.12) return 1;
  if (["navy", "midnight navy", "charcoal"].includes(name(sock)) && ["blue", "grey", "black"].includes(bottom.palette.family)) return 2;
  if (light && sock.palette.family === shoe.palette.family && sock.L <= shoe.L) return 3;
  return sock.palette.role === "accent" ? 7 : 5;
}

describe("socks, every trousers, shoes and owned set", () => {
  it("leave the ankle bare only in loafers and sneakers, from 12 degrees", () => {
    const bare = (tempC: number) => TAXONOMY.filter((t) => t.slot === "shoes")
      .filter((t) => mayGoBare(feature(garment(t.sub, t.sub, "brown")), tempC)).map((t) => t.sub);
    expect(bare(11)).toEqual([]);
    expect(bare(12)).toEqual(["leather loafers", "suede loafers", "minimal leather sneakers", "running shoes"]);
  });

  it.each([3, 20])("keep the order and the never rules at %i degrees", (tempC) => {
    let checked = 0;
    const wrong: string[] = [];
    for (const bottom of trousers) {
      for (const shoe of SHOES) {
        const bare = mayGoBare(shoe, tempC);
        for (const owned of SOCK_SETS) {
          checked++;
          const first = choose("socks", owned, { bottom, shoes: shoe }, 0, bare ? BARE : Infinity)[0]?.[0];
          const best = Math.min(...owned.map((s) => listed(s, bottom, shoe)));
          const got = first ? listed(first, bottom, shoe) : undefined;
          // None: only when nothing listed is owned and the ankle may show, or nothing may be worn at all.
          const fine = first ? got === best && got !== 9 : best === 9 || (bare && best > 3);
          if (!fine) wrong.push(`${name(bottom)} / ${name(shoe)} ${shoe.sub}: ${owned.map(name).join("+")} gave ${first && name(first)}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(checked).toBe(24 * 96 * 300);
  });
});

describe("belts, every trousers, shoes and owned set", () => {
  it("give brown with brown, black with black only, the closest first", () => {
    const wrong: string[] = [];
    for (const bottom of trousers) {
      for (const shoe of SHOES.filter((s) => !s.sneaker)) {
        const worn = { bottom, shoes: shoe };
        const value = (b: Feature) => judge("belt", b, worn).value;
        for (const owned of BELT_SETS) {
          const first = choose("belt", owned, worn)[0]?.[0];
          const allowed = owned.filter((b) => b.palette === shoe.palette || (brown(b) && brown(shoe)));
          const fine = first
            ? allowed.includes(first) && allowed.every((b) => value(b) <= value(first)) &&
              (name(first) === "black") === (name(shoe) === "black")
            : !allowed.length;
          if (!fine) wrong.push(`${name(shoe)}: ${owned.map(name).join("+")} gave ${first && name(first)}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it("score brown with brown 1, 0.8 or 0.65, a suede mismatch a tenth less", () => {
    for (const shoes of SHOES.filter((s) => !s.sneaker && brown(s))) {
      for (const belt of belts.filter(brown)) {
        const base = belt.palette === shoes.palette ? 1 : Math.abs(belt.L - shoes.L) <= 0.15 ? 0.8 : 0.65;
        expect(judge("belt", belt, { shoes }).value).toBeCloseTo(base - (belt.suede === shoes.suede ? 0 : 0.1));
      }
    }
  });
});

describe("tan shoes", () => {
  it.each(trousers.map(name))("get a brown belt whenever one is owned and the outfit is offered (%s trousers)", (colour) => {
    for (const belt of [...BROWNS]) {
      for (const other of ["black", "navy", "white", "mid grey"]) {
        const wardrobe = [
          garment("a", "oxford shirt", "white"), garment("b", "chinos", colour), garment("c", "derby", "tan"),
          garment("d", "leather belt", belt), garment("e", "leather belt", other),
        ];
        const outfit = createOutfitSession(wardrobe, context({ weather: { tempC: 20, rain: false } })).first();
        if (!outfit) continue;
        expect(outfit.pieceIds, `${belt} or ${other}`).not.toContain("e");
        // A belt that would take the outfit below the offering score is left off.
        if (outfit.score >= 75) expect(outfit.pieceIds, `${belt} or ${other}`).toContain("d");
      }
    }
  });
});

describe("ties", () => {
  it("are darker than the shirt, muted and never white, or left off", () => {
    const shirts = of("dress shirt");
    const ties = of("tie");
    for (const shirt of shirts) {
      for (const owned of sets(ties)) {
        const suitable = owned.filter((t) => t.palette.family !== "white" && t.C <= 0.11 && t.L < shirt.L);
        const first = choose("tie", owned, { shirt })[0]?.[0];
        if (first) expect(suitable).toContain(first);
        else expect(suitable).toEqual([]);
      }
    }
  });
});
