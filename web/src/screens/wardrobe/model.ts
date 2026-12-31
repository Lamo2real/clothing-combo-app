// Everything the wardrobe works out from the garments: words, filters, sorting, wear counts, gaps and suits.
import { nearestPalette } from "../../engine/color";
import { PALETTE } from "../../engine/palette";
import { SET_JACKETS } from "../../engine/taxonomy";
import type { Garment, Slot, WearEvent } from "../../shared/types";

export const colourName = (hex: string, sub?: string) => nearestPalette(hex, sub).entry.name;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const CATEGORIES = [
  { id: "all", label: "All", slots: [] },
  { id: "tops", label: "Tops", slots: ["base", "mid"] },
  { id: "trousers", label: "Trousers", slots: ["bottom"] },
  { id: "jackets", label: "Jackets and coats", slots: ["outer", "coat"] },
  { id: "shoes", label: "Shoes", slots: ["shoes"] },
  { id: "extras", label: "Accessories", slots: ["belt", "watch", "accessory", "socks"] },
] as const satisfies readonly { id: string; label: string; slots: readonly Slot[] }[];
export type Category = (typeof CATEGORIES)[number]["id"];

export const FLAGS = [
  { id: "favourite", label: "Favourites" },
  { id: "wash", label: "In the wash" },
  { id: "attention", label: "Needs attention" },
  { id: "unworn", label: "Not worn lately" },
] as const;
export type Flag = (typeof FLAGS)[number]["id"];

export const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name" },
  { value: "colour", label: "Colour" },
  { value: "most", label: "Worn most" },
  { value: "least", label: "Worn least" },
  { value: "recent", label: "Worn recently" },
] as const;
export type Sort = (typeof SORTS)[number]["value"];

export interface Query { text: string; category: Category; flags: readonly Flag[]; sort: Sort }
export const NO_QUERY: Query = { text: "", category: "all", flags: [], sort: "newest" };

export interface Wear { count: number; last: string }
/** The app keeps the last 90 days of the wear log, so these counts cover that long. */
export const WEAR_DAYS = 90;

export function wearStats(events: readonly WearEvent[]): Map<string, Wear> {
  const out = new Map<string, Wear>();
  for (const { day, pieceIds } of events) {
    for (const id of pieceIds) {
      const seen = out.get(id);
      out.set(id, { count: (seen?.count ?? 0) + 1, last: seen && seen.last > day ? seen.last : day });
    }
  }
  return out;
}

export function ago(day: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(day)) / 86400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

export const needsAttention = (g: Garment) => g.status === "review" || g.status === "failed";

/** A short word for a tile or a detail line; undefined when there is nothing to say. */
export function stateWord(g: Garment): string | undefined {
  if (g.status === "queued" || g.status === "processing") return "Processing";
  if (g.status === "review") return "Check this";
  if (g.status === "failed") return "Did not work";
  return g.unavailable ? "In the wash" : undefined;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const order = new Map(PALETTE.map((p, i) => [p.name, i]));

export function select(garments: readonly Garment[], query: Query, wear: Map<string, Wear>): Garment[] {
  const words = plain(query.text).split(/\s+/).filter(Boolean);
  const slots: readonly Slot[] = CATEGORIES.find((c) => c.id === query.category)!.slots;
  const has: Record<Flag, (g: Garment) => boolean> = {
    favourite: (g) => g.favourite,
    wash: (g) => g.unavailable,
    attention: needsAttention,
    unworn: (g) => g.status === "ready" && !wear.has(g.id),
  };
  const out = garments.filter((g) => {
    if (slots.length && !slots.includes(g.slot)) return false;
    if (!query.flags.every((f) => has[f](g))) return false;
    if (!words.length) return true;
    const about = plain(`${g.name} ${g.sub} ${colourName(g.hex, g.sub)} ${g.texture} ${g.pattern === "solid" ? "plain" : g.pattern}`);
    return words.every((w) => about.includes(w));
  });
  const count = (g: Garment) => wear.get(g.id)?.count ?? 0;
  const last = (g: Garment) => wear.get(g.id)?.last ?? "";
  // The store's order is newest first, and the sort is stable.
  if (query.sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
  else if (query.sort === "colour") {
    const rank = new Map(out.map((g) => [g.id, order.get(colourName(g.hex, g.sub))!]));
    out.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  } else if (query.sort === "most") out.sort((a, b) => count(b) - count(a));
  else if (query.sort === "least") out.sort((a, b) => count(a) - count(b));
  else if (query.sort === "recent") out.sort((a, b) => last(b).localeCompare(last(a)));
  return out;
}

// ---------- Suits ----------

const SUIT_TROUSERS = new Set([
  "suit trousers", "casual suit trousers", "linen trousers", "flannel trousers", "chinos", "corduroy trousers",
]);
export const isSuitJacket = (g: Garment) => SET_JACKETS.has(g.sub);
export const canBeSuit = (g: Garment) => isSuitJacket(g) || SUIT_TROUSERS.has(g.sub);

/** The other half or halves of this garment's suit. */
export const partners = (g: Garment, all: readonly Garment[]) =>
  g.setId ? all.filter((o) => o.setId === g.setId && o.id !== g.id) : [];

const SUIT_KIND: Record<string, string> = {
  "suit jacket": "suit trousers", "casual suit jacket": "casual suit trousers", "linen suit jacket": "linen trousers",
};

/** What could be linked to this one: the same colour first, then the matching kind of trousers. */
export function suitCandidates(g: Garment, all: readonly Garment[]): Garment[] {
  if (!canBeSuit(g)) return [];
  const wanted = isSuitJacket(g) ? (o: Garment) => SUIT_TROUSERS.has(o.sub) : isSuitJacket;
  const matched = (o: Garment) => SUIT_KIND[g.sub] === o.sub || SUIT_KIND[o.sub] === g.sub;
  const far = (o: Garment) => (colourName(o.hex, o.sub) === colourName(g.hex, g.sub) ? 0 : 2) + (matched(o) ? 0 : 1);
  return all.filter((o) => wanted(o) && !partners(o, all).length).sort((a, b) => far(a) - far(b));
}

// ---------- Worth knowing ----------

export interface Gap { id: string; text: string; garment?: string }

const BROWN = new Set(["brown", "dark brown", "tobacco", "tan", "camel"]);
const SNEAKER = /sneakers|running/;

/** Holes that stop outfits, or would plainly widen them. The most limiting first, never more than three. */
export function gaps(garments: readonly Garment[]): Gap[] {
  const own = (slot: Slot) => garments.filter((g) => g.slot === slot);
  const out: Gap[] = [];
  const add = (id: string, text: string, garment?: string) => out.push({ id, text, garment });

  if (!own("base").length && !own("mid").length) add("tops", "Add a top. No outfit works without one.");
  if (!own("bottom").length) add("trousers", "Add a pair of trousers. No outfit works without them.");
  const shoes = own("shoes");
  if (!shoes.length) add("shoes", "Add a pair of shoes. No outfit works without them.");

  const lone = garments.find((g) => isSuitJacket(g) && !partners(g, garments).some((o) => o.slot === "bottom"));
  if (lone) add("suit", `${lone.name} is only worn as a suit. Link its trousers, or add them.`, lone.id);

  if (shoes.length && shoes.every((g) => g.texture === "suede")) {
    add("rain", "All your shoes are suede. A smooth leather pair would cover rainy days.");
  }
  const leather = shoes.filter((g) => !SNEAKER.test(g.sub));
  const belts = own("belt").map((g) => colourName(g.hex, g.sub));
  if (leather.some((g) => BROWN.has(colourName(g.hex, g.sub))) && !belts.some((c) => BROWN.has(c))) {
    add("brown-belt", "A brown belt would go with your brown shoes.");
  }
  if (leather.some((g) => colourName(g.hex, g.sub) === "black") && !belts.includes("black")) {
    add("black-belt", "A black belt would go with your black shoes.");
  }
  if (garments.length >= 5 && ![...own("mid"), ...own("coat")].some((g) => g.warmth >= 3)) {
    add("warm", "Nothing here is very warm. A heavy knit or a wool coat would cover cold days.");
  }
  if (garments.length >= 5 && !own("outer").length) {
    add("jacket", "A navy blazer or sport coat would dress up what you already have.");
  }
  return out.slice(0, 3);
}
