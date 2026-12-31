// Precomputed per-piece features (colours converted once) and the summary of one outfit
// that the hard rules and the score both read.
import type { Occasion, OutfitContext, Pattern, Piece, Scale, Slot, Texture } from "../shared/types";
import { hexToOklch, nearestPalette } from "./color";
import { FAMILIES, type PaletteEntry } from "./palette";
import { STYLES, type StyleRules } from "./style";
import { SET_JACKETS, SNEAKERS, SPORTY, TAILORED, TIES } from "./taxonomy";

export interface Feature {
  id: string;
  slot: Slot;
  sub: string;
  L: number;
  C: number;
  palette: PaletteEntry;
  /** Index of the colour family, for bit counting. */
  family: number;
  formality: number;
  warmth: number;
  fit: string;
  pattern: Pattern;
  scale: Scale;
  texture: Texture;
  setId: string | undefined;
  red: boolean;
  yellow: boolean;
  suede: boolean;
  linen: boolean;
  heavyCloth: boolean;
  tailored: boolean;
  sporty: boolean;
  sneaker: boolean;
  tie: boolean;
  needsSet: boolean;
}

const HEAVY: ReadonlySet<string> = new Set(["flannel", "tweed", "corduroy", "heavy wool"]);

export function feature(p: Piece): Feature {
  const { L, C, h } = hexToOklch(p.hex);
  const palette = nearestPalette(p.hex, p.sub).entry;
  const texture = p.texture ?? "smooth";
  return {
    id: p.id,
    slot: p.slot,
    sub: p.sub,
    L,
    C,
    palette,
    family: FAMILIES.indexOf(palette.family),
    formality: p.formality,
    warmth: p.warmth,
    fit: p.fit ?? "straight",
    pattern: p.pattern ?? "solid",
    scale: p.scale ?? "medium",
    texture,
    setId: p.setId || undefined,
    red: C >= 0.09 && (h <= 40 || h >= 350),
    yellow: C >= 0.09 && h >= 75 && h <= 115,
    suede: texture === "suede" || p.sub.includes("suede"),
    linen: texture === "linen" || p.sub.startsWith("linen"),
    heavyCloth: HEAVY.has(texture),
    tailored: TAILORED.has(p.sub),
    sporty: SPORTY.has(p.sub),
    sneaker: SNEAKERS.has(p.sub),
    tie: TIES.has(p.sub),
    needsSet: SET_JACKETS.has(p.sub),
  };
}

export const OCCASION_TARGET: Record<Occasion, number> = { everyday: 2.5, work: 3.5, dinner: 3.25, event: 4.25, travel: 2.25 };

/** Torso warmth range for a feels-like temperature (style.md section 5). */
export function warmthBand(tempC: number): [number, number] {
  if (tempC >= 24) return [0, 2];
  if (tempC >= 18) return [1, 4];
  if (tempC >= 12) return [3, 6];
  if (tempC >= 6) return [5, 8];
  if (tempC >= 0) return [7, 11];
  return [9, 13];
}

export interface Conditions {
  occasion: Occasion;
  tempC: number;
  rain: boolean;
  target: number;
  /** The target shifted by the style: for ranking only, never for a rule or the score. */
  aim: number;
  style: StyleRules;
  bandMin: number;
  bandMax: number;
}

export function conditions(ctx: Pick<OutfitContext, "occasion" | "weather" | "style">): Conditions {
  const [bandMin, bandMax] = warmthBand(ctx.weather.tempC);
  const target = OCCASION_TARGET[ctx.occasion];
  const style = STYLES[(ctx.occasion !== "event" && ctx.style) || "old-money"];
  return { occasion: ctx.occasion, tempC: ctx.weather.tempC, rain: ctx.weather.rain, target, aim: target + style.shift, style, bandMin, bandMax };
}

export interface Look {
  items: readonly Feature[];
  c: Conditions;
  base?: Feature;
  mid?: Feature;
  outer?: Feature;
  coat?: Feature;
  bottom?: Feature;
  shoes?: Feature;
  belt?: Feature;
  socks?: Feature;
  watch?: Feature;
  /** Two pieces share a slot other than "accessory". */
  crowded: boolean;
  torsoWarmth: number;
  /** F of style.md 4.1: weighted mean formality of the clothing. */
  formality: number;
  /** Highest minus lowest clothing formality. */
  spread: number;
}

// 4.1: weights for F, in twentieths; slots missing here are not "clothing". Whole numbers keep both sums
// exact, so an F that lands on a limit (|F - target| of exactly 1.5) is not pushed over it by float error.
const WEIGHT: Partial<Record<Slot, number>> = { coat: 4, outer: 6, bottom: 6, mid: 4, base: 3, shoes: 5 };

/** The pieces one slot offers, and whether it may stay empty. */
export interface Choice {
  slot: Slot;
  list: readonly Feature[];
  optional: boolean;
}

/**
 * False when no F within `off` of the target can be made from these pieces, without trying any. F is a weighted
 * mean, so it reaches a limit only if the weighted distances from that limit can add up to zero or more, taking the
 * best piece per slot.
 */
function meanInReach(choices: readonly Choice[], target: number, off: number): boolean {
  return ([[1, target - off], [-1, target + off]] as const).every(([sign, limit]) => {
    let sum = 0;
    // An outfit has a top: when neither a base nor a mid layer helps, the less harmful one still counts.
    let top = -Infinity;
    let topped = false;
    for (const { slot, list, optional } of choices) {
      const best = list.reduce((m, f) => Math.max(m, sign * (f.formality - limit)), -Infinity) * WEIGHT[slot]!;
      if (!optional) sum += best;
      else if (best > 0) sum += best;
      const isTop = slot === "base" || slot === "mid";
      if (isTop) top = Math.max(top, best);
      if (isTop && (!optional || best > 0)) topped = true;
    }
    // The margin is for float error only.
    return sum + (topped ? 0 : top) >= -1e-9;
  });
}

/**
 * The widest formality spread of an outfit, and how far F may then be from the target: H13 allows 1.5, and the score
 * caps a formality part under a half (style.md 4.3 and 4.4), which allows less the wider the spread.
 */
const REACH = [[0, 1.5], [1, 1.4], [2, 1]] as const;

/** False when no outfit from these pieces can be formal enough, or casual enough, to be offered. */
export function formalityInReach(choices: readonly Choice[], target: number): boolean {
  const levels = new Set(choices.flatMap((choice) => choice.list.map((f) => f.formality)));
  return [...levels].some((low) => REACH.some(([spread, off]) => {
    const within = (f: Feature) => f.formality >= low && f.formality <= low + spread;
    return meanInReach(choices.map((choice) => ({ ...choice, list: choice.list.filter(within) })), target, off);
  }));
}

export function lookAt(items: readonly Feature[], c: Conditions): Look {
  const look: Look = {
    items, c, base: undefined, mid: undefined, outer: undefined, coat: undefined, bottom: undefined,
    shoes: undefined, belt: undefined, socks: undefined, watch: undefined,
    crowded: false, torsoWarmth: 0, formality: 0, spread: 0,
  };
  let weighted = 0;
  let weights = 0;
  let low = Infinity;
  let high = -Infinity;
  for (const f of items) {
    const slot = f.slot;
    if (slot !== "accessory") {
      if (look[slot]) look.crowded = true;
      look[slot] = f;
    }
    const w = WEIGHT[slot];
    if (w === undefined) continue;
    weighted += w * f.formality;
    weights += w;
    low = Math.min(low, f.formality);
    high = Math.max(high, f.formality);
    if (slot !== "bottom" && slot !== "shoes") look.torsoWarmth += f.warmth;
  }
  if (weights > 0) {
    look.formality = weighted / weights;
    look.spread = high - low;
  }
  return look;
}

