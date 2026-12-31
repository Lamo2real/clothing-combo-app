// The studio backdrop (docs/design.md): a very dark or very pale tone of the outfit's main garment. It is colour
// behind the canvas only and lights nothing, so the clothes keep their own colours.
import { hexToOklch } from "../../engine/color";
import type { Garment, Slot } from "../../shared/types";
import type { Theme } from "../../ui/theme";

/** What gives an outfit its colour: the outermost thing on the upper body, else the trousers. */
const MAIN: Slot[] = ["coat", "outer", "mid", "base", "bottom"];

export const mainHex = (pieces: Garment[]): string | undefined =>
  MAIN.flatMap((slot) => pieces.find((g) => g.slot === slot) ?? [])[0]?.hex;

function hex(L: number, C: number, h: number): string {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0");
  };
  return "#" +
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) +
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) +
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

export interface Tone {
  /** The plain backdrop. */
  base: string;
  /** The soft lighter patch behind the figure; the same as `base` where there is none. */
  patch: string;
}

const made = new Map<string, Tone>();

/** Kept once worked out: Today asks for the outfits either side ahead of time. */
export function toneOf(garment: string | undefined, theme: Theme): Tone {
  const key = `${theme}${garment ?? ""}`;
  let tone = made.get(key);
  if (!tone) {
    const { L, C, h } = hexToOklch(garment ?? "#808080");
    // A grey garment has no hue to speak of: its backdrop is grey.
    const chroma = C < 0.02 ? 0 : C;
    if (theme === "dusk") {
      // Dark clothes get the lighter end of the range, or they would sink into it.
      const base = L < 0.42 ? 0.22 : 0.17;
      const c = Math.min(chroma * 0.5, 0.045);
      tone = { base: hex(base, c, h), patch: hex(base + (L < 0.42 ? 0.075 : 0.04), c, h) };
    } else {
      // Pale clothes get the darker end, and no patch behind them.
      const base = L > 0.78 ? 0.9 : 0.935;
      const c = Math.min(chroma * 0.35, 0.028);
      tone = { base: hex(base, c, h), patch: hex(L > 0.78 ? base : 0.965, c, h) };
    }
    made.set(key, tone);
  }
  return tone;
}
