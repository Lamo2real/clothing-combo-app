// style.md 4.3 (soft rules, weights summing to 100) and 4.4 (weakest-link cap).
import { judge } from "./accessories";
import type { Conditions, Feature, Look } from "./look";
import { compatible } from "./palette";
import { familyCount } from "./rules";
import { TIES } from "./taxonomy";

export const WEIGHTS = {
  harmony: 25, formality: 20, contrast: 15, silhouette: 12, pattern: 8, texture: 8, leather: 6, socks: 3, count: 3,
} as const;
export type Parts = Record<keyof typeof WEIGHTS, number>;

/** How much of the eye a visible piece takes; 0 means it is left out of colour harmony. */
export function area(f: Feature, l: Look): number {
  switch (f.slot) {
    case "coat":
    case "outer":
    case "bottom": return 0.35;
    case "mid": return 0.2;
    case "base": return l.mid || l.outer || l.coat ? 0.15 : 0.35;
    case "shoes": return 0.12;
    case "accessory": return TIES.has(f.sub) || f.sub === "scarf" ? 0.04 : 0;
    default: return 0;
  }
}

export function pairScore(a: Feature, b: Feature): number {
  const p = a.palette;
  const q = b.palette;
  const black = p.name === "black" || q.name === "black";
  if (p.family === q.family && !black) {
    if ((a.setId && a.setId === b.setId) || Math.abs(a.L - b.L) >= 0.1 || a.texture !== b.texture) return 1;
    return p === q ? 0.8 : 0.7;
  }
  if (p.role === "accent" && q.role === "accent" && p.family !== q.family) return 0;
  if (black) {
    if (p === q || compatible(p, q)) return 1;
    return (p.name === "black" ? q : p).family === "blue" ? 0.85 : 0.5;
  }
  return compatible(p, q) ? 1 : 0.35;
}

/** Weighted mean of all visible pairs, and whether two large pieces clash (cap rule). */
export function harmony(l: Look): { value: number; largeClash: boolean } {
  let sum = 0;
  let total = 0;
  let largeClash = false;
  const items = l.items;
  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    const areaA = area(a, l);
    if (!areaA) continue;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      const areaB = area(b, l);
      if (!areaB) continue;
      const pair = pairScore(a, b);
      sum += pair * areaA * areaB;
      total += areaA * areaB;
      if (areaA >= 0.12 && areaB >= 0.12 && pair <= 0.6) largeClash = true;
    }
  }
  return { value: total ? sum / total : 1, largeClash };
}

export function formalityCoherence(l: Look): number {
  const spread = l.spread <= 0 ? 1 : l.spread <= 1 ? 0.9 : l.spread <= 2 ? 0.5 : 0;
  const occasion = Math.max(0, 1 - Math.max(0, Math.abs(l.formality - l.c.target) - 0.5));
  return 0.5 * spread + 0.5 * occasion;
}

export const topPiece = (l: Look): Feature | undefined => l.coat ?? l.outer ?? l.mid ?? l.base;

export function valueContrast(l: Look): number {
  const top = topPiece(l);
  const bottom = l.bottom;
  if (!top || !bottom) return 0;
  const d = Math.abs(top.L - bottom.L);
  if (d > 0.7) return 0.7;
  if (d >= 0.15 || (top.setId && top.setId === bottom.setId) || top.texture !== bottom.texture) return 1;
  if (d >= 0.08) return 0.8;
  return top.family === bottom.family ? 0.4 : 0.6;
}

export function silhouette(l: Look): number {
  const value = (f: Feature, allowed: number) => (f.fit === "skinny" || f.fit === "oversized" ? 0 : allowed);
  const bottom = l.bottom ? value(l.bottom, l.bottom.fit === "slim" ? 0.4 : 1) : 0;
  let sum = 0;
  let n = 0;
  for (const f of l.items) {
    if (f.slot !== "base" && f.slot !== "mid" && f.slot !== "outer" && f.slot !== "coat") continue;
    sum += value(f, f.fit === "slim" || f.fit === "wide" ? 0.6 : 1);
    n++;
  }
  return 0.6 * bottom + 0.4 * (n ? sum / n : 0);
}

export function patternMixing(l: Look): number {
  let a: Feature | undefined;
  let b: Feature | undefined;
  for (const f of l.items) {
    if (f.pattern === "solid") continue;
    if (!a) a = f;
    else if (!b) b = f;
    else return 0;
  }
  if (!a) return 1;
  if (!b) return a.scale === "large" ? 0.8 : 1;
  const sameType = a.pattern === b.pattern;
  const sameScale = a.scale === b.scale;
  if (sameType) return sameScale ? 0 : 0.7;
  return sameScale ? 0.4 : 0.9;
}

/** Cloth that is wrong for the weather. One piece of it, on show, caps the score below any outfit that is offered. */
export const outOfSeason = (f: Feature, c: Conditions): boolean =>
  f.slot !== "belt" && f.slot !== "watch" && f.slot !== "accessory" && f.slot !== "socks" &&
  ((f.linen && c.tempC < 15) || (f.heavyCloth && c.tempC >= 22));

export function textureSeason(l: Look): number {
  let value = 1;
  for (const f of l.items) {
    // Below 15 degrees linen, from 22 heavy cloth: never both at once.
    if (outOfSeason(f, l.c)) value -= 0.6;
  }
  if (l.torsoWarmth < l.c.bandMin || l.torsoWarmth > l.c.bandMax) value -= 0.4;
  return Math.max(0, value);
}

export function leatherMatching(l: Look): number {
  const { shoes, belt, bottom } = l;
  if (!shoes) return 1;
  let value = belt ? judge("belt", belt, l).value : 1;
  if (shoes.palette.name === "black" && bottom?.palette.family === "earth" && bottom.palette.name !== "stone") value -= 0.4;
  return Math.max(0, value);
}

export function sockMatching(l: Look): number {
  const { socks } = l;
  if (!socks) return 1;
  if (socks.sub === "athletic socks" &&
    l.items.some((f) => f.tailored || f.sub === "chinos" || f.sub === "casual suit trousers" || f.sub === "linen trousers")) return 0;
  return judge("socks", socks, l).value;
}

export function colourCount(l: Look): number {
  const n = familyCount(l);
  return n <= 3 ? 1 : n === 4 ? 0.6 : n === 5 ? 0.2 : 0;
}

/** Drops float error (0.49999999999999983 is 0.5, 88.49999999999999 is 88.5) before limits and rounding. */
const exact = (x: number) => Math.round(x * 1e9) / 1e9;

/**
 * True when a part that caps the score (style.md 4.4) is already under its limit and no further piece can lift it
 * back: such pieces are in no outfit that is offered, so the search does not go on with them. A coat is the top
 * whatever else is worn, so only with one is the contrast settled.
 */
export const spoiled = (l: Look): boolean =>
  leatherMatching(l) < 0.5 || sockMatching(l) === 0 || patternMixing(l) < 0.5 ||
  (!!l.coat && !!l.bottom && valueContrast(l) < 0.5) || harmony(l).largeClash;

export function scoreLook(l: Look): { score: number; parts: Parts } {
  const colour = harmony(l);
  const parts: Parts = {
    harmony: colour.value,
    formality: formalityCoherence(l),
    contrast: valueContrast(l),
    silhouette: silhouette(l),
    pattern: patternMixing(l),
    texture: textureSeason(l),
    leather: leatherMatching(l),
    socks: sockMatching(l),
    count: colourCount(l),
  };
  for (const key in parts) parts[key as keyof Parts] = exact(parts[key as keyof Parts]);
  let score = Math.round(exact(
    WEIGHTS.harmony * parts.harmony + WEIGHTS.formality * parts.formality + WEIGHTS.contrast * parts.contrast +
    WEIGHTS.silhouette * parts.silhouette + WEIGHTS.pattern * parts.pattern + WEIGHTS.texture * parts.texture +
    WEIGHTS.leather * parts.leather + WEIGHTS.socks * parts.socks + WEIGHTS.count * parts.count,
  ));
  const weak =
    parts.harmony < 0.5 || parts.formality < 0.5 || parts.contrast < 0.5 || parts.pattern < 0.5 ||
    parts.texture < 0.5 || parts.silhouette < 0.5 || parts.leather < 0.5 || parts.socks === 0 || colour.largeClash;
  if (weak) score = Math.min(score, 69);
  return { score, parts };
}
