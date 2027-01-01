import { describe, expect, it } from "vitest";
import type { Me } from "../../src/shared/api";
import { fitting, fullMessage, room } from "../../src/screens/capture/limits";

const me = (garments: number, photosToday = 0): Me => ({
  admin: false, userId: "u", style: null, onboarded: true,
  settings: { theme: "auto", sounds: true, haptics: true, occasion: "everyday", place: null },
  usage: { garments, photosToday }, limits: { garments: 1500, photosPerDay: 800 },
});

describe("limits", () => {
  it("counts what is already on its way", () => {
    const uploads = [{ id: "a", state: "waiting" as const, progress: 0 }, { id: "b", state: "failed" as const, progress: 0 }];
    expect(room(me(1490), [], uploads, 2)).toEqual({ items: 7, photos: 797 });
  });

  it("says why nothing more can be added", () => {
    expect(fullMessage(me(1500), room(me(1500), [], []))).toBe("Your wardrobe is full (1,500 items). Delete one to add another.");
    expect(fullMessage(me(10, 800), room(me(10, 800), [], []))).toBe("You can add 800 photos a day. Try again tomorrow.");
    expect(fullMessage(me(10), room(me(10), [], []))).toBeUndefined();
  });

  it("adds as many as fit and keeps the rest", () => {
    expect(fitting(me(1498), { items: 2, photos: 800 }, [2, 2, 2])).toEqual({
      count: 2, message: "Your wardrobe holds 1,500 items and has room for 2 more.",
    });
    const day = fitting(me(0), { items: 1500, photos: 3 }, [2, 2, 1]);
    expect(day.count).toBe(1);
    expect(day.message).toContain("3 more today");
    expect(fitting(me(0), { items: 5, photos: 5 }, [2, 2])).toEqual({ count: 2 });
  });
});
