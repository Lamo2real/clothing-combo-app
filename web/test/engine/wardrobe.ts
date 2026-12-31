// Seeded wardrobes and contexts for the property tests and the benchmark.
import { PALETTE } from "../../src/engine/palette";
import { SET_JACKETS, subDefaults, TAXONOMY } from "../../src/engine/taxonomy";
import type { Garment, OutfitContext, Pattern, Slot } from "../../src/shared/types";
import { hexOf } from "./fixtures";

export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 48271 + 11) % 2147483647;
    return a / 2147483647;
  };
}

/** A ready garment with the taxonomy defaults for its subcategory. */
export function garment(id: string, sub: string, colour: string, extra: Partial<Garment> = {}): Garment {
  const d = subDefaults(sub);
  if (!d) throw new Error(`unknown sub ${sub}`);
  return {
    id, sub, slot: d.slot, formality: d.formality, warmth: d.warmth, fit: "straight", pattern: "solid",
    texture: d.texture, hex: colour.startsWith("#") ? colour : hexOf(colour), name: `${colour} ${sub}`,
    status: "ready", unavailable: false, favourite: false, createdAt: "2026-01-01", updatedAt: "2026-01-01", version: 1,
    ...extra,
  };
}

export const context = (extra: Partial<OutfitContext> = {}): OutfitContext => ({
  occasion: "everyday", weather: { tempC: 15, rain: false }, day: "2026-12-31",
  history: [], disliked: [], liked: [], ...extra,
});

// Roughly how a real wardrobe is shared out between the slots.
const SHARE: [Slot, number][] = [
  ["base", 24], ["mid", 12], ["outer", 10], ["coat", 5], ["bottom", 18], ["shoes", 12],
  ["belt", 6], ["watch", 2], ["accessory", 5], ["socks", 6],
];
const QUIET = PALETTE.filter((p) => p.role !== "accent");

/** `messy` adds everything the engine has to leave out: loud colours, odd fits, unready and unavailable. */
export function randomWardrobe(seed: number, size: number, messy = true): Garment[] {
  const next = random(seed + 1);
  const one = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const out: Garment[] = [];
  while (out.length < size) {
    let ticket = next() * 100;
    const slot = SHARE.find(([, share]) => (ticket -= share) < 0)?.[0] ?? "socks";
    const d = one(TAXONOMY.filter((t) => t.slot === slot));
    const colour = messy && next() < 0.04 ? one(["#C8102E", "#F2C200", "#1F4FD8"]) : next() < 0.85 ? one(QUIET).name : one(PALETTE).name;
    const id = `g${String(out.length).padStart(4, "0")}`;
    const patterned = next() < 0.08;
    const piece = garment(id, d.sub, colour, {
      fit: d.fits.length ? (messy && next() < 0.04 ? one(["skinny", "oversized", "slim"] as const) : one(d.fits)) : "straight",
      pattern: patterned ? one<Pattern>(["stripe", "check"]) : "solid",
      scale: patterned ? one(["small", "medium", "large"] as const) : undefined,
      status: messy && next() < 0.05 ? one(["queued", "processing", "review", "failed"] as const) : "ready",
      unavailable: messy && next() < 0.05,
      favourite: next() < 0.08,
    });
    out.push(piece);
    if (SET_JACKETS.has(d.sub)) {
      const trousers = d.sub === "suit jacket" ? "suit trousers" : d.sub === "linen suit jacket" ? "linen trousers" : "casual suit trousers";
      piece.setId = `set-${id}`;
      out.push(garment(`${id}t`, trousers, colour, { setId: piece.setId }));
    }
  }
  return out;
}
