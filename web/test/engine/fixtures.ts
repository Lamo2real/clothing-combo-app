// The 40 reference fixtures of style.md section 6, turned into engine pieces.
// fixtures.json is the section's JSON block, unchanged.
import { PALETTE } from "../../src/engine/palette";
import type { Occasion, Piece } from "../../src/shared/types";
import raw from "./fixtures.json";

export interface Fixture {
  id: string;
  occasion: Occasion;
  temp_c: number;
  rain: boolean;
  expect: "pass" | "reject" | "low";
  rules: string[];
  score: number;
  reason: string;
  items: {
    sub: string; colour: string; hex?: string; slot: string; formality: number; warmth: number;
    fit?: string; pattern?: string; scale?: string; texture?: string; set_id?: string;
  }[];
}

export const FIXTURES = raw as Fixture[];

export const hexOf = (colour: string): string => {
  const found = PALETTE.find((p) => p.name === colour);
  if (!found) throw new Error(`no palette colour ${colour}`);
  return found.hex;
};

export const piecesOf = (fixture: Fixture): Piece[] =>
  fixture.items.map(({ colour, hex, set_id, ...item }, i) => ({
    ...(item as Omit<Piece, "id" | "hex">),
    id: `${fixture.id}-${i}`,
    hex: hex ?? hexOf(colour),
    setId: set_id,
  }));

export const contextOf = (f: Fixture) => ({ occasion: f.occasion, weather: { tempC: f.temp_c, rain: f.rain } });
