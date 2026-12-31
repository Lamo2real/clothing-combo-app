// The hard rules of style.md 4.2, then H15 to H19, which close gaps the table leaves open.
// Each returns true when the outfit must be rejected.
import type { Conditions, Feature, Look } from "./look";
import { BROWNS } from "./palette";
import { SHORTS_SHOES, TIE_SHIRTS } from "./taxonomy";

export const h1Incomplete = (l: Look) => !(l.base || l.mid) || !l.bottom || !l.shoes || l.crowded;

const tooLoud = (f: Feature) => f.C > 0.125;
export const h2Loud = (l: Look) => l.items.some(tooLoud);

export const h3RedWithYellow = (l: Look) => l.items.some((f) => f.red) && l.items.some((f) => f.yellow);

export function h4TwoAccents(l: Look): boolean {
  let family = -1;
  for (const f of l.items) {
    if (f.palette.role !== "accent") continue;
    if (family >= 0 && family !== f.family) return true;
    family = f.family;
  }
  return false;
}

export function h5Formality(l: Look): boolean {
  if (l.spread > 2) return true;
  return l.items.some((f) => f.sporty) && l.items.some((f) => f.tailored || f.tie || f.sub === "dress shirt");
}

export const h6OrphanJacket = (l: Look) =>
  l.items.some((j) => j.needsSet && (!j.setId || !l.items.some((t) => t.slot === "bottom" && t.setId === j.setId)));

const hasTieShirt = (l: Look) => l.items.some((f) => f.slot === "base" && TIE_SHIRTS.has(f.sub));
export const h7Tie = (l: Look) => l.items.some((f) => f.tie) && !(hasTieShirt(l) && (l.outer || l.mid));

const badFit = (f: Feature) => f.fit === "skinny" || f.fit === "oversized";
export const h8Fit = (l: Look) => l.items.some(badFit);

const blackAgainstBrown = (a: string, b: string) => (a === "black" && BROWNS.has(b)) || (b === "black" && BROWNS.has(a));
export const h9BeltAndShoes = (l: Look) =>
  l.items.some((s) => s.slot === "shoes" && !s.sneaker &&
    l.items.some((b) => b.slot === "belt" && blackAgainstBrown(s.palette.name, b.palette.name)));

const wrongSeason = (f: Feature, c: Conditions) =>
  (f.sub === "tailored shorts" && c.tempC < 20) || ((f.sub === "wool overcoat" || f.sub === "parka") && c.tempC >= 16) ||
  (f.sub === "chelsea boots" && c.tempC >= 22);
export const h10Weather = (l: Look) =>
  l.torsoWarmth < l.c.bandMin - 1 || l.torsoWarmth > l.c.bandMax + 2 || l.items.some((f) => wrongSeason(f, l.c));

// Shorts are not worn to work or to an event (style.md section 7: tailoring and leather shoes).
const wrongPlace = (f: Feature, c: Conditions) =>
  f.sub === "tailored shorts" && (c.occasion === "work" || c.occasion === "event");
export const h19ShortsAtWork = (l: Look) => l.items.some((f) => wrongPlace(f, l.c));

const soakedSuede = (f: Feature, c: Conditions) => c.rain && f.slot === "shoes" && f.suede;
export const h11SuedeInRain = (l: Look) => l.items.some((f) => soakedSuede(f, l.c));

export function h12Patterns(l: Look): boolean {
  let patterned = 0;
  let large = 0;
  for (const f of l.items) {
    if (f.pattern === "solid") continue;
    patterned++;
    if (f.scale === "large") large++;
  }
  return patterned >= 3 || large >= 2;
}

export const h13Occasion = (l: Look) => Math.abs(l.formality - l.c.target) > 1.5;

export function familyCount(l: Look): number {
  let mask = 0;
  let count = 0;
  for (const f of l.items) {
    if (f.slot === "watch" || mask & (1 << f.family)) continue;
    mask |= 1 << f.family;
    count++;
  }
  return count;
}
export const h14TooManyColours = (l: Look) => familyCount(l) > 5;

/** Suit trousers that are part of a suit are not worn as separates. */
export const needsItsJacket = (f: Feature) => f.sub === "suit trousers" && !!f.setId;

/** Suit trousers without their jacket, or odd suit trousers with a jacket that nearly matches. */
export const h15SuitTrousers = (l: Look) =>
  l.items.some((t) => t.sub === "suit trousers" && (t.setId
    ? !l.items.some((j) => j.needsSet && j.setId === t.setId)
    : l.items.some((j) => j.slot === "outer" && j.family === t.family)));

/** No sneakers with a tie, nor with a business suit at an event or under a wool overcoat. */
export const h16SneakersWithSuit = (l: Look) =>
  l.items.some((f) => f.sneaker) &&
  (l.items.some((f) => f.tie) ||
    (l.items.some((f) => f.sub === "suit jacket") &&
      (l.c.occasion === "event" || l.items.some((f) => f.sub === "wool overcoat"))));

/** Shorts take loafers, sneakers or chukkas; joggers take sneakers. */
export const h17ShoesWithBottom = (l: Look) =>
  l.items.some((s) => s.slot === "shoes" && l.items.some((b) =>
    (b.sub === "tailored shorts" && !SHORTS_SHOES.has(s.sub)) || (b.sub === "joggers" && !s.sneaker)));

const waistcoatOverSoftTop = (l: Look) => l.items.some((f) => f.sub === "waistcoat") && !hasTieShirt(l);
/** A waistcoat goes over an oxford or dress shirt and under a tailored jacket. */
export const h18Waistcoat = (l: Look) =>
  l.items.some((f) => f.sub === "waistcoat") &&
  (waistcoatOverSoftTop(l) || !l.items.some((f) => f.slot === "outer" && f.tailored));

export const HARD_RULES: readonly (readonly [string, (l: Look) => boolean])[] = [
  ["H1", h1Incomplete], ["H2", h2Loud], ["H3", h3RedWithYellow], ["H4", h4TwoAccents], ["H5", h5Formality],
  ["H6", h6OrphanJacket], ["H7", h7Tie], ["H8", h8Fit], ["H9", h9BeltAndShoes], ["H10", h10Weather],
  ["H11", h11SuedeInRain], ["H12", h12Patterns], ["H13", h13Occasion], ["H14", h14TooManyColours],
  ["H15", h15SuitTrousers], ["H16", h16SneakersWithSuit], ["H17", h17ShoesWithBottom], ["H18", h18Waistcoat],
  ["H19", h19ShortsAtWork],
];

export const rejections = (l: Look): string[] => HARD_RULES.filter(([, rejects]) => rejects(l)).map(([id]) => id);
/** H13 is tried first: it is cheap, and in a complete walk for an event it is what most combinations fail. */
export const passes = (l: Look): boolean => !h13Occasion(l) && !HARD_RULES.some(([, rejects]) => rejects(l));

/** Why a piece can never be worn under these conditions, whatever goes with it. */
export function ruledOut(f: Feature, c: Conditions): "loud" | "fit" | "season" | "occasion" | "rain" | null {
  if (tooLoud(f)) return "loud";
  if (badFit(f)) return "fit";
  if (wrongSeason(f, c)) return "season";
  if (wrongPlace(f, c)) return "occasion";
  return soakedSuede(f, c) ? "rain" : null;
}

/** Pieces that clash with each other whatever else is added to them. */
export const clashes = (l: Look): boolean =>
  h3RedWithYellow(l) || h4TwoAccents(l) || h5Formality(l) || h9BeltAndShoes(l) || h12Patterns(l) ||
  h14TooManyColours(l) || h16SneakersWithSuit(l) || h17ShoesWithBottom(l);

/** A partial outfit that no further piece can repair (the bottom is already chosen). */
export const hopeless = (l: Look): boolean =>
  l.torsoWarmth > l.c.bandMax + 2 || clashes(l) || h6OrphanJacket(l) || waistcoatOverSoftTop(l);
