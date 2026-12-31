import { describe, expect, it } from "vitest";
import { canMerge, frontOnly, merge, pair, remove, split, swap } from "../../src/screens/capture/pairing";

const at = (id: string, seconds: number) => ({ id, time: seconds * 1000, name: `${id}.jpg` });
const shape = (items: { front: string; back?: string }[]) => items.map((i) => (i.back ? `${i.front}+${i.back}` : i.front));

describe("pairing by capture time", () => {
  it("pairs neighbours, whatever order they were chosen in", () => {
    expect(shape(pair([at("d", 31), at("a", 0), at("c", 26), at("b", 6)]))).toEqual(["a+b", "c+d"]);
  });

  it("does not shift every later pair when one back is missing", () => {
    const shots = [at("a", 0), at("b", 5), at("c", 25), at("d", 45), at("e", 50)];
    expect(shape(pair(shots))).toEqual(["a+b", "c", "d+e"]);
  });

  it("keeps photos taken far apart separate", () => {
    expect(shape(pair([at("a", 0), at("b", 3600)]))).toEqual(["a", "b"]);
  });

  it("pairs in name order when the times say nothing", () => {
    const same = ["IMG_10", "IMG_9", "IMG_11", "IMG_8"].map((n) => ({ id: n, time: 0, name: `${n}.jpg` }));
    expect(shape(pair(same))).toEqual(["IMG_8+IMG_9", "IMG_10+IMG_11"]);
  });

  it("is not thrown off by times a few milliseconds apart", () => {
    const picked = [0, 0.003, 0.004, 0.009, 0.01, 0.011].map((s, i) => at(`${i}`, s));
    expect(shape(pair(picked))).toEqual(["0+1", "2+3", "4+5"]);
  });

  it("takes one photo each when asked", () => {
    expect(shape(pair([at("a", 0), at("b", 1)], true))).toEqual(["a", "b"]);
  });
});

describe("fixing the pairs", () => {
  const items = [{ front: "a", back: "b" }, { front: "c" }, { front: "d" }];

  it("swaps, splits, merges, keeps the front only and removes", () => {
    expect(shape(swap(items, 0))).toEqual(["b+a", "c", "d"]);
    expect(shape(split(items, 0))).toEqual(["a", "b", "c", "d"]);
    expect(canMerge(items, 0)).toBe(false);
    expect(canMerge(items, 2)).toBe(false);
    expect(shape(merge(items, 1))).toEqual(["a+b", "c+d"]);
    expect(shape(frontOnly(items, 0))).toEqual(["a", "c", "d"]);
    expect(shape(remove(items, 1))).toEqual(["a+b", "d"]);
    expect(items).toHaveLength(3);
  });
});
