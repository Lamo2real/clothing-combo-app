import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createOutfitSession, evaluate } from "../../src/engine";
import type { Garment } from "../../src/shared/types";
import { contextOf, FIXTURES, piecesOf } from "./fixtures";
import { context } from "./wardrobe";

// The reference scores are whole numbers from the same rules, so they are matched exactly (tolerance 0).
describe("style.md section 6 fixtures", () => {
  it("fixtures.json is the document's block, unchanged", () => {
    const doc = readFileSync(new URL("../../../docs/research/style.md", import.meta.url), "utf8");
    const block = doc.split("## 6. Reference fixtures")[1]!.split("```json\n")[1]!.split("\n```")[0]!;
    expect(readFileSync(new URL("./fixtures.json", import.meta.url), "utf8")).toBe(`${block}\n`);
    expect(FIXTURES).toHaveLength(40);
  });

  it.each(FIXTURES)("$id $expect: $reason", (fixture) => {
    const result = evaluate(piecesOf(fixture), contextOf(fixture));
    expect(result.rejected).toEqual(fixture.rules);
    expect(result.score).toBe(fixture.score);
    if (fixture.expect === "pass") expect(result.score).toBeGreaterThanOrEqual(70);
    if (fixture.expect === "low") expect(result.score).toBeLessThan(70);
  });

  const wardrobeOf = (fixture: (typeof FIXTURES)[number]): Garment[] =>
    piecesOf(fixture).map((p) => ({
      ...p, name: p.sub, status: "ready", unavailable: false, favourite: false, createdAt: "", updatedAt: "", version: 1,
    }));

  it.each(FIXTURES.filter((f) => f.expect === "pass"))("$id is offered when it is all there is to wear", (fixture) => {
    const wardrobe = wardrobeOf(fixture);
    const ctx = context({ ...contextOf(fixture), mustInclude: wardrobe.map((g) => g.id) });
    expect(createOutfitSession(wardrobe, ctx).first()?.pieceIds).toEqual(wardrobe.map((g) => g.id).sort());
  });

  it.each(FIXTURES.filter((f) => f.expect !== "pass"))("$id is never offered as it stands", (fixture) => {
    const wardrobe = wardrobeOf(fixture);
    const ctx = context({ ...contextOf(fixture), mustInclude: wardrobe.map((g) => g.id) });
    expect(createOutfitSession(wardrobe, ctx).first()).toBeNull();
  });
});
