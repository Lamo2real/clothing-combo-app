// style.md section 2: defaults per subcategory, used by the add-garment form and the rules.
import type { Fit, Slot, Texture } from "../shared/types";

export interface SubDefaults {
  sub: string;
  slot: Slot;
  formality: number;
  warmth: number;
  /** Fits offered in the form. Empty where fit does not apply: store "straight" then. */
  fits: readonly Fit[];
  /** A sensible starting texture for the form; the owner or classifier may change it. */
  texture: Texture;
}

const TOP: readonly Fit[] = ["straight", "relaxed"];
const TROUSERS: readonly Fit[] = ["straight", "relaxed", "wide"];
const NONE: readonly Fit[] = [];

const rows: [Slot, readonly Fit[], [string, number, number, Texture][]][] = [
  ["base", TOP, [
    ["t-shirt", 1, 1, "smooth"], ["knit polo", 3, 1, "knit"], ["pique polo", 2, 1, "pique"],
    ["long-sleeve knit polo", 3, 2, "knit"], ["oxford shirt", 3, 1, "smooth"], ["dress shirt", 4, 1, "smooth"],
    ["linen shirt", 2, 0, "linen"], ["flannel shirt", 2, 2, "flannel"],
  ]],
  ["mid", TOP, [
    ["fine knit sweater", 3, 2, "knit"], ["heavy knit sweater", 2, 3, "heavy knit"], ["cardigan", 3, 2, "knit"],
    ["waistcoat", 4, 1, "wool"], ["overshirt", 2, 2, "smooth"], ["hoodie", 1, 3, "smooth"],
  ]],
  ["outer", TOP, [
    ["unstructured blazer", 3, 2, "hopsack"], ["sport coat", 3, 2, "wool"], ["suit jacket", 4, 2, "wool"],
    ["linen suit jacket", 3, 1, "linen"], ["casual suit jacket", 3, 2, "smooth"], ["blouson", 2, 2, "smooth"],
  ]],
  ["coat", TOP, [
    ["trench coat", 3, 2, "smooth"], ["mac", 3, 2, "smooth"], ["wool overcoat", 4, 4, "heavy wool"], ["parka", 1, 5, "smooth"],
  ]],
  ["bottom", TROUSERS, [
    ["jeans", 2, 2, "denim"], ["chinos", 3, 2, "smooth"], ["flannel trousers", 4, 3, "flannel"],
    ["suit trousers", 4, 2, "wool"], ["linen trousers", 3, 0, "linen"], ["casual suit trousers", 3, 2, "smooth"],
    ["corduroy trousers", 2, 3, "corduroy"], ["tailored shorts", 2, 0, "smooth"], ["joggers", 1, 2, "knit"],
  ]],
  ["shoes", NONE, [
    ["oxford shoes", 5, 2, "leather"], ["derby", 4, 2, "leather"], ["leather loafers", 3, 1, "leather"],
    ["suede loafers", 3, 1, "suede"], ["chelsea boots", 3, 3, "leather"], ["suede chukka", 2, 2, "suede"],
    ["minimal leather sneakers", 2, 1, "leather"], ["running shoes", 1, 1, "smooth"],
  ]],
  ["belt", NONE, [["leather belt", 3, 0, "leather"], ["suede belt", 2, 0, "suede"]]],
  ["watch", NONE, [["dress watch", 4, 0, "smooth"], ["sports watch", 2, 0, "smooth"]]],
  ["accessory", NONE, [["tie", 4, 0, "silk"], ["knit tie", 3, 0, "knit"], ["scarf", 3, 2, "wool"], ["baseball cap", 1, 0, "smooth"]]],
  ["socks", NONE, [["socks", 3, 0, "smooth"], ["athletic socks", 1, 0, "smooth"]]],
];

export const TAXONOMY: readonly SubDefaults[] = rows.flatMap(([slot, fits, subs]) =>
  subs.map(([sub, formality, warmth, texture]) => ({ sub, slot, formality, warmth, fits, texture })),
);

/** Shoes and belts in which a rust colour is cognac leather, a brown. Running shoes are no leather. */
export const LEATHER: ReadonlySet<string> = new Set(
  TAXONOMY.filter((t) => (t.slot === "shoes" || t.slot === "belt") && t.sub !== "running shoes").map((t) => t.sub),
);

const bySub = new Map(TAXONOMY.map((t) => [t.sub, t]));
export const subDefaults = (sub: string): SubDefaults | undefined => bySub.get(sub);

/** Jackets that are only valid with their own trousers (same setId). */
export const SET_JACKETS: ReadonlySet<string> = new Set(["suit jacket", "casual suit jacket", "linen suit jacket"]);
export const TAILORED: ReadonlySet<string> = new Set([
  "suit jacket", "casual suit jacket", "linen suit jacket", "suit trousers",
  "sport coat", "unstructured blazer", "flannel trousers", "waistcoat",
]);
export const SPORTY: ReadonlySet<string> = new Set(["running shoes", "joggers", "athletic socks", "hoodie", "baseball cap"]);
export const SNEAKERS: ReadonlySet<string> = new Set(["minimal leather sneakers", "running shoes"]);
/** Laced dress shoes. */
export const LACED: ReadonlySet<string> = new Set(["oxford shoes", "derby"]);
export const LOAFERS: ReadonlySet<string> = new Set(["leather loafers", "suede loafers"]);
/** Ankle boots, never worn with bare ankles. */
export const BOOTS: ReadonlySet<string> = new Set(["chelsea boots", "suede chukka"]);
export const SHORTS_SHOES: ReadonlySet<string> = new Set([...SNEAKERS, ...LOAFERS, "suede chukka"]);
export const RAIN_COATS: ReadonlySet<string> = new Set(["mac", "trench coat", "parka"]);
export const TIES: ReadonlySet<string> = new Set(["tie", "knit tie"]);
export const TIE_SHIRTS: ReadonlySet<string> = new Set(["oxford shirt", "dress shirt"]);
