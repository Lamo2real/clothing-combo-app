// The backdrop (docs/design.md): text on it stays readable, and white and black clothes stand out from it.
import { describe, expect, it } from "vitest";
import { hexToOklch } from "../../src/engine/color";
import { PALETTE } from "../../src/engine/palette";
import { toneOf } from "../../src/screens/today/tone";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const garments = [...PALETTE.map((p) => p.hex), "#ffffff", "#000000", "#ff0000", "#ffff00", "#00ff00", "#0000ff"];
/** --text and the --muted that Today uses, from ui/tokens.css and today.css. */
const INK = { dusk: ["#fafafa", "#a8a8ae"], linen: ["#0e0e0f", "#55555b"] } as const;

describe("the backdrop", () => {
  it.each(["dusk", "linen"] as const)("keeps words readable on every tone it can take (%s)", (theme) => {
    for (const hex of garments) {
      const { base, patch } = toneOf(hex, theme);
      for (const ink of INK[theme]) {
        for (const under of [base, patch]) expect(contrast(ink, under), `${hex} ${ink} on ${under}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("stays in its range of lightness and low in colour", () => {
    for (const hex of garments) {
      for (const [theme, low, high] of [["dusk", 0.16, 0.225], ["linen", 0.895, 0.95]] as const) {
        const tone = hexToOklch(toneOf(hex, theme).base);
        expect(tone.L).toBeGreaterThanOrEqual(low);
        expect(tone.L).toBeLessThanOrEqual(high);
        expect(tone.C).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it("lets white clothes stand out in Light and black clothes in Dark", () => {
    expect(contrast("#f4f4f2", toneOf("#f4f4f2", "linen").patch)).toBeGreaterThanOrEqual(1.2);
    expect(contrast("#0a0a0a", toneOf("#0a0a0a", "dusk").patch)).toBeGreaterThanOrEqual(1.25);
  });

  it("takes the garment's hue, and none from a grey one", () => {
    expect(hexToOklch(toneOf("#1f2a44", "dusk").base).h).toBeCloseTo(hexToOklch("#1f2a44").h, -1);
    expect(hexToOklch(toneOf("#808080", "linen").base).C).toBeLessThan(0.003);
    expect(toneOf(undefined, "dusk")).toEqual(toneOf("#808080", "dusk"));
  });
});
