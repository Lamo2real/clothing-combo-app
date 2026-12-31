// sRGB hex to Oklab/OKLCH (Ottosson's matrices) and the nearest palette colour.
import { PALETTE, type Family, type PaletteEntry } from "./palette";
import { LEATHER } from "./taxonomy";

export interface Oklab { L: number; a: number; b: number }
export interface Oklch { L: number; C: number; h: number }

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function hexToOklab(hex: string): Oklab {
  const n = parseInt(hex.slice(1), 16);
  const r = linear(((n >> 16) & 255) / 255);
  const g = linear(((n >> 8) & 255) / 255);
  const b = linear((n & 255) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034958 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabToOklch({ L, a, b }: Oklab): Oklch {
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

export const hexToOklch = (hex: string): Oklch => oklabToOklch(hexToOklab(hex));

let paletteLabs: (Oklab & Oklch)[] | undefined;

/** From this chroma on a colour is plainly a colour, and only a palette entry of its own hue can stand for it. */
const COLOURED = 0.06;
/** Palette entries under this chroma have no hue to speak of: white, cream, stone, the greys and black. */
const PALE = 0.03;
/** Under this chroma a colour is a plain grey or off-white, whatever hue the arithmetic gives it. */
const HUELESS = 0.02;
/** Degrees of hue that still read as the same colour. */
const NEAR_HUE = 40;
/** An entry of its own hue stands for a colour only this close in lightness: a pale lilac is no navy. */
const NEAR_L = 0.31;
/** Cream and stone are warm: they stand for no plain grey (chroma under this) and for no cool colour. */
const WARM_FROM = 0.01;
/** From this chroma on, a colour that a blue can stand for is not white: a pale blue shirt is a blue one. */
const BLUISH = 0.023;
/** From this chroma on, a colour that a blue can stand for is no grey: a cast moves a neutral grey by less than this. */
const BLUE_GREY = PALE;
/** From this chroma on, a colour that a green or blue can stand for is no longer a grey: olive chinos are not grey ones. */
const TINTED = 0.04;
/** Pink, earth and green sit close on the wheel: a taupe above the first hue is no pink, an olive above the second no earth. */
const TOP_HUE: Partial<Record<Family, number>> = { pink: 50, earth: 95 };
/** Below this hue a plain colour is a red, however light or warm the photo: a wine red is no brown. */
const EARTH_FROM = 30;
/** A dark colour from TINTED on and below this hue is nearer wine than any brown: no brown, grey or black. */
const WINE_BELOW = 20;
/** The lightness that counts as dark for it: under the first a colour is still black, from the second on it is not dark. */
const WINE_L = [0.25, 0.4] as const;
/** From this lightness on, a pink (from BLUISH, hue under EARTH_FROM) is no stone, cream or grey: it is read as a pink. */
const PALE_PINK_L = 0.75;
/** A cast turns a pale pink mauve or peach, so for one the hue reaches further: to here in a warm photo, */
const PALE_PINK_TOP = 35;
/** and this many degrees from the pink entry in a cool one. */
const PALE_PINK_HUE = 45;
/**
 * A khaki is lighter than an olive, and a cool photo turns it greenish. From this lightness on, earth reaches up to
 * KHAKI_TOP_HUE (a butter yellow is beige, not sage); from TINTED to COLOURED such a khaki is no green and no grey.
 */
const KHAKI_L = 0.65;
const KHAKI_TOP_HUE = 100;
const GREYS: ReadonlySet<Family> = new Set(["grey", "black"]);

const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * The palette entries a colour may be read as. For a plain colour: those within NEAR_HUE and NEAR_L of it, up to the
 * TOP_HUE of their family (KHAKI_TOP_HUE for a light earth), and no earth under EARTH_FROM. Purple and some teals have
 * none; they are read as the accent of the closest hue among those within NEAR_L, which goes with few things. A muted
 * colour may be white, a grey, black or an entry of its own hue and lightness, or cream or stone when it is warm: a grey
 * is never sage or tan, a pale blue never cream, a pale pink only a pink, a bluish colour never a grey from BLUE_GREY
 * on, and a greenish or dark wine-red one never from TINTED on.
 */
function readable(labs: readonly (Oklab & Oklch)[], { L, C, h }: Oklch): number[] {
  const all = labs.map((_, i) => i);
  const hued = all.filter((i) => labs[i]!.C >= PALE);
  const alike = (i: number) => Math.abs(labs[i]!.L - L) <= NEAR_L;
  const khaki = C >= TINTED && C < COLOURED && L >= KHAKI_L && h <= KHAKI_TOP_HUE;
  const near = hued.filter((i) => {
    const { family } = PALETTE[i]!;
    if (khaki && family === "green") return false;
    const top = family === "earth" && L >= KHAKI_L ? KHAKI_TOP_HUE : (TOP_HUE[family] ?? 360);
    const reach = family === "pink" && L >= PALE_PINK_L ? PALE_PINK_HUE : NEAR_HUE;
    return alike(i) && hueGap(labs[i]!.h, h) <= reach && !(h > top && h < 180);
  });
  if (C < COLOURED) {
    const wineRed = C >= TINTED && h < WINE_BELOW && L >= WINE_L[0] && L < WINE_L[1];
    const own = C < HUELESS ? [] : near.filter((i) => !(wineRed && PALETTE[i]!.family === "earth"));
    const has = (family: Family) => own.some((i) => PALETTE[i]!.family === family);
    // "pink" is only near from hue 349 round to 69, so a hue over 180 here is a pinkish red.
    if (C >= BLUISH && L >= PALE_PINK_L && (h < PALE_PINK_TOP || h > 180) && has("pink")) return own;
    const notGrey = wineRed || (khaki && has("earth")) || (C >= TINTED && has("green")) || (C >= BLUE_GREY && has("blue"));
    const notWhite = C >= BLUISH && has("blue");
    const notWarm = (i: number) => C < WARM_FROM || hueGap(labs[i]!.h, h) > 90;
    return all.filter((i) => {
      if (own.includes(i)) return true;
      if (labs[i]!.C >= PALE) return false;
      if (labs[i]!.C >= HUELESS) return !notWarm(i);
      return !(GREYS.has(PALETTE[i]!.family) ? notGrey : notWhite);
    });
  }
  const plain = near.filter((i) => !(PALETTE[i]!.family === "earth" && h < EARTH_FROM));
  if (plain.length) return plain;
  return hued.filter((i) => alike(i) && PALETTE[i]!.role === "accent").sort((a, b) => hueGap(labs[a]!.h, h) - hueGap(labs[b]!.h, h)).slice(0, 1);
}

/**
 * Smallest Euclidean distance in Oklab, among the readable entries. Above about 0.10 means "off palette". On leather
 * shoes and belts (`sub`) rust is cognac, a brown: the nearest readable earth colour stands for it.
 */
export function nearestPalette(hex: string, sub?: string): { entry: PaletteEntry; distance: number } {
  paletteLabs ??= PALETTE.map((p) => {
    const lab = hexToOklab(p.hex);
    return { ...lab, ...oklabToOklch(lab) };
  });
  const c = hexToOklab(hex);
  const nearest = (ids: readonly number[]) => {
    let best = 0;
    let distance = Infinity;
    for (const i of ids) {
      const p = paletteLabs![i]!;
      const d = Math.hypot(c.L - p.L, c.a - p.a, c.b - p.b);
      if (d < distance) {
        distance = d;
        best = i;
      }
    }
    return { entry: PALETTE[best]!, distance };
  };
  const ids = readable(paletteLabs, oklabToOklch(c));
  const found = nearest(ids);
  if (found.entry.family !== "rust" || !sub || !LEATHER.has(sub)) return found;
  const earth = ids.filter((i) => PALETTE[i]!.family === "earth");
  return earth.length ? nearest(earth) : found;
}

/** The palette has nothing close: outfits treat it as its nearest name, so the user confirms the colour (style.md section 3). */
export const offPalette = (hex: string, sub?: string): boolean => nearestPalette(hex, sub).distance > 0.1;
