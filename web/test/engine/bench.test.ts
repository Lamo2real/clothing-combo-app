// Speed with 1,000 garments. The targets on the development laptop are first() under 50 ms and
// next() under 5 ms; the limits here are ten times that so a slow CI machine does not flake.
import { describe, expect, it } from "vitest";
import { createOutfitSession } from "../../src/engine";
import type { Occasion } from "../../src/shared/types";
import { context, randomWardrobe } from "./wardrobe";

const wardrobe = randomWardrobe(42, 1000);
const cases: { occasion: Occasion; tempC: number; rain: boolean }[] = [
  { occasion: "everyday", tempC: 21, rain: false },
  { occasion: "work", tempC: 10, rain: true },
  { occasion: "event", tempC: 2, rain: false },
  { occasion: "travel", tempC: 27, rain: false },
];

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);

describe("1,000 garments", () => {
  it.each(cases)("$occasion at $tempC degrees", ({ occasion, tempC, rain }) => {
    const ctx = context({ occasion, weather: { tempC, rain } });
    const firsts: number[] = [];
    let session = createOutfitSession(wardrobe, ctx);
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      session = createOutfitSession(wardrobe, ctx);
      expect(session.first()).not.toBeNull();
      firsts.push(performance.now() - start);
    }
    const nexts: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      expect(session.next()).not.toBeNull();
      nexts.push(performance.now() - start);
    }
    const median = sorted(firsts)[2]!;
    const p95 = sorted(nexts)[189]!;
    process.stdout.write(
      `${occasion} ${tempC}C: first ${firsts[0]!.toFixed(1)} ms cold, ${median.toFixed(1)} ms median; ` +
      `next ${sorted(nexts)[99]!.toFixed(2)} ms median, ${p95.toFixed(2)} ms p95, ${sorted(nexts)[199]!.toFixed(2)} ms max\n`,
    );
    expect(median).toBeLessThan(500);
    expect(p95).toBeLessThan(50);
  });
});

// With one pair of shoes the preferences often cannot be followed, or nothing works at all, so the whole space is
// walked, more than once. These were the slowest cases (up to about 180 ms); the target is the same 50 ms.
describe("a single pair of shoes", () => {
  it.each<[number, number, string, Occasion, number]>([
    [120, 2, "g0041", "event", 21], [120, 2, "g0053", "event", 21], [120, 2, "g0050", "work", 21],
    [120, 3, "g0023", "travel", 21], [500, 42, "", "work", 21],
  ])("%i pieces, seed %i, %s: %s at %i degrees", (size, seed, id, occasion, tempC) => {
    const all = randomWardrobe(seed, size);
    const one = id || all.find((g) => g.sub === "running shoes" && g.status === "ready" && !g.unavailable && g.fit === "straight")!.id;
    const clothes = all.filter((g) => g.slot !== "shoes" || g.id === one);
    expect(clothes.filter((g) => g.slot === "shoes")).toHaveLength(1);
    const ctx = context({ occasion, weather: { tempC, rain: false } });
    const firsts = Array.from({ length: 5 }, () => {
      const start = performance.now();
      createOutfitSession(clothes, ctx).first();
      return performance.now() - start;
    });
    const median = sorted(firsts)[2]!;
    process.stdout.write(`one pair of shoes, ${occasion} ${size}: first ${median.toFixed(1)} ms median\n`);
    expect(median).toBeLessThan(500);
  });
});

// No outfit is possible here, and saying why takes many trial searches. It took about 3 s before H13 was checked
// ahead of the search; it is now about 0.5 s on the development laptop.
describe("an event with a casual wardrobe", () => {
  it.each([5, 42])("answers first() and gap() quickly (seed %i)", (seed) => {
    const casual = randomWardrobe(seed, 1000, false).filter((g) => g.formality <= 2);
    const session = createOutfitSession(casual, context({ occasion: "event" }));
    let start = performance.now();
    expect(session.first()).toBeNull();
    const first = performance.now() - start;
    start = performance.now();
    expect(session.gap()?.message).toMatch(/dress shirt, tailored trousers and smart leather shoes/);
    const gap = performance.now() - start;
    process.stdout.write(`casual event, seed ${seed}: first ${first.toFixed(1)} ms, gap ${gap.toFixed(0)} ms\n`);
    expect(first).toBeLessThan(50);
    expect(gap).toBeLessThan(1500);
  });
});

// A picked piece that no outfit can hold is settled from the pieces alone. Walking the space took about 180 ms; the
// target on the development laptop is 50 ms, and the limit leaves room for a slow CI machine while still failing a walk.
describe("a picked piece that nothing can be worn with", () => {
  it.each<[string, Occasion, number]>([
    ["mid blue athletic socks", "event", 17],
    ["dusty pink linen trousers", "travel", 9],
  ])("%s for %s at %i degrees", (name, occasion, tempC) => {
    const picked = wardrobe.find((g) => g.name === name && g.status === "ready" && !g.unavailable)!;
    const ctx = context({ occasion, weather: { tempC, rain: false }, mustInclude: [picked.id] });
    const firsts = Array.from({ length: 5 }, () => {
      const start = performance.now();
      expect(createOutfitSession(wardrobe, ctx).first()).toBeNull();
      return performance.now() - start;
    });
    const median = sorted(firsts)[2]!;
    process.stdout.write(`nothing with ${name}: first ${median.toFixed(1)} ms median\n`);
    expect(median).toBeLessThan(100);
  });
});
