// The colour words of the app, sampled: [hex, on cloth, on leather shoes]. The server names garments by the same rule and
// api/tests/test_tag.py reads the same list. After a deliberate change: npx vitest run test/engine/colour-names -u
import { expect, it } from "vitest";
import { nearestPalette } from "../../src/engine/color";

const steps = Array.from({ length: 12 }, (_, i) => Math.round((i * 255) / 11));
const greys = Array.from({ length: 52 }, (_, i) => i * 5);
const hex = (...rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const colours = [
  ...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => hex(r, g, b)))),
  // Muted colours, where most clothes are and where the rule is finest.
  ...greys.flatMap((v) => [[0, 0, 0], [0, 4, 10], [0, 8, 20], [12, 6, 0], [24, 12, 0], [18, 4, 6], [4, 10, 0]].map((d) => hex(...d.map((x) => Math.min(255, v + x))))),
];

it("names colours as listed", async () => {
  const rows = [...new Set(colours)].map((c) => JSON.stringify([c, nearestPalette(c, "chinos").entry.name, nearestPalette(c, "derby").entry.name]));
  await expect(`[\n${rows.join(",\n")}\n]\n`).toMatchFileSnapshot("./colour-names.json");
});
