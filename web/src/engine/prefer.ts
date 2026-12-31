// What a well dressed person does when the wardrobe allows it, on top of the hard rules. An outfit that
// breaks one of these is not wrong enough to reject: it is offered when the others are used up, or when the
// wardrobe has no way around that one preference.
import type { Conditions, Feature, Look } from "./look";
import { BROWNS } from "./palette";
import { LOAFERS, TIE_SHIRTS } from "./taxonomy";

const CASUAL_TROUSERS: ReadonlySet<string> = new Set(["chinos", "corduroy trousers", "joggers"]);
const RUNNING_BOTTOMS: ReadonlySet<string> = new Set(["joggers", "tailored shorts"]);
/** The colours of dress leather: what goes under tailoring. */
const DRESS_LEATHER: ReadonlySet<string> = new Set([...BROWNS, "black", "burgundy"]);
const heavyKnit = (f: Feature) => f.sub === "heavy knit sweater" || f.texture === "heavy knit";

/** True for a piece that is there and was not forced: nothing is held against a forced piece. */
type Free = (f: Feature | undefined) => boolean;
/** `smart` is true when there is a pair to wear that is not sneakers. */
type Breaks = (l: Look, c: Conditions, free: Free, smart: boolean) => boolean;

/**
 * A sport coat or blazer in as good as the colour of the trousers, without being sold with them: it reads as a
 * suit that does not match. 0.08 is the lightness step that the contrast score of style.md 4.3 starts to see.
 */
function brokenSuit({ outer, bottom }: Look): boolean {
  if (!outer?.tailored || outer.needsSet || !bottom) return false;
  if (outer.setId && outer.setId === bottom.setId) return false;
  return outer.family === bottom.family && Math.abs(outer.L - bottom.L) < 0.08;
}

/** A waistcoat under a business suit, and whether it has the suit's colour or comes from the same set. */
export function waistcoatWithSuit({ mid, outer }: Look): "own" | "odd" | null {
  if (mid?.sub !== "waistcoat" || outer?.sub !== "suit jacket") return null;
  return mid.palette === outer.palette || (mid.setId && mid.setId === outer.setId) ? "own" : "odd";
}

/** A business suit at an event. */
const eventSuit = (l: Look, c: Conditions) => c.occasion === "event" && l.outer?.sub === "suit jacket";

/**
 * One entry per preference, those given up last first: when two cannot both be kept, the later one goes.
 * Each stays broken when layers are added from the shirt outwards, so the beam search may drop a partial outfit.
 */
const PREFERENCES: readonly Breaks[] = [
  // A blouson is the outermost layer: no coat over it.
  (l, _, free) => !!l.coat && l.outer?.sub === "blouson" && (free(l.coat) || free(l.outer)),
  // A chunky knit is too thick for a tailored jacket: it goes under a coat, or on its own.
  (l, _, free) => !!l.outer?.tailored && l.items.some((f) => heavyKnit(f) && (free(f) || free(l.outer))),
  // An overshirt is itself the casual jacket: under a tailored one it is a knit's job.
  (l, _, free) => !!l.outer?.tailored && l.mid?.sub === "overshirt" && (free(l.mid) || free(l.outer)),
  // An odd jacket stands apart from the trousers.
  (l, _, free) => brokenSuit(l) && (free(l.outer) || free(l.bottom)),
  // Nor does a waistcoat in another colour than the business suit around it.
  // A picked waistcoat is not held against the suit: that would put jeans and a sport coat before it.
  (l, _, free) => waistcoatWithSuit(l) === "odd" && free(l.mid),
  // No sport coat or blazer over shorts.
  (l, _, free) => !!l.outer?.tailored && l.bottom?.sub === "tailored shorts" && (free(l.outer) || free(l.bottom)),
  // Joggers and running shoes are not worn under a smart coat: of the coats, only a parka goes with them.
  (l, _, free) => !!l.coat && l.coat.sub !== "parka" &&
    [l.bottom, l.shoes].some((f) => (f?.sub === "joggers" || f?.sub === "running shoes") && (free(f) || free(l.coat))),
  // A warm day (style.md section 5) takes at most a light jacket: a coat only against rain.
  (l, c, free) => c.tempC >= 18 && !c.rain && free(l.coat),
  (l, c, free) => c.tempC >= 20 && l.items.some((f) => heavyKnit(f) && free(f)),
  // Real heat: no knit or blouson over the shirt.
  (l, c, free) => c.tempC >= 24 && (free(l.mid) || (l.outer?.sub === "blouson" && free(l.outer))),
  // Nor a jacket, unless the occasion asks for one (style.md section 7).
  (l, c, free) => c.tempC >= 24 && (c.occasion === "everyday" || c.occasion === "travel") &&
    !!l.outer?.tailored && free(l.outer),
  // A business suit takes leather shoes at work and in the rain (at events H16 says so).
  (l, c, free) => (c.occasion === "work" || c.rain) && l.outer?.sub === "suit jacket" && !!l.shoes?.sneaker &&
    (free(l.shoes) || free(l.outer)),
  // An event takes a shirt that can carry a tie (style.md section 7), and a business suit there smooth shoes.
  (l, c, free) => c.occasion === "event" && free(l.base) && !TIE_SHIRTS.has(l.base!.sub),
  (l, c, free) => eventSuit(l, c) && free(l.shoes) && l.shoes!.suede,
  // No sneakers at an event while oxfords, derbies, boots or loafers make an outfit, whatever their colour. With
  // nothing but sneakers there is no outfit to look for first.
  (l, c, free, smart) => smart && c.occasion === "event" && free(l.shoes) && l.shoes!.sneaker,
  // A business suit anywhere, and any tailored jacket at work or an event, takes shoes in a leather colour:
  // no grey or indigo pair, however well its belt matches.
  (l, c, free) => !!l.outer?.tailored && (l.outer.sub === "suit jacket" || c.occasion === "work" || c.occasion === "event") &&
    free(l.shoes) && !l.shoes!.sneaker && !DRESS_LEATHER.has(l.shoes!.palette.name),
  // Nor casual trousers: they wait until suits and tailored trousers are used up.
  (l, c, free) => c.occasion === "event" && free(l.bottom) && CASUAL_TROUSERS.has(l.bottom!.sub),
  // No jeans at an event, and if they are picked, no waistcoat over them.
  (l, c, free) => c.occasion === "event" && l.bottom?.sub === "jeans" &&
    (free(l.bottom) || (l.mid?.sub === "waistcoat" && free(l.mid))),
  // Knitwear against the skin: not at work or an event, not in the warmth and not under a business suit.
  (l, c) => !!l.mid && !l.base &&
    (c.occasion === "work" || c.occasion === "event" || c.tempC >= 18 || l.outer?.sub === "suit jacket"),
  // Flannel is for cool weather, and never goes with shorts (which are only worn from 20 degrees).
  (l, c, free) => c.tempC >= 18 && l.items.some((f) => f.sub === "flannel shirt" &&
    (free(f) || (l.bottom?.sub === "tailored shorts" && free(l.bottom)))),
  // Summer cloth with winter cloth.
  (l, _, free) => l.items.some((winter) => (winter.sub === "flannel shirt" || heavyKnit(winter)) &&
    l.items.some((other) => other.linen && (free(winter) || free(other)))),
  // Running shoes go with joggers or shorts.
  (l, _, free) => l.shoes?.sub === "running shoes" && free(l.shoes) && !!l.bottom && !RUNNING_BOTTOMS.has(l.bottom.sub),
  // No white or cream trousers in the rain or in the cold.
  (l, c, free) => (c.rain || c.tempC < 6) && free(l.bottom) && l.bottom!.palette.family === "white",
  // Below freezing: boots, derbies or oxfords.
  (l, c, free) => c.tempC < 0 && free(l.shoes) && (l.shoes!.sneaker || LOAFERS.has(l.shoes!.sub)),
];

/** The bit mask with every preference in it. */
export const EVERY_PREFERENCE = (1 << PREFERENCES.length) - 1;

/** Which preferences a look breaks, as bits in the order above. `kept` are the forced pieces, `shoes` the pairs to wear. */
export function preference(c: Conditions, kept: ReadonlySet<Feature>, shoes: readonly Feature[]): (l: Look) => number {
  const free: Free = (f) => !!f && !kept.has(f);
  const smart = shoes.some((f) => !f.sneaker);
  return (l) => PREFERENCES.reduce((mask, breaks, i) => (breaks(l, c, free, smart) ? mask | (1 << i) : mask), 0);
}
